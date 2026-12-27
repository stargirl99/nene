import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
} from 'electron';
import { readAutoExecutionMode } from '../server/approval.mjs';
import {
  defaultLocalDate,
  isDiaryGitCommitCommand,
  isDiaryTestCommand,
  listDiaryDates,
  loadDiaryDay,
  loadTodayDiary,
  recordDiaryEvent,
} from '../server/diary.mjs';
import { digestError, extractErrorLocation } from '../server/error-digest.mjs';
import { appendEvent } from '../server/events.mjs';
import { watchEvents, watchPrefs } from '../server/event-watcher.mjs';
import { diaryStreakDays, pickMemoryLine } from '../server/memory.mjs';
import { isSpawnToolEvent, reduce } from '../server/reducer.mjs';
import { openFileInEditorAsync } from '../server/open-file.mjs';
import { canAccessLocalWorkspace, parseRemoteWorkspace } from '../server/remote-context.mjs';
import {
  createRemoteRelay,
  formatRemoteSetupSnippet,
  generateRemoteRelayToken,
} from '../server/remote-relay.mjs';
import {
  deriveSnapshot,
  hydrateSnapshot,
  loadSnapshot,
  resolveDataDir,
  sanitizePrefsPatch,
  saveStateDirect,
} from '../server/state.mjs';
import { parseTestSummary } from '../server/test-summary.mjs';
import * as swarmWatcher from '../server/swarm-watcher.mjs';
import {
  findAllSpawnedConversations,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
} from '../server/transcript.mjs';
import { readRecentEvents, turnSteps } from '../server/turn.mjs';
import {
  createUpdateController,
  spawnRelaunchHelper,
  watchUpdateState,
} from '../server/updater.mjs';
import { extractFileTarget, toWorkItem } from '../server/work-items.mjs';
import {
  renderToastAvatarSvg,
  resolveEffectiveAppearance,
} from '../ui-shared/appearance.mjs';
import {
  createAgentWindow,
  createAgentWindowController,
  createBabyVisibilityStore,
} from './agent-window.mjs';
import {
  computeTransferDirection,
  dockBounds,
  oppositeEdge,
  pickDisplay,
} from './display.mjs';
import { createDockWindow } from './dock-window.mjs';
import { focusAntigravity, setFocusTracker } from './focus.mjs';
import { createGitDirtyPoller, watchGit } from './git-watch.mjs';
import { createMomentum, longRunningMs } from './momentum.mjs';
import { formatAccelLabel } from './platform/common.mjs';
import { trackToDipRect, uiaScaleForScan } from './platform/coords.mjs';
import {
  applyAlwaysOnTop,
  applyAppPlatformFlags,
  applyAppReadyPlatform,
  isCursorInGrabZone,
  platformOverlayWindowOpts,
  raiseOverlayAboveStage,
  resolveWaylandFallbackBounds,
  supportsForwardClickThrough,
  trayIconSize,
} from './platform/electron-window.mjs';
import { DEFAULT_PREFS, loadPrefs, mergePrefs, savePrefs } from './prefs.mjs';
import {
  createPresenceDebouncer,
  isToastGraceActive,
  isUserViewingAntigravity,
  MISSING_AG_GRACE_MS,
  nextPresence,
  shouldQuitForMissingAg,
  TOAST_SHELL_GRACE_MS,
} from './presence.mjs';
import { buildRecap, createRecapTracker } from './recap.mjs';
import { createSprintController } from './sprint-controller.mjs';
import {
  sanitizeGitDirtyForStream,
  sanitizeGitEventForStream,
  sanitizePrefsForStream,
  sanitizeReactionForStream,
  sanitizeRecapForStream,
  sanitizeSnapshotForStream,
  sanitizeTurnStepsForStream,
  sanitizeWorkForStream,
  sanitizeWorkUpdateForStream,
} from './stream-sanitize.mjs';
import { createStreamWindow, STREAM_HEIGHT, STREAM_WIDTH } from './stream-window.mjs';
import { APP_USER_MODEL_ID, registerToastIdentity } from './toast-identity.mjs';
import {
  allDoneToastFor,
  approvalToastFor,
  countActiveWorkers,
  LONG_CMD_THRESHOLD_MS,
  longCmdToastFor,
  loopToastFor,
  toastFor,
} from './toasts.mjs';
import { classifyUia, createLayoutMemory } from './uia-classify.mjs';
import { DEFAULT_UIA_RULES } from './uia-rules.mjs';
import { UiaTracker } from './uia-tracker.mjs';
import { newlyUnlocked } from './wardrobe.mjs';
import { AntigravityWindowTracker } from './window-tracker.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const dataDir = resolveDataDir();

applyAppPlatformFlags(app, process.platform, { aumid: APP_USER_MODEL_ID });
if (process.platform === 'win32') {
  registerToastIdentity({ dataDir });
}

// Keep one single-instance lock across both dev (npm run shimeji) and installed plugin copies.
app.setName('muka-pet');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  userHidden = false;
  if (win && !win.isDestroyed()) {
    evaluatePresence(true);
    rebuildTrayMenu();
  }
});

let win = null;
let dockWin = null;
let streamWin = null;
let tray = null;
let tracker = null;
let uiaTracker = null;
let stopWatcher = null;
let stopPrefsWatcher = null;
let stopUpdateWatcher = null;
let stopGitWatch = null;
let gitDirtyPoller = null;
let gitDirtyCount = 0;
let watchedWs = '';
let slowTimer = null;
let dockCursorTimer = null;
let stageCursorTimer = null;
let lastPolledCursor = null;
let dockMoveTimer = null;
let transitionTimer = null;
let debounceTimer = null;
let missingQuitTimer = null;
let avatarRefreshTimer = null;
let quitting = false;
let restartingForUpdate = false;
let updateController = null;
let remoteRelay = null;
let remoteRelayKey = '';

let prefs = loadPrefs(dataDir);
let lastLocalPrefsRev = prefs.rev || 0;
let userHidden = false;
let forceDock = false;
let isCalibrating = false;
let menuOpen = false;
let isDraggingInMain = false;
let snapshotSyncTimer = null;
const pendingLocalCare = [];
let actorBox = null;
let interactiveBoxes = [];
let cachedStageBounds = null;
// Click-through is owned here: the renderer states a preference, but while the cursor is inside
// Nene's grab zone the window always accepts input.
let rendererWantsIgnore = true;
let cursorInGrabZone = false;
const GRAB_ZONE_EXIT_EXTRA = 12;
const CURSOR_HALO_PAD = 60;
const FAR_FIELD_MOVE_PX = 6;
let menuGraceUntil = 0;
let toastShownAt = 0;
let toastGraceUntil = 0;
let winIgnoreMouse = true;
let lastTrack = null;
let activeStageHwnd = 0;
let activeStageKind = 'ide';
let activeStageRect = null;
let pendingTransfer = null;
let transferTimer = null;
const overlayStartedAt = Date.now();
let agEverSeen = false;
let agMissingSince = null;
let currentPresence = 'hidden';
let pendingTransition = null;
let lastDockDisplayId = null;
let lastSentJson = '';
let lastToastAt = 0;
let lastLoopToastAt = 0;
let lastLongRunningMs = 0;
let lastAgentGitCommitAt = 0;
let activeRootCmd = null;
let pendingAllDoneAfterWorkers = false;
let pendingAllDoneRecap = null;
const handledBabyHomeIds = new Map();
let toastIcon = null;
let lastAvatarHash = '';
let lastTrayMenuSig = '';
const toastIconCache = new Map();
const pendingAvatarKeys = new Map();
const MAX_TOAST_ICON_CACHE = 12;
const PENDING_CMD_MAX_CONVS = 8;
const PENDING_CMD_TTL_MS = 10 * 60_000;
let uiaApproval = false;
let uiaRunning = false;
let approvalNotified = false;
let latestLayout = null;
let layoutMemory = createLayoutMemory();

let currentState = loadSnapshot(dataDir).state;
let lastKnownLevel = currentState.stats?.level || 1;
const babyVisibility = createBabyVisibilityStore();
if (currentState.activeConv) {
  babyVisibility.syncConv(currentState.activeConv);
}
const debouncer = createPresenceDebouncer(250);
const momentum = createMomentum();
let lastStruggling = false;
const recapTracker = createRecapTracker();
let lastAgFocused = null;
const pendingCommands = new Map();
const commandPollers = new Set();
const spawnPollers = new Set();

const OVERLAY_LOG_MAX_BYTES = 256 * 1024;
let logDirReady = false;

function logOverlay(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  const logPath = path.join(dataDir, 'overlay.log');
  if (!logDirReady) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      logDirReady = true;
    } catch {
      return;
    }
  }
  fs.promises
    .stat(logPath)
    .then((st) => {
      if (st.size >= OVERLAY_LOG_MAX_BYTES) {
        return fs.promises.rename(logPath, path.join(dataDir, 'overlay.1.log')).catch(() => {});
      }
    })
    .catch(() => {})
    .finally(() => {
      fs.promises.appendFile(logPath, line, 'utf8').catch(() => {});
    });
}

function scheduleSnapshotSync() {
  if (snapshotSyncTimer) return;
  snapshotSyncTimer = setTimeout(() => {
    snapshotSyncTimer = null;
    try {
      saveStateDirect(dataDir, currentState);
    } catch {
      // snapshot persistence is best-effort
    }
  }, 400);
  snapshotSyncTimer.unref();
}

function isSprintFocusActive(now = Date.now()) {
  return Boolean(
    typeof prefs.sprintEndsAt === 'number' &&
      prefs.sprintEndsAt > now &&
      !(prefs.sprintPausedRemainingMs > 0) &&
      prefs.sprintPhase !== 'break'
  );
}

function pulseDock(kind) {
  if (dockWin && !dockWin.isDestroyed()) {
    dockWin.webContents.send('muka:dock-pulse', { kind, ts: Date.now() });
  }
}

function buildLiveSnapshot() {
  const now = Date.now();
  if (currentState.activeConv) {
    babyVisibility.syncConv(currentState.activeConv);
  }
  const autoExecMode = readAutoExecutionMode();
  const snap = deriveSnapshot(currentState, now, {
    uiaApproval,
    uiaRunning,
    autoExecMode,
  });
  const hydrated = hydrateSnapshot(snap, {
    dataDir,
    prefs,
    rawState: currentState,
    stateRef: currentState,
    dismissedIds: babyVisibility.dismissed,
    recalledIds: babyVisibility.recalled,
  });
  babyVisibility.applyToSnapshot(hydrated);
  const cmdStart = currentState.pendingRunCmdAt || activeRootCmd?.startedAt || 0;
  hydrated.longRunningMs = longRunningMs(cmdStart, now, {
    awaitingApproval: Boolean(hydrated.awaitingApproval),
  });
  hydrated.gitDirtyCount = gitDirtyCount;
  if (!hydrated.appearance) {
    hydrated.appearance = resolveEffectiveAppearance(prefs, hydrated, now);
  }
  return hydrated;
}

function readAgentDetailPayload(agentId) {
  const cleanId = typeof agentId === 'string' ? agentId.trim() : '';
  if (!cleanId) return null;
  const snap = buildLiveSnapshot();
  const known =
    (Array.isArray(snap.knownAgents) ? snap.knownAgents.find((a) => a.id === cleanId) : null) ||
    snap.babies?.[cleanId] ||
    currentState.babies?.[cleanId] ||
    null;

  const isDismissed = babyVisibility.dismissed.has(cleanId);
  const isActive = Boolean(snap.babies?.[cleanId]);

  let detail = null;
  if (typeof swarmWatcher.readAgentDetail === 'function') {
    try {
      detail = swarmWatcher.readAgentDetail({
        transcriptPath: currentState.transcriptPath || '',
        activeConv: currentState.activeConv || '',
        childId: cleanId,
        id: cleanId,
        dismissed: isDismissed,
        active: isActive,
        streamSafe: false,
      });
    } catch (err) {
      logOverlay(`readAgentDetail error: ${err?.message || err}`);
    }
  }

  if (detail && typeof detail === 'object') {
    return {
      ...detail,
      id: detail.id || cleanId,
      dismissed: isDismissed,
      active: isActive,
    };
  }

  return {
    id: cleanId,
    label: known?.label || cleanId.slice(0, 8),
    role: known?.role || 'helper',
    kind: known?.kind || 'subagent',
    model: known?.model || '',
    modelLabel: known?.model || '',
    workerStatus: known?.workerStatus || (isActive ? 'working' : 'done'),
    state: known?.state || 'idle',
    spawnedAt: known?.spawnedAt || 0,
    lastActiveAt: known?.lastActiveAt || known?.spawnedAt || 0,
    detail: known?.detail || '',
    resultStatus: known?.resultStatus,
    dismissed: isDismissed,
    active: isActive,
    tokens: { input: 0, cacheRead: 0, output: 0, contextUsed: 0, contextWindow: 0, costUsd: 0 },
    recentSteps: [],
  };
}

const agentController = createAgentWindowController({
  createWindow: ({ title, onClosed }) =>
    createAgentWindow({
      BrowserWindowCtor: BrowserWindow,
      root,
      preloadPath: path.join(__dirname, 'preload.cjs'),
      distHtmlPath: path.join(root, 'dist', 'agent.html'),
      title,
      onClosed,
    }),
  readDetail: readAgentDetailPayload,
  getPrefs: () => prefs,
  pollMs: 1200,
});

function broadcast(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (dockWin && !dockWin.isDestroyed()) dockWin.webContents.send(channel, payload);
  if (channel === 'muka:prefs-changed') {
    agentController.sendPrefs(payload);
  }
  if (streamWin && !streamWin.isDestroyed()) {
    const streamPayload =
      channel === 'muka:state'
        ? sanitizeSnapshotForStream(payload)
        : channel === 'muka:prefs-changed'
          ? sanitizePrefsForStream(payload)
          : channel === 'muka:work'
            ? sanitizeWorkForStream(payload)
            : channel === 'muka:work-update'
              ? sanitizeWorkUpdateForStream(payload)
              : channel === 'muka:reaction'
                ? sanitizeReactionForStream(payload)
                : channel === 'muka:git-event'
                  ? sanitizeGitEventForStream(payload)
                  : channel === 'muka:git-dirty'
                    ? sanitizeGitDirtyForStream(payload)
                    : channel === 'muka:recap'
                      ? sanitizeRecapForStream(payload)
                      : payload;
    streamWin.webContents.send(channel, streamPayload);
  }
}

function clearPendingAvatarKey(key) {
  const t = pendingAvatarKeys.get(key);
  if (t) clearTimeout(t);
  pendingAvatarKeys.delete(key);
}

function clearAllPendingAvatarKeys() {
  for (const t of pendingAvatarKeys.values()) clearTimeout(t);
  pendingAvatarKeys.clear();
}

function prunePendingCommands(now = Date.now()) {
  for (const [k, queue] of pendingCommands.entries()) {
    const fresh = queue.filter((entry) => now - (entry.startedAt || 0) <= PENDING_CMD_TTL_MS);
    if (fresh.length === 0) {
      pendingCommands.delete(k);
    } else if (fresh.length !== queue.length) {
      pendingCommands.set(k, fresh);
    }
  }
  while (pendingCommands.size > PENDING_CMD_MAX_CONVS) {
    const oldestKey = pendingCommands.keys().next().value;
    if (oldestKey === undefined) break;
    pendingCommands.delete(oldestKey);
  }
}

function requestAvatarRasterize(mood = 'idle', force = false) {
  if (!win || win.isDestroyed()) return;
  const appearance = resolveEffectiveAppearance(prefs, currentState, Date.now());
  const safeMood =
    mood === 'done' || mood === 'error' || mood === 'approval' || mood === 'loop' || mood === 'unlock'
      ? mood
      : 'idle';
  const key = `${appearance.outfitHash}:${safeMood}`;
  if (!force && (toastIconCache.has(key) || pendingAvatarKeys.has(key))) {
    if (safeMood === 'idle') {
      const cached = toastIconCache.get(key);
      if (cached) {
        toastIcon = cached.img;
        updateTrayIcon(cached.img);
      }
    }
    return;
  }
  clearPendingAvatarKey(key);
  const timeout = setTimeout(() => {
    pendingAvatarKeys.delete(key);
  }, 5000);
  timeout.unref();
  pendingAvatarKeys.set(key, timeout);
  const svgText = renderToastAvatarSvg(appearance, safeMood);
  try {
    win.webContents.send('muka:rasterize-avatar', {
      hash: appearance.outfitHash,
      mood: safeMood,
      svgText,
    });
  } catch {
    clearPendingAvatarKey(key);
  }
}

function scheduleToastAvatarRefresh(force = false) {
  const appearance = resolveEffectiveAppearance(prefs, currentState, Date.now());
  if (!force && appearance.outfitHash === lastAvatarHash && toastIconCache.has(`${appearance.outfitHash}:idle`)) {
    return;
  }
  lastAvatarHash = appearance.outfitHash;
  if (avatarRefreshTimer) clearTimeout(avatarRefreshTimer);
  avatarRefreshTimer = setTimeout(() => {
    avatarRefreshTimer = null;
    requestAvatarRasterize('idle', force);
  }, 180);
  avatarRefreshTimer.unref();
}

function resolveToastIconForMood(mood = 'idle') {
  const appearance = resolveEffectiveAppearance(prefs, currentState, Date.now());
  const exact = toastIconCache.get(`${appearance.outfitHash}:${mood}`);
  if (exact) return exact.img;
  if (mood !== 'idle') {
    requestAvatarRasterize(mood, false);
  }
  const idleMatch = toastIconCache.get(`${appearance.outfitHash}:idle`);
  if (idleMatch) return idleMatch.img;
  return toastIcon || undefined;
}

function updateTrayIcon(img) {
  if (!tray || tray.isDestroyed() || !img) return;
  try {
    tray.setImage(img.resize(trayIconSize()));
  } catch {
    // ignore tray icon resize issues
  }
}

function rebuildTrayMenu(force = false) {
  if (!tray || tray.isDestroyed()) return;
  const now = Date.now();
  const sprintRunning = Boolean(prefs.sprintEndsAt > now && !(prefs.sprintPausedRemainingMs > 0));
  const sprintPaused = Boolean(prefs.sprintPausedRemainingMs > 0);
  const lv = currentState.stats?.level || 1;
  const st = currentState.liveState || 'idle';
  const avatarScale = prefs.avatarScale ?? 1;
  const upd = updateController?.getStatus?.() || null;
  const updPhase = upd?.phase || 'idle';
  const updCount = upd?.updateCount || 0;
  const updAvail = Boolean(upd?.available);
  const updBusy =
    updPhase === 'checking' ||
    updPhase === 'pulling' ||
    updPhase === 'deps' ||
    updPhase === 'building' ||
    updPhase === 'installing' ||
    updPhase === 'restarting';
  const sig = `${lv}|${st}|${userHidden ? 1 : 0}|${prefs.focusMode ? 1 : 0}|${prefs.dockEnabled ? 1 : 0}|${prefs.autoUpdate ? 1 : 0}|${prefs.remoteRelayEnabled ? 1 : 0}|${updPhase}|${updAvail ? 1 : 0}|${updCount}|${sprintRunning ? 1 : 0}|${sprintPaused ? 1 : 0}|${prefs.sprintPreset || 25}|${avatarScale}`;
  if (!force && sig === lastTrayMenuSig) return;
  lastTrayMenuSig = sig;
  tray.setToolTip(`Nene & Muka · lv ${lv} · ${st}`);

  const loadUpdateLabel = updBusy
    ? updPhase === 'checking'
      ? 'Checking for Updates…'
      : 'Loading Update…'
    : updAvail
      ? `Load Update (${updCount || 1} new)`
      : 'Load Update';

  const sprintItems = sprintRunning
    ? [
        { label: 'Pause Sprint', click: () => sprintController.handleAction({ action: 'pause' }) },
        { label: 'End Sprint', click: () => sprintController.handleAction({ action: 'end' }) },
      ]
    : sprintPaused
      ? [
          { label: 'Resume Sprint', click: () => sprintController.handleAction({ action: 'resume' }) },
          { label: 'End Sprint', click: () => sprintController.handleAction({ action: 'end' }) },
        ]
      : [
          {
            label: `Start Focus Sprint (${prefs.sprintPreset || 25}m)`,
            click: () => sprintController.handleAction({ action: 'start', presetMin: prefs.sprintPreset || 25 }),
          },
        ];

  const toggleAccel = formatAccelLabel('Ctrl+Alt+N');
  const focusAccel = formatAccelLabel('Ctrl+Alt+F');

  const menu = Menu.buildFromTemplate([
    { label: `Nene & Muka (lv ${lv} · ${st})`, enabled: false },
    { type: 'separator' },
    {
      label: userHidden ? `Show Overlay (${toggleAccel})` : `Hide Overlay (${toggleAccel})`,
      click: () => {
        userHidden = !userHidden;
        evaluatePresence(true);
        rebuildTrayMenu();
      },
    },
    {
      label: 'Focus Mode',
      type: 'checkbox',
      checked: Boolean(prefs.focusMode),
      click: () => {
        saveOverlayPrefs({ focusMode: !prefs.focusMode });
      },
    },
    {
      label: 'Outside Dock (when tabbed out)',
      type: 'checkbox',
      checked: Boolean(prefs.dockEnabled),
      click: () => {
        saveOverlayPrefs({ dockEnabled: !prefs.dockEnabled });
      },
    },
    {
      label: 'Avatar Size',
      submenu: [
        {
          label: 'Small (75%)',
          type: 'radio',
          checked: avatarScale === 0.75,
          click: () => {
            saveOverlayPrefs({ avatarScale: 0.75 });
          },
        },
        {
          label: 'Normal (100%)',
          type: 'radio',
          checked: avatarScale === 1,
          click: () => {
            saveOverlayPrefs({ avatarScale: 1 });
          },
        },
        {
          label: 'Large (125%)',
          type: 'radio',
          checked: avatarScale === 1.25,
          click: () => {
            saveOverlayPrefs({ avatarScale: 1.25 });
          },
        },
      ],
    },
    ...sprintItems,
    { type: 'separator' },
    {
      label: 'Auto-Update',
      type: 'checkbox',
      checked: Boolean(prefs.autoUpdate),
      click: () => {
        saveOverlayPrefs({ autoUpdate: !prefs.autoUpdate });
      },
    },
    {
      label: loadUpdateLabel,
      enabled: !updBusy,
      click: () => {
        void updateController?.loadNow?.();
      },
    },
    { type: 'separator' },
    {
      label: `Remote Relay (127.0.0.1:${prefs.remoteRelayPort || 18765})`,
      type: 'checkbox',
      checked: Boolean(prefs.remoteRelayEnabled),
      click: () => {
        const nextOn = !prefs.remoteRelayEnabled;
        const token = prefs.remoteRelayToken || generateRemoteRelayToken();
        const saved = saveOverlayPrefs({ remoteRelayEnabled: nextOn, remoteRelayToken: token });
        if (nextOn) {
          try {
            clipboard.writeText(
              formatRemoteSetupSnippet({ port: saved.remoteRelayPort, token: saved.remoteRelayToken })
            );
          } catch {
            // ignore clipboard failure
          }
        }
      },
    },
    ...(prefs.remoteRelayEnabled
      ? [
          {
            label: 'Copy Remote SSH Setup',
            click: () => {
              const token = prefs.remoteRelayToken || generateRemoteRelayToken();
              if (!prefs.remoteRelayToken) saveOverlayPrefs({ remoteRelayToken: token });
              try {
                clipboard.writeText(
                  formatRemoteSetupSnippet({ port: prefs.remoteRelayPort, token })
                );
              } catch {
                // ignore clipboard failure
              }
            },
          },
        ]
      : []),
    { type: 'separator' },
    {
      label: `Focus Antigravity IDE (${focusAccel})`,
      click: () => {
        void focusAntigravity();
      },
    },
    {
      label: 'Quit Nene & Muka',
      click: () => {
        saveOverlayPrefs({ dismissedAt: Date.now() });
        quitOverlay();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  if (tray && !tray.isDestroyed()) return;
  try {
    const baseImg = toastIcon
      ? toastIcon.resize(trayIconSize())
      : nativeImage.createEmpty();
    tray = new Tray(baseImg);
    lastTrayMenuSig = '';
    tray.on('click', () => {
      if (userHidden) {
        userHidden = false;
        evaluatePresence(true);
        rebuildTrayMenu();
      } else {
        void focusAntigravity();
      }
    });
    rebuildTrayMenu(true);
  } catch (err) {
    logOverlay(`tray init skipped: ${err?.message || err}`);
    tray = null;
  }
}

function syncRemoteRelay() {
  const enabled = Boolean(prefs.remoteRelayEnabled);
  if (!enabled) {
    if (remoteRelay) {
      void remoteRelay.stop();
      remoteRelay = null;
      remoteRelayKey = '';
    }
    return;
  }
  const token = prefs.remoteRelayToken || generateRemoteRelayToken();
  if (!prefs.remoteRelayToken) {
    prefs = savePrefs(dataDir, { remoteRelayToken: token }, { updatedBy: 'overlay' });
    lastLocalPrefsRev = Math.max(lastLocalPrefsRev, prefs.rev || 0);
  }
  const port = prefs.remoteRelayPort || 18765;
  const key = `${port}:${token}`;
  if (remoteRelay && remoteRelayKey === key) return;
  if (remoteRelay) {
    void remoteRelay.stop();
    remoteRelay = null;
  }
  remoteRelayKey = key;
  remoteRelay = createRemoteRelay({
    dataDir,
    port,
    token,
    onError: (err) => logOverlay(`remote-relay error: ${err?.message || err}`),
  });
  remoteRelay.start().catch((err) => {
    logOverlay(`remote-relay failed to listen on 127.0.0.1:${port}: ${err?.message || err}`);
    remoteRelay = null;
    remoteRelayKey = '';
  });
}

function applyPrefsUpdate(nextPrefs, { fromExternal = false } = {}) {
  prefs = nextPrefs;
  if (!prefs.dockEnabled) {
    forceDock = false;
  }
  if (fromExternal) {
    lastLocalPrefsRev = Math.max(lastLocalPrefsRev, prefs.rev || 0);
  }
  syncStreamWindow();
  syncRemoteRelay();
  sprintController.sync(prefs);
  updateController?.syncAutoEnabled?.(Boolean(prefs.autoUpdate));
  broadcast('muka:prefs-changed', prefs);
  evaluatePresence(true);
  scheduleToastAvatarRefresh(false);
  rebuildTrayMenu();
  pushState(false);
}

function saveOverlayPrefs(patch, { validateUnlock = false } = {}) {
  const raw = patch && typeof patch === 'object' ? { ...patch } : {};
  if (validateUnlock) {
    const validated = sanitizePrefsPatch(raw, currentState);
    if ('outfit' in raw) {
      if (validated.outfit) raw.outfit = validated.outfit;
      else delete raw.outfit;
    }
    if ('paperTheme' in raw) {
      if ('paperTheme' in validated) raw.paperTheme = validated.paperTheme;
      else delete raw.paperTheme;
    }
    if ('outfitPresets' in raw) {
      if ('outfitPresets' in validated) raw.outfitPresets = validated.outfitPresets;
      else delete raw.outfitPresets;
    }
  }
  const saved = savePrefs(dataDir, raw, { updatedBy: 'overlay' });
  lastLocalPrefsRev = Math.max(lastLocalPrefsRev, saved.rev || 0);
  applyPrefsUpdate(saved, { fromExternal: false });
  return saved;
}

function isUserViewingAntigravityNow(now = Date.now()) {
  return isUserViewingAntigravity({
    agFound: Boolean(lastTrack?.found),
    agMinimized: Boolean(lastTrack?.minimized),
    agFocused: Boolean(lastTrack?.focused),
    presence: currentPresence,
    selfFocused: Boolean(lastTrack?.selfFocused),
    menuOpen,
    isCalibrating,
    inMenuGrace: now < menuGraceUntil,
    fgKind: lastTrack?.fgKind || 'other-app',
  });
}

function isAgFocusedNow(now = Date.now()) {
  return isUserViewingAntigravityNow(now);
}

const sprintController = createSprintController({
  getPrefs: () => prefs,
  savePrefsPatch: (patch) => saveOverlayPrefs(patch),
  emitCare: (care) => emitCareAndPush(care),
  notify: ({ title, body, mood }) => {
    if (prefs.focusMode || isAgFocusedNow()) return;
    showDesktopNotification(title, body, mood || 'done');
  },
  broadcastEvent: (ev) => {
    broadcast('muka:sprint-event', ev);
    rebuildTrayMenu();
  },
});

function emitMomentum(reactions, isChild = false) {
  if (Array.isArray(reactions)) {
    for (const r of reactions) {
      broadcast('muka:reaction', r);
      if (r?.kind === 'comeback') {
        emitCareAndPush({ action: 'reward', kind: 'comeback' });
      } else if (r?.kind === 'loop') {
        const now = Date.now();
        const info = loopToastFor(r.file || momentum.loopTarget(), Boolean(prefs.streamWindow), {
          agFocused: isUserViewingAntigravityNow(now),
          focusMode: Boolean(prefs.focusMode),
          sprintActive: isSprintFocusActive(now),
          isChild,
          lastLoopToastAt,
          now,
        });
        if (info) {
          lastLoopToastAt = now;
          pulseDock('loop');
          showDesktopNotification(info.title, info.body, 'loop');
        }
      }
    }
  }
  const nextStruggling = momentum.isStruggling();
  if (nextStruggling !== lastStruggling) {
    lastStruggling = nextStruggling;
    broadcast('muka:struggle', nextStruggling);
  }
}

function prevCalendarDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function sendMemoryLineIfReady() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  const today = defaultLocalDate(now);
  const todayDiary = loadTodayDiary(dataDir, defaultLocalDate, now);
  const todayActive =
    todayDiary.date === today && Number(todayDiary.tasks || 0) + Number(todayDiary.edits || 0) > 0;
  const yesterday = loadDiaryDay(dataDir, prevCalendarDate(today));
  const dates = listDiaryDates(dataDir, defaultLocalDate, now);
  const streakDays = diaryStreakDays(dates, today, todayActive);
  if (currentState.stats?.lastCheckinDate !== today) {
    emitCareAndPush({ action: 'checkin', date: today, streakDays });
  }
  const line = pickMemoryLine({
    streakDays,
    yesterday,
    today,
    lastMemoryDate: prefs.lastMemoryDate,
  });
  if (!line) return;
  saveOverlayPrefs({ lastMemoryDate: today });
  win.webContents.send('muka:memory', { line });
}

function showDesktopNotification(title, body, mood = 'idle') {
  if (!Notification.isSupported()) return;
  const now = Date.now();
  // Never pop an OS desktop toast when Nene is already visible on stage or the user is viewing Antigravity.
  if (isUserViewingAntigravityNow(now)) return;
  try {
    toastShownAt = now;
    toastGraceUntil = now + TOAST_SHELL_GRACE_MS;
    const icon = resolveToastIconForMood(mood);
    const n = new Notification({
      title,
      body,
      icon,
      silent: false,
    });
    n.on('click', () => {
      void focusAntigravity({ hwnd: activeStageHwnd });
    });
    n.show();
  } catch (err) {
    logOverlay(`toast error: ${err?.message || err}`);
  }
}

function checkApprovalToast(snap) {
  if (!snap.awaitingApproval) {
    approvalNotified = false;
    return;
  }
  const info = approvalToastFor(snap, {
    agFocused: isAgFocusedNow(),
    focusMode: Boolean(prefs.focusMode),
    alreadyNotified: approvalNotified,
  });
  if (info) {
    approvalNotified = true;
    showDesktopNotification(info.title, info.body, 'approval');
  }
}

function checkLevelUnlocks(snap) {
  const lv = snap.stats?.level || 1;
  if (lv > lastKnownLevel) {
    const unlockedItems = newlyUnlocked(lastKnownLevel, lv, snap.stats?.ownedItems);
    lastKnownLevel = lv;
    for (const item of unlockedItems) {
      broadcast('muka:unlock', item);
      if (!prefs.focusMode && !isSprintFocusActive() && !isAgFocusedNow()) {
        showDesktopNotification('Nene & Muka', `unlocked: ${item.label.toLowerCase()}`, 'unlock');
      }
    }
  } else if (lv < lastKnownLevel) {
    lastKnownLevel = lv;
  }
}

function checkDeferredAllDone(snap) {
  if (!pendingAllDoneAfterWorkers) return;
  if (snap.lockedIn || snap.turnCompletion === 'active' || snap.turnCompletion === 'waiting_for_team') {
    return;
  }
  const activeWorkers = countActiveWorkers(snap);
  if (activeWorkers > 0) return;

  pendingAllDoneAfterWorkers = false;
  const agFocusedNow = isAgFocusedNow();
  const now = Date.now();
  if (pendingAllDoneRecap) {
    recapTracker.onStop(pendingAllDoneRecap, agFocusedNow);
    pendingAllDoneRecap = null;
  }
  const info = allDoneToastFor(snap, {
    agFocused: agFocusedNow,
    focusMode: Boolean(prefs.focusMode),
    sprintActive: isSprintFocusActive(now),
    lastToastAt,
    now,
  });
  if (info && Notification.isSupported()) {
    lastToastAt = now;
    showDesktopNotification(info.title, info.body, 'done');
  }
}

function resolveBabyHomeScope() {
  if (currentState.activeConv) return currentState.activeConv;
  const tp = typeof currentState.transcriptPath === 'string' ? currentState.transcriptPath.trim() : '';
  if (!tp) return '';
  const logsDir = path.dirname(tp);
  const sysDir = path.dirname(logsDir);
  if (path.basename(logsDir) === 'logs' && path.basename(sysDir) === '.system_generated') {
    return path.dirname(sysDir);
  }
  return '';
}

function markBabyHomeOnce(childId) {
  const cleanId = typeof childId === 'string' ? childId.trim() : '';
  if (!cleanId) return false;
  const now = Date.now();
  for (const [k, ts] of handledBabyHomeIds.entries()) {
    if (now - ts > 30_000) handledBabyHomeIds.delete(k);
  }
  const scope = resolveBabyHomeScope();
  if (typeof swarmWatcher.markBabyHome === 'function') {
    try {
      swarmWatcher.markBabyHome(scope, cleanId);
    } catch {
      // ignore cache errors
    }
  }
  const alreadyInState = Boolean(currentState.babies?.[cleanId]);
  const prevTs = handledBabyHomeIds.get(cleanId) || 0;
  handledBabyHomeIds.set(cleanId, now);
  if (!alreadyInState && now - prevTs < 30_000) {
    return false;
  }
  if (alreadyInState) {
    emitCareAndPush({ action: 'baby_home', childId: cleanId });
  } else {
    pushState(true);
  }
  return true;
}

function syncGitWatcher(ws) {
  const nextWs = typeof ws === 'string' ? ws.trim() : '';
  if (!nextWs || nextWs === watchedWs) return;
  if (stopGitWatch) {
    stopGitWatch();
    stopGitWatch = null;
  }
  if (gitDirtyPoller) {
    gitDirtyPoller.stop();
    gitDirtyPoller = null;
  }
  watchedWs = nextWs;
  const remoteWs = parseRemoteWorkspace(nextWs);
  tracker?.setWorkspace?.(remoteWs.isRemote ? remoteWs.projectName || '' : nextWs);
  if (gitDirtyCount !== 0) {
    gitDirtyCount = 0;
    broadcast('muka:git-dirty', { count: 0 });
  }
  if (!canAccessLocalWorkspace(nextWs)) {
    return;
  }
  const handleDirty = (count) => {
    const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    if (safe !== gitDirtyCount) {
      gitDirtyCount = safe;
      broadcast('muka:git-dirty', { count: gitDirtyCount });
      pushState(false);
    }
  };
  gitDirtyPoller = createGitDirtyPoller(nextWs, handleDirty);
  stopGitWatch = watchGit(nextWs, (gitEv) => {
    broadcast('muka:git-event', gitEv);
    emitMomentum(momentum.onGit(gitEv));
    if (gitEv?.kind === 'commit' || gitEv?.kind === 'initial') {
      const now = Date.now();
      const agentCommitInFlight = isDiaryGitCommitCommand(activeRootCmd?.command);
      if (!agentCommitInFlight && now - lastAgentGitCommitAt > 10_000) {
        recordDiaryEvent(dataDir, {
          v: 1,
          ts: typeof gitEv.ts === 'number' ? gitEv.ts : now,
          kind: 'git',
          gitKind: gitEv.kind,
        });
      }
    }
    gitDirtyPoller?.check(false);
  });
  gitDirtyPoller.check(true);
}

function syncStreamWindow() {
  if (prefs.streamWindow) {
    if (!streamWin || streamWin.isDestroyed()) {
      const preloadPath = path.join(__dirname, 'preload.cjs');
      streamWin = createStreamWindow({
        root,
        preloadPath,
        streamBg: prefs.streamBg,
      });
      streamWin.webContents.on('did-finish-load', () => {
        if (!streamWin || streamWin.isDestroyed()) return;
        streamWin.webContents.send('muka:bounds', { width: STREAM_WIDTH, height: STREAM_HEIGHT });
        streamWin.webContents.send('muka:prefs-changed', sanitizePrefsForStream(prefs));
        streamWin.webContents.send('muka:visibility', true);
        pushState(true);
      });
      streamWin.on('closed', () => {
        streamWin = null;
      });
    }
  } else if (streamWin && !streamWin.isDestroyed()) {
    streamWin.close();
    streamWin = null;
  }
}

function pollSpawnedChild({ transcriptPath, sinceIso, parentConv, fallbackRole }) {
  if (!transcriptPath) return;
  const deadline = Date.now() + 60_000;
  let linkedCount = 0;
  const timer = setInterval(() => {
    if (Date.now() > deadline) {
      clearInterval(timer);
      spawnPollers.delete(timer);
      return;
    }
    const excludeIds = new Set(Object.keys(currentState.babies || {}));
    const matches =
      typeof findAllSpawnedConversations === 'function'
        ? findAllSpawnedConversations(transcriptPath, sinceIso, excludeIds)
        : (() => {
            const one = findSpawnedConversation(transcriptPath, sinceIso, excludeIds);
            return one ? [one] : [];
          })();
    if (matches.length > 0) {
      for (const found of matches) {
        if (!found?.conversationId) continue;
        linkedCount++;
        emitCareAndPush({
          action: 'baby_link',
          childId: found.conversationId,
          label: found.role || fallbackRole || 'agent',
          parent: parentConv || '',
          parentTranscript: transcriptPath,
        });
      }
      if (linkedCount > 0) {
        clearInterval(timer);
        spawnPollers.delete(timer);
      }
    }
  }, 1200);
  timer.unref();
  spawnPollers.add(timer);
}

function pollAwayBabies() {
  const babies = currentState.babies;
  if (!babies || typeof babies !== 'object') return;
  const stageVisible = Boolean(win && !win.isDestroyed() && win.isVisible());
  const now = Date.now();

  for (const [childId, b] of Object.entries(babies)) {
    if (!b) continue;
    // If overlay is hidden while a baby is returning, complete it in main so dock does not stick for 20m.
    if (b.phase === 'returning' && !stageVisible && now - (b.returningAt || b.spawnedAt || 0) >= 4000) {
      markBabyHomeOnce(childId);
      continue;
    }
    // Swarm workers reconcile automatically via swarm-watcher inside hydrateSnapshot().
    if (b.kind === 'swarm') continue;
    if (b.phase !== 'away' && b.phase !== 'out' && b.phase !== 'hatch' && b.phase !== 'hatching' && b.phase !== 'working') {
      continue;
    }
    const tPath = b.parentTranscript || currentState.transcriptPath || '';
    if (!tPath) continue;
    const rawSinceMs = Math.max(0, (b.spawnedAt || 0) - 5000);
    const flooredSinceMs = Math.floor(rawSinceMs / 1000) * 1000;
    const sinceIso = new Date(flooredSinceMs).toISOString();
    if (findChildReport(tPath, childId, sinceIso)) {
      emitCareAndPush({ action: 'baby_returning', childId });
    }
  }
}

function pushState(force = false, prebuiltSnap = null) {
  const stageVis = Boolean(win && !win.isDestroyed() && win.isVisible());
  const dockVis = Boolean(dockWin && !dockWin.isDestroyed() && dockWin.isVisible());
  const streamVis = Boolean(streamWin && !streamWin.isDestroyed() && streamWin.isVisible());
  const anyVisible = stageVis || dockVis || streamVis;

  if (!force && !anyVisible) {
    const lv = currentState.stats?.level || 1;
    const maybeApproval = Boolean(
      uiaApproval || currentState.pendingRunCmdAt > 0 || approvalNotified || pendingAllDoneAfterWorkers
    );
    if (lv === lastKnownLevel && !maybeApproval) return;
    const bgSnap = prebuiltSnap || buildLiveSnapshot();
    checkApprovalToast(bgSnap);
    checkLevelUnlocks(bgSnap);
    checkDeferredAllDone(bgSnap);
    return;
  }

  const snap = prebuiltSnap || buildLiveSnapshot();
  checkApprovalToast(snap);
  checkLevelUnlocks(snap);
  checkDeferredAllDone(snap);
  uiaTracker?.setBusy?.(Boolean(snap.lockedIn));

  const babiesSig = Object.entries(snap.babies || {})
    .map(([id, b]) => `${id}:${b.phase}:${b.state}:${b.workerStatus || ''}:${b.detail || ''}:${b.recalled ? 1 : 0}`)
    .sort()
    .join('|');
  const knownAgentsSig = Array.isArray(snap.knownAgents)
    ? snap.knownAgents
        .map((a) => `${a.id}:${a.active ? 1 : 0}:${a.workerStatus || ''}:${a.state || ''}`)
        .join('|')
    : '';
  const dismissedSig = Array.isArray(snap.dismissedBabies) ? snap.dismissedBabies.join(',') : '';
  const recalledSig = Array.isArray(snap.recalledBabies) ? snap.recalledBabies.join(',') : '';
  const swarmSig = snap.swarm
    ? `${snap.swarm.active ? 1 : 0}:${snap.swarm.total}:${snap.swarm.working}:${snap.swarm.waiting}:${snap.swarm.done}:${snap.swarm.boardSeq || 0}`
    : '';
  const ctxSig = snap.context
    ? `${snap.context.project?.name || ''}:${snap.context.project?.archetype || ''}:${snap.context.activity?.intent || ''}:${snap.context.activity?.activeFile || ''}`
    : '';
  const usageSig = snap.usage
    ? `${snap.usage.model || ''}:${snap.usage.contextLeftPct ?? ''}:${Math.round((snap.usage.daily?.costUsd || 0) * 10000)}:${snap.usage.compactions || 0}`
    : '';
  const sig = JSON.stringify({
    state: snap.state,
    awaitingApproval: snap.awaitingApproval,
    detail: snap.detail,
    reasoning: snap.reasoning,
    activeFile: snap.activeFile ? `${snap.activeFile.fullPath}:${snap.activeFile.line || 1}` : '',
    reaction: snap.reaction?.ts || 0,
    level: snap.stats.level,
    stars: snap.stats.stars ?? 0,
    owned: Array.isArray(snap.stats.ownedItems) ? snap.stats.ownedItems.length : 0,
    badges: Array.isArray(snap.stats.badges) ? snap.stats.badges.length : 0,
    affection: snap.stats.affection,
    energy: snap.stats.energy,
    xp: snap.stats.xp,
    work: (snap.work || []).map((w) => `${w.id}:${w.exitCode ?? ''}`).join('|'),
    commands: (snap.commands || [])
      .map((c) => `${c.id}:${c.status || ''}:${c.exitCode ?? ''}:${c.output?.length || 0}`)
      .join('|'),
    recentFiles: (snap.recentFiles || []).slice(0, 5).map((f) => f.id).join('|'),
    notes: Array.isArray(snap.notes) ? snap.notes.map((n) => `${n.id}:${n.done ? 1 : 0}:${n.text}`).join('|') : '',
    longMin: Math.floor((snap.longRunningMs || 0) / 60_000),
    gitDirty: snap.gitDirtyCount || 0,
    dots: (snap.turnDots || []).length,
    babies: babiesSig,
    knownAgents: knownAgentsSig,
    dismissedBabies: dismissedSig,
    recalledBabies: recalledSig,
    swarm: swarmSig,
    turnCompletion: snap.turnCompletion || '',
    activeWorkers: snap.activeWorkersCount ?? 0,
    lastWorkerTs: snap.lastWorkerEvent?.ts || 0,
    ctx: ctxSig,
    usage: usageSig,
    appearance: snap.appearance?.outfitHash || '',
    prefsRev: prefs.rev || 0,
  });
  if (force || sig !== lastSentJson) {
    lastSentJson = sig;
    broadcast('muka:state', snap);
    if (snap.appearance?.outfitHash && snap.appearance.outfitHash !== lastAvatarHash) {
      scheduleToastAvatarRefresh(false);
    }
    rebuildTrayMenu();
  }
}

function buildCommandErrorMeta(rawOut, exitCode, failed, ws) {
  if (!failed && exitCode === 0) return {};
  const text = String(rawOut || '');
  const errorLocation = extractErrorLocation(text, ws || currentState.workspacePath || '');
  const errorDigest = digestError(text);
  return {
    ...(errorLocation ? { errorLocation } : {}),
    ...(errorDigest ? { errorDigest } : {}),
  };
}

function pollCommandOutput(cmdInfo) {
  if (!cmdInfo.transcriptPath) {
    const exitCode = cmdInfo.failed ? 1 : 0;
    broadcast('muka:work-update', {
      id: cmdInfo.id,
      item: cmdInfo.item,
      exitCode,
      output: '',
      ...buildCommandErrorMeta(cmdInfo.errorText || '', exitCode, cmdInfo.failed, cmdInfo.ws),
    });
    return;
  }
  const deadline = Date.now() + 6000;
  const timer = setInterval(() => {
    const found = findToolOutput(cmdInfo.transcriptPath, cmdInfo.sinceIso);
    if (found) {
      clearInterval(timer);
      commandPollers.delete(timer);
      const summaryOut = found.summaryOutput || found.output || cmdInfo.errorText || '';
      broadcast('muka:work-update', {
        id: cmdInfo.id,
        item: cmdInfo.item,
        exitCode: found.exitCode,
        output: found.output,
        ...buildCommandErrorMeta(summaryOut, found.exitCode, cmdInfo.failed, cmdInfo.ws),
      });
      const summary = parseTestSummary(found.summaryOutput || found.output);
      if (summary) {
        broadcast('muka:test-summary', summary);
        emitMomentum(momentum.onTestSummary(summary));
        if (!isDiaryTestCommand(cmdInfo.item?.command)) {
          recordDiaryEvent(dataDir, {
            v: 1,
            ts: Date.now(),
            kind: 'test_summary',
            passed: summary.passed,
            failed: summary.failed,
          });
        }
      }
      pushState(true);
      return;
    }
    if (Date.now() > deadline) {
      clearInterval(timer);
      commandPollers.delete(timer);
      const exitCode = cmdInfo.failed ? 1 : 0;
      broadcast('muka:work-update', {
        id: cmdInfo.id,
        item: cmdInfo.item,
        exitCode,
        output: '',
        ...buildCommandErrorMeta(cmdInfo.errorText || '', exitCode, cmdInfo.failed, cmdInfo.ws),
      });
    }
  }, 600);
  timer.unref();
  commandPollers.add(timer);
}

function maybeNotifyLongCommand(startedAt, command, ok) {
  const now = Date.now();
  const elapsed = startedAt > 0 ? now - startedAt : 0;
  if (elapsed < LONG_CMD_THRESHOLD_MS) return;
  const info = longCmdToastFor(elapsed, ok, {
    agFocused: isUserViewingAntigravityNow(now),
    focusMode: Boolean(prefs.focusMode),
    sprintActive: isSprintFocusActive(now),
    awaitingApproval: false,
    isChild: false,
    streamSafe: Boolean(prefs.streamWindow),
    command,
    lastToastAt,
    now,
  });
  if (info) {
    lastToastAt = now;
    pulseDock('long-cmd');
    showDesktopNotification(info.title, info.body, ok ? 'done' : 'error');
  }
}

function maybeNotifyToast(ev, prebuiltSnap = null, isChild = false) {
  const snap = prebuiltSnap || buildLiveSnapshot();
  const now = Date.now();
  const info = toastFor(ev, snap, {
    agFocused: isAgFocusedNow(),
    focusMode: Boolean(prefs.focusMode),
    sprintActive: isSprintFocusActive(now),
    isChild,
    activeWorkers: countActiveWorkers(snap),
    lastToastAt,
    now,
  });
  if (!info || !Notification.isSupported()) return;

  lastToastAt = now;
  showDesktopNotification(info.title, info.body, info.kind === 'error' ? 'error' : 'done');
}

function consumeLocalCare(ev) {
  if (ev.kind !== 'care') return false;
  const now = Date.now();
  while (pendingLocalCare.length && now - pendingLocalCare[0].addedAt > 15_000) {
    pendingLocalCare.shift();
  }
  const action = ev.care?.action || '';
  const idx = pendingLocalCare.findIndex((c) => c.ts === ev.ts && c.action === action);
  if (idx === -1) return false;
  pendingLocalCare.splice(idx, 1);
  return true;
}

function handleEvent(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (consumeLocalCare(ev)) return;
  recordDiaryEvent(dataDir, ev);
  currentState = reduce(currentState, ev);
  scheduleSnapshotSync();
  pushState(false);

  const isChild = Boolean(ev.conv && currentState.children?.[ev.conv]);
  if (isChild) return;
  if (ev.conv && currentState.activeConv && ev.conv !== currentState.activeConv) return;

  if (ev.kind === 'invoke' || ev.kind === 'tool_pre') {
    pendingAllDoneAfterWorkers = false;
    pendingAllDoneRecap = null;
  }

  emitMomentum(momentum.onEvent(ev));
  syncGitWatcher(ev.ws || currentState.workspacePath);

  if (ev.kind === 'invoke' && Number(ev.inv || 0) === 0) {
    recapTracker.onPrompt();
    broadcast('muka:recap', null);
  }

  const convKey = ev.conv || '';
  if (ev.kind === 'tool_pre') {
    const toolName = String(ev.tool || '');
    const bareTool = toolName.includes(':') ? toolName.slice(toolName.lastIndexOf(':') + 1) : toolName;
    if (isSpawnToolEvent(toolName, ev.args)) {
      const transcriptPath = ev.transcript || currentState.transcriptPath || '';
      const fallbackRole =
        (typeof ev.args?.Role === 'string' && ev.args.Role) ||
        (typeof ev.args?.TypeName === 'string' && ev.args.TypeName) ||
        (typeof ev.args?.name === 'string' && ev.args.name) ||
        'agent';
      pollSpawnedChild({
        transcriptPath,
        sinceIso: new Date(Math.max(0, (ev.ts || Date.now()) - 1000)).toISOString(),
        parentConv: convKey,
        fallbackRole,
      });
    } else if (/^swarm$/i.test(bareTool) && String(ev.args?.action || '').toLowerCase() === 'kill') {
      const targetName = typeof ev.args?.name === 'string' ? ev.args.name.trim().toLowerCase() : '';
      if (targetName) {
        for (const [childId, b] of Object.entries(currentState.babies || {})) {
          if (!b || b.phase === 'returning' || b.phase === 'home') continue;
          const lbl = String(b.label || '').trim().toLowerCase();
          if (lbl === targetName || lbl.startsWith(`${targetName}-`)) {
            emitCareAndPush({ action: 'baby_returning', childId });
          }
        }
      }
    }
    const rawItem = toWorkItem(ev);
    const editLineHint =
      Number.isFinite(Number(ev.editLine)) && Number(ev.editLine) > 1 ? Math.floor(Number(ev.editLine)) : 0;
    const item =
      rawItem && rawItem.kind === 'edit' && editLineHint && rawItem.line <= 1
        ? { ...rawItem, line: editLineHint }
        : rawItem;
    if (item) {
      broadcast('muka:work', item);
      if (item.kind === 'command') {
        const startedAt = ev.ts || Date.now();
        const ws = ev.ws || currentState.workspacePath || '';
        if (isDiaryGitCommitCommand(item.command)) {
          lastAgentGitCommitAt = Date.now();
        }
        activeRootCmd = { startedAt, command: item.command || '', conv: convKey };
        const queue = pendingCommands.get(convKey) || [];
        queue.push({
          id: item.id,
          item,
          startedAt,
          ws,
          sinceIso: new Date(startedAt).toISOString(),
          transcriptPath: ev.transcript || currentState.transcriptPath || '',
        });
        pendingCommands.delete(convKey);
        pendingCommands.set(convKey, queue.slice(-4));
        prunePendingCommands(startedAt);
      }
    } else {
      const rawTarget = extractFileTarget(ev);
      const target =
        rawTarget && editLineHint && rawTarget.line <= 1
          ? { ...rawTarget, line: editLineHint }
          : rawTarget;
      if (target && target.fullPath && win && !win.isDestroyed()) {
        const readCard = {
          id: `${ev.ts}-read-${target.file}-${target.line || 1}`,
          ts: ev.ts || Date.now(),
          conv: convKey,
          kind: 'read',
          file: target.file,
          fullPath: target.fullPath,
          line: target.line || 1,
          ...(target.endLine ? { endLine: target.endLine } : {}),
        };
        win.webContents.send('muka:work', readCard);
      }
    }
  } else if (ev.kind === 'tool_post') {
    const tool = String(ev.tool || '').toLowerCase();
    if (
      tool.includes('edit_file') ||
      tool.includes('write_file') ||
      tool.includes('write_to_file') ||
      tool.includes('replace_file')
    ) {
      gitDirtyPoller?.check(false);
    }
    if (tool.includes('run_command')) {
      const queue = pendingCommands.get(convKey);
      const pending = queue?.shift();
      if (queue && queue.length === 0) pendingCommands.delete(convKey);
      const errText = typeof ev.error === 'string' ? ev.error.trim() : '';
      const startedAt = pending?.startedAt || activeRootCmd?.startedAt || 0;
      const cmdLabel = pending?.item?.command || activeRootCmd?.command || '';
      if (isDiaryGitCommitCommand(cmdLabel)) {
        lastAgentGitCommitAt = Date.now();
      }
      activeRootCmd = null;
      lastLongRunningMs = 0;
      if (startedAt > 0) {
        maybeNotifyLongCommand(startedAt, cmdLabel, !errText);
      }
      if (pending) {
        if (!pending.transcriptPath) {
          pending.transcriptPath = ev.transcript || currentState.transcriptPath || '';
        }
        pending.failed = Boolean(errText);
        pending.errorText = errText;
        pollCommandOutput(pending);
      }
    }
  } else if (ev.kind === 'stop') {
    pendingCommands.delete(convKey);
    const prevCmd = activeRootCmd;
    activeRootCmd = null;
    lastLongRunningMs = 0;
    gitDirtyPoller?.check(false);
    const reason = String(ev.reason || '');
    if (reason !== 'USER_CANCELED') {
      const agFocusedNow = isAgFocusedNow();
      const isError = Boolean(
        (typeof ev.error === 'string' ? ev.error.trim() : ev.error) || reason === 'ERROR'
      );
      if (prevCmd?.startedAt) {
        maybeNotifyLongCommand(prevCmd.startedAt, prevCmd.command, !isError);
      }
      const snap = buildLiveSnapshot();
      const activeWorkers = countActiveWorkers(snap);
      const waitingOnTeam =
        !isError &&
        (ev.fullyIdle === false ||
          (reason === 'TERMINAL_CUSTOM_HOOK' && ev.fullyIdle !== true) ||
          activeWorkers > 0 ||
          snap.turnCompletion === 'waiting_for_team');

      const recap = buildRecap(
        momentum.turnSummary(),
        { error: isError },
        { streamSafe: false, now: Date.now() }
      );

      if (waitingOnTeam) {
        pendingAllDoneAfterWorkers = true;
        pendingAllDoneRecap = recap;
      } else {
        pendingAllDoneAfterWorkers = false;
        pendingAllDoneRecap = null;
        maybeNotifyToast(ev, snap, false);
        recapTracker.onStop(recap, agFocusedNow);
      }
    }
  }
}

function positionDockForCursor(animate = false) {
  if (!dockWin || dockWin.isDestroyed()) return;
  if (dockMoveTimer) {
    clearInterval(dockMoveTimer);
    dockMoveTimer = null;
  }
  const pt = screen.getCursorScreenPoint();
  const display = pickDisplay(screen.getAllDisplays(), pt);
  if (!display) return;
  if (animate && display.id === lastDockDisplayId) return;
  lastDockDisplayId = display.id;

  const target = dockBounds(display.workArea);
  if (!animate || !dockWin.isVisible()) {
    dockWin.setBounds(target, false);
    return;
  }

  const start = dockWin.getBounds();
  const steps = 6;
  let step = 0;
  dockMoveTimer = setInterval(() => {
    step++;
    if (!dockWin || dockWin.isDestroyed()) {
      clearInterval(dockMoveTimer);
      dockMoveTimer = null;
      return;
    }
    const t = step / steps;
    const ease = 1 - Math.pow(1 - t, 3);
    dockWin.setBounds(
      {
        x: Math.round(start.x + (target.x - start.x) * ease),
        y: Math.round(start.y + (target.y - start.y) * ease),
        width: target.width,
        height: target.height,
      },
      false
    );
    if (step >= steps) {
      clearInterval(dockMoveTimer);
      dockMoveTimer = null;
    }
  }, 30);
  dockMoveTimer.unref();
}

function clearPendingTransfer(notifyCancel = false) {
  const hadTransfer = Boolean(pendingTransfer);
  if (transferTimer) {
    clearTimeout(transferTimer);
    transferTimer = null;
  }
  pendingTransfer = null;
  if (notifyCancel && hadTransfer && win && !win.isDestroyed()) {
    win.webContents.send('muka:window-transfer', { phase: 'cancel' });
  }
}

function finishWindowTransfer(overrideInfo = null) {
  if (!pendingTransfer && !overrideInfo) return;
  const tr = pendingTransfer;
  clearPendingTransfer();
  const target = overrideInfo || tr?.targetInfo;
  if (!win || win.isDestroyed() || !target || !target.found || target.minimized) return;

  const toRect = trackToDipRect(target, screen, process.platform) || tr?.toRect;
  if (!toRect) return;

  // Reset cross-window UIA memory so stale IDE tabs/panels never leak onto Antigravity App.
  layoutMemory = createLayoutMemory();
  latestLayout = null;
  if (uiaApproval || uiaRunning) {
    uiaApproval = false;
    uiaRunning = false;
    pushState(false);
  }

  const fromRect = tr?.fromRect || activeStageRect || cachedStageBounds || toRect;
  const fromKind = tr?.fromKind || activeStageKind || 'ide';
  const toKind = target.kind === 'app' ? 'app' : 'ide';
  const direction = tr?.direction || computeTransferDirection(fromRect, toRect, fromKind, toKind);
  const entryEdge = tr?.entryEdge || oppositeEdge(direction);

  activeStageHwnd = target.hwnd || 0;
  activeStageKind = toKind;
  activeStageRect = toRect;
  cachedStageBounds = toRect;

  win.setBounds(toRect, false);
  raiseOverlayAboveStage(win);
  win.webContents.send('muka:bounds', { width: toRect.width, height: toRect.height });
  win.webContents.send('muka:layout', { editorTabs: [], approval: false });
  uiaTracker?.requestScan?.();
  win.webContents.send('muka:window-transfer', {
    phase: 'arrive',
    direction,
    entryEdge,
    fromRect,
    toRect,
    fromKind,
    toKind,
    fromHwnd: tr?.fromHwnd || 0,
    toHwnd: target.hwnd || 0,
    durationMs: 380,
  });
  lastPolledCursor = null;
  if (currentPresence === 'stage') {
    scheduleStageCursor(16);
  }
}

function startWindowTransfer(info) {
  if (!win || win.isDestroyed() || !info || !info.found || info.minimized) return false;
  const toRect = trackToDipRect(info, screen, process.platform);
  if (!toRect) return false;

  if (pendingTransfer) {
    // Duplicate tracker packet for the same destination window during depart: refresh target without aborting depart.
    if (pendingTransfer.toHwnd && info.hwnd && pendingTransfer.toHwnd === info.hwnd) {
      pendingTransfer.targetInfo = info;
      pendingTransfer.toRect = toRect;
      return true;
    }
    // Rapid A -> B -> C switch while already departing: cancel departure timer and arrive directly at C.
    finishWindowTransfer(info);
    return true;
  }

  const fromRect = activeStageRect || cachedStageBounds || win.getBounds();
  const fromKind = activeStageKind || 'ide';
  const toKind = info.kind === 'app' ? 'app' : 'ide';
  const direction = computeTransferDirection(fromRect, toRect, fromKind, toKind);
  const entryEdge = oppositeEdge(direction);

  pendingTransfer = {
    fromHwnd: activeStageHwnd,
    toHwnd: info.hwnd || 0,
    fromKind,
    toKind,
    fromRect,
    toRect,
    direction,
    entryEdge,
    targetInfo: info,
  };

  win.webContents.send('muka:window-transfer', {
    phase: 'depart',
    direction,
    entryEdge,
    fromRect,
    toRect,
    fromKind,
    toKind,
    fromHwnd: activeStageHwnd,
    toHwnd: info.hwnd || 0,
    durationMs: 180,
  });

  transferTimer = setTimeout(() => {
    transferTimer = null;
    finishWindowTransfer();
  }, 220);
  transferTimer.unref();
  return true;
}

function syncStageBounds(info) {
  if (!win || win.isDestroyed() || !info || !info.found || info.minimized) return;
  const targetBounds =
    info.waylandFallback && (!info.width || !info.height)
      ? resolveWaylandFallbackBounds(info, screen)
      : trackToDipRect(info, screen, process.platform);
  if (!targetBounds) return;

  if (info.hwnd) activeStageHwnd = info.hwnd;
  if (info.kind === 'app' || info.kind === 'ide') activeStageKind = info.kind;
  activeStageRect = targetBounds;

  const cur = cachedStageBounds || win.getBounds();
  if (
    cur.x !== targetBounds.x ||
    cur.y !== targetBounds.y ||
    cur.width !== targetBounds.width ||
    cur.height !== targetBounds.height
  ) {
    cachedStageBounds = targetBounds;
    win.setBounds(targetBounds, false);
    if (win.isVisible()) {
      raiseOverlayAboveStage(win);
    }
    win.webContents.send('muka:bounds', {
      width: targetBounds.width,
      height: targetBounds.height,
    });
    uiaTracker?.requestScan?.();
  } else {
    cachedStageBounds = targetBounds;
  }
}

function stopDockCursorTimer() {
  if (dockCursorTimer) {
    clearInterval(dockCursorTimer);
    dockCursorTimer = null;
  }
}

function syncDockCursorTimer() {
  if (currentPresence === 'dock') {
    if (!dockCursorTimer) {
      dockCursorTimer = setInterval(() => {
        if (currentPresence === 'dock') {
          positionDockForCursor(true);
        } else {
          stopDockCursorTimer();
        }
      }, 450);
      dockCursorTimer.unref();
    }
  } else {
    stopDockCursorTimer();
  }
}

function stopStageCursorTimer() {
  if (stageCursorTimer) {
    clearTimeout(stageCursorTimer);
    stageCursorTimer = null;
  }
}

function scheduleStageCursor(delayMs = 50) {
  stopStageCursorTimer();
  if (currentPresence !== 'stage' || !win || win.isDestroyed() || !win.isVisible()) return;
  if (isCalibrating || menuOpen) return;
  stageCursorTimer = setTimeout(() => {
    stageCursorTimer = null;
    const nextDelay = sendStageCursor(false);
    if (nextDelay > 0) scheduleStageCursor(nextDelay);
  }, delayMs);
  stageCursorTimer.unref();
}

function clearPendingTransition() {
  if (transitionTimer) {
    clearTimeout(transitionTimer);
    transitionTimer = null;
  }
  pendingTransition = null;
}

function finishShowStage(recoveredFromExit = false) {
  if (dockWin && !dockWin.isDestroyed() && dockWin.isVisible()) {
    dockWin.hide();
  }
  if (win && !win.isDestroyed()) {
    if (lastTrack) syncStageBounds(lastTrack);
    const wasHidden = !win.isVisible();
    if (wasHidden) {
      win.showInactive();
      raiseOverlayAboveStage(win);
      setWinIgnoreMouse(winIgnoreMouse, true, 'show-stage', true);
      lastPolledCursor = null;
    } else {
      raiseOverlayAboveStage(win);
    }
    win.webContents.send('muka:visibility', true);
    if (wasHidden || recoveredFromExit) {
      // Always send muka:enter when cancelling an in-flight stage->dock fade so opacity never stays at 0.
      win.webContents.send('muka:enter');
    }
    pushState(true);
    const nextDelay = sendStageCursor(true);
    if (nextDelay > 0) scheduleStageCursor(nextDelay);
  }
  syncDockCursorTimer();
}

function finishShowDock() {
  stopStageCursorTimer();
  clearDragState();
  if (win && !win.isDestroyed()) {
    if (win.isVisible()) win.hide();
    win.webContents.send('muka:visibility', false);
  }
  if (dockWin && !dockWin.isDestroyed()) {
    positionDockForCursor(false);
    if (!dockWin.isVisible()) {
      dockWin.showInactive();
      applyAlwaysOnTop(dockWin);
    }
    dockWin.webContents.send('muka:dock-enter');
    pushState(true);
  }
  syncDockCursorTimer();
}

function finishHideAll() {
  stopStageCursorTimer();
  stopDockCursorTimer();
  clearDragState();
  if (win && !win.isDestroyed()) {
    if (win.isVisible()) win.hide();
    win.webContents.send('muka:visibility', false);
  }
  if (dockWin && !dockWin.isDestroyed() && dockWin.isVisible()) {
    dockWin.hide();
  }
}

function applyPresence(next) {
  if (next === currentPresence && !pendingTransition) return;
  const prev = currentPresence;
  const hadStageExit = pendingTransition?.kind === 'stage->dock';
  currentPresence = next;
  clearPendingTransition();

  if (next === 'hidden') {
    finishHideAll();
    return;
  }

  if (prev === 'stage' && next === 'dock' && win && !win.isDestroyed() && win.isVisible()) {
    stopStageCursorTimer();
    pendingTransition = { kind: 'stage->dock', finish: finishShowDock };
    win.webContents.send('muka:exit');
    transitionTimer = setTimeout(() => {
      if (pendingTransition?.kind === 'stage->dock') {
        const fn = pendingTransition.finish;
        clearPendingTransition();
        fn();
      }
    }, 900);
    return;
  }

  if (prev === 'dock' && next === 'stage' && dockWin && !dockWin.isDestroyed() && dockWin.isVisible()) {
    pendingTransition = { kind: 'dock->stage', finish: finishShowStage };
    dockWin.webContents.send('muka:dock-exit');
    transitionTimer = setTimeout(() => {
      if (pendingTransition?.kind === 'dock->stage') {
        const fn = pendingTransition.finish;
        clearPendingTransition();
        fn();
      }
    }, 900);
    return;
  }

  if (next === 'stage') finishShowStage(hadStageExit);
  else if (next === 'dock') finishShowDock();
}

function clearDebounceTimer() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

function evaluatePresence(immediate = false) {
  const now = Date.now();
  const agFound = Boolean(lastTrack?.found);
  const selfOnStage = Boolean(lastTrack?.selfFocused && currentPresence === 'stage');
  const inMenuGrace = now < menuGraceUntil;
  const inToastGrace = isToastGraceActive({
    now,
    toastShownAt,
    toastGraceUntil,
    presence: currentPresence,
    minimized: Boolean(lastTrack?.minimized),
    fgKind: lastTrack?.fgKind || 'other-app',
  });
  const isShellToast = lastTrack?.fgKind === 'shell-toast' && currentPresence === 'stage';
  const desired = !agFound
    ? 'hidden'
    : forceDock && prefs.dockEnabled
      ? userHidden
        ? 'hidden'
        : 'dock'
      : nextPresence({
          agFound,
          agMinimized: Boolean(lastTrack?.minimized),
          agFocused: Boolean(lastTrack?.focused),
          overlayFocused: isCalibrating || menuOpen || inMenuGrace || inToastGrace || isShellToast || selfOnStage,
          userHidden,
          dockEnabled: Boolean(prefs.dockEnabled),
          onlyInAntigravity: prefs.onlyInAntigravity !== false,
        });

  if (immediate) {
    clearDebounceTimer();
    debouncer.reset(desired);
    applyPresence(desired);
    return;
  }

  const stable = debouncer(desired, Date.now());
  if (stable) {
    clearDebounceTimer();
    applyPresence(stable);
  } else if (desired !== currentPresence && !debounceTimer) {
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      evaluatePresence(false);
    }, 255);
    debounceTimer.unref();
  }
}

function clearMissingQuitTimer() {
  if (missingQuitTimer) {
    clearTimeout(missingQuitTimer);
    missingQuitTimer = null;
  }
}

function relaunchOverlayForUpdate(status) {
  if (restartingForUpdate || quitting) return;
  restartingForUpdate = true;
  const verLabel = status?.currentShort || status?.currentVersion || 'latest';
  logOverlay(`restarting overlay for update (${verLabel})`);
  if (win && !win.isDestroyed()) {
    win.webContents.send('muka:update-status', { ...status, phase: 'restarting' });
  }
  const spawned = spawnRelaunchHelper({
    appRoot: root,
    dataDir,
    waitPid: process.pid,
  });
  if (!spawned) {
    restartingForUpdate = false;
    logOverlay('update applied, but relaunch helper could not be spawned');
    return;
  }
  try {
    app.releaseSingleInstanceLock();
  } catch {
    // ignore if unavailable
  }
  quitOverlay();
}

function quitOverlay() {
  if (quitting) return;
  quitting = true;
  finishHideAll();
  cleanup();
  app.quit();
  const forceExit = setTimeout(() => app.exit(0), 600);
  forceExit.unref();
}

function applyWindowTrack(info) {
  const prevHwnd = activeStageHwnd;
  lastTrack = info;
  if (info?.found) {
    agEverSeen = true;
    agMissingSince = null;
    clearMissingQuitTimer();
  } else {
    forceDock = false;
    clearPendingTransfer(true);
    if (agEverSeen && agMissingSince === null) {
      agMissingSince = Date.now();
      clearMissingQuitTimer();
      missingQuitTimer = setTimeout(() => {
        missingQuitTimer = null;
        if (
          shouldQuitForMissingAg({
            startedAt: overlayStartedAt,
            agFound: Boolean(lastTrack?.found),
            missingSince: agMissingSince,
            now: Date.now(),
          })
        ) {
          quitOverlay();
        }
      }, MISSING_AG_GRACE_MS + 100);
      missingQuitTimer.unref();
    }
  }
  const now = Date.now();
  const inToastGrace = isToastGraceActive({
    now,
    toastShownAt,
    toastGraceUntil,
    presence: currentPresence,
    minimized: Boolean(info?.minimized),
    fgKind: info?.fgKind || 'other-app',
  });
  const isShellToast = info?.fgKind === 'shell-toast' && currentPresence === 'stage';
  const inMenuHold =
    currentPresence === 'stage' &&
    (menuOpen || isCalibrating || now < menuGraceUntil || Boolean(info?.selfFocused));
  const agActive = Boolean(
    info?.found &&
      !info?.minimized &&
      (info?.focused || isShellToast || inToastGrace || inMenuHold)
  );
  if (lastAgFocused === null) {
    lastAgFocused = agActive;
    if (!agActive) recapTracker.onFocusChange(false, now);
  } else if (agActive !== lastAgFocused) {
    lastAgFocused = agActive;
    const recap = recapTracker.onFocusChange(agActive, now);
    if (recap) {
      broadcast('muka:recap', recap);
    }
  }
  if (agActive) {
    forceDock = false;
    uiaTracker?.resume();
    if (currentPresence === 'stage' && win && !win.isDestroyed() && win.isVisible()) {
      raiseOverlayAboveStage(win);
    }
  } else {
    if (pendingTransfer) clearPendingTransfer(true);
    uiaTracker?.pause();
    if (uiaApproval || uiaRunning) {
      uiaApproval = false;
      uiaRunning = false;
      pushState(false);
    }
  }

  // Seamless window-to-window transfer when switching between Antigravity App & IDE (or two IDE windows).
  if (
    agActive &&
    currentPresence === 'stage' &&
    win &&
    !win.isDestroyed() &&
    win.isVisible() &&
    prevHwnd &&
    info?.hwnd &&
    info.hwnd !== prevHwnd
  ) {
    if (startWindowTransfer(info)) {
      evaluatePresence(true);
      return;
    }
  }

  if (!pendingTransfer) {
    syncStageBounds(info);
  }
  evaluatePresence(!info?.found);
}

function handleUiaScan(scan) {
  if (!scan?.win) return;
  if (!lastTrack?.focused || lastTrack?.minimized) return;
  if (scan.hwnd && activeStageHwnd && scan.hwnd !== activeStageHwnd) return;
  if (!scan.hwnd && scan.kind && activeStageKind && scan.kind !== activeStageKind) return;
  const scale = uiaScaleForScan(scan, screen, process.platform);
  const targetKind = scan.kind === 'app' || activeStageKind === 'app' ? 'app' : 'ide';
  const raw = classifyUia(scan.els, scan.win, DEFAULT_UIA_RULES, scale, { targetKind });
  const named = layoutMemory(raw);
  latestLayout = named;
  const prevApproval = uiaApproval;
  const prevRunning = uiaRunning;
  uiaApproval = Boolean(named.approval);
  uiaRunning = Boolean(named.runningControl);
  if (win && !win.isDestroyed()) {
    win.webContents.send('muka:layout', named);
  }
  if (uiaApproval !== prevApproval || uiaRunning !== prevRunning) {
    pushState(true);
  }
}

function registerHotkeys() {
  const okHide = globalShortcut.register('CommandOrControl+Alt+N', () => {
    userHidden = !userHidden;
    evaluatePresence(true);
    rebuildTrayMenu();
  });
  if (!okHide) {
    logOverlay('failed to register global shortcut Ctrl+Alt+N');
  }

  const okFocus = globalShortcut.register('CommandOrControl+Alt+F', () => {
    void focusAntigravity();
  });
  if (!okFocus) {
    logOverlay('failed to register global shortcut Ctrl+Alt+F');
  }

  const okSummon = globalShortcut.register('CommandOrControl+Alt+M', () => {
    userHidden = false;
    const pt = screen.getCursorScreenPoint();
    if (win && !win.isDestroyed() && lastTrack?.found && !lastTrack.minimized) {
      syncStageBounds(lastTrack);
      const b = cachedStageBounds || win.getBounds();
      const inside =
        pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
      if (inside) {
        forceDock = false;
        debouncer.reset('stage');
        applyPresence('stage');
        win.webContents.send('muka:summon', { x: pt.x - b.x, y: pt.y - b.y });
        return;
      }
    }
    if (!prefs.dockEnabled) {
      forceDock = false;
      void focusAntigravity({ hwnd: activeStageHwnd }).then(() => {
        evaluatePresence(true);
      });
      rebuildTrayMenu();
      return;
    }
    forceDock = true;
    debouncer.reset('dock');
    applyPresence('dock');
    positionDockForCursor(false);
  });
  if (!okSummon) {
    logOverlay('failed to register global shortcut Ctrl+Alt+M');
  }

  if (process.env.MUKA_DEBUG === '1') {
    globalShortcut.register('F9', () => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('muka:debug-action', 'cycle-behavior');
      }
    });
    globalShortcut.register('F10', () => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('muka:debug-action', 'toggle-surfaces');
      }
    });
  }
}

function setWinIgnoreMouse(ignore, syncRenderer = false, reason = '', forceApply = false) {
  if (!win || win.isDestroyed()) return;
  if (ignore && reason !== 'renderer' && !reason.startsWith('zone')) {
    rendererWantsIgnore = true;
  }
  const want = isDraggingInMain ? false : Boolean(ignore) && !cursorInGrabZone;
  const changed = want !== winIgnoreMouse;
  winIgnoreMouse = want;
  if (changed || forceApply) {
    if (want) {
      if (supportsForwardClickThrough()) {
        win.setIgnoreMouseEvents(true, { forward: true });
      } else {
        win.setIgnoreMouseEvents(true);
      }
    } else {
      win.setIgnoreMouseEvents(false);
    }
  }
  if (syncRenderer || changed) {
    win.webContents.send('muka:ignore-mouse-sync', want);
  }
}

function clearDragState() {
  isDraggingInMain = false;
  cursorInGrabZone = false;
  rendererWantsIgnore = true;
  if (win && !win.isDestroyed()) {
    try {
      setWinIgnoreMouse(true, true, 'clear-drag', true);
    } catch {
      // ignore
    }
  }
}

function pointInBox(x, y, box, extra = 0) {
  if (!box) return false;
  const bw = box.width ?? box.w ?? 0;
  const bh = box.height ?? box.h ?? 0;
  return (
    x >= box.x - extra &&
    x <= box.x + bw + extra &&
    y >= box.y - extra &&
    y <= box.y + bh + extra
  );
}

function pointNearInteractive(x, y, extra = 0) {
  if (pointInBox(x, y, actorBox, extra)) return true;
  for (let i = 0; i < interactiveBoxes.length; i++) {
    if (pointInBox(x, y, interactiveBoxes[i], extra)) return true;
  }
  return false;
}

function setGrabZone(inZone) {
  if (inZone === cursorInGrabZone) return;
  cursorInGrabZone = inZone;
  setWinIgnoreMouse(rendererWantsIgnore, true, inZone ? 'zone-enter' : 'zone-exit');
}

function sendStageCursor(force = false) {
  if (currentPresence !== 'stage' || !win || win.isDestroyed() || !win.isVisible()) {
    cursorInGrabZone = false;
    return 0;
  }
  if (isCalibrating || menuOpen) return 0;
  try {
    const pt = screen.getCursorScreenPoint();
    const b = cachedStageBounds || win.getBounds();
    const rx = Math.round(pt.x - b.x);
    const ry = Math.round(pt.y - b.y);
    const inside = rx >= 0 && ry >= 0 && rx <= b.width && ry <= b.height;
    const inZone = isCursorInGrabZone({
      rx,
      ry,
      inside,
      cursorInGrabZone,
      actorBox,
      interactiveBoxes,
      exitExtra: GRAB_ZONE_EXIT_EXTRA,
    });
    setGrabZone(inZone);

    const nearHot = isDraggingInMain || (inside && pointNearInteractive(rx, ry, CURSOR_HALO_PAD));
    const nextDelay = nearHot ? 16 : 66;

    if (!inside && !isDraggingInMain) {
      if (force || lastPolledCursor !== null) {
        lastPolledCursor = null;
        win.webContents.send('muka:cursor', null);
      }
      return nextDelay;
    }

    const movedEnough =
      force ||
      !lastPolledCursor ||
      (nearHot
        ? rx !== lastPolledCursor.x || ry !== lastPolledCursor.y
        : Math.abs(rx - lastPolledCursor.x) >= FAR_FIELD_MOVE_PX ||
          Math.abs(ry - lastPolledCursor.y) >= FAR_FIELD_MOVE_PX);

    if (movedEnough) {
      lastPolledCursor = { x: rx, y: ry };
      win.webContents.send('muka:cursor', { x: rx, y: ry });
    }
    return nextDelay;
  } catch {
    return 66;
  }
}

function resetCalibrationState() {
  isCalibrating = false;
  menuOpen = false;
  if (win && !win.isDestroyed()) {
    try {
      win.setFocusable(false);
    } catch {
      // ignore
    }
  }
  clearDragState();
}

function writePidFile() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'overlay.pid'), String(process.pid), 'utf8');
  } catch {
    // ignore pid write failure
  }
}

function removeOwnPidFile() {
  const pidPath = path.join(dataDir, 'overlay.pid');
  try {
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (raw === String(process.pid)) {
      fs.unlinkSync(pidPath);
    }
  } catch {
    // ignore missing pid file
  }
}

function handleDisplayChange() {
  lastDockDisplayId = null;
  if (lastTrack?.found && !lastTrack.minimized) {
    syncStageBounds(lastTrack);
  }
  if (currentPresence === 'dock') {
    positionDockForCursor(false);
  }
}

function cleanup() {
  removeOwnPidFile();
  resetCalibrationState();
  clearPendingTransition();
  clearPendingTransfer();
  clearDebounceTimer();
  clearMissingQuitTimer();
  stopStageCursorTimer();
  stopDockCursorTimer();
  clearAllPendingAvatarKeys();
  pendingCommands.clear();
  sprintController.stop();
  setFocusTracker(null);
  try {
    screen.removeListener('display-metrics-changed', handleDisplayChange);
    screen.removeListener('display-added', handleDisplayChange);
    screen.removeListener('display-removed', handleDisplayChange);
  } catch {
    // ignore if screen is already torn down
  }
  if (avatarRefreshTimer) {
    clearTimeout(avatarRefreshTimer);
    avatarRefreshTimer = null;
  }
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
  lastTrayMenuSig = '';
  if (tracker) tracker.stop();
  if (uiaTracker) uiaTracker.stop();
  if (stopWatcher) {
    stopWatcher();
    stopWatcher = null;
  }
  if (stopPrefsWatcher) {
    stopPrefsWatcher();
    stopPrefsWatcher = null;
  }
  if (stopUpdateWatcher) {
    stopUpdateWatcher();
    stopUpdateWatcher = null;
  }
  if (updateController) {
    updateController.stop();
    updateController = null;
  }
  if (remoteRelay) {
    void remoteRelay.stop();
    remoteRelay = null;
    remoteRelayKey = '';
  }
  if (stopGitWatch) {
    stopGitWatch();
    stopGitWatch = null;
  }
  if (gitDirtyPoller) {
    gitDirtyPoller.stop();
    gitDirtyPoller = null;
  }
  agentController.close();
  if (dockWin && !dockWin.isDestroyed()) {
    dockWin.close();
    dockWin = null;
  }
  if (streamWin && !streamWin.isDestroyed()) {
    streamWin.close();
    streamWin = null;
  }
  if (slowTimer) {
    clearInterval(slowTimer);
    slowTimer = null;
  }
  if (snapshotSyncTimer) {
    clearTimeout(snapshotSyncTimer);
    snapshotSyncTimer = null;
  }
  if (dockMoveTimer) {
    clearInterval(dockMoveTimer);
    dockMoveTimer = null;
  }
  for (const t of commandPollers) clearInterval(t);
  commandPollers.clear();
  for (const t of spawnPollers) clearInterval(t);
  spawnPollers.clear();
}

function createWindow() {
  applyAppReadyPlatform(app);
  writePidFile();
  const primary = screen.getPrimaryDisplay();
  const workArea = primary.workArea;
  const preloadPath = path.join(__dirname, 'preload.cjs');

  win = new BrowserWindow({
    title: 'Nene & Muka Overlay',
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    ...platformOverlayWindowOpts(),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  cachedStageBounds = {
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
  };
  applyAlwaysOnTop(win);
  setWinIgnoreMouse(true, false, 'init', true);
  win.loadFile(path.join(root, 'dist', 'overlay.html'));

  dockWin = createDockWindow({
    root,
    preloadPath,
    initialBounds: dockBounds(workArea),
  });

  createTray();

  screen.on('display-metrics-changed', handleDisplayChange);
  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);

  win.webContents.on('did-finish-load', () => {
    resetCalibrationState();
    clearAllPendingAvatarKeys();
    const b = cachedStageBounds || win.getBounds();
    win.webContents.send('muka:bounds', { width: b.width, height: b.height });
    win.webContents.send('muka:prefs-changed', prefs);
    if (updateController) {
      win.webContents.send('muka:update-status', updateController.getStatus());
    }
    if (latestLayout) win.webContents.send('muka:layout', latestLayout);
    win.webContents.send('muka:visibility', win.isVisible());
    currentState = loadSnapshot(dataDir).state;
    pushState(true);
    if (lastStruggling) win.webContents.send('muka:struggle', true);
    sendMemoryLineIfReady();

    // Rasterize dynamic outfit-aware Nene & Muka avatar immediately for Windows toasts & Tray icon.
    lastAvatarHash = resolveEffectiveAppearance(prefs, currentState, Date.now()).outfitHash;
    requestAvatarRasterize('idle', true);
    // Keep legacy logo rasterizer as fallback in case renderer has not upgraded yet.
    try {
      const svgText = fs.readFileSync(path.join(root, 'assets', 'logo.svg'), 'utf8');
      win.webContents.send('muka:rasterize-logo', svgText);
    } catch {
      // optional fallback icon
    }
  });

  win.webContents.on('render-process-gone', (_e, details) => {
    logOverlay(`render-process-gone reason=${details?.reason || '?'} exit=${details?.exitCode ?? '?'}`);
    clearAllPendingAvatarKeys();
    resetCalibrationState();
  });
  win.webContents.on('console-message', (...args) => {
    const ev = args[0] || {};
    const level = typeof ev.level === 'string' ? ev.level : args[1];
    const isProblem = level === 'error' || level === 'warning' || (typeof level === 'number' && level >= 2);
    if (!isProblem) return;
    const message = ev.message ?? args[2];
    const line = ev.lineNumber ?? args[3] ?? '';
    logOverlay(`console ${level}: ${String(message).slice(0, 400)} (line ${line})`);
  });
  win.on('closed', () => {
    isCalibrating = false;
    menuOpen = false;
  });

  win.on('blur', () => {
    if (!menuOpen || !win || win.isDestroyed()) return;
    menuOpen = false;
    menuGraceUntil = 0;
    try {
      win.setFocusable(isCalibrating);
      applyAlwaysOnTop(win);
      if (!isCalibrating) {
        setWinIgnoreMouse(true, true, 'blur', true);
      }
    } catch {
      // ignore focus errors
    }
    evaluatePresence(false);
    if (currentPresence === 'stage') scheduleStageCursor(20);
  });

  dockWin.webContents.on('did-finish-load', () => {
    dockWin.webContents.send('muka:prefs-changed', prefs);
    if (gitDirtyCount > 0) {
      dockWin.webContents.send('muka:git-dirty', { count: gitDirtyCount });
    }
    pushState(true);
  });

  tracker = new AntigravityWindowTracker(process.pid);
  setFocusTracker(tracker);
  if (currentState.workspacePath) {
    tracker.setWorkspace(currentState.workspacePath);
  }
  tracker.on('update', applyWindowTrack);
  tracker.on('error', (err) => logOverlay(`window-tracker error: ${err?.message || err}`));
  tracker.start();

  uiaTracker = new UiaTracker({ dataDir });
  uiaTracker.on('scan', handleUiaScan);
  uiaTracker.start();

  stopWatcher = watchEvents(dataDir, handleEvent, { fromEnd: true });
  stopPrefsWatcher = watchPrefs(dataDir, (diskRaw) => {
    const merged = mergePrefs(DEFAULT_PREFS, diskRaw);
    if ((merged.rev || 0) > 0 && merged.rev <= lastLocalPrefsRev && merged.updatedBy === 'overlay') {
      return;
    }
    if (JSON.stringify(merged) === JSON.stringify(prefs)) return;
    applyPrefsUpdate(merged, { fromExternal: true });
  });

  syncGitWatcher(currentState.workspacePath);
  syncStreamWindow();
  syncRemoteRelay();
  sprintController.sync(prefs);

  updateController = createUpdateController({
    appRoot: root,
    dataDir,
    isAutoEnabled: () => Boolean(prefs.autoUpdate),
    isBusy: () => {
      const now = Date.now();
      const st = currentState.liveState || 'idle';
      const activeTask =
        st !== 'idle' && st !== 'sleeping' && st !== 'celebrating' && st !== 'error';
      return activeTask || isSprintFocusActive(now);
    },
    onStatus: (status) => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('muka:update-status', status);
      }
      rebuildTrayMenu();
    },
    onRestart: (status) => {
      relaunchOverlayForUpdate(status);
    },
  });
  updateController.start();
  stopUpdateWatcher = watchUpdateState(dataDir, (raw) => {
    updateController?.handleExternalState?.(raw);
  });
  rebuildTrayMenu(true);

  registerHotkeys();

  slowTimer = setInterval(() => {
    const now = Date.now();
    if (
      shouldQuitForMissingAg({
        startedAt: overlayStartedAt,
        agFound: Boolean(lastTrack?.found),
        missingSince: agMissingSince,
        now,
      })
    ) {
      quitOverlay();
      return;
    }
    const cmdStart = currentState.pendingRunCmdAt || activeRootCmd?.startedAt || 0;
    const lrMs = longRunningMs(cmdStart, now, { awaitingApproval: Boolean(uiaApproval) });
    if (lrMs > 0 && lastLongRunningMs === 0) {
      pulseDock('long-cmd');
    }
    lastLongRunningMs = lrMs;
    prunePendingCommands(now);
    pollAwayBabies();
    updateController?.onActivityIdle?.();
    evaluatePresence(false);
    pushState(false);
  }, 1800);
  slowTimer.unref();
}

ipcMain.on('muka:actor-box', (e, box) => {
  if (!win || win.isDestroyed()) return;
  if (e.sender !== win.webContents) return;
  if (
    box &&
    typeof box.x === 'number' &&
    typeof box.y === 'number' &&
    typeof box.width === 'number' &&
    typeof box.height === 'number'
  ) {
    actorBox = { x: box.x, y: box.y, width: box.width, height: box.height };
  } else {
    actorBox = null;
  }
});

ipcMain.on('muka:set-interactive-boxes', (e, boxes) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  if (!Array.isArray(boxes)) {
    interactiveBoxes = [];
    return;
  }
  const clean = [];
  for (let i = 0; i < Math.min(boxes.length, 16); i++) {
    const b = boxes[i];
    if (
      b &&
      typeof b.x === 'number' &&
      typeof b.y === 'number' &&
      typeof (b.w ?? b.width) === 'number' &&
      typeof (b.h ?? b.height) === 'number'
    ) {
      clean.push({
        id: typeof b.id === 'string' ? b.id : String(i),
        x: b.x,
        y: b.y,
        w: b.w ?? b.width,
        h: b.h ?? b.height,
      });
    }
  }
  interactiveBoxes = clean;
});

ipcMain.on('muka:set-dragging', (e, dragging) => {
  if (!win || win.isDestroyed()) return;
  if (e.sender !== win.webContents) return;
  const next = Boolean(dragging);
  if (next === isDraggingInMain) return;
  isDraggingInMain = next;
  if (next) {
    setWinIgnoreMouse(false, false, 'drag-start', true);
    scheduleStageCursor(16);
  } else {
    setWinIgnoreMouse(rendererWantsIgnore, true, 'drag-end', true);
    scheduleStageCursor(16);
  }
});

ipcMain.on('muka:ignore-mouse', (e, ignore) => {
  if (!win || win.isDestroyed()) return;
  if (e.sender !== win.webContents) return;
  rendererWantsIgnore = Boolean(ignore);
  setWinIgnoreMouse(rendererWantsIgnore, false, 'renderer');
});

ipcMain.on('muka:exit-done', () => {
  if (pendingTransition?.kind === 'stage->dock') {
    const fn = pendingTransition.finish;
    clearPendingTransition();
    fn();
  }
});

ipcMain.on('muka:dock-exit-done', () => {
  if (pendingTransition?.kind === 'dock->stage') {
    const fn = pendingTransition.finish;
    clearPendingTransition();
    fn();
  }
});

ipcMain.on('muka:transfer-depart-done', () => {
  if (pendingTransfer) {
    finishWindowTransfer();
  }
});

ipcMain.on('muka:icon-data-url', (_e, dataUrl) => {
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!toastIcon) {
        toastIcon = img;
        updateTrayIcon(img);
        registerToastIdentity({ dataDir, iconPng: img.toPNG() });
      }
    } catch {
      // ignore fallback icon errors
    }
  }
});

ipcMain.on('muka:avatar-icon-ready', (_e, payload) => {
  if (!payload || typeof payload !== 'object') return;
  const hash = typeof payload.hash === 'string' ? payload.hash.trim() : '';
  const mood = typeof payload.mood === 'string' && payload.mood.trim() ? payload.mood.trim() : 'idle';
  const dataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl : '';
  const key = `${hash}:${mood}`;
  clearPendingAvatarKey(key);
  if (!hash || !dataUrl.startsWith('data:image/png;base64,')) return;
  try {
    const img = nativeImage.createFromDataURL(dataUrl);
    const png = img.toPNG();
    if (!png || png.length === 0) return;

    let filePath = '';
    if (mood === 'idle') {
      const reg = registerToastIdentity({ dataDir, iconPng: png, iconHash: hash });
      filePath = reg.iconPath || '';
      toastIcon = img;
      updateTrayIcon(img);
    }

    toastIconCache.set(key, { img, filePath });
    if (toastIconCache.size > MAX_TOAST_ICON_CACHE) {
      const oldest = toastIconCache.keys().next().value;
      if (oldest !== undefined) toastIconCache.delete(oldest);
    }
  } catch (err) {
    logOverlay(`avatar icon error: ${err?.message || err}`);
  }
});

ipcMain.on('muka:follow-focus', (_e, flag) => {
  saveOverlayPrefs({ onlyInAntigravity: Boolean(flag) });
});

ipcMain.on('muka:set-calibrating', (_e, active) => {
  if (!win || win.isDestroyed()) return;
  const on = Boolean(active);
  if (on === isCalibrating) return;
  isCalibrating = on;
  try {
    if (on) {
      stopStageCursorTimer();
      win.setFocusable(true);
      setWinIgnoreMouse(false, true, 'calib-start', true);
      win.focus();
      evaluatePresence(true);
    } else if (!menuOpen) {
      menuGraceUntil = currentPresence === 'stage' ? Date.now() + 900 : 0;
      if (win.isFocused()) win.blur();
      win.setFocusable(false);
      applyAlwaysOnTop(win);
      setWinIgnoreMouse(true, true, 'calib-end', true);
      if (currentPresence === 'stage' && activeStageHwnd && lastTrack?.found && !lastTrack?.minimized) {
        void tracker?.focus?.(activeStageHwnd);
      }
      evaluatePresence(false);
      if (currentPresence === 'stage') scheduleStageCursor(20);
    }
  } catch {
    // ignore focus errors on platforms where setFocusable is restricted
  }
});

ipcMain.on('muka:set-menu-focus', (e, payload) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  const on = typeof payload === 'object' && payload !== null ? Boolean(payload.open) : Boolean(payload);
  const restoreFocus =
    typeof payload === 'object' && payload !== null && 'restoreFocus' in payload
      ? Boolean(payload.restoreFocus)
      : true;
  if (!on && !menuOpen) return;
  const wasOpen = menuOpen;
  menuOpen = on;
  try {
    if (on) {
      stopStageCursorTimer();
      menuGraceUntil = 0;
      win.setFocusable(true);
      setWinIgnoreMouse(false, true, 'menu-open', true);
      win.focus();
      evaluatePresence(true);
    } else if (!isCalibrating) {
      menuGraceUntil = wasOpen && restoreFocus && currentPresence === 'stage' ? Date.now() + 900 : 0;
      if (restoreFocus && win.isFocused()) {
        win.blur();
      }
      win.setFocusable(false);
      applyAlwaysOnTop(win);
      setWinIgnoreMouse(true, true, 'menu-close', true);
      if (
        wasOpen &&
        restoreFocus &&
        currentPresence === 'stage' &&
        activeStageHwnd &&
        lastTrack?.found &&
        !lastTrack?.minimized
      ) {
        void tracker?.focus?.(activeStageHwnd);
      }
      evaluatePresence(false);
      if (currentPresence === 'stage') scheduleStageCursor(20);
    }
  } catch {
    // ignore focus errors on platforms where setFocusable is restricted
  }
});

ipcMain.on('muka:baby-home', (e, childId) => {
  if (win && !win.isDestroyed() && e.sender !== win.webContents) return;
  if (typeof childId === 'string' && childId) {
    if (markBabyHomeOnce(childId)) {
      emitMomentum(momentum.onBabyHome());
    }
  }
});

ipcMain.on('muka:notify', (e, payload) => {
  if (win && !win.isDestroyed() && e.sender !== win.webContents) return;
  if (!payload || typeof payload !== 'object') return;
  if (prefs.focusMode) return;
  if (isUserViewingAntigravityNow()) return;
  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 80) : '';
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 160) : '';
  const mood = typeof payload.mood === 'string' ? payload.mood : 'idle';
  if (!title && !body) return;
  showDesktopNotification(title || 'Nene & Muka', body, mood);
});

ipcMain.on('muka:quit', (e) => {
  // Dismiss from stream or agent inspector window closes only that window instead of quitting the overlay.
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    saveOverlayPrefs({ streamWindow: false });
    return;
  }
  const agentWin = agentController.getWindow();
  if (agentWin && e.sender === agentWin.webContents) {
    agentController.close();
    return;
  }
  saveOverlayPrefs({ dismissedAt: Date.now() });
  quitOverlay();
});

ipcMain.handle('muka:open-agent-window', (e, id) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  return agentController.open(id);
});

ipcMain.handle('muka:dismiss-baby', (e, id) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  const ok = babyVisibility.dismiss(id);
  pushState(true);
  agentController.refresh(true);
  return { ok, dismissedBabies: [...babyVisibility.dismissed] };
});

ipcMain.handle('muka:dismiss-all-babies', (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  const snap = buildLiveSnapshot();
  const count = babyVisibility.dismissAll(snap.babies);
  pushState(true);
  agentController.refresh(true);
  return { ok: true, count, dismissedBabies: [...babyVisibility.dismissed] };
});

ipcMain.handle('muka:respawn-baby', (e, id = '') => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  const snap = buildLiveSnapshot();
  const restored = babyVisibility.respawn(id, snap.knownAgents);
  if (typeof id === 'string' && id.trim()) {
    handledBabyHomeIds.delete(id.trim());
  } else {
    handledBabyHomeIds.clear();
  }
  pushState(true);
  agentController.refresh(true);
  return {
    ok: true,
    restored,
    dismissedBabies: [...babyVisibility.dismissed],
    recalledBabies: [...babyVisibility.recalled],
  };
});

ipcMain.handle('muka:sprint-action', (_e, payload) => {
  try {
    return sprintController.handleAction(payload || {});
  } catch {
    return { ok: false, prefs };
  }
});

ipcMain.handle('muka:open-pane', async () => {
  const ok = await focusAntigravity();
  return { ok };
});

ipcMain.handle('muka:get-turn', (e) => {
  const steps = turnSteps(readRecentEvents(dataDir), currentState.activeConv);
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return sanitizeTurnStepsForStream(steps);
  }
  const ws = currentState.workspacePath || '';
  return steps.map((step) => {
    const isErr =
      Boolean(step.error) ||
      step.state === 'error' ||
      (step.work?.kind === 'command' && typeof step.work.exitCode === 'number' && step.work.exitCode !== 0);
    if (!isErr) return step;
    const rawText = [step.error || '', step.work?.output || ''].filter(Boolean).join('\n');
    const errorLocation = extractErrorLocation(rawText, ws);
    const errorDigest = digestError(rawText);
    if (!errorLocation && !errorDigest) return step;
    return {
      ...step,
      ...(errorLocation ? { errorLocation } : {}),
      ...(errorDigest ? { errorDigest } : {}),
    };
  });
});

ipcMain.handle('muka:open-file', (e, target) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  const req =
    target && typeof target === 'object'
      ? { ...target, targetKind: activeStageKind || 'ide' }
      : target;
  return openFileInEditorAsync(req, {
    onError: (err) => logOverlay(`open-file error: ${err?.message || err}`),
  });
});

ipcMain.handle('muka:prefs-get', (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return sanitizePrefsForStream(prefs);
  }
  return prefs;
});

ipcMain.handle('muka:prefs-set', (_e, patch) => {
  return saveOverlayPrefs(patch || {}, { validateUnlock: true });
});

ipcMain.handle('muka:update-status', (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return null;
  }
  return updateController?.getStatus?.() || null;
});

ipcMain.handle('muka:update-check', async (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return null;
  }
  return updateController ? await updateController.checkNow() : null;
});

ipcMain.handle('muka:update-load', async (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, updated: false, error: 'disabled in stream mode' };
  }
  return updateController
    ? await updateController.loadNow()
    : { ok: false, updated: false, error: 'updater unavailable' };
});

ipcMain.handle('muka:copy-remote-setup', (e) => {
  if (streamWin && !streamWin.isDestroyed() && e.sender === streamWin.webContents) {
    return { ok: false, error: 'disabled in stream mode' };
  }
  const token = prefs.remoteRelayToken || generateRemoteRelayToken();
  if (!prefs.remoteRelayToken) {
    saveOverlayPrefs({ remoteRelayToken: token });
  }
  const snippet = formatRemoteSetupSnippet({ port: prefs.remoteRelayPort || 18765, token });
  try {
    clipboard.writeText(snippet);
    return { ok: true, port: prefs.remoteRelayPort || 18765 };
  } catch (err) {
    return { ok: false, error: err?.message || 'clipboard unavailable' };
  }
});

ipcMain.handle('muka:focus-ag', () => focusAntigravity());

function emitCareAndPush(care) {
  const ts = Date.now();
  const ev = {
    v: 1,
    ts,
    kind: 'care',
    conv: '',
    care,
  };
  pendingLocalCare.push({ ts, action: care?.action || '', addedAt: ts });
  if (pendingLocalCare.length > 32) pendingLocalCare.shift();
  appendEvent(dataDir, ev);
  recordDiaryEvent(dataDir, ev);
  currentState = reduce(currentState, ev);
  scheduleSnapshotSync();
  const snap = buildLiveSnapshot();
  pushState(true, snap);
  return snap;
}

ipcMain.handle('muka:pet', (_e, target = 'nene') => {
  return emitCareAndPush({ action: target === 'muka' ? 'pet_muka' : 'pet_nene' });
});

ipcMain.handle('muka:feed', (_e, snackId = 'matcha') => {
  return emitCareAndPush({ action: 'feed', snack: snackId });
});

ipcMain.handle('muka:buy', (_e, itemId = '') => {
  return emitCareAndPush({ action: 'buy_item', itemId: typeof itemId === 'string' ? itemId : '' });
});

ipcMain.handle('muka:reward', (_e, kind = '') => {
  return emitCareAndPush({ action: 'reward', kind: typeof kind === 'string' ? kind : '' });
});

ipcMain.handle('muka:preview', (_e, requested = '') => {
  return emitCareAndPush({ action: 'preview', state: typeof requested === 'string' ? requested : '' });
});

app.whenReady().then(createWindow);

app.on('before-quit', cleanup);

app.on('window-all-closed', () => {
  cleanup();
  app.quit();
});

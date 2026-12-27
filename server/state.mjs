import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAutoExecutionMode, resolveAwaitingApproval } from './approval.mjs';
import { foldDiaryBatch, loadTodayDiary } from './diary.mjs';
import { digestError, extractErrorLocation } from './error-digest.mjs';
import { EVENTS_FILE, EVENTS_PREV_FILE } from './events.mjs';
import { normalizeNoteDailyStars, normalizeNotes } from './notes.mjs';
import { resolveProjectContext } from './project-context.mjs';
import { parseRemoteWorkspace } from './remote-context.mjs';
import {
  DEPART_GRACE_MS,
  WORKER_EVENT_HOLD_MS,
  countActiveWorkers,
  markBabyHome,
  readSwarmSnapshot,
} from './swarm-watcher.mjs';
import { updateUsageMetrics } from './usage-metrics.mjs';
import { extractFileTarget, toWorkItem } from './work-items.mjs';
import {
  getItem,
  isItemUnlocked,
  itemForPaperTheme,
  migrateOutfit,
  OUTFIT_SLOTS,
} from '../overlay/wardrobe.mjs';
import { resolveEffectiveAppearance } from '../ui-shared/appearance.mjs';
import {
  ACTIVE_TASK_STATES,
  MAX_COMMANDS_PER_CONV,
  MAX_LOG_ENTRIES,
  MAX_RECENT_FILES,
  PET_STATES,
  SNACKS,
  TOOL_DAILY_CAP,
  clamp,
  classifyTool,
  reduce,
  reduceBatch,
  xpForLevel,
} from './reducer.mjs';
import {
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findAllSpawnedConversations,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
  hydrateCommandsFromTranscript,
  hydrateSnapshot as hydrateTranscriptSnapshot,
} from './transcript.mjs';

const cmdErrorCache = new Map();
const MAX_CMD_ERROR_CACHE = 128;
const snapshotMemCache = new Map();
const waitingTeamSawWorkers = new Map();
let snapshotTmpSeq = 0;

export function clearStateCaches() {
  cmdErrorCache.clear();
  snapshotMemCache.clear();
  waitingTeamSawWorkers.clear();
}

export function enrichCommandErrors(commands, workspacePath = '') {
  if (!Array.isArray(commands) || commands.length === 0) return Array.isArray(commands) ? commands : [];
  return commands.map((cmd) => {
    if (!cmd || typeof cmd !== 'object') return cmd;
    const isErr =
      cmd.status === 'error' ||
      (typeof cmd.exitCode === 'number' && cmd.exitCode !== 0) ||
      Boolean(cmd.error);
    if (!isErr) return cmd;
    const text = [cmd.output, cmd.error].filter((s) => typeof s === 'string' && s.trim()).join('\n');
    if (!text) return cmd;

    const cacheKey = `${cmd.id || ''}|${cmd.output?.length || 0}|${cmd.error?.length || 0}|${workspacePath}`;
    let parsed = cmdErrorCache.get(cacheKey);
    if (!parsed) {
      parsed = {
        errorLoc: cmd.errorLoc || extractErrorLocation(text, workspacePath),
        errorDigest: cmd.errorDigest || digestError(text),
      };
      cmdErrorCache.set(cacheKey, parsed);
      if (cmdErrorCache.size > MAX_CMD_ERROR_CACHE) {
        const oldest = cmdErrorCache.keys().next().value;
        if (oldest !== undefined) cmdErrorCache.delete(oldest);
      }
    }
    if (!parsed.errorLoc && !parsed.errorDigest) return cmd;
    return {
      ...cmd,
      ...(parsed.errorLoc ? { errorLoc: parsed.errorLoc } : {}),
      ...(parsed.errorDigest ? { errorDigest: parsed.errorDigest } : {}),
    };
  });
}

export function enrichTurnSteps(steps, workspacePath = '') {
  if (!Array.isArray(steps) || steps.length === 0) return Array.isArray(steps) ? steps : [];
  return steps.map((step) => {
    if (!step || typeof step !== 'object' || !step.error) return step;
    const errorLoc = step.errorLoc || extractErrorLocation(step.error, workspacePath);
    const errorDigest = step.errorDigest || digestError(step.error);
    if (!errorLoc && !errorDigest) return step;
    return {
      ...step,
      ...(errorLoc ? { errorLoc } : {}),
      ...(errorDigest ? { errorDigest } : {}),
    };
  });
}

export function hydrateSnapshot(snap, opts = {}) {
  if (!snap || typeof snap !== 'object') return snap;
  const hydrated = hydrateTranscriptSnapshot(snap);
  if (Array.isArray(hydrated.commands) && hydrated.commands.length) {
    hydrated.commands = enrichCommandErrors(hydrated.commands, hydrated.workspacePath || '');
  }

  const now = typeof hydrated.now === 'number' ? hydrated.now : Date.now();
  const homedMap = opts.rawState?.homedBabies;
  const recentHomed = new Map();
  if (homedMap && typeof homedMap === 'object') {
    for (const [cid, hts] of Object.entries(homedMap)) {
      if (typeof hts === 'number' && now - hts <= 10 * 60 * 1000) {
        recentHomed.set(cid, hts);
        markBabyHome(hydrated.activeConv || '', cid, hts);
      }
    }
  }

  const swarmRes = readSwarmSnapshot({
    transcriptPath: hydrated.transcriptPath || '',
    activeConv: hydrated.activeConv || '',
    existingBabies: hydrated.babies,
    homedIds: recentHomed,
    now,
    brainRoots: opts.brainRoots,
  });

  const dismissedSet = new Set(opts.dismissedIds ? Array.from(opts.dismissedIds).filter(Boolean) : []);
  const recalledSet = new Set(opts.recalledIds ? Array.from(opts.recalledIds).filter(Boolean) : []);

  const mergedBabies = { ...swarmRes.babies };
  for (const id of dismissedSet) {
    delete mergedBabies[id];
  }

  const knownMap = new Map();
  for (const ka of swarmRes.knownAgents || []) {
    knownMap.set(ka.id, { ...ka, active: Boolean(mergedBabies[ka.id]) });
  }
  for (const [id, b] of Object.entries(mergedBabies)) {
    if (!knownMap.has(id)) {
      knownMap.set(id, {
        id,
        label: b.label || 'Helper',
        role: b.role || 'helper',
        kind: b.kind || 'subagent',
        model: b.model || '',
        workerStatus: b.workerStatus || 'working',
        state: b.state || 'thinking',
        detail: b.detail || '',
        ...(b.resultStatus ? { resultStatus: b.resultStatus } : {}),
        spawnedAt: b.spawnedAt || now,
        lastActiveAt: b.returningAt || b.spawnedAt || now,
        active: true,
      });
    }
  }

  // Re-inject recalled babies that have departed so users can pin copies back onto the desk.
  for (const id of recalledSet) {
    if (dismissedSet.has(id) || mergedBabies[id]) continue;
    const ka = knownMap.get(id);
    if (!ka) continue;
    mergedBabies[id] = {
      id: ka.id,
      label: ka.label,
      role: ka.role,
      kind: ka.kind,
      model: ka.model || '',
      phase: 'working',
      state: ka.state === 'error' ? 'error' : 'idle',
      workerStatus: ka.workerStatus || 'waiting',
      ...(ka.detail ? { detail: ka.detail } : {}),
      ...(ka.resultStatus ? { resultStatus: ka.resultStatus } : {}),
      parent: hydrated.activeConv || '',
      parentTranscript: hydrated.transcriptPath || '',
      spawnedAt: ka.spawnedAt || now,
      recalled: true,
    };
    ka.active = true;
  }

  hydrated.babies = mergedBabies;
  hydrated.swarm = swarmRes.swarm;
  hydrated.knownAgents = Array.from(knownMap.values()).slice(0, 16);
  hydrated.dismissedBabies = Array.from(dismissedSet);
  hydrated.recalledBabies = Array.from(recalledSet);

  const activeWorkersCount = countActiveWorkers(mergedBabies);
  const reducerWorkerEv =
    hydrated.lastWorkerEvent && now - (hydrated.lastWorkerEvent.ts || 0) <= WORKER_EVENT_HOLD_MS
      ? hydrated.lastWorkerEvent
      : null;
  const swarmWorkerEv =
    swarmRes.lastWorkerEvent && now - (swarmRes.lastWorkerEvent.ts || 0) <= WORKER_EVENT_HOLD_MS
      ? swarmRes.lastWorkerEvent
      : null;
  let lastWorkerEvent = null;
  if (swarmWorkerEv && reducerWorkerEv) {
    lastWorkerEvent =
      (swarmWorkerEv.ts || 0) >= (reducerWorkerEv.ts || 0)
        ? swarmWorkerEv
        : { ...reducerWorkerEv, remainingWorkers: activeWorkersCount };
  } else if (swarmWorkerEv) {
    lastWorkerEvent = swarmWorkerEv;
  } else if (reducerWorkerEv) {
    lastWorkerEvent = { ...reducerWorkerEv, remainingWorkers: activeWorkersCount };
  }

  const rawWaitingTeam = Boolean(opts.rawState?.parentTurnWaitingTeam || hydrated.parentTurnWaitingTeam);
  const rawStopReason = opts.rawState?.lastStopReason || hydrated.lastStopReason || '';
  const waitSinceTs = opts.rawState?.liveUpdatedAt || hydrated.liveUpdatedAt || 0;
  const waitingNoWorkersExpired = waitSinceTs > 0 && now - waitSinceTs > WAITING_TEAM_NO_WORKERS_MS;
  const convScope = hydrated.activeConv || '__default__';
  if (!rawWaitingTeam && rawStopReason !== 'done') {
    waitingTeamSawWorkers.delete(convScope);
  }
  if (activeWorkersCount > 0 && (rawWaitingTeam || hydrated.state === 'celebrating' || rawStopReason === 'done')) {
    waitingTeamSawWorkers.set(convScope, { sawAt: now, completedAt: 0 });
    if (waitingTeamSawWorkers.size > 32) {
      const oldest = waitingTeamSawWorkers.keys().next().value;
      if (oldest !== undefined) waitingTeamSawWorkers.delete(oldest);
    }
  }

  let turnCompletion = 'idle';
  if (hydrated.isPreview) {
    turnCompletion = 'idle';
  } else if (hydrated.state === 'error') {
    turnCompletion = 'error';
  } else if (rawStopReason === 'canceled' && hydrated.state === 'idle') {
    turnCompletion = 'canceled';
  } else if (
    activeWorkersCount > 0 &&
    (hydrated.state === 'celebrating' || rawWaitingTeam || rawStopReason === 'done')
  ) {
    hydrated.state = 'delegating';
    hydrated.lockedIn = true;
    hydrated.detail = `waiting on ${activeWorkersCount} ${activeWorkersCount === 1 ? 'copy' : 'copies'}`;
    hydrated.reasoning = 'parent turn paused while copies keep working.';
    turnCompletion = 'waiting_for_team';
  } else if (
    (rawWaitingTeam || (rawStopReason === 'done' && waitingTeamSawWorkers.has(convScope))) &&
    activeWorkersCount === 0
  ) {
    const tracker = waitingTeamSawWorkers.get(convScope);
    if (tracker) {
      if (!tracker.completedAt) tracker.completedAt = now;
      if (now - tracker.completedAt <= CELEBRATE_HOLD_MS) {
        turnCompletion = 'all_done';
        hydrated.state = 'celebrating';
        hydrated.lockedIn = false;
        hydrated.detail = 'all copies wrapped up!';
        hydrated.reasoning = 'all active copies finished cleanly.';
      } else {
        turnCompletion = 'idle';
        hydrated.state = 'idle';
        hydrated.lockedIn = false;
        hydrated.detail = 'resting after all copies finished';
        hydrated.reasoning = '';
      }
    } else if (waitingNoWorkersExpired) {
      turnCompletion = 'idle';
      hydrated.lockedIn = false;
      if (hydrated.state !== 'sleeping') {
        hydrated.state = 'idle';
        hydrated.detail = 'standing by at the desk';
        hydrated.reasoning = '';
      }
    } else {
      turnCompletion = 'waiting_for_team';
      if (hydrated.state === 'celebrating' || hydrated.state === 'idle') {
        hydrated.state = 'delegating';
        hydrated.lockedIn = true;
        hydrated.detail = 'waiting on copies...';
      }
    }
  } else if (hydrated.state === 'celebrating') {
    turnCompletion = 'all_done';
  } else if (ACTIVE_TASK_STATES.has(hydrated.state)) {
    turnCompletion = 'active';
  } else {
    turnCompletion = 'idle';
  }

  hydrated.turnCompletion = turnCompletion;
  hydrated.activeWorkersCount = activeWorkersCount;
  hydrated.lastWorkerEvent = lastWorkerEvent;

  if (opts.stateRef && hydrated.activeConv && swarmRes.childIds.length) {
    opts.stateRef.children = opts.stateRef.children || {};
    for (const cid of swarmRes.childIds) {
      if (!opts.stateRef.children[cid]) {
        opts.stateRef.children[cid] = hydrated.activeConv;
      }
    }
  }

  const rawState = opts.rawState || {
    workspacePath: hydrated.workspacePath,
    activeConv: hydrated.activeConv,
    liveFile: hydrated.activeFile,
    liveState: hydrated.state,
    liveDetail: hydrated.detail,
    liveReasoning: hydrated.reasoning,
    lastUserInput: hydrated.lastUserInput || '',
    work: hydrated.activeConv ? { [hydrated.activeConv]: hydrated.work || [] } : {},
    commands: hydrated.activeConv ? { [hydrated.activeConv]: hydrated.commands || [] } : {},
  };
  const diaryToday = opts.diaryToday || (opts.dataDir ? loadTodayDiary(opts.dataDir, undefined, now) : null);
  hydrated.context = resolveProjectContext(hydrated.workspacePath || '', rawState, { now, diaryToday });

  hydrated.usage = updateUsageMetrics({
    dataDir: opts.dataDir || '',
    transcriptPath: hydrated.transcriptPath || '',
    activeConv: hydrated.activeConv || '',
    workerTranscripts: swarmRes.workerTranscripts,
    eventModel: hydrated.activeModel || opts.rawState?.activeModel || '',
    projectName: hydrated.context?.project?.name || '',
    readOnly: Boolean(opts.usageReadOnly),
    now,
  });

  if (opts.prefs || hydrated.prefs) {
    hydrated.appearance = resolveEffectiveAppearance(opts.prefs || hydrated.prefs, hydrated, now);
  }
  return hydrated;
}

function sanitizeSafePreset(raw, level, owned, enforceUnlock) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 24) : 'look';
  const migrated = migrateOutfit(raw.outfit);
  const outfit = {};
  for (const slot of OUTFIT_SLOTS) {
    const id = migrated[slot];
    if (!id) {
      outfit[slot] = null;
      continue;
    }
    if (!enforceUnlock) {
      outfit[slot] = id;
    } else {
      const item = getItem(id);
      outfit[slot] = item && item.slot === slot && isItemUnlocked(item, level, owned) ? item.id : null;
    }
  }
  const out = { name, outfit };
  if (typeof raw.paperTheme === 'string' && raw.paperTheme.trim()) {
    const theme = raw.paperTheme.trim();
    if (theme === 'default' || !enforceUnlock) {
      out.paperTheme = theme;
    } else {
      const themeItem = itemForPaperTheme(theme);
      if (themeItem && isItemUnlocked(themeItem, level, owned)) {
        out.paperTheme = theme;
      }
    }
  }
  return out;
}

export function pickSafePrefs(prefs) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  const outfit = migrateOutfit(p.outfit);
  const rawPresets = Array.isArray(p.outfitPresets) ? p.outfitPresets : [];
  const outfitPresets = [0, 1, 2].map((i) => sanitizeSafePreset(rawPresets[i], 999, [], false));
  return {
    rev: typeof p.rev === 'number' && Number.isFinite(p.rev) && p.rev >= 0 ? Math.floor(p.rev) : 0,
    updatedAt:
      typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) && p.updatedAt >= 0
        ? Math.floor(p.updatedAt)
        : 0,
    updatedBy:
      p.updatedBy === 'overlay' || p.updatedBy === 'pane' || p.updatedBy === 'float' || p.updatedBy === 'system'
        ? p.updatedBy
        : 'system',
    focusMode: Boolean(p.focusMode),
    dockEnabled: p.dockEnabled !== undefined ? Boolean(p.dockEnabled) : true,
    autoUpdate: p.autoUpdate !== undefined ? Boolean(p.autoUpdate) : true,
    avatarScale: p.avatarScale === 0.75 || p.avatarScale === 1.25 ? p.avatarScale : 1,
    sprintEndsAt:
      typeof p.sprintEndsAt === 'number' && Number.isFinite(p.sprintEndsAt) && p.sprintEndsAt >= 0
        ? p.sprintEndsAt
        : 0,
    sprintPausedRemainingMs:
      typeof p.sprintPausedRemainingMs === 'number' &&
      Number.isFinite(p.sprintPausedRemainingMs) &&
      p.sprintPausedRemainingMs >= 0
        ? Math.floor(p.sprintPausedRemainingMs)
        : 0,
    sprintPreset: p.sprintPreset === 15 || p.sprintPreset === 25 || p.sprintPreset === 50 ? p.sprintPreset : 25,
    sprintPhase: p.sprintPhase === 'break' ? 'break' : 'focus',
    sprintAutoBreak: p.sprintAutoBreak !== undefined ? Boolean(p.sprintAutoBreak) : true,
    sprintAutoFocus: Boolean(p.sprintAutoFocus),
    sprintsCompletedToday:
      typeof p.sprintsCompletedToday === 'number' &&
      Number.isFinite(p.sprintsCompletedToday) &&
      p.sprintsCompletedToday >= 0
        ? Math.floor(p.sprintsCompletedToday)
        : 0,
    sprintsDate: typeof p.sprintsDate === 'string' ? p.sprintsDate : '',
    pinnedNoteId: typeof p.pinnedNoteId === 'string' && p.pinnedNoteId.trim() ? p.pinnedNoteId.trim() : null,
    paperTheme: typeof p.paperTheme === 'string' && p.paperTheme.trim() ? p.paperTheme.trim() : 'default',
    narration: p.narration === 'cozy' ? 'cozy' : 'dev',
    outfit,
    outfitPresets,
  };
}

export function sanitizePrefsPatch(patch, state) {
  if (!patch || typeof patch !== 'object') return {};
  const level = Number(state?.stats?.level || 1);
  const owned = Array.isArray(state?.stats?.ownedItems) ? state.stats.ownedItems : [];
  const clean = {};

  if (typeof patch.focusMode === 'boolean') clean.focusMode = patch.focusMode;
  if (typeof patch.dockEnabled === 'boolean') clean.dockEnabled = patch.dockEnabled;
  if (typeof patch.autoUpdate === 'boolean') clean.autoUpdate = patch.autoUpdate;
  if (patch.avatarScale === 0.75 || patch.avatarScale === 1 || patch.avatarScale === 1.25) {
    clean.avatarScale = patch.avatarScale;
  }
  if (typeof patch.sprintEndsAt === 'number' && Number.isFinite(patch.sprintEndsAt) && patch.sprintEndsAt >= 0) {
    clean.sprintEndsAt = Math.floor(patch.sprintEndsAt);
  }
  if (
    typeof patch.sprintPausedRemainingMs === 'number' &&
    Number.isFinite(patch.sprintPausedRemainingMs) &&
    patch.sprintPausedRemainingMs >= 0
  ) {
    clean.sprintPausedRemainingMs = Math.floor(patch.sprintPausedRemainingMs);
  }
  if (patch.sprintPreset === 15 || patch.sprintPreset === 25 || patch.sprintPreset === 50) {
    clean.sprintPreset = patch.sprintPreset;
  }
  if (patch.sprintPhase === 'focus' || patch.sprintPhase === 'break') {
    clean.sprintPhase = patch.sprintPhase;
  }
  if (typeof patch.sprintAutoBreak === 'boolean') clean.sprintAutoBreak = patch.sprintAutoBreak;
  if (typeof patch.sprintAutoFocus === 'boolean') clean.sprintAutoFocus = patch.sprintAutoFocus;
  if (
    typeof patch.sprintsCompletedToday === 'number' &&
    Number.isFinite(patch.sprintsCompletedToday) &&
    patch.sprintsCompletedToday >= 0
  ) {
    clean.sprintsCompletedToday = Math.floor(patch.sprintsCompletedToday);
  }
  if (typeof patch.sprintsDate === 'string' && (/^\d{4}-\d{2}-\d{2}$/.test(patch.sprintsDate) || patch.sprintsDate === '')) {
    clean.sprintsDate = patch.sprintsDate;
  }
  if (patch.pinnedNoteId === null || patch.pinnedNoteId === '') {
    clean.pinnedNoteId = null;
  } else if (typeof patch.pinnedNoteId === 'string' && patch.pinnedNoteId.trim()) {
    clean.pinnedNoteId = patch.pinnedNoteId.trim().slice(0, 64);
  }
  if (patch.narration === 'dev' || patch.narration === 'cozy') {
    clean.narration = patch.narration;
  }
  if (typeof patch.paperTheme === 'string') {
    const theme = patch.paperTheme.trim();
    if (theme === 'default') {
      clean.paperTheme = 'default';
    } else {
      const themeItem = itemForPaperTheme(theme);
      if (themeItem && isItemUnlocked(themeItem, level, owned)) {
        clean.paperTheme = theme;
      }
    }
  }
  if (patch.outfit && typeof patch.outfit === 'object') {
    // Handle legacy slot migrations in incoming patches too.
    const incoming = { ...patch.outfit };
    if (incoming.neck === 'winter-coat') {
      if (!('outerwear' in incoming)) incoming.outerwear = 'winter-coat';
      incoming.neck = null;
    }
    if (incoming.head === 'glasses-round' && getItem('glasses-round')?.slot === 'face') {
      if (!('face' in incoming)) incoming.face = 'glasses-round';
      incoming.head = null;
    }
    const cleanOutfit = {};
    for (const slot of OUTFIT_SLOTS) {
      if (!(slot in incoming)) continue;
      const val = incoming[slot];
      if (val === null || val === '') {
        cleanOutfit[slot] = null;
      } else if (typeof val === 'string') {
        const item = getItem(val.trim());
        if (item && item.slot === slot && isItemUnlocked(item, level, owned)) {
          cleanOutfit[slot] = item.id;
        }
      }
    }
    if (Object.keys(cleanOutfit).length > 0) {
      clean.outfit = cleanOutfit;
    }
  }
  if (Array.isArray(patch.outfitPresets)) {
    clean.outfitPresets = [0, 1, 2].map((i) => sanitizeSafePreset(patch.outfitPresets[i], level, owned, true));
  }

  return clean;
}

export {
  ACTIVE_TASK_STATES,
  MAX_COMMANDS_PER_CONV,
  MAX_LOG_ENTRIES,
  PET_STATES,
  SNACKS,
  TOOL_DAILY_CAP,
  clamp,
  classifyTool,
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findAllSpawnedConversations,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
  hydrateCommandsFromTranscript,
  reduce,
  reduceBatch,
  xpForLevel,
};

export const BABY_TIMEOUT_MS = 20 * 60 * 1000;

export const SLEEP_IDLE_MS = 3 * 60 * 1000;
export const CELEBRATE_HOLD_MS = 14 * 1000;
export const ERROR_HOLD_MS = 22 * 1000;
export const REACTION_HOLD_MS = 4500;
export const WAITING_TEAM_NO_WORKERS_MS = 45 * 1000;

function dirActivityMtime(dir) {
  let latest = 0;
  for (const name of [EVENTS_FILE, 'overlay-prefs.json', 'pet-state.json']) {
    try {
      const mt = fs.statSync(path.join(dir, name)).mtimeMs;
      if (mt > latest) latest = mt;
    } catch {
      // ignore missing file
    }
  }
  return latest;
}

export function resolveDataDir(explicitDir) {
  if (explicitDir && explicitDir.trim() && !explicitDir.includes('${PLUGIN_DATA}')) {
    return explicitDir.trim();
  }
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  const home = os.homedir();
  const agyDir = path.join(home, '.gemini', 'antigravity', 'plugin_data', 'muka-pet');
  const ideDir = path.join(home, '.gemini', 'antigravity-ide', 'plugin_data', 'muka-pet');
  const agyExists = fs.existsSync(agyDir);
  const ideExists = fs.existsSync(ideDir);

  if (agyExists && ideExists) {
    return dirActivityMtime(ideDir) > dirActivityMtime(agyDir) ? ideDir : agyDir;
  }
  if (agyExists) return agyDir;
  if (ideExists) return ideDir;
  // Prefer the standard antigravity plugin_data path when ~/.gemini/antigravity exists so
  // manual launches and hooks share one directory even on fresh install.
  if (fs.existsSync(path.join(home, '.gemini', 'antigravity'))) {
    return agyDir;
  }
  return path.join(home, '.gemini', 'config', 'plugins', 'muka-pet', '.data');
}

export function getStateFilePath(dataDir) {
  return path.join(dataDir, 'pet-state.json');
}

export function createDefaultState(now = Date.now()) {
  return {
    version: 3,
    names: { girl: 'Nene', pet: 'Muka' },
    activeConv: '',
    activeConvUpdatedAt: 0,
    activeModel: '',
    remote: null,
    children: {},
    babies: {},
    lastSpawnAt: {},
    sessions: {},
    homedBabies: {},
    parentTurnWaitingTeam: false,
    lastStopFullyIdle: null,
    lastStopReason: '',
    lastWorkerEvent: null,
    work: {},
    commands: {},
    notes: [],
    noteDailyStars: { date: '', earned: 0 },
    recentFiles: [],
    recentFilesBackfilled: false,
    turnDots: [],
    turnStartedAt: 0,
    pendingRunCmdAt: 0,
    workspacePath: '',
    liveState: 'idle',
    liveDetail: 'settled in with warm tea, waiting for a task',
    liveReasoning: '',
    liveTool: '',
    liveFile: null,
    transcriptPath: '',
    lastUserInput: '',
    liveUpdatedAt: now,
    lastActivityAt: now,
    previewState: null,
    reaction: null,
    stats: {
      affection: 74,
      energy: 86,
      xp: 0,
      level: 1,
      stars: 50,
      ownedItems: [],
      badges: [],
      snacksTried: [],
      lastCheckinDate: '',
      checkinStreak: 0,
      toolStarsDay: '',
      toolStarsToday: 0,
      petStarsDay: '',
      petStarsToday: 0,
      playStarsDay: '',
      playStarsToday: 0,
      pats: 0,
      snacks: 0,
      reads: 0,
      subagentsSpawned: 0,
      sprintsCompleted: 0,
      comebacks: 0,
      notesCompleted: 0,
      tasksCompleted: 0,
      toolsObserved: 0,
      errorsSurvived: 0,
      errorsRecovered: 0,
      streak: 0,
      lastDecayAt: now,
    },
    log: [
      {
        id: `boot-${now}`,
        ts: now,
        state: 'idle',
        event: 'Boot',
        tool: '',
        detail: 'nene & muka logged on for the late-night session',
      },
    ],
  };
}

function hydrateState(parsed) {
  const base = createDefaultState();
  if (!parsed || typeof parsed !== 'object') return base;

  const work = {};
  const commands = {};

  if (parsed.commands && typeof parsed.commands === 'object') {
    for (const [conv, list] of Object.entries(parsed.commands)) {
      if (!Array.isArray(list)) continue;
      commands[conv] = list
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          ...c,
          kind: 'command',
          status:
            c.status === 'running' || c.status === 'ok' || c.status === 'error'
              ? c.status
              : typeof c.exitCode === 'number'
                ? c.exitCode === 0
                  ? 'ok'
                  : 'error'
                : 'ok',
        }))
        .slice(0, MAX_COMMANDS_PER_CONV);
    }
  }

  if (parsed.work && typeof parsed.work === 'object') {
    for (const [conv, list] of Object.entries(parsed.work)) {
      if (!Array.isArray(list)) continue;
      const filesOnly = [];
      const legacyCmds = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        if (item.kind === 'command') {
          legacyCmds.push({
            ...item,
            kind: 'command',
            status:
              item.status === 'running' || item.status === 'ok' || item.status === 'error'
                ? item.status
                : typeof item.exitCode === 'number'
                  ? item.exitCode === 0
                    ? 'ok'
                    : 'error'
                  : 'ok',
          });
        } else {
          filesOnly.push(item);
        }
      }
      if (filesOnly.length) work[conv] = filesOnly;
      if (legacyCmds.length) {
        const existing = Array.isArray(commands[conv]) ? commands[conv] : [];
        const seen = new Set(existing.map((c) => c.id));
        const merged = [...existing, ...legacyCmds.filter((c) => !seen.has(c.id))]
          .sort((a, b) => (b.ts || 0) - (a.ts || 0))
          .slice(0, MAX_COMMANDS_PER_CONV);
        commands[conv] = merged;
      }
    }
  }

  return {
    ...base,
    ...parsed,
    activeModel: typeof parsed.activeModel === 'string' ? parsed.activeModel : '',
    remote: parsed.remote && typeof parsed.remote === 'object' ? { ...parsed.remote } : null,
    names: { ...base.names, ...(parsed.names || {}) },
    children: { ...(parsed.children || {}) },
    babies: parsed.babies && typeof parsed.babies === 'object' ? structuredClone(parsed.babies) : {},
    lastSpawnAt: { ...(parsed.lastSpawnAt || {}) },
    sessions: parsed.sessions && typeof parsed.sessions === 'object' ? structuredClone(parsed.sessions) : {},
    homedBabies: parsed.homedBabies && typeof parsed.homedBabies === 'object' ? { ...parsed.homedBabies } : {},
    parentTurnWaitingTeam: Boolean(parsed.parentTurnWaitingTeam),
    lastStopFullyIdle: typeof parsed.lastStopFullyIdle === 'boolean' ? parsed.lastStopFullyIdle : null,
    lastStopReason: typeof parsed.lastStopReason === 'string' ? parsed.lastStopReason : '',
    lastWorkerEvent:
      parsed.lastWorkerEvent && typeof parsed.lastWorkerEvent === 'object' ? { ...parsed.lastWorkerEvent } : null,
    work,
    commands,
    notes: normalizeNotes(parsed.notes),
    noteDailyStars: normalizeNoteDailyStars(parsed.noteDailyStars),
    recentFiles: Array.isArray(parsed.recentFiles)
      ? parsed.recentFiles.filter((f) => f && typeof f === 'object' && f.fullPath).slice(0, MAX_RECENT_FILES)
      : [],
    recentFilesBackfilled: Boolean(parsed.recentFilesBackfilled),
    turnDots: Array.isArray(parsed.turnDots)
      ? parsed.turnDots
          .filter((d) => d && typeof d === 'object')
          .map((d) => ({ error: Boolean(d.error) }))
          .slice(-48)
      : [],
    turnStartedAt:
      typeof parsed.turnStartedAt === 'number' && Number.isFinite(parsed.turnStartedAt)
        ? parsed.turnStartedAt
        : 0,
    pendingRunCmdAt:
      typeof parsed.pendingRunCmdAt === 'number' && Number.isFinite(parsed.pendingRunCmdAt)
        ? parsed.pendingRunCmdAt
        : 0,
    stats: (() => {
      const merged = { ...base.stats, ...(parsed.stats || {}) };
      if (typeof parsed.stats?.stars !== 'number' || !Number.isFinite(parsed.stats.stars)) {
        const tasks = Number(merged.tasksCompleted) || 0;
        const lv = Math.max(1, Number(merged.level) || 1);
        merged.stars = 50 + Math.min(200, tasks * 8 + (lv - 1) * 15);
      } else {
        merged.stars = Math.max(0, Math.floor(merged.stars));
      }
      merged.ownedItems = Array.isArray(parsed.stats?.ownedItems)
        ? Array.from(new Set(parsed.stats.ownedItems.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.badges = Array.isArray(parsed.stats?.badges)
        ? Array.from(new Set(parsed.stats.badges.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.snacksTried = Array.isArray(parsed.stats?.snacksTried)
        ? Array.from(new Set(parsed.stats.snacksTried.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.lastCheckinDate = typeof merged.lastCheckinDate === 'string' ? merged.lastCheckinDate : '';
      merged.checkinStreak = Number.isFinite(merged.checkinStreak) ? Math.max(0, Math.floor(merged.checkinStreak)) : 0;
      merged.toolStarsDay = typeof merged.toolStarsDay === 'string' ? merged.toolStarsDay : '';
      merged.toolStarsToday = Number.isFinite(merged.toolStarsToday) ? Math.max(0, Math.floor(merged.toolStarsToday)) : 0;
      merged.petStarsDay = typeof merged.petStarsDay === 'string' ? merged.petStarsDay : '';
      merged.petStarsToday = Number.isFinite(merged.petStarsToday) ? Math.max(0, Math.floor(merged.petStarsToday)) : 0;
      merged.playStarsDay = typeof merged.playStarsDay === 'string' ? merged.playStarsDay : '';
      merged.playStarsToday = Number.isFinite(merged.playStarsToday) ? Math.max(0, Math.floor(merged.playStarsToday)) : 0;
      merged.reads = Number.isFinite(merged.reads) ? Math.max(0, Math.floor(merged.reads)) : 0;
      merged.subagentsSpawned = Number.isFinite(merged.subagentsSpawned)
        ? Math.max(0, Math.floor(merged.subagentsSpawned))
        : 0;
      merged.sprintsCompleted = Number.isFinite(merged.sprintsCompleted)
        ? Math.max(0, Math.floor(merged.sprintsCompleted))
        : 0;
      merged.comebacks = Number.isFinite(merged.comebacks) ? Math.max(0, Math.floor(merged.comebacks)) : 0;
      merged.notesCompleted = Number.isFinite(merged.notesCompleted)
        ? Math.max(0, Math.floor(merged.notesCompleted))
        : 0;
      merged.errorsRecovered = Number.isFinite(merged.errorsRecovered)
        ? Math.max(0, Math.floor(merged.errorsRecovered))
        : Math.max(0, Math.floor(Number(merged.errorsSurvived) || 0));
      return merged;
    })(),
    log: Array.isArray(parsed.log) ? parsed.log.slice(0, MAX_LOG_ENTRIES) : base.log,
  };
}

function replayFileFrom(filePath, startOffset, state) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    return { state, offset: startOffset, events: [] };
  }
  if (st.size <= startOffset) {
    return { state, offset: startOffset, events: [] };
  }

  const bytesToRead = st.size - startOffset;
  const buf = Buffer.allocUnsafe(bytesToRead);
  let bytesRead = 0;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { state, offset: startOffset, events: [] };
  }

  const slice = buf.subarray(0, bytesRead);
  // Only consume up to the last newline so partial in-flight appends stay unread.
  const lastNl = slice.lastIndexOf(0x0a);
  if (lastNl === -1) {
    return { state, offset: startOffset, events: [] };
  }

  const chunk = slice.subarray(0, lastNl + 1).toString('utf8');
  const events = [];
  for (const rawLine of chunk.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // skip corrupt line
    }
  }
  const nextState = events.length ? reduceBatch(state, events) : state;
  return { state: nextState, offset: startOffset + lastNl + 1, events };
}

function saveSnapshotFile(dataDir, payload) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = getStateFilePath(dataDir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${++snapshotTmpSeq}.tmp`;
  const json = JSON.stringify(payload);
  fs.writeFileSync(tmpPath, json, 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows concurrent readers can momentarily lock target; retry direct write once.
    if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES') {
      try {
        fs.writeFileSync(filePath, json, 'utf8');
      } catch {
        // non-fatal
      }
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
}

export function saveStateDirect(dataDir, state) {
  if (!dataDir || !state) return;
  const curPath = path.join(dataDir, EVENTS_FILE);
  let curSize = 0;
  let curBirth = 0;
  let curIno = '';
  let curMtime = 0;
  try {
    const st = fs.statSync(curPath, { bigint: true });
    curSize = Number(st.size);
    curBirth = Number(st.birthtimeMs);
    curIno = String(st.ino);
    curMtime = Number(st.mtimeMs);
  } catch {
    // events file may not exist yet
  }
  try {
    saveSnapshotFile(dataDir, {
      cursor: curSize,
      ino: curIno,
      birthtimeMs: curBirth,
      state,
    });
    const stFile = fs.statSync(getStateFilePath(dataDir));
    snapshotMemCache.set(dataDir, {
      state,
      cursor: curSize,
      curIno,
      curBirth,
      curSize,
      curMtime,
      stateFileMtime: stFile.mtimeMs,
      stateFileSize: stFile.size,
    });
  } catch {
    // non-fatal
  }
}

function backfillRecentFilesFromTail(curPath, state) {
  if (state.recentFilesBackfilled) return false;
  if (Array.isArray(state.recentFiles) && state.recentFiles.length > 0) {
    state.recentFilesBackfilled = true;
    return true;
  }
  let raw = '';
  try {
    const st = fs.statSync(curPath);
    if (!st.size) {
      state.recentFilesBackfilled = true;
      return true;
    }
    const len = Math.min(st.size, 256 * 1024);
    const start = st.size - len;
    const buf = Buffer.allocUnsafe(len);
    const fd = fs.openSync(curPath, 'r');
    try {
      fs.readSync(fd, buf, 0, len, start);
    } finally {
      fs.closeSync(fd);
    }
    raw = buf.toString('utf8');
    if (start > 0) {
      const nl = raw.indexOf('\n');
      raw = nl >= 0 ? raw.slice(nl + 1) : '';
    }
  } catch {
    return false;
  }

  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  const collected = [];
  const seen = new Set();
  for (let i = lines.length - 1; i >= 0 && collected.length < MAX_RECENT_FILES; i--) {
    let ev;
    try {
      ev = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!ev || ev.kind !== 'tool_pre') continue;
    if (state.activeConv && ev.conv && ev.conv !== state.activeConv) continue;
    const target = extractFileTarget(ev);
    if (!target || !target.fullPath) continue;
    const work = toWorkItem(ev);
    const info = classifyTool(ev.tool || '', ev.args || {});
    const kind =
      work?.kind === 'edit' || work?.kind === 'write'
        ? work.kind
        : info.state === 'analyzing'
          ? 'analyze'
          : 'read';
    const key = `${kind}:${target.fullPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const line =
      typeof ev.editLine === 'number' && Number.isFinite(ev.editLine) && ev.editLine > 1 && (target.line || 1) <= 1
        ? Math.floor(ev.editLine)
        : target.line || 1;
    collected.push({
      id: `${ev.ts || i}-${kind}-${target.file}`,
      ts: typeof ev.ts === 'number' ? ev.ts : 0,
      kind,
      file: target.file,
      fullPath: target.fullPath,
      line,
      ...(target.endLine ? { endLine: target.endLine } : {}),
      ...(target.matchLine ? { matchLine: target.matchLine } : {}),
      ...(typeof work?.added === 'number' ? { added: work.added } : {}),
      ...(typeof work?.removed === 'number' ? { removed: work.removed } : {}),
    });
  }

  state.recentFilesBackfilled = true;
  if (collected.length) {
    state.recentFiles = collected;
  }
  return true;
}

export function loadSnapshot(dataDir, opts = {}) {
  const filePath = getStateFilePath(dataDir);
  const curPath = path.join(dataDir, EVENTS_FILE);
  const prevPath = path.join(dataDir, EVENTS_PREV_FILE);

  let curStat = null;
  try {
    curStat = fs.statSync(curPath, { bigint: true });
  } catch {
    curStat = null;
  }
  let stateStat = null;
  try {
    stateStat = fs.statSync(filePath);
  } catch {
    stateStat = null;
  }

  const curSize = curStat ? Number(curStat.size) : -1;
  const curBirth = curStat ? Number(curStat.birthtimeMs) : 0;
  const curIno = curStat ? String(curStat.ino) : '';
  const curMtime = curStat ? Number(curStat.mtimeMs) : -1;
  const stMtime = stateStat ? stateStat.mtimeMs : -1;
  const stSize = stateStat ? stateStat.size : -1;

  const mem = snapshotMemCache.get(dataDir);
  if (
    mem &&
    mem.curIno === curIno &&
    mem.curSize === curSize &&
    mem.curMtime === curMtime &&
    mem.stateFileMtime === stMtime &&
    mem.stateFileSize === stSize
  ) {
    return { state: mem.state, cursor: mem.cursor };
  }

  let state = createDefaultState();
  let cursor = 0;
  let savedBirth = 0;
  let savedIno = '';

  // Reuse cached base state when pet-state.json hasn't been rewritten by another process.
  if (mem && mem.stateFileMtime === stMtime && mem.stateFileSize === stSize) {
    state = mem.state;
    cursor = mem.cursor;
    savedBirth = mem.curBirth;
    savedIno = mem.curIno;
  } else if (stateStat) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.state && typeof parsed.cursor === 'number') {
        state = hydrateState(parsed.state);
        cursor = Math.max(0, parsed.cursor);
        savedBirth = typeof parsed.birthtimeMs === 'number' ? parsed.birthtimeMs : 0;
        savedIno = typeof parsed.ino === 'string' ? parsed.ino : '';
      } else if (parsed && typeof parsed === 'object') {
        state = hydrateState(parsed);
        cursor = 0;
      }
    } catch {
      // missing or corrupt snapshot falls back to default state
    }
  }

  if (!curStat) {
    snapshotMemCache.set(dataDir, {
      state,
      cursor,
      curIno: '',
      curBirth: 0,
      curSize: -1,
      curMtime: -1,
      stateFileMtime: stMtime,
      stateFileSize: stSize,
    });
    return { state, cursor };
  }

  let newCursor = cursor;
  let rotated = false;
  const replayedEvents = [];
  const inoChanged = Boolean(savedIno && savedIno !== curIno);
  const birthChanged = savedBirth > 0 && Math.abs(curBirth - savedBirth) > 2;

  if (cursor > curSize || ((inoChanged || birthChanged) && fs.existsSync(prevPath))) {
    rotated = true;
    let prevStart = cursor;
    if (savedIno) {
      try {
        const prevStat = fs.statSync(prevPath, { bigint: true });
        const prevBirth = Number(prevStat.birthtimeMs);
        const prevSize = Number(prevStat.size);
        const prevInoDiff = String(prevStat.ino) !== savedIno;
        const prevBirthDiff = savedBirth > 0 && prevBirth > 0 && Math.abs(prevBirth - savedBirth) > 2;
        if (prevInoDiff || prevBirthDiff || prevSize < cursor) {
          prevStart = 0;
        }
      } catch {
        prevStart = 0;
      }
    }
    const prevRes = replayFileFrom(prevPath, prevStart, state);
    state = prevRes.state;
    if (prevRes.events.length) replayedEvents.push(...prevRes.events);
    const curRes = replayFileFrom(curPath, 0, state);
    state = curRes.state;
    if (curRes.events.length) replayedEvents.push(...curRes.events);
    newCursor = curRes.offset;
  } else if (curSize > cursor) {
    const curRes = replayFileFrom(curPath, cursor, state);
    state = curRes.state;
    if (curRes.events.length) replayedEvents.push(...curRes.events);
    newCursor = curRes.offset;
  }

  if (opts.foldDiary && replayedEvents.length) {
    try {
      foldDiaryBatch(dataDir, replayedEvents);
    } catch {
      // diary folding is best-effort
    }
  }

  const backfilled = backfillRecentFilesFromTail(curPath, state);

  let nextStMtime = stMtime;
  let nextStSize = stSize;
  if (rotated || newCursor > cursor || backfilled) {
    try {
      saveSnapshotFile(dataDir, {
        cursor: newCursor,
        ino: curIno,
        birthtimeMs: curBirth,
        state,
      });
      const stAfter = fs.statSync(filePath);
      nextStMtime = stAfter.mtimeMs;
      nextStSize = stAfter.size;
    } catch {
      // snapshot cache write failure is non-fatal
    }
  }

  snapshotMemCache.set(dataDir, {
    state,
    cursor: newCursor,
    curIno,
    curBirth,
    curSize,
    curMtime,
    stateFileMtime: nextStMtime,
    stateFileSize: nextStSize,
  });
  if (snapshotMemCache.size > 16) {
    const oldest = snapshotMemCache.keys().next().value;
    if (oldest !== undefined) snapshotMemCache.delete(oldest);
  }

  return { state, cursor: newCursor };
}

export function loadState(dataDir) {
  return loadSnapshot(dataDir).state;
}

export function applyPassiveDecay(state, now = Date.now()) {
  const last = state?.stats?.lastDecayAt || now;
  const elapsedMin = (now - last) / 60000;
  if (elapsedMin < 2) return state;

  const energyDrop = Math.min(28, Math.floor(elapsedMin * 0.45));
  const affectionDrop = Math.min(18, Math.floor(elapsedMin * 0.2));
  if (energyDrop <= 0 && affectionDrop <= 0) return state;

  return {
    ...state,
    stats: {
      ...state.stats,
      energy: clamp(state.stats.energy - energyDrop, 15, 100),
      affection: clamp(state.stats.affection - affectionDrop, 20, 100),
      lastDecayAt: now,
    },
  };
}

export function deriveSnapshot(rawState, now = Date.now(), opts = {}) {
  const state = applyPassiveDecay(rawState, now);

  let effectiveState = state.liveState || 'idle';
  let effectiveDetail = state.liveDetail || 'cozy at the desk';
  let effectiveReasoning = state.liveReasoning || '';
  let isPreview = false;
  let remoteMeta = null;

  const sinceUpdate = now - (state.liveUpdatedAt || now);
  const sinceActivity = now - (state.lastActivityAt || now);

  const parsedRemoteWs = parseRemoteWorkspace(state.workspacePath || '', {
    forceRemote: Boolean(state.remote?.active),
    remoteHost: state.remote?.host || '',
  });
  if (state.remote?.active || parsedRemoteWs.isRemote) {
    const host = state.remote?.host || parsedRemoteWs.host || '';
    remoteMeta = {
      active: true,
      source: state.remote?.source || 'hook',
      host,
      label: host ? `remote · ${host}` : 'remote',
    };
  }

  const activeBabies = {};
  for (const [id, b] of Object.entries(state.babies || {})) {
    if (!b || typeof b !== 'object') continue;
    const expired = now - (b.spawnedAt || 0) > BABY_TIMEOUT_MS;
    const departed = b.phase === 'returning' && b.returningAt > 0 && now - b.returningAt > DEPART_GRACE_MS;
    const phase = expired || departed ? 'home' : b.phase || 'hatch';
    if (phase === 'home') continue;
    activeBabies[id] = { ...b, phase };
  }
  const derivedActiveWorkers = countActiveWorkers(activeBabies);
  const waitingNoWorkersTimedOut =
    Boolean(state.parentTurnWaitingTeam) &&
    derivedActiveWorkers === 0 &&
    sinceUpdate > WAITING_TEAM_NO_WORKERS_MS;

  if (state.previewState && PET_STATES.includes(state.previewState)) {
    effectiveState = state.previewState;
    effectiveDetail = `previewing ${state.previewState} pose`;
    effectiveReasoning = `testing the ${state.previewState} animation & posture.`;
    isPreview = true;
  } else {
    if (effectiveState === 'celebrating' && sinceUpdate > CELEBRATE_HOLD_MS) {
      effectiveState = 'idle';
      effectiveDetail = 'resting after finishing that task';
      effectiveReasoning = '';
    } else if (effectiveState === 'error' && sinceUpdate > ERROR_HOLD_MS) {
      effectiveState = 'idle';
      effectiveDetail = 'taking a breath after that error';
      effectiveReasoning = '';
    } else if (waitingNoWorkersTimedOut) {
      effectiveState = 'idle';
      effectiveDetail = 'standing by at the desk';
      effectiveReasoning = '';
    } else if (
      effectiveState !== 'idle' &&
      effectiveState !== 'sleeping' &&
      !state.parentTurnWaitingTeam &&
      sinceUpdate > 95 * 1000
    ) {
      // Recover if a Stop hook was skipped (e.g. abrupt cancel).
      effectiveState = 'idle';
      effectiveDetail = 'standing by at the desk';
      effectiveReasoning = '';
    }

    if (
      effectiveState === 'idle' &&
      (sinceActivity > SLEEP_IDLE_MS || (state.stats.energy <= 20 && sinceActivity > 45 * 1000))
    ) {
      effectiveState = 'sleeping';
      effectiveDetail =
        state.stats.energy <= 20
          ? 'too sleepy... toss a warm drink to wake her up'
          : 'dozed off while waiting for the next prompt';
      effectiveReasoning = '';
    }

    // Zero-config remote fallback: when Antigravity UI shows an active Stop/Cancel control while local hooks are idle,
    // treat the session as an active remote task so Nene locks in and stays awake.
    if (
      Boolean(opts?.uiaRunning) &&
      (effectiveState === 'idle' || effectiveState === 'sleeping')
    ) {
      effectiveState = 'thinking';
      effectiveDetail = remoteMeta?.host
        ? `working on remote task (${remoteMeta.host})...`
        : 'working on remote task...';
      effectiveReasoning = 'tracking an active remote Antigravity run.';
      if (!remoteMeta) {
        remoteMeta = { active: true, source: 'uia', host: '', label: 'remote' };
      }
    }
  }

  let activeReaction = null;
  if (state.reaction && now - state.reaction.ts < REACTION_HOLD_MS) {
    activeReaction = state.reaction;
  }

  const level = state.stats.level || 1;
  const nextLevelXp = xpForLevel(level);
  const lockedIn = ACTIVE_TASK_STATES.has(effectiveState);
  const autoExecMode =
    typeof opts?.autoExecMode === 'string'
      ? opts.autoExecMode
      : readAutoExecutionMode(undefined, state.workspacePath || '');
  const awaitingApproval = resolveAwaitingApproval({
    pendingRunCmdAt: state.pendingRunCmdAt,
    uiaApproval: Boolean(opts?.uiaApproval),
    lockedIn,
    isPreview,
    autoExecMode,
    now,
  });

  return {
    now,
    names: state.names,
    activeConv: state.activeConv || '',
    activeModel: state.activeModel || '',
    workspacePath: state.workspacePath || '',
    ...(remoteMeta ? { remote: remoteMeta } : {}),
    state: effectiveState,
    lockedIn,
    awaitingApproval,
    detail: effectiveDetail,
    reasoning: effectiveReasoning,
    tool: state.liveTool || '',
    activeFile:
      !isPreview && effectiveState !== 'sleeping' && state.liveFile && state.liveFile.fullPath
        ? state.liveFile
        : null,
    transcriptPath: state.transcriptPath || '',
    lastUserInput: state.lastUserInput || '',
    isPreview,
    reaction: activeReaction,
    idleSeconds: Math.max(0, Math.floor(sinceActivity / 1000)),
    stats: {
      ...state.stats,
      nextLevelXp,
    },
    snacks: Object.values(SNACKS),
    work: (Array.isArray(state.work?.[state.activeConv || '']) ? state.work[state.activeConv || ''] : []).filter(
      (w) => w && w.kind !== 'command'
    ),
    commands: (Array.isArray(state.commands?.[state.activeConv || ''])
      ? [...state.commands[state.activeConv || '']]
      : []
    ).sort((a, b) => (b.ts || 0) - (a.ts || 0)),
    notes: normalizeNotes(state.notes),
    recentFiles: Array.isArray(state.recentFiles) ? state.recentFiles : [],
    turnDots: Array.isArray(state.turnDots) ? state.turnDots : [],
    turnStartedAt: state.turnStartedAt || 0,
    liveUpdatedAt: state.liveUpdatedAt || 0,
    parentTurnWaitingTeam: Boolean(state.parentTurnWaitingTeam),
    lastStopReason: state.lastStopReason || '',
    activeWorkersCount: derivedActiveWorkers,
    lastWorkerEvent:
      state.lastWorkerEvent && now - (state.lastWorkerEvent.ts || 0) <= WORKER_EVENT_HOLD_MS
        ? state.lastWorkerEvent
        : null,
    turnCompletion: isPreview
      ? 'idle'
      : effectiveState === 'error'
        ? 'error'
        : state.lastStopReason === 'canceled' && effectiveState === 'idle'
          ? 'canceled'
          : state.parentTurnWaitingTeam && !waitingNoWorkersTimedOut
            ? 'waiting_for_team'
            : effectiveState === 'celebrating'
              ? 'all_done'
              : ACTIVE_TASK_STATES.has(effectiveState)
                ? 'active'
                : 'idle',
    babies: activeBabies,
    log: (state.log || []).slice(0, MAX_LOG_ENTRIES),
  };
}

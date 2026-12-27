import {
  assignBabyStations,
  createBabyActor,
  hitTestBabyList,
  isBabyFinished,
  rehatchBaby,
  stepBaby,
  transferBabiesToWindow,
  visibleBabies,
  type BabyActor,
} from './actor/babies.ts';
import { FLEE_HOVER_MS } from './actor/behaviors.ts';
import { createBrain } from './actor/brain.ts';
import { applySnackBuff, EMPTY_BUFFS, zoomActive, type BuffState } from './actor/buffs.ts';
import { daypartOf, seasonOf, type Daypart } from './actor/daypart.ts';
import { flingVelocity, type DragSample } from './actor/fling.ts';
import { actorHitBox, isPointInBox, isPointOnNene } from './actor/hit.ts';
import { INTRO_PEEK_LINES } from './actor/intro.ts';
import {
  chooseAnchor,
  extractObstacles,
  hasAnyLayoutRegion,
  namedToSurfaces,
  resolveEffectiveLayout,
  type NamedRects,
} from './actor/layout.ts';
import {
  BREAK_LINES,
  contextLineFor,
  greetingFor,
  narrateDetail,
  seasonalLineFor,
  SPRINT_LINES,
  sprintStartLine,
  type NarrationMode,
} from './actor/lines.ts';
import { createAmbient, isAmbientMode, shouldPlayAmbient, type AmbientHandle, type AmbientMode } from './ambient.ts';
import { mulberry32 } from './actor/rng.ts';
import { createShakeDetector } from './actor/shake.ts';
import { windowSurfaces } from './actor/surfaces.ts';
import {
  ACTOR_BOX,
  type ActorFrame,
  type Box,
  type ExprId,
  type IntroPhase,
  type MascotState,
  type MukaHints,
  type PetSnapshot,
  type PoseId,
  type Surface,
  type Vec,
} from './actor/types.ts';
import {
  bubbleHead,
  contextBubbleHint,
  countWorkingBabies,
  formatWaitingOnCopies,
  formatWorkerDoneLine,
  isTrulyAllDone,
  isWaitingOnTeam,
  STATE_LABELS,
  type TurnCompletionKind,
  type WorkerEventInfo,
} from './bubble-copy.ts';
import {
  createCalibrationUi,
  type CalibratedLayout,
} from './calibrate.ts';
import { createFoley, shouldPlayFoley, type FoleyHandle, type FoleyKind } from './foley.ts';
import {
  planActorEventFx,
  planPetComboFx,
  planReactionFx,
  type CompanionReaction,
  type FxCtx,
  type FxGates,
  type FxPlan,
} from './fx-plan.ts';
import {
  buildMenuModel,
  CLOSET_CATEGORY_ORDER,
  createModalFocusController,
  MENU_TABS,
  nextFocusIndex,
  paperThemeForItem,
  visibleMenuItems,
  type AvatarScale,
  type ClosetCategory,
  type MenuItem,
  type MenuTab,
  type OutfitPreset,
  type RespawnableAgent,
} from './menu-model.ts';
import { mountRecapPill, type Recap } from './recap-pill.ts';
import { SvgRenderer } from './render/svg-renderer.ts';
import { ThreeRenderer } from './render/three-renderer.ts';
import { pickBabyAccentColor, type Renderer, type RendererOutfit } from './render/types.ts';
import {
  formatSprintChipLabel,
  formatSprintClock,
  normalizeSprintPhase,
  normalizeSprintPreset,
  pauseSprint,
  resumeSprint,
  sprintPhaseStatus,
  startBreakSprint,
  startFocusSprint,
  type SprintPhase,
  type SprintPreset,
} from './sprint.ts';
import { mountSprintChip } from './sprint-chip.ts';
import { createTimelinePanel, type TimelineStep } from './timeline.ts';
import { createVoice, voicePlan, type VoiceHandle } from './voice.ts';
import { migrateOutfit, toggleEquip } from './wardrobe.mjs';
import { activeMinutesFrom, wellbeing } from './wellbeing.mjs';
import {
  clearWorkCards,
  hasVisibleWorkCards,
  mountWorkStack,
  pushWorkCard,
  settleWorkCards,
  setWorkStackStreamSafe,
  updateWorkCardOutput,
} from './work-card.ts';
import {
  formatFileLabel,
  type ErrorLocation,
  type OpenFileRequest,
  type WorkItem,
} from './work-card-helpers.ts';
import { resolveEffectiveAppearance } from '../ui-shared/appearance.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import { UI_ICONS } from '../ui-shared/icons.ts';

type ExtendedOutfit = RendererOutfit & { face?: string | null };
type ExtendedRenderer = Renderer & {
  setSpeaking?: (speaking: boolean) => void;
  setScale?: (scale: number) => void;
};

interface OverlayPrefs {
  rev?: number;
  updatedAt?: number;
  updatedBy?: 'overlay' | 'pane' | 'float' | 'system';
  focusMode: boolean;
  dockEnabled: boolean;
  voice?: boolean;
  foley?: boolean;
  ambient?: AmbientMode;
  volume?: number;
  breakNudges?: boolean;
  seasonal?: boolean;
  narration?: NarrationMode;
  paperTheme?: string;
  streamWindow?: boolean;
  streamBg?: 'transparent' | 'chroma' | 'dark';
  autostart?: boolean;
  autoUpdate?: boolean;
  remoteRelayEnabled?: boolean;
  remoteRelayPort?: number;
  renderer?: 'svg' | '3d';
  avatarScale?: AvatarScale;
  outfit?: ExtendedOutfit;
  outfitPresets?: Array<OutfitPreset | null>;
  layout?: CalibratedLayout | null;
  lastMemoryDate?: string;
  sprintEndsAt?: number;
  sprintPausedRemainingMs?: number;
  sprintPreset?: SprintPreset;
  sprintPhase?: SprintPhase;
  sprintAutoBreak?: boolean;
  sprintAutoFocus?: boolean;
  sprintsCompletedToday?: number;
  pinnedNoteId?: string | null;
  roam: boolean;
  bubble: boolean;
  onlyInAntigravity: boolean;
}

interface SprintEventPayload {
  kind?: string;
  endsAt?: number;
  pausedRemainingMs?: number;
  phase?: SprintPhase;
  presetMin?: SprintPreset;
  sprintsCompletedToday?: number;
}

interface GitReflogEvent {
  kind: string;
  from?: string;
  to?: string;
  msg: string;
}

interface TestSummary {
  passed: number;
  failed: number;
  skipped: number;
}

interface WindowTransferPayload {
  phase: 'depart' | 'arrive' | 'cancel';
  direction?: 'left' | 'right' | 'up' | 'down';
  entryEdge?: 'left' | 'right' | 'top' | 'bottom';
  fromRect?: { x: number; y: number; width: number; height: number };
  toRect?: { x: number; y: number; width: number; height: number };
  fromKind?: 'app' | 'ide';
  toKind?: 'app' | 'ide';
  fromHwnd?: number;
  toHwnd?: number;
  durationMs?: number;
}

interface UpdateStatusPayload {
  phase: string;
  available: boolean;
  canApply?: boolean;
  source?: string;
  branch?: string;
  currentVersion?: string;
  currentCommit?: string;
  currentShort?: string;
  remoteCommit?: string;
  remoteShort?: string;
  behind?: number;
  updateCount?: number;
  dirty?: boolean;
  summary?: string;
  error?: string;
  autoPending?: boolean;
  lastCheckedAt?: number;
  lastUpdatedAt?: number;
}

type OverlaySnapshot = PetSnapshot & {
  turnCompletion?: TurnCompletionKind;
  activeWorkersCount?: number;
  lastWorkerEvent?: WorkerEventInfo | null;
};

interface OverlayApi {
  isDebug?: boolean;
  setIgnoreMouse: (ignore: boolean) => void;
  setDragging?: (dragging: boolean) => void;
  setActorBox?: (box: Box | null) => void;
  setInteractiveBoxes?: (boxes: Array<{ id: string; x: number; y: number; w: number; h: number }>) => void;
  pet: (target: 'nene' | 'muka') => Promise<PetSnapshot>;
  feed: (snack: string) => Promise<PetSnapshot>;
  buyItem?: (itemId: string) => Promise<PetSnapshot>;
  reward?: (kind: 'sprint' | 'stretch' | 'play') => Promise<PetSnapshot>;
  setPreview: (state: string) => Promise<PetSnapshot>;
  getPrefs: () => Promise<OverlayPrefs>;
  setPrefs: (patch: Partial<OverlayPrefs>) => Promise<OverlayPrefs>;
  getUpdateStatus?: () => Promise<UpdateStatusPayload | null>;
  checkUpdate?: () => Promise<UpdateStatusPayload | null>;
  loadUpdate?: () => Promise<{ ok?: boolean; updated?: boolean; busy?: boolean; status?: UpdateStatusPayload; error?: string }>;
  copyRemoteSetup?: () => Promise<{ ok: boolean; port?: number; error?: string }>;
  sprintAction?: (payload: {
    action: 'start' | 'pause' | 'resume' | 'break' | 'end';
    presetMin?: SprintPreset;
  }) => Promise<unknown>;
  openPane?: () => Promise<unknown>;
  openAgentWindow?: (id: string) => Promise<unknown> | void;
  dismissBaby?: (id: string) => Promise<unknown> | void;
  dismissAllBabies?: () => Promise<unknown> | void;
  respawnBaby?: (id?: string) => Promise<unknown> | void;
  openFile?: (target: OpenFileRequest) => Promise<{ ok: boolean; line?: number; error?: string }>;
  sendIconDataUrl: (url: string) => void;
  sendAvatarIconReady?: (payload: { hash: string; mood: string; dataUrl: string }) => void;
  ackExit: () => void;
  ackTransferDepart?: () => void;
  setFollowFocus: (onlyWhenFocused: boolean) => void;
  setCalibrating?: (active: boolean) => void;
  setMenuFocus?: (open: boolean, restoreFocus?: boolean) => void;
  markBabyHome?: (childId: string) => void;
  notify?: (payload: { title: string; body: string }) => void;
  getTurn?: () => Promise<TimelineStep[]>;
  quit: () => void;
  onState: (cb: (snap: PetSnapshot) => void) => () => void;
  onWork: (cb: (item: WorkItem) => void) => () => void;
  onWorkUpdate: (
    cb: (upd: {
      id: string;
      item?: WorkItem;
      exitCode: number;
      output: string;
      errorLocation?: ErrorLocation | null;
      errorLoc?: ErrorLocation | null;
      errorDigest?: string | null;
    }) => void
  ) => () => void;
  onBounds: (cb: (b: { width: number; height: number }) => void) => () => void;
  onVisibility: (cb: (visible: boolean) => void) => () => void;
  onPrefsChanged: (cb: (prefs: OverlayPrefs) => void) => () => void;
  onExit: (cb: () => void) => () => void;
  onEnter: (cb: () => void) => () => void;
  onWindowTransfer?: (cb: (ev: WindowTransferPayload) => void) => () => void;
  onSummon: (cb: (pt: { x: number; y: number }) => void) => () => void;
  onRasterizeLogo: (cb: (svgText: string) => void) => () => void;
  onRasterizeAvatar?: (cb: (payload: { hash: string; mood: string; svgText: string }) => void) => () => void;
  onSprintEvent?: (cb: (payload: SprintEventPayload) => void) => () => void;
  onDebugAction?: (cb: (action: 'cycle-behavior' | 'toggle-surfaces') => void) => () => void;
  onLayout?: (cb: (layout: NamedRects) => void) => () => void;
  onGitEvent?: (cb: (ev: GitReflogEvent) => void) => () => void;
  onTestSummary?: (cb: (summary: TestSummary) => void) => () => void;
  onUnlock?: (cb: (item: { id: string; label: string; level: number }) => void) => () => void;
  onIgnoreMouseSync?: (cb: (ignore: boolean) => void) => () => void;
  onCursor?: (cb: (pt: Vec | null) => void) => () => void;
  onReaction?: (cb: (r: CompanionReaction) => void) => () => void;
  onStruggle?: (cb: (struggling: boolean) => void) => () => void;
  onRecap?: (cb: (recap: Recap | null) => void) => () => void;
  onMemory?: (cb: (payload: { line: string }) => void) => () => void;
  onUpdateStatus?: (cb: (status: UpdateStatusPayload | null) => void) => () => void;
}

declare global {
  interface Window {
    mukaOverlay?: OverlayApi;
  }
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind:
    | 'steam'
    | 'glyph'
    | 'heart'
    | 'spark'
    | 'zzz'
    | 'sweat'
    | 'confetti'
    | 'ring'
    | 'plane'
    | 'leaf'
    | 'petal'
    | 'firefly'
    | 'maple'
    | 'snow';
  text?: string;
  rot?: number;
  vrot?: number;
}

interface ActiveToy {
  kind: 'yarn' | 'plane';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  bats: number;
  rewarded: boolean;
  expiresAt: number;
}

const FIXED_DT = 1 / 120;
const STATUS_BAR_CLEARANCE = 24;

const actorStage = document.getElementById('actor-stage') as HTMLElement;
const workStack = document.getElementById('work-stack') as HTMLElement;
const bubble = document.getElementById('thought-bubble') as HTMLElement;
const bubbleTag = document.getElementById('bubble-tag') as HTMLElement;
const bubbleBody = document.getElementById('bubble-body') as HTMLElement;
const bubbleSub = document.getElementById('bubble-sub') as HTMLElement;
const bubbleActions = document.getElementById('bubble-actions') as HTMLElement;
const nudgeStretchBtn = document.getElementById('nudge-stretch') as HTMLButtonElement;
const nudgeLaterBtn = document.getElementById('nudge-later') as HTMLButtonElement;
const bubbleTail = document.getElementById('bubble-tail') as HTMLElement;
const ctxMenu = document.getElementById('ctx-menu') as HTMLElement;
const babyCtxMenu = document.getElementById('baby-ctx-menu') as HTMLElement | null;
const ctxWarnPill = document.getElementById('ctx-warn-pill') as HTMLButtonElement | null;
const canvas = document.getElementById('fx-canvas') as HTMLCanvasElement;
const fctx = canvas.getContext('2d')!;

const isStreamMode = new URLSearchParams(window.location.search).get('stream') === '1';
if (isStreamMode) {
  setWorkStackStreamSafe(true);
  document.body.classList.add('stream-mode');
}

const timeline = createTimelinePanel(document.body);
const modalFocus = createModalFocusController({
  disabled: isStreamMode,
  isAnyOpen: () => !ctxMenu.hidden || Boolean(babyCtxMenu && !babyCtxMenu.hidden) || timeline.isOpen(),
  onFocusChange: (open, restoreFocus) => {
    window.mukaOverlay?.setMenuFocus?.(open, restoreFocus);
  },
});
const recapPillEl = document.getElementById('recap-pill') as HTMLElement | null;
const recapPill = mountRecapPill(recapPillEl ?? document.body);
const sprintChip = mountSprintChip(document.body, {
  onClick: () => {
    if (!sprintActive && sprintPausedRemainingMs > 0) {
      void resumeSprintAction();
    } else if (!sprintActive && Date.now() < sprintBreakOfferUntil) {
      void startBreak();
    } else if (sprintActive && sprintPhase === 'break') {
      void endSprint();
    } else if (sprintActive && sprintPhase === 'focus') {
      void pauseSprintAction();
    }
  },
});

const isDebug = Boolean(window.mukaOverlay?.isDebug);
let boundsW = Math.max(300, window.innerWidth || 1280);
let boundsH = Math.max(220, window.innerHeight || 800);
let surfaces: Surface[] = windowSurfaces(boundsW, boundsH);

const rng = mulberry32((Date.now() ^ 0x9e3779b9) >>> 0);
const brain = createBrain(rng);

let rendererPref: 'svg' | '3d' = 'svg';
let activeRendererKind: 'svg' | '3d' = 'svg';
let avatarScale: AvatarScale = 1;
let webglUnavailable = false;
let userSetRenderer = false;
let currentOutfit: ExtendedOutfit | null = null;
let renderer: ExtendedRenderer = new SvgRenderer();
renderer.mount(actorStage);
renderer.resize(boundsW, boundsH);

function normalizeAvatarScale(v: unknown): AvatarScale {
  return v === 0.75 || v === 1.25 ? v : 1;
}

function fireIpc<T>(p: Promise<T> | void | undefined): void {
  if (p && typeof (p as Promise<T>).catch === 'function') {
    (p as Promise<T>).catch(() => {});
  }
}

function switchRenderer(desired: 'svg' | '3d') {
  const target: 'svg' | '3d' = desired === '3d' && !webglUnavailable ? '3d' : 'svg';
  if (target === activeRendererKind) return;

  renderer.destroy();
  activeRendererKind = target;
  if (target === '3d') {
    renderer = new ThreeRenderer({
      onFallback: () => {
        webglUnavailable = true;
        if (activeRendererKind === '3d') {
          switchRenderer('svg');
        }
      },
    });
  } else {
    renderer = new SvgRenderer();
  }
  renderer.mount(actorStage);
  // If mount() synchronously triggered fallback to SVG, skip duplicate configuration/draw.
  if (activeRendererKind !== target) return;
  renderer.resize(boundsW, boundsH);
  renderer.setScale?.(avatarScale);
  renderer.setVisible?.(isOverlayVisible);
  renderer.setOutfit?.(effectiveOutfit());
  renderer.setCursor?.(cursor);
  renderer.setLookTarget?.(struggling ? null : lookTarget);
  renderer.setMukaOverride?.(mukaOverrideVal);
  if (typeof lastFrameData !== 'undefined') {
    renderer.draw(lastFrameData, snap, 0);
  }
}

let roamEnabled = true;
let showBubble = true;
let focusMode = false;
let dockEnabled = true;
let voiceEnabled = true;
let foleyEnabled = true;
let ambientMode: AmbientMode = 'off';
let voiceVolume = 0.25;
let lastNonZeroVolume = 0.25;
let breakNudgesEnabled = true;
let seasonalEnabled = true;
let narrationMode: NarrationMode = 'dev';
let paperTheme = 'default';
let streamWindowEnabled = false;
let streamBg: 'transparent' | 'chroma' | 'dark' = 'transparent';
let autostartEnabled = true;
let autoUpdateEnabled = true;
let remoteRelayEnabled = false;
let updateStatus: UpdateStatusPayload | null = null;
let updateWelcomeShown = false;
let outfitPresets: Array<OutfitPreset | null> = [null, null, null];
let activeMenuTab: MenuTab = 'care';
let activeClosetCat: ClosetCategory = 'head';
let menuFocusIdx = 0;
let menuAnchorX = 0;
let menuAnchorY = 0;
let volumeCommitTimer: number | null = null;
let isDraggingVolume = false;
let blanketActive = false;
let lastBreakNudgeAt = 0;
let breakSnoozeUntil = 0;
let breakNudgeActive = false;
let lastWellbeingCheckAt = 0;
let activeEventTimes: number[] = [];
let lowContextNudgedKey = '';

const reducedMotion =
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let voice: VoiceHandle | null = null;
let foley: FoleyHandle | null = null;
let ambient: AmbientHandle | null = null;
let audioCtx: AudioContext | null = null;
const lastFoleyAt: Record<FoleyKind, number> = {
  thump: -Infinity,
  clink: -Infinity,
  keyTap: -Infinity,
};
let prevDrawPose: PoseId = 'stand';
let lastSipClinkAt = -Infinity;
let nextKeyTapAt = 0;
let lastSpokenText = '';
let lastSpokenReason = '';
let lastReasonVoiceAt = 0;
let lastKnockSoundAt = 0;
let speakingUntil = 0;
let lastSpeakingSent = false;

let scoreboardText: string | null = null;
let scoreboardUntil = 0;
let lastTurnStartedAt = 0;
let oneShotPose: PoseId | null = null;
let oneShotExpr: ExprId | null = null;
let oneShotUntil = 0;
let lastNeneClickAt = 0;
let lastMukaClickAt = 0;

// Soul & companion state
let cachedDaypart: Daypart = daypartOf(new Date().getHours());
let lastDaypartAt = 0;
let memoryLine: string | null = null;
let buffs: BuffState = { ...EMPTY_BUFFS };
let leafAt: Vec | null = null;
let leafExpiresAt = 0;
let lastZoomSparkAt = 0;
let hoverNoticed = false;
let petTimes: number[] = [];
const shakeDetector = createShakeDetector();
let shakeLatchedUntil = 0;
let lookTarget: Vec | null = null;
let lookTargetUntil = 0;
let chatDwellMs = 0;
let lastChatDwellAt = -Infinity;
let struggling = false;
let lastStruggleSweatAt = 0;
let mukaOverrideVal: { wrench?: boolean; scoreboard?: string | null } | null = null;
let mukaOverrideUntil = 0;
let fxGates: FxGates = {
  lastSaltyAt: -Infinity,
  lastPerchLineAt: -Infinity,
  lastComboAt: -Infinity,
  lastBubbleAt: -Infinity,
};
let sprintEndsAt = 0;
let sprintPausedRemainingMs = 0;
let sprintPreset: SprintPreset = 25;
let sprintPhase: SprintPhase = 'focus';
let sprintActive = false;
let wasSprintActive = false;
let sprintChipText: string | null = null;
let sprintBannerUntil = 0;
let sprintBreakOfferUntil = 0;
let activeToy: ActiveToy | null = null;
let lastSeasonalSpawnAt = 0;
let canvasDirty = false;
let lastContextSig = '';
let cachedContextLine = '';
let lastContextRemarkAt = -Infinity;
let lastHandledWorkerEventTs = 0;
let wasWaitingOnTeam = false;
let prevTrueAllDone = false;
let transferPhase: 'idle' | 'depart' | 'arrive' = 'idle';
let transferSafetyTimer: number | null = null;
let transferTrailLastAt = 0;
let transferPendingArrivalLine = '';
let transferDepartAcked = false;

const babyActors = new Map<string, BabyActor>();
const sentBabyHomeIds = new Set<string>();

function isFocusSprintActive(): boolean {
  return sprintActive && sprintPhase === 'focus';
}

function applyPaperTheme(theme?: string) {
  paperTheme = typeof theme === 'string' && theme.trim() ? theme.trim() : 'default';
  if (paperTheme === 'default') {
    delete document.documentElement.dataset.paper;
  } else {
    document.documentElement.dataset.paper = paperTheme;
  }
}

function getDaypart(wallNow: number): Daypart {
  if (wallNow - lastDaypartAt >= 1000) {
    lastDaypartAt = wallNow;
    cachedDaypart = daypartOf(new Date(wallNow).getHours());
  }
  return cachedDaypart;
}

function effectiveOutfit(): RendererOutfit {
  const appearance = resolveEffectiveAppearance(
    {
      outfit: currentOutfit,
      paperTheme,
      focusMode,
      sprintEndsAt,
      sprintPausedRemainingMs,
      sprintPhase,
    },
    snap,
    Date.now()
  );
  const migrated = migrateOutfit(appearance.outfit) as RendererOutfit;
  return {
    ...migrated,
    coat: Boolean(migrated.outerwear === 'winter-coat' || currentOutfit?.coat),
    blanket: Boolean(appearance.blanket || blanketActive),
    headphones: Boolean(appearance.headphones || isFocusSprintActive() || focusMode),
  };
}

function applyStreamBackground() {
  if (!isStreamMode) return;
  for (const el of [document.documentElement, document.body]) {
    el.classList.remove('stream-bg-transparent', 'stream-bg-chroma', 'stream-bg-dark');
    el.classList.add(`stream-bg-${streamBg}`);
  }
}

function ensureAudioContext(): AudioContext | null {
  if (isStreamMode || focusMode || isFocusSprintActive()) return null;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function syncAmbientAudio() {
  // Keep ambient audio alive during brief alt-tabs when dock is active outside Antigravity.
  const keepAliveBehindDock = dockEnabled && !exiting;
  const gate = {
    mode: ambientMode,
    focusMode,
    streamMode: isStreamMode,
    sprintActive,
    sprintPhase,
    muted: (!isOverlayVisible && !keepAliveBehindDock) || exiting,
    volume: voiceVolume,
  };
  if (!shouldPlayAmbient(gate)) {
    ambient?.sync(gate);
    return;
  }
  const ctx = ensureAudioContext();
  if (!ctx) {
    ambient?.sync(gate);
    return;
  }
  if (!ambient) ambient = createAmbient(ctx);
  ambient.sync(gate);
}

function ensureVoice(): VoiceHandle | null {
  if (!voiceEnabled) return null;
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  if (!voice) voice = createVoice(ctx);
  voice.setVolume(voiceVolume);
  return voice;
}

function ensureFoley(): FoleyHandle | null {
  if (!foleyEnabled) return null;
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  if (!foley) foley = createFoley(ctx);
  foley.setVolume(voiceVolume);
  return foley;
}

function playFoley(kind: FoleyKind, strength = 1, now = performance.now()) {
  if (
    !shouldPlayFoley(kind, {
      enabled: foleyEnabled,
      focusMode,
      streamMode: isStreamMode,
      sprintActive: isFocusSprintActive(),
      volume: voiceVolume,
      lastAt: lastFoleyAt[kind],
      now,
    })
  ) {
    return;
  }
  const f = ensureFoley();
  if (!f) return;
  lastFoleyAt[kind] = now;
  if (kind === 'thump') f.thump(strength);
  else if (kind === 'clink') f.clink();
  else if (kind === 'keyTap') f.keyTap();
}

function stopSpeakingMouth() {
  speakingUntil = 0;
  if (lastSpeakingSent) {
    lastSpeakingSent = false;
    renderer.setSpeaking?.(false);
  }
}

function pulseSpeakingMouth(text: string, now = performance.now(), voiceBased = false) {
  if (focusMode || isStreamMode || exiting) return;
  const clean = String(text || '').trim();
  if (!clean) return;
  let ms: number;
  if (voiceBased) {
    const plan = voicePlan(clean, 520, 0.055);
    const totalSec = plan.reduce((acc, n) => acc + n.dur + n.gap + 0.01, 0);
    ms = Math.min(3400, Math.max(450, Math.round(totalSec * 1000)));
  } else {
    ms = Math.min(2000, Math.max(550, clean.length * 36));
  }
  speakingUntil = Math.max(speakingUntil, now + ms);
}

function maybeSpeak(text: string, who: 'nene' | 'muka' = 'nene', isReasoning = false) {
  const clean = String(text || '').trim();
  if (!clean || focusMode || isFocusSprintActive() || isStreamMode) return;
  const now = performance.now();
  if (isReasoning) {
    if (clean === lastSpokenReason) return;
    if (now - lastReasonVoiceAt < 4000) return;
  }
  if (!voiceEnabled) {
    if (who === 'nene') {
      if (isReasoning) {
        lastSpokenReason = clean;
        lastReasonVoiceAt = now;
      }
      pulseSpeakingMouth(clean, now, false);
    }
    return;
  }
  const v = ensureVoice();
  if (!v) return;
  lastSpokenText = clean;
  if (isReasoning) {
    lastSpokenReason = clean;
    lastReasonVoiceAt = now;
  }
  if (who === 'nene') {
    pulseSpeakingMouth(clean, now, true);
  }
  v.speak(clean, who);
}

function makeFxCtx(now: number): FxCtx {
  return {
    now,
    focusMode,
    sprintActive: isFocusSprintActive(),
    streamMode: isStreamMode,
    bubblesOn: showBubble,
    gates: fxGates,
    rng,
  };
}

function executeFx(result: { plan: FxPlan; gates: FxGates }, now = performance.now()) {
  fxGates = result.gates;
  const { plan } = result;
  if (plan.oneShot) {
    setOneShot(plan.oneShot.pose, plan.oneShot.expr, plan.oneShot.ms);
  }
  if (plan.bubble) {
    reactionKind = 'pet';
    reactionText = plan.bubble.text;
    reactionUntil = now + plan.bubble.ms;
  }
  if (plan.bursts) {
    const pos = lastFrameData.pos;
    for (const b of plan.bursts) {
      burst(b.kind, pos.x, pos.y + b.dy, b.count);
    }
  }
  if (typeof plan.squish === 'number') {
    renderer.triggerSquish?.(plan.squish);
  }
  if (plan.speak) {
    maybeSpeak(plan.speak.text, plan.speak.who, false);
  }
  if (plan.foley) {
    playFoley(plan.foley.kind, plan.foley.strength ?? 1, now);
  }
  if (plan.mukaOverride) {
    mukaOverrideVal = {
      ...(plan.mukaOverride.wrench !== undefined ? { wrench: plan.mukaOverride.wrench } : {}),
      ...(plan.mukaOverride.scoreboard !== undefined ? { scoreboard: plan.mukaOverride.scoreboard } : {}),
    };
    mukaOverrideUntil = now + plan.mukaOverride.ms;
  }
}

function checkSprintStatus(wallNow: number) {
  if (sprintPausedRemainingMs > 0) {
    sprintActive = false;
    wasSprintActive = false;
    sprintChipText = `paused ${formatSprintClock(sprintPausedRemainingMs)}`;
    return;
  }
  if (sprintEndsAt <= 0 && !wasSprintActive) {
    if (sprintBreakOfferUntil > 0 && wallNow >= sprintBreakOfferUntil) {
      sprintBreakOfferUntil = 0;
      sprintChipText = null;
      sprintChip.update(null, lastFrameData.pos);
    }
    return;
  }
  const prevActive = sprintActive;
  const st = sprintPhaseStatus(sprintEndsAt, wallNow, wasSprintActive, sprintPhase);
  sprintActive = st.active;
  wasSprintActive = st.active;
  sprintChipText = st.active ? formatSprintChipLabel(st.remainingMs, st.phase) : null;

  if (st.active !== prevActive) {
    renderer.setOutfit?.(effectiveOutfit());
    syncBrainForce();
    syncAmbientAudio();
  }

  if (st.justFinished) {
    sprintEndsAt = 0;
    if (st.offerBreak) {
      sprintBreakOfferUntil = wallNow + 45_000;
      sprintChipText = '5m break';
      setOneShot('cheer', 'happy', 3200);
      burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 90, 18);
      if (!focusMode && !isStreamMode && showBubble) {
        reactionKind = 'pet';
        reactionText = SPRINT_LINES.done;
        reactionUntil = performance.now() + 3600;
      }
      lastBreakNudgeAt = wallNow;
      breakNudgeActive = false;
      if (!isStreamMode && !window.mukaOverlay?.sprintAction) {
        window.mukaOverlay?.reward?.('sprint').then((updated) => {
          if (updated) applySnapshot(updated);
        }).catch(() => {});
        // Never fire OS desktop toasts while Nene is already visible on stage.
        if (!focusMode && !isOverlayVisible) {
          window.mukaOverlay?.notify?.({
            title: 'Sprint done',
            body: `${sprintPreset} minutes (+40 stars). take a 5m break?`,
          });
        }
        fireIpc(window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' }));
      }
    } else {
      sprintPhase = 'focus';
      sprintBreakOfferUntil = 0;
      sprintChipText = null;
      sprintChip.update(null, lastFrameData.pos);
      setOneShot('stretch', 'happy', 2400);
      if (!focusMode && !isStreamMode && showBubble) {
        reactionKind = 'pet';
        reactionText = BREAK_LINES.done;
        reactionUntil = performance.now() + 3200;
      }
      if (!isStreamMode && !window.mukaOverlay?.sprintAction) {
        fireIpc(window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' }));
      }
    }
    syncAmbientAudio();
    if (!ctxMenu.hidden) refreshOpenMenu();
  }
}

async function startSprint(presetOverride?: SprintPreset) {
  const targetPreset = presetOverride ?? sprintPreset;
  const started = startFocusSprint(Date.now(), targetPreset);
  sprintEndsAt = started.sprintEndsAt;
  sprintPausedRemainingMs = 0;
  sprintPreset = started.sprintPreset;
  sprintPhase = started.sprintPhase;
  sprintActive = true;
  wasSprintActive = true;
  sprintBreakOfferUntil = 0;
  sprintChipText = formatSprintChipLabel(sprintPreset * 60_000, 'focus');
  breakNudgeActive = false;
  recapPill.hide();
  voice?.cancel();
  foley?.cancel();
  syncAmbientAudio();
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  if (!focusMode && !isStreamMode && showBubble) {
    const now = performance.now();
    reactionKind = 'pet';
    reactionText = sprintStartLine(sprintPreset);
    reactionUntil = now + 2600;
    sprintBannerUntil = now + 2600;
  }
  if (window.mukaOverlay?.sprintAction) {
    await window.mukaOverlay.sprintAction({ action: 'start', presetMin: sprintPreset }).catch(() => {});
  } else {
    await window.mukaOverlay?.setPrefs({ sprintEndsAt, sprintPausedRemainingMs: 0, sprintPreset, sprintPhase }).catch(() => {});
  }
}

async function pauseSprintAction() {
  if (!sprintActive || sprintEndsAt <= 0) return;
  const paused = pauseSprint(sprintEndsAt, Date.now());
  sprintEndsAt = 0;
  sprintPausedRemainingMs = paused.sprintPausedRemainingMs;
  sprintActive = false;
  wasSprintActive = false;
  sprintChipText = `paused ${formatSprintClock(sprintPausedRemainingMs)}`;
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
  if (window.mukaOverlay?.sprintAction) {
    await window.mukaOverlay.sprintAction({ action: 'pause' }).catch(() => {});
  } else {
    await window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPausedRemainingMs }).catch(() => {});
  }
}

async function resumeSprintAction() {
  if (sprintPausedRemainingMs <= 0) return;
  const resumed = resumeSprint(sprintPausedRemainingMs, Date.now());
  sprintEndsAt = resumed.sprintEndsAt;
  sprintPausedRemainingMs = 0;
  sprintActive = sprintEndsAt > Date.now();
  wasSprintActive = sprintActive;
  sprintChipText = sprintActive ? formatSprintChipLabel(sprintEndsAt - Date.now(), sprintPhase) : null;
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
  if (window.mukaOverlay?.sprintAction) {
    await window.mukaOverlay.sprintAction({ action: 'resume' }).catch(() => {});
  } else {
    await window.mukaOverlay?.setPrefs({ sprintEndsAt, sprintPausedRemainingMs: 0 }).catch(() => {});
  }
}

async function startBreak() {
  const started = startBreakSprint(Date.now());
  sprintEndsAt = started.sprintEndsAt;
  sprintPausedRemainingMs = 0;
  sprintPhase = started.sprintPhase;
  sprintActive = true;
  wasSprintActive = true;
  sprintBreakOfferUntil = 0;
  sprintChipText = formatSprintChipLabel(300_000, 'break');
  breakNudgeActive = false;
  setOneShot('stretch', 'happy', 2600);
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
  if (!focusMode && !isStreamMode && showBubble) {
    const now = performance.now();
    reactionKind = 'pet';
    reactionText = BREAK_LINES.start;
    reactionUntil = now + 2600;
  }
  if (window.mukaOverlay?.sprintAction) {
    await window.mukaOverlay.sprintAction({ action: 'break' }).catch(() => {});
  } else {
    await window.mukaOverlay?.setPrefs({ sprintEndsAt, sprintPausedRemainingMs: 0, sprintPhase }).catch(() => {});
  }
}

async function endSprint() {
  sprintEndsAt = 0;
  sprintPausedRemainingMs = 0;
  sprintPhase = 'focus';
  sprintActive = false;
  wasSprintActive = false;
  sprintBreakOfferUntil = 0;
  sprintChipText = null;
  sprintBannerUntil = 0;
  sprintChip.update(null, lastFrameData.pos);
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
  if (window.mukaOverlay?.sprintAction) {
    await window.mukaOverlay.sprintAction({ action: 'end' }).catch(() => {});
  } else {
    await window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPausedRemainingMs: 0, sprintPhase: 'focus' }).catch(() => {});
  }
}

function tossToy() {
  if (snap.lockedIn || exiting) return;
  const pos = lastFrameData.pos;
  const dir = pos.x > boundsW * 0.6 ? -1 : pos.x < boundsW * 0.4 ? 1 : lastFrameData.facing;
  const isYarn = rng() < 0.65;
  activeToy = {
    kind: isYarn ? 'yarn' : 'plane',
    x: Math.max(24, Math.min(boundsW - 24, pos.x + dir * 24)),
    y: Math.max(40, pos.y - 76),
    vx: dir * (isYarn ? 185 + rng() * 90 : 220 + rng() * 80),
    vy: isYarn ? -210 - rng() * 70 : -60 - rng() * 40,
    rot: 0,
    vrot: dir * 7,
    bats: 0,
    rewarded: false,
    expiresAt: performance.now() + 10_000,
  };
  burst('spark', activeToy.x, activeToy.y, 5);
  playFoley('thump', 0.35);
}

function stepActiveToy(dt: number, now: number) {
  if (!activeToy) return;
  if (snap.lockedIn || now >= activeToy.expiresAt) {
    activeToy = null;
    return;
  }
  const fy = floorY() - 8;
  if (activeToy.kind === 'yarn') {
    activeToy.vy += 680 * dt;
    activeToy.x += activeToy.vx * dt;
    activeToy.y += activeToy.vy * dt;
    activeToy.vx *= Math.pow(0.92, dt * 60);
    activeToy.rot += (activeToy.vx * 0.045) * dt;
    if (activeToy.y >= fy) {
      activeToy.y = fy;
      if (Math.abs(activeToy.vy) > 45) {
        activeToy.vy = -activeToy.vy * 0.68;
      } else {
        activeToy.vy = 0;
      }
      activeToy.vx *= 0.88;
    }
  } else {
    // Gliding paper airplane swoop
    activeToy.vy += 150 * dt;
    activeToy.x += activeToy.vx * dt;
    activeToy.y += activeToy.vy * dt + Math.sin(now * 0.008) * 18 * dt;
    activeToy.vx *= Math.pow(0.985, dt * 60);
    activeToy.rot = Math.atan2(activeToy.vy, activeToy.vx);
    if (activeToy.y >= fy) {
      activeToy.y = fy;
      activeToy.vy = 0;
      activeToy.vx *= 0.84;
    }
  }
  if (activeToy.x < 18) {
    activeToy.x = 18;
    activeToy.vx = Math.abs(activeToy.vx) * 0.78;
  } else if (activeToy.x > boundsW - 18) {
    activeToy.x = boundsW - 18;
    activeToy.vx = -Math.abs(activeToy.vx) * 0.78;
  }
}

function setOneShot(pose: PoseId | null, expr: ExprId | null, durationMs = 3000) {
  oneShotPose = pose;
  oneShotExpr = expr;
  oneShotUntil = performance.now() + durationMs;
}

function stateToReplayPose(state: string): { pose: PoseId; expr: ExprId } {
  switch (state) {
    case 'coding':
      return { pose: 'type', expr: 'focused' };
    case 'reading':
      return { pose: 'read', expr: 'focused' };
    case 'thinking':
      return { pose: 'think', expr: 'focused' };
    case 'running':
      return { pose: 'terminal', expr: 'focused' };
    case 'analyzing':
      return { pose: 'inspect', expr: 'focused' };
    case 'error':
      return { pose: 'flustered', expr: 'error' };
    case 'celebrating':
      return { pose: 'cheer', expr: 'happy' };
    case 'sleeping':
      return { pose: 'sleep', expr: 'sleep' };
    default:
      return { pose: 'sip', expr: 'default' };
  }
}

function syncBabiesFromSnapshot(next: PetSnapshot) {
  const incoming = next.babies || {};
  const liveIds = new Set<string>();
  const deskY = floorY();
  const originX = lastFrameData
    ? Math.max(40, Math.min(boundsW - 40, lastFrameData.pos.x))
    : boundsW / 2;
  const origin = { x: originX, y: deskY };
  const newlySpawned: BabyActor[] = [];

  for (const [childId, rec] of Object.entries(incoming)) {
    if (!rec || rec.phase === 'home' || rec.phase === 'done') continue;
    liveIds.add(childId);
    const existing = babyActors.get(childId);
    if (!existing) {
      sentBabyHomeIds.delete(childId);
      const created = createBabyActor(
        childId,
        rec.label || rec.role || 'agent',
        origin,
        rec.state || 'thinking',
        {
          kind: rec.kind ?? 'subagent',
          role: rec.role,
          workerStatus: rec.workerStatus,
          detail: rec.detail,
          resultStatus: rec.resultStatus,
          recalled: Boolean(rec.recalled),
        }
      );
      if (rec.phase === 'returning') {
        created.phase = 'returning';
      } else if (rec.phase === 'working' && created.kind === 'swarm' && !rec.recalled) {
        created.phase = 'working';
      }
      babyActors.set(childId, created);
      newlySpawned.push(created);
    } else if (rec.recalled && (existing.phase === 'returning' || existing.phase === 'handoff' || isBabyFinished(existing))) {
      sentBabyHomeIds.delete(childId);
      const rehatched = rehatchBaby(existing, origin, {
        state: rec.state || existing.state,
        workerStatus: rec.workerStatus ?? existing.workerStatus,
        detail: rec.detail ?? existing.detail,
        recalled: true,
      });
      babyActors.set(childId, rehatched);
      newlySpawned.push(rehatched);
    } else {
      existing.label = rec.label || existing.label;
      existing.state = rec.state || existing.state;
      if (rec.kind) existing.kind = rec.kind;
      if (rec.workerStatus) existing.workerStatus = rec.workerStatus;
      if (rec.detail !== undefined) existing.detail = rec.detail;
      if (rec.resultStatus) existing.resultStatus = rec.resultStatus;
      if (rec.recalled !== undefined) existing.recalled = Boolean(rec.recalled);
      if (
        rec.phase === 'returning' &&
        existing.phase !== 'returning' &&
        existing.phase !== 'handoff' &&
        !isBabyFinished(existing)
      ) {
        existing.phase = 'returning';
        existing.carryingScroll = false;
      }
    }
  }

  for (const [id, oldBaby] of Array.from(babyActors.entries())) {
    if (!liveIds.has(id)) {
      if (!isBabyFinished(oldBaby)) {
        burst('spark', oldBaby.pos.x, oldBaby.pos.y - 12, 6);
      }
      babyActors.delete(id);
    }
  }

  // Only assign stations when a new/rehatched baby joins or lacks a valid station; never clobber settled stations.
  const needStation = newlySpawned.length > 0 || Array.from(babyActors.values()).some((b) => typeof b.stationX !== 'number');
  if (needStation && babyActors.size > 0) {
    const eff = getEffectiveLayout(Date.now());
    const avoid = eff?.chatInput ? [eff.chatInput] : undefined;
    assignBabyStations(
      Array.from(babyActors.values()),
      origin,
      { w: boundsW, h: boundsH },
      avoid,
      deskY
    );
  }
}

function recordActivitySample(ts = Date.now()) {
  const last = activeEventTimes.length ? activeEventTimes[activeEventTimes.length - 1] : 0;
  // Bucket to 1 sample per 15s and prune >12h so heavy sessions never drop the start of a 90m run.
  if (ts - last >= 15_000) {
    activeEventTimes.push(ts);
  }
  const cutoff = ts - 12 * 60 * 60 * 1000;
  while (activeEventTimes.length > 0 && activeEventTimes[0] < cutoff) {
    activeEventTimes.shift();
  }
}

function evaluateWellbeing(wallNow: number) {
  if (wallNow - lastWellbeingCheckAt < 5000) return;
  lastWellbeingCheckAt = wallNow;
  const activeMins = activeMinutesFrom(activeEventTimes, wallNow);
  const w = wellbeing(new Date(wallNow), activeMins, lastBreakNudgeAt, breakSnoozeUntil);
  if (w.blanket !== blanketActive) {
    blanketActive = w.blanket;
    renderer.setOutfit?.(effectiveOutfit());
  }
  if (w.nudge && breakNudgesEnabled && !focusMode && !sprintActive && !isStreamMode && !breakNudgeActive) {
    breakNudgeActive = true;
    lastBreakNudgeAt = wallNow;
    maybeSpeak('stretch break time', 'nene', false);
  }
}
let customAnchor: Vec | null = null;
let uiaLayout: NamedRects | null = null;
let calibratedLayout: CalibratedLayout | null = null;
let lastUiaMatchAt = 0;
let firstVisibleAt = 0;
let lastLayoutSig = '';
let lastFileWorkItem: WorkItem | null = null;
let lastStopAt = 0;
const UIA_FALLBACK_MS = 10_000;

const calibration = createCalibrationUi({
  getBounds: () => ({ width: boundsW, height: boundsH }),
  onCaptureChange: (capturing) => {
    window.mukaOverlay?.setCalibrating?.(capturing);
    setClickThrough(!capturing);
  },
  onSave: async (nextLayout) => {
    calibratedLayout = nextLayout;
    rebuildSurfaces();
    await window.mukaOverlay?.setPrefs({ layout: nextLayout }).catch(() => {});
  },
});

let exiting = false;
let exitFadeTimer: number | null = null;
function cancelExitTimer() {
  if (exitFadeTimer !== null) {
    window.clearTimeout(exitFadeTimer);
    exitFadeTimer = null;
  }
}

let snap: OverlaySnapshot = {
  now: Date.now(),
  state: 'idle',
  lockedIn: false,
  detail: 'strolling across Antigravity...',
  reasoning: '',
  tool: '',
  reaction: null,
  stats: { affection: 74, energy: 86, xp: 0, level: 1, nextLevelXp: 100 },
};

let lastReactionTs = 0;
let reactionKind: 'pet' | 'muka' | 'snack' | 'intro' | null = null;
let reactionUntil = 0;
let reactionText = '';
let hasPlayedSessionIntro = false;
let lastIntroPhase: IntroPhase | null = null;

// Pointer, drag & politeness tracking
let ignoringMouse = true;
let cursor: Vec | null = null;
let cursorMovedMs = 10_000;
let hoverMs = 0;
let pendingDrag = false;
let isDragging = false;
let dragMoved = false;
let dragStart: Vec = { x: 0, y: 0 };
let dragOffset: Vec = { x: 0, y: 0 };
let dragSamples: DragSample[] = [];
let mukaMouseDown = false;
let babyMouseDownId: string | null = null;
let babyMouseDownPos: Vec = { x: 0, y: 0 };
let dragStartedAt = 0;
let zeroButtonMoves = 0;
let lastSentActorBox: Box | null = null;

// Debug controls (MUKA_DEBUG=1)
const behaviorIds = brain.getBehaviorIds();
let debugBehaviorIdx = -1;
let debugForcedId: string | null = null;
let showDebugSurfaces = false;
let debugBadge: HTMLElement | null = null;
let appliedForceId: string | null = null;

// Particles
const particles: Particle[] = [];
let lastSpawn = 0;

function setClickThrough(ignore: boolean, force = false) {
  if (isStreamMode) return;
  const want = pendingDrag || isDragging || mukaMouseDown ? false : ignore;
  // Main may keep input enabled (grab zone) even when we prefer click-through, so only main's
  // sync is allowed to drop the capture surface.
  if (!want) document.body.classList.add('capture-surface');
  if (!force && ignoringMouse === want) return;
  ignoringMouse = want;
  window.mukaOverlay?.setIgnoreMouse(want);
}

function floorY(): number {
  const floor = surfaces.find((s) => s.kind === 'floor');
  return floor ? floor.a.y : Math.max(ACTOR_BOX.height + 20, boundsH - STATUS_BAR_CLEARANCE);
}

function clampPosToWindow(p: Vec): Vec {
  const halfW = ACTOR_BOX.halfW * avatarScale;
  return {
    x: Math.max(halfW, Math.min(boundsW - halfW, p.x)),
    y: Math.max(32, Math.min(floorY(), p.y)),
  };
}

function scaledActorHitBox(frame: ActorFrame, pad = 0): Box {
  const base = actorHitBox(frame, 0);
  if (avatarScale === 1) {
    return pad === 0
      ? base
      : { x: base.x - pad, y: base.y - pad, width: base.width + pad * 2, height: base.height + pad * 2 };
  }
  const ax = frame.pos.x;
  const ay = frame.pos.y;
  const x0 = ax + (base.x - ax) * avatarScale - pad;
  const y0 = ay + (base.y - ay) * avatarScale - pad;
  const w = base.width * avatarScale + pad * 2;
  const h = base.height * avatarScale + pad * 2;
  return { x: x0, y: y0, width: w, height: h };
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(boundsW * dpr));
  canvas.height = Math.max(1, Math.floor(boundsH * dpr));
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function syncBrainForce() {
  if (transferPhase !== 'idle' || brain.isTransferActive()) return;
  const activeBehavior = lastFrameData ? lastFrameData.behavior : '';
  const shouldAllowFlee = !focusMode && (hoverMs > FLEE_HOVER_MS || activeBehavior === 'flee-cursor');
  const holdBreak = sprintActive && sprintPhase === 'break' && !snap.lockedIn;
  const holdFocus = focusMode && !snap.lockedIn && !snap.awaitingApproval;
  const holdIdle = !roamEnabled && !snap.lockedIn && snap.state === 'idle' && !shouldAllowFlee && !isFocusSprintActive();
  const nextForce = debugForcedId ?? (holdFocus || holdBreak || holdIdle ? 'sip' : null);
  if (nextForce !== appliedForceId) {
    appliedForceId = nextForce;
    brain.forceBehavior(nextForce);
  }
}

function syncActorBoxToMain(frame: ActorFrame) {
  if (isStreamMode) return;
  const next = scaledActorHitBox(frame, 14);
  if (
    lastSentActorBox &&
    Math.abs(next.x - lastSentActorBox.x) < 6 &&
    Math.abs(next.y - lastSentActorBox.y) < 6 &&
    Math.abs(next.width - lastSentActorBox.width) < 6 &&
    Math.abs(next.height - lastSentActorBox.height) < 6
  ) {
    return;
  }
  lastSentActorBox = next;
  window.mukaOverlay?.setActorBox?.(next);
}

// Must match main's zone: renderer box pad 14 + main exit margin 12, so any press main lets through grabs her.
const GRAB_PAD = 26;
const HOVER_PAD = 14;

function resolveActorHit(pt: Vec): 'nene' | 'muka' | null {
  const raw = renderer.hitTest(pt);
  if (raw) return raw;
  return isPointInBox(pt, scaledActorHitBox(lastFrameData, HOVER_PAD)) || (avatarScale === 1 && isPointOnNene(pt, lastFrameData, HOVER_PAD))
    ? 'nene'
    : null;
}

function resolveBabyHit(pt: Vec): BabyActor | null {
  if (babyActors.size === 0) return null;
  const hitId = renderer.hitTestBaby?.(pt.x, pt.y) ?? hitTestBabyList(Array.from(babyActors.values()), pt.x, pt.y);
  if (!hitId) return null;
  const found = babyActors.get(hitId) ?? null;
  return found && !isBabyFinished(found) ? found : null;
}

function findBabyFromPill(pill: HTMLElement | null): BabyActor | null {
  if (!pill || pill.classList.contains('baby-overflow')) return null;
  const byId = pill.dataset.babyId ? babyActors.get(pill.dataset.babyId) : undefined;
  if (byId && !isBabyFinished(byId)) return byId;
  const labelText = (pill.textContent || '').trim().toLowerCase();
  for (const b of babyActors.values()) {
    if (isBabyFinished(b)) continue;
    const badgeCombo = `${b.roleBadge} · ${b.label}`.toLowerCase();
    if (
      b.label.toLowerCase() === labelText ||
      b.roleBadge.toLowerCase() === labelText ||
      badgeCombo === labelText
    ) {
      return b;
    }
  }
  return null;
}

let sawDownSinceUp = false;
let orphanUp = false;

let cachedBubbleW = 248;
let cachedBubbleH = 72;
let cachedBubbleLeft = 0;
let cachedBubbleTop = 0;
let cachedStackW = 300;
let cachedStackH = 120;
let cachedWorkStackLeft = 0;
let cachedWorkStackTop = 0;
let cachedFirstCardW = 0;
let cachedFirstCardH = 0;
let cachedFirstCardId: string | null = null;
let cachedCtxWarnBox: { x: number; y: number; w: number; h: number } | null = null;
let cachedCtxWarnW = 68;
let cachedCtxWarnH = 20;
let lastInteractiveBoxesSig = '';

// Dirty-check caches for zero-thrash bubble & work-stack updates in 60fps tick
let lastBubbleHidden = true;
let lastBubbleActionsHidden = true;
let lastBubbleApproval = '';
let lastBubbleState = '';
let lastBubbleTag = '';
let lastBubbleBody = '';
let lastBubbleSubHidden = true;
let lastBubbleSubText = '';
let lastBubbleSubOpenable = '';
let lastBubbleSubTitle = '';
let lastBubbleBelow = false;
let lastBubblePosX = Number.NaN;
let lastBubblePosY = Number.NaN;
let lastBubbleTailX = Number.NaN;
let lastWorkStackVis = '';
let lastWorkStackX = Number.NaN;
let lastWorkStackY = Number.NaN;
let lastCtxWarnHidden = true;
let lastCtxWarnText = '';
let lastCtxWarnLevel = '';
let lastCtxWarnX = Number.NaN;
let lastCtxWarnY = Number.NaN;

function refreshFirstCardMetrics() {
  const firstCard = workStack.firstElementChild as HTMLElement | null;
  if (!firstCard) {
    cachedFirstCardW = 0;
    cachedFirstCardH = 0;
    cachedFirstCardId = null;
    return;
  }
  cachedFirstCardId = firstCard.dataset.id || null;
  const r = firstCard.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) {
    cachedFirstCardW = r.width;
    cachedFirstCardH = r.height;
  }
}

if (typeof ResizeObserver === 'function') {
  const layoutObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const box = entry.borderBoxSize?.[0];
      const w = box ? box.inlineSize : entry.contentRect.width;
      const h = box ? box.blockSize : entry.contentRect.height;
      if (entry.target === bubble) {
        if (w > 0) cachedBubbleW = w;
        if (h > 0) cachedBubbleH = h;
      } else if (entry.target === workStack) {
        if (w > 0) cachedStackW = w;
        if (h > 0) cachedStackH = h;
        const firstCard = workStack.firstElementChild as HTMLElement | null;
        cachedFirstCardId = firstCard?.dataset.id || null;
        if (firstCard && firstCard.offsetWidth > 0) {
          cachedFirstCardW = firstCard.offsetWidth;
          cachedFirstCardH = firstCard.offsetHeight;
        }
      } else if (ctxWarnPill && entry.target === ctxWarnPill) {
        if (w > 0) cachedCtxWarnW = w;
        if (h > 0) cachedCtxWarnH = h;
      }
    }
  });
  layoutObserver.observe(bubble);
  layoutObserver.observe(workStack);
  if (ctxWarnPill) layoutObserver.observe(ctxWarnPill);
}

function pointInSimpleBox(pt: Vec, b: { x: number; y: number; w: number; h: number } | null): boolean {
  if (!b || b.w <= 0 || b.h <= 0) return false;
  return pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h;
}

function collectInteractiveBoxes(): Array<{ id: string; x: number; y: number; w: number; h: number }> {
  const boxes: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
  if (!bubble.hidden && cachedBubbleW > 0 && cachedBubbleH > 0) {
    boxes.push({
      id: 'bubble',
      x: Math.round(cachedBubbleLeft),
      y: Math.round(cachedBubbleTop),
      w: Math.round(cachedBubbleW),
      h: Math.round(cachedBubbleH),
    });
  }
  if (lastWorkStackVis === 'visible' && hasVisibleWorkCards() && cachedStackW > 0 && cachedStackH > 0) {
    boxes.push({
      id: 'work-stack',
      x: Math.round(cachedWorkStackLeft),
      y: Math.round(cachedWorkStackTop),
      w: Math.round(cachedStackW),
      h: Math.round(cachedStackH),
    });
  }
  const recapBox = recapPill.getBox();
  if (recapBox) {
    boxes.push({ id: 'recap', ...recapBox });
  }
  const sprintBox = sprintChip.getBox();
  if (sprintBox) {
    boxes.push({ id: 'sprint', ...sprintBox });
  }
  if (cachedCtxWarnBox) {
    boxes.push({ id: 'ctx-warn', ...cachedCtxWarnBox });
  }
  if (babyCtxMenu && !babyCtxMenu.hidden) {
    const bw = babyCtxMenu.offsetWidth || 204;
    const bh = babyCtxMenu.offsetHeight || 110;
    const bx = Number.parseFloat(babyCtxMenu.style.left) || 0;
    const by = Number.parseFloat(babyCtxMenu.style.top) || 0;
    boxes.push({ id: 'baby-menu', x: Math.round(bx), y: Math.round(by), w: Math.round(bw), h: Math.round(bh) });
  }
  if (babyActors.size > 0) {
    for (const b of babyActors.values()) {
      if (isBabyFinished(b) || b.phase === 'away') continue;
      boxes.push({
        id: `baby:${b.id}`,
        x: Math.round(b.pos.x - 48),
        y: Math.round(b.pos.y - 48),
        w: 96,
        h: 56,
      });
    }
  }
  return boxes;
}

function syncInteractiveBoxesToMain() {
  if (isStreamMode || !window.mukaOverlay?.setInteractiveBoxes) return;
  const boxes = collectInteractiveBoxes();
  const sig = boxes.map((b) => `${b.id}:${b.x},${b.y},${b.w},${b.h}`).join('|');
  if (sig === lastInteractiveBoxesSig) return;
  lastInteractiveBoxesSig = sig;
  window.mukaOverlay.setInteractiveBoxes(boxes);
}

function isPointOverInteractiveOverlay(pt: Vec): boolean {
  const boxes = collectInteractiveBoxes();
  for (const b of boxes) {
    if (pointInSimpleBox(pt, b)) return true;
  }
  return false;
}

function syncHoverInteraction(pt: Vec | null) {
  if (calibration.isActive() || !ctxMenu.hidden || (babyCtxMenu && !babyCtxMenu.hidden) || timeline.isOpen()) {
    if (document.body.style.cursor !== '') document.body.style.cursor = '';
    setClickThrough(false);
    return;
  }
  if (pendingDrag || isDragging || mukaMouseDown || babyMouseDownId) {
    setClickThrough(false);
    return;
  }
  if (!pt) {
    if (document.body.style.cursor !== '') document.body.style.cursor = '';
    setClickThrough(true);
    return;
  }
  const babyHit = resolveBabyHit(pt);
  const hit = babyHit ? null : resolveActorHit(pt);
  const overInteractive = Boolean(babyHit || hit || isPointOverInteractiveOverlay(pt));
  const nextCursor = babyHit ? 'pointer' : hit === 'nene' ? 'grab' : hit === 'muka' ? 'pointer' : '';
  if (document.body.style.cursor !== nextCursor) {
    document.body.style.cursor = nextCursor;
  }
  setClickThrough(!overInteractive);
}

function updateActiveDrag(pt: Vec) {
  if (!pendingDrag && !isDragging) return;
  setClickThrough(false);
  if (!isDragging && Math.hypot(pt.x - dragStart.x, pt.y - dragStart.y) > 4) {
    isDragging = true;
    dragMoved = true;
    mukaMouseDown = false;
    document.body.classList.add('is-dragging');
  }
  if (isDragging) {
    document.body.style.cursor = 'grabbing';
    const clamped = clampPosToWindow({
      x: pt.x + dragOffset.x,
      y: pt.y + dragOffset.y,
    });
    brain.setHeld(clamped);
    dragSamples.push({ t: performance.now(), x: clamped.x, y: clamped.y });
    if (dragSamples.length > 24) dragSamples.shift();
  }
}

function cancelActivePointer() {
  const wasHeld = isDragging || brain.getBody().mode === 'held';
  pendingDrag = false;
  isDragging = false;
  dragMoved = false;
  mukaMouseDown = false;
  dragSamples = [];
  document.body.classList.remove('is-dragging');
  window.mukaOverlay?.setDragging?.(false);
  if (wasHeld) {
    brain.fling({ x: 0, y: 0 });
  }
  setClickThrough(true);
}

const MAX_PARTICLES = 120;

function burst(kind: Particle['kind'], x: number, y: number, count: number) {
  if (!isOverlayVisible || exiting) return;
  const palette = ['#D9A45B', '#C97A5C', '#7EA88C', '#E9DEC9'];
  for (let i = 0; i < count; i++) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const spd = kind === 'confetti' ? 45 + Math.random() * 60 : 22 + Math.random() * 32;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 30,
      life: 0,
      maxLife: kind === 'confetti' ? 1.3 + Math.random() * 0.5 : 0.9 + Math.random() * 0.4,
      size: kind === 'heart' ? 8 + Math.random() * 3 : 4 + Math.random() * 3,
      color: kind === 'heart' ? '#DF7E78' : kind === 'sweat' ? '#8CA8C8' : palette[i % palette.length],
      kind,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 6,
    });
  }
}

function updateRecapPill(frame: ActorFrame, bubbleTop?: number, bubbleHeight = 72, belowActor = false) {
  if (!recapPill.visible()) return;
  if (focusMode || exiting || snap.lockedIn || sprintActive) {
    recapPill.hide();
    return;
  }
  const hasStack = lastWorkStackVis === 'visible' && hasVisibleWorkCards();
  let anchorY = frame.bubbleAnchor.y;
  if (hasStack) {
    anchorY = belowActor ? cachedWorkStackTop + (cachedStackH || 120) : cachedWorkStackTop;
  } else if (!bubble.hidden && typeof bubbleTop === 'number') {
    anchorY = belowActor ? bubbleTop + bubbleHeight : bubbleTop;
  }
  recapPill.position({ x: frame.bubbleAnchor.x, y: anchorY }, { w: boundsW, h: boundsH }, !belowActor);
}

function updateCtxWarnPill(frame: ActorFrame, sprintChipVisible: boolean) {
  if (!ctxWarnPill) return;
  const pct = snap.usage?.contextLeftPct;
  const show =
    !focusMode &&
    !exiting &&
    !isStreamMode &&
    typeof pct === 'number' &&
    Number.isFinite(pct) &&
    pct < 20;
  if (!show) {
    if (!lastCtxWarnHidden) {
      lastCtxWarnHidden = true;
      ctxWarnPill.hidden = true;
      cachedCtxWarnBox = null;
    }
    return;
  }
  const roundedPct = Math.max(0, Math.round(pct));
  const text = `ctx ${roundedPct}%`;
  const level = roundedPct < 10 ? 'low' : 'warn';
  if (lastCtxWarnHidden) {
    lastCtxWarnHidden = false;
    ctxWarnPill.hidden = false;
  }
  if (text !== lastCtxWarnText) {
    lastCtxWarnText = text;
    ctxWarnPill.textContent = text;
  }
  if (level !== lastCtxWarnLevel) {
    lastCtxWarnLevel = level;
    ctxWarnPill.dataset.level = level;
  }
  const w = cachedCtxWarnW || 68;
  const h = cachedCtxWarnH || 20;
  const offsetX = sprintChipVisible ? 44 : 0;
  const left = Math.round(Math.max(8, Math.min(boundsW - w - 8, frame.pos.x + offsetX - w / 2)));
  const top = Math.round(Math.max(8, Math.min(boundsH - h - 6, frame.pos.y + 4)));
  if (left !== lastCtxWarnX || top !== lastCtxWarnY) {
    lastCtxWarnX = left;
    lastCtxWarnY = top;
    ctxWarnPill.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }
  cachedCtxWarnBox = { x: left, y: top, w, h };
}

function setBubbleHidden(hidden: boolean) {
  if (hidden !== lastBubbleHidden) {
    lastBubbleHidden = hidden;
    bubble.hidden = hidden;
  }
}

function setBubbleActionsHidden(hidden: boolean) {
  if (hidden !== lastBubbleActionsHidden) {
    lastBubbleActionsHidden = hidden;
    bubbleActions.hidden = hidden;
  }
}

function setBubbleSub(hidden: boolean, text = '', openable = false, title = '') {
  if (hidden !== lastBubbleSubHidden) {
    lastBubbleSubHidden = hidden;
    bubbleSub.hidden = hidden;
  }
  const opStr = openable ? 'true' : 'false';
  if (opStr !== lastBubbleSubOpenable) {
    lastBubbleSubOpenable = opStr;
    bubbleSub.dataset.openable = opStr;
  }
  if (title !== lastBubbleSubTitle) {
    lastBubbleSubTitle = title;
    bubbleSub.title = title;
  }
  if (!hidden && text !== lastBubbleSubText) {
    lastBubbleSubText = text;
    bubbleSub.textContent = text;
  }
}

function updateBubble(now: number, frame: ActorFrame) {
  const awaitingApproval = Boolean(snap.awaitingApproval);
  if (exiting || (focusMode && !awaitingApproval)) {
    setBubbleHidden(true);
    setBubbleActionsHidden(true);
    positionWorkStack(frame);
    updateRecapPill(frame);
    return;
  }

  const waitingOnTeam = isWaitingOnTeam(snap);
  const workingCount = countWorkingBabies(snap);
  const trulyAllDone = isTrulyAllDone(snap);
  const focusSprint = isFocusSprintActive();
  const showSprintStart =
    focusSprint && now < sprintBannerUntil && reactionText === sprintStartLine(sprintPreset) && showBubble && !isStreamMode;
  const hasReaction = focusSprint ? showSprintStart : now < reactionUntil && Boolean(reactionText);
  const showNudge =
    !focusSprint && !awaitingApproval && !hasReaction && breakNudgeActive && breakNudgesEnabled && !isStreamMode;
  const showForTask = focusSprint
    ? awaitingApproval || (showBubble && snap.state === 'error')
    : awaitingApproval ||
      (showBubble && (snap.lockedIn || waitingOnTeam || trulyAllDone || snap.state === 'error'));

  if (!hasReaction && !showForTask && !showNudge) {
    setBubbleHidden(true);
    setBubbleActionsHidden(true);
    positionWorkStack(frame);
    updateRecapPill(frame, undefined, 72, frame.bubbleAnchor.y > frame.pos.y);
    return;
  }

  setBubbleHidden(false);
  setBubbleActionsHidden(!showNudge);
  const approvalStr = awaitingApproval ? 'true' : 'false';
  if (approvalStr !== lastBubbleApproval) {
    lastBubbleApproval = approvalStr;
    bubble.dataset.approval = approvalStr;
  }

  const stepCount = Array.isArray(snap.turnDots) ? snap.turnDots.length : 0;
  let nextState = 'idle';
  let nextTag = '';
  let nextBody = '';

  if (awaitingApproval) {
    nextState = 'running';
    nextTag = bubbleHead(snap, stepCount);
    nextBody = 'antigravity needs your ok';
    const pendingCmd = isStreamMode
      ? ''
      : snap.commands?.[0]?.command || snap.work?.find((w) => w.kind === 'command')?.command || snap.detail || '';
    setBubbleSub(!pendingCmd, pendingCmd, false, '');
  } else if (showNudge) {
    nextState = 'idle';
    nextTag = 'break nudge';
    nextBody = '90 minutes straight at the desk... stretch your shoulders for a minute?';
    setBubbleSub(true);
  } else if (hasReaction) {
    nextState = 'celebrating';
    nextTag = 'nene & muka';
    nextBody = reactionText;
    setBubbleSub(true);
  } else if (waitingOnTeam) {
    nextState = 'delegating';
    nextTag = STATE_LABELS.delegating;
    nextBody = formatWaitingOnCopies(workingCount);
    const ctxHint = contextBubbleHint(snap.context, isStreamMode);
    setBubbleSub(!ctxHint, ctxHint, false, '');
  } else {
    nextState = snap.state;
    nextTag = bubbleHead(snap, stepCount);
    if (isStreamMode) {
      nextBody = STATE_LABELS[snap.state] || snap.state;
      const safeCtx = contextBubbleHint(snap.context, true);
      setBubbleSub(!safeCtx, safeCtx, false, '');
    } else {
      const primaryReason = snap.reasoning?.trim() || snap.detail;
      const shownReason =
        narrationMode === 'cozy'
          ? (!snap.reasoning?.trim() && cachedContextLine) || narrateDetail('cozy', snap.state, primaryReason, snap.tool)
          : primaryReason;
      nextBody = shownReason;
      maybeSpeak(shownReason, 'nene', true);
      if (snap.activeFile?.fullPath) {
        const lbl = formatFileLabel(snap.activeFile.file, snap.activeFile.line);
        setBubbleSub(false, `${lbl} ↗`, true, `open ${snap.activeFile.fullPath}:${snap.activeFile.line || 1}`);
      } else if (snap.reasoning && snap.detail && snap.detail !== primaryReason) {
        setBubbleSub(false, snap.detail, false, '');
      } else {
        const ctxHint = contextBubbleHint(snap.context, false);
        setBubbleSub(!ctxHint, ctxHint, false, '');
      }
    }
  }

  if (nextState !== lastBubbleState) {
    lastBubbleState = nextState;
    bubble.dataset.state = nextState;
  }
  if (nextTag !== lastBubbleTag) {
    lastBubbleTag = nextTag;
    bubbleTag.textContent = nextTag;
  }
  if (nextBody !== lastBubbleBody) {
    lastBubbleBody = nextBody;
    bubbleBody.textContent = nextBody;
  }

  const bw = cachedBubbleW || 248;
  const bh = cachedBubbleH || 72;
  const ax = frame.bubbleAnchor.x;
  const ay = frame.bubbleAnchor.y;
  const clampedLeft = Math.round(Math.max(10, Math.min(boundsW - bw - 10, ax - bw / 2)));
  const belowActor = ay > frame.pos.y;
  if (belowActor !== lastBubbleBelow) {
    lastBubbleBelow = belowActor;
    bubble.classList.toggle('below', belowActor);
  }
  const rawTop = belowActor ? ay : ay - bh - 8;
  const top = Math.round(Math.max(10, Math.min(boundsH - bh - 10, rawTop)));
  cachedBubbleLeft = clampedLeft;
  cachedBubbleTop = top;

  if (clampedLeft !== lastBubblePosX || top !== lastBubblePosY) {
    lastBubblePosX = clampedLeft;
    lastBubblePosY = top;
    bubble.style.transform = `translate3d(${clampedLeft}px, ${top}px, 0)`;
  }

  const tailOffset = Math.round(Math.max(18, Math.min(bw - 18, ax - clampedLeft)));
  if (tailOffset !== lastBubbleTailX) {
    lastBubbleTailX = tailOffset;
    bubbleTail.style.left = `${tailOffset}px`;
  }

  positionWorkStack(frame, top, bh, belowActor);
  updateRecapPill(frame, top, bh, belowActor);
}

function positionWorkStack(frame: ActorFrame, bubbleTop?: number, bubbleHeight = 72, belowActor = false) {
  if (focusMode || exiting || !hasVisibleWorkCards()) {
    if (lastWorkStackVis !== 'hidden') {
      lastWorkStackVis = 'hidden';
      workStack.style.visibility = 'hidden';
    }
    return;
  }
  if (lastWorkStackVis !== 'visible') {
    lastWorkStackVis = 'visible';
    workStack.style.visibility = 'visible';
  }
  const sw = cachedStackW || Math.min(300, Math.max(160, boundsW - 20));
  const sh = cachedStackH || 120;
  let left = Math.round(Math.max(10, Math.min(boundsW - sw - 10, frame.bubbleAnchor.x - sw / 2)));
  let rawTop: number;
  if (belowActor) {
    rawTop = typeof bubbleTop === 'number' && !bubble.hidden ? bubbleTop + bubbleHeight + 8 : frame.bubbleAnchor.y + 8;
  } else {
    const anchorY = typeof bubbleTop === 'number' && !bubble.hidden ? bubbleTop - 8 : frame.bubbleAnchor.y - 12;
    rawTop = anchorY - sh;
    // If Nene is high in the viewport and the card would collide with the bubble, dock it beside the bubble instead.
    if (rawTop < 10 && typeof bubbleTop === 'number' && !bubble.hidden) {
      const bw = cachedBubbleW || 248;
      const rightSpace = boundsW - (cachedBubbleLeft + bw) - 10;
      const leftSpace = cachedBubbleLeft - 10;
      if (rightSpace >= sw + 10) {
        left = Math.round(cachedBubbleLeft + bw + 10);
        rawTop = bubbleTop;
      } else if (leftSpace >= sw + 10) {
        left = Math.round(cachedBubbleLeft - sw - 10);
        rawTop = bubbleTop;
      }
    }
  }
  const top = Math.round(Math.max(10, Math.min(boundsH - sh - 10, rawTop)));
  cachedWorkStackLeft = left;
  cachedWorkStackTop = top;
  if (left !== lastWorkStackX || top !== lastWorkStackY) {
    lastWorkStackX = left;
    lastWorkStackY = top;
    workStack.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }
}

function spawnSeasonalParticle(now: number) {
  if (!seasonalEnabled || focusMode || sprintActive || isStreamMode || reducedMotion || snap.lockedIn) {
    return;
  }
  if (now - lastSeasonalSpawnAt < 1700) return;
  let seasonalCount = 0;
  for (const p of particles) {
    if (p.kind === 'petal' || p.kind === 'firefly' || p.kind === 'maple' || p.kind === 'snow') {
      seasonalCount++;
    }
  }
  if (seasonalCount >= 12) return;
  lastSeasonalSpawnAt = now;

  const season = seasonOf(new Date());
  if (season === 'spring') {
    particles.push({
      x: Math.random() * boundsW,
      y: -8,
      vx: -10 - Math.random() * 14,
      vy: 18 + Math.random() * 14,
      life: 0,
      maxLife: 5.5 + Math.random() * 2.5,
      size: 4 + Math.random() * 2,
      color: '#E9B7C2',
      kind: 'petal',
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 2.4,
    });
  } else if (season === 'summer') {
    particles.push({
      x: 40 + Math.random() * Math.max(100, boundsW - 80),
      y: boundsH - 40 - Math.random() * Math.min(240, boundsH * 0.45),
      vx: (Math.random() - 0.5) * 14,
      vy: -6 - Math.random() * 8,
      life: 0,
      maxLife: 4.0 + Math.random() * 2.0,
      size: 2.5 + Math.random() * 1.4,
      color: '#E6D07C',
      kind: 'firefly',
    });
  } else if (season === 'autumn') {
    particles.push({
      x: Math.random() * boundsW,
      y: -10,
      vx: -14 - Math.random() * 16,
      vy: 20 + Math.random() * 14,
      life: 0,
      maxLife: 5.2 + Math.random() * 2.4,
      size: 5 + Math.random() * 2,
      color: Math.random() > 0.45 ? '#C97A5C' : '#D9A45B',
      kind: 'maple',
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 2.8,
    });
  } else {
    particles.push({
      x: Math.random() * boundsW,
      y: -6,
      vx: (Math.random() - 0.5) * 10,
      vy: 16 + Math.random() * 12,
      life: 0,
      maxLife: 6.0 + Math.random() * 2.5,
      size: 2.2 + Math.random() * 1.8,
      color: '#EAE3D4',
      kind: 'snow',
    });
  }
}

function spawnAmbientParticles(now: number, frame: ActorFrame) {
  if (focusMode || exiting || isFocusSprintActive()) return;
  spawnSeasonalParticle(now);
  const interval =
    snap.state === 'coding'
      ? 260
      : snap.state === 'running'
        ? 310
        : snap.state === 'celebrating'
          ? 240
          : snap.state === 'sleeping'
            ? 1200
            : snap.state === 'error'
              ? 520
              : 760;
  if (now - lastSpawn < interval) return;
  lastSpawn = now;

  if (frame.pose === 'walk' || frame.pose === 'run' || frame.pose === 'fall' || frame.pose === 'held') return;

  const x = frame.pos.x;
  const y = frame.pos.y;
  const facing = frame.facing;
  const sc = avatarScale;

  if (frame.pose === 'sip') {
    particles.push({
      x: x + (Math.random() - 0.5) * 10 * sc,
      y: y - 46 * sc,
      vx: (Math.random() - 0.5) * 6,
      vy: -16,
      life: 0,
      maxLife: 1.4,
      size: 4,
      color: 'rgba(233, 222, 201, 0.38)',
      kind: 'steam',
    });
  } else if (frame.pose === 'type') {
    const glyphs = ['{ }', '=>', '//', 'fn', '01'];
    particles.push({
      x: x + (Math.random() - 0.5) * 52 * sc,
      y: y - 42 * sc,
      vx: (Math.random() - 0.5) * 14,
      vy: -26 - Math.random() * 12,
      life: 0,
      maxLife: 1.05,
      size: 10,
      color: Math.random() > 0.5 ? '#D9A45B' : '#C97A5C',
      kind: 'glyph',
      text: glyphs[Math.floor(Math.random() * glyphs.length)],
    });
  } else if (frame.pose === 'terminal') {
    const glyphs = ['>_', 'ok', '0x'];
    particles.push({
      x: x + (Math.random() - 0.5) * 44 * sc,
      y: y - 46 * sc,
      vx: (Math.random() - 0.5) * 10,
      vy: -22,
      life: 0,
      maxLife: 1.0,
      size: 10,
      color: '#7EA88C',
      kind: 'glyph',
      text: glyphs[Math.floor(Math.random() * glyphs.length)],
    });
  } else if (frame.pose === 'think') {
    particles.push({
      x: x + facing * 28 * sc,
      y: y - 96 * sc,
      vx: facing * 6,
      vy: -15,
      life: 0,
      maxLife: 1.3,
      size: 11,
      color: '#89A3C7',
      kind: 'glyph',
      text: Math.random() > 0.5 ? '?' : '…',
    });
  } else if (frame.pose === 'inspect') {
    particles.push({
      x: x + facing * 18 * sc,
      y: y - 56 * sc,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1.0,
      size: 9,
      color: '#D9A45B',
      kind: 'ring',
    });
  } else if (frame.pose === 'flustered') {
    particles.push({
      x: x + 22 * sc,
      y: y - 92 * sc,
      vx: 10,
      vy: 16,
      life: 0,
      maxLife: 0.75,
      size: 5.5,
      color: '#8CA8C8',
      kind: 'sweat',
    });
  } else if (frame.pose === 'cheer') {
    const colors = ['#D9A45B', '#C97A5C', '#7EA88C', '#E9DEC9'];
    particles.push({
      x: x + (Math.random() - 0.5) * 76 * sc,
      y: y - 115 * sc,
      vx: (Math.random() - 0.5) * 24,
      vy: 14 + Math.random() * 18,
      life: 0,
      maxLife: 1.4,
      size: 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      kind: 'confetti',
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 6,
    });
  } else if (frame.pose === 'sleep') {
    particles.push({
      x: x + 18 * sc,
      y: y - 82 * sc,
      vx: 8,
      vy: -15,
      life: 0,
      maxLife: 1.9,
      size: 11,
      color: '#9BA3BA',
      kind: 'zzz',
      text: Math.random() > 0.5 ? 'z' : 'Z',
    });
  }
}

function drawDebugSurfaces() {
  fctx.save();
  fctx.lineWidth = 2;
  fctx.font = "600 10px 'JetBrains Mono', ui-monospace, monospace";
  for (const s of surfaces) {
    fctx.strokeStyle =
      s.kind === 'floor'
        ? '#7EA88C'
        : s.kind === 'ceiling'
          ? '#89A3C7'
          : s.kind === 'ledge'
            ? '#D9A45B'
            : '#C97A5C';
    fctx.beginPath();
    fctx.moveTo(s.a.x, s.a.y);
    fctx.lineTo(s.b.x, s.b.y);
    fctx.stroke();

    const mx = (s.a.x + s.b.x) / 2;
    const my = (s.a.y + s.b.y) / 2;
    fctx.fillStyle = fctx.strokeStyle;
    fctx.fillText(s.id, mx + 4, Math.max(12, my - 4));
  }
  fctx.restore();
}

function renderParticles(dt: number) {
  const hasDrawables = particles.length > 0 || Boolean(activeToy) || showDebugSurfaces;
  if (!hasDrawables) {
    if (canvasDirty) {
      fctx.clearRect(0, 0, boundsW, boundsH);
      canvasDirty = false;
    }
    return;
  }
  canvasDirty = true;
  fctx.clearRect(0, 0, boundsW, boundsH);
  if (showDebugSurfaces) {
    drawDebugSurfaces();
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (p.kind === 'leaf') {
      if (!leafAt) {
        particles.splice(i, 1);
        continue;
      }
      p.x = leafAt.x;
      p.y = leafAt.y;
      fctx.save();
      fctx.translate(p.x, p.y);
      fctx.rotate(-0.35);
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.ellipse(0, 0, p.size * 1.15, p.size * 0.65, 0, 0, Math.PI * 2);
      fctx.fill();
      fctx.strokeStyle = '#3D5A47';
      fctx.lineWidth = 1;
      fctx.beginPath();
      fctx.moveTo(-p.size * 0.9, 0);
      fctx.lineTo(p.size * 0.9, 0);
      fctx.stroke();
      fctx.restore();
      continue;
    }
    p.life += dt;
    if (p.life >= p.maxLife) {
      particles.splice(i, 1);
      continue;
    }
    const pr = p.life / p.maxLife;
    const alpha = pr < 0.15 ? pr / 0.15 : 1 - (pr - 0.15) / 0.85;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'confetti') p.vy += 45 * dt;
    if (p.kind === 'sweat') p.vy += 85 * dt;
    if (p.rot !== undefined && p.vrot !== undefined) p.rot += p.vrot * dt;

    fctx.save();
    fctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    if (p.kind === 'steam') {
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.arc(p.x + Math.sin(pr * 5) * 3, p.y, p.size * (0.7 + pr * 0.8), 0, Math.PI * 2);
      fctx.fill();
    } else if (p.kind === 'glyph' || p.kind === 'zzz') {
      fctx.fillStyle = p.color;
      fctx.font = `600 ${Math.round(p.size)}px 'JetBrains Mono', ui-monospace, monospace`;
      fctx.textAlign = 'center';
      fctx.fillText(p.text || '', p.x, p.y);
    } else if (p.kind === 'heart') {
      fctx.translate(p.x, p.y);
      fctx.fillStyle = p.color;
      const s = p.size * 0.45;
      fctx.beginPath();
      fctx.moveTo(0, s);
      fctx.bezierCurveTo(-s * 1.4, -s * 0.2, -s * 0.8, -s * 1.5, 0, -s * 0.4);
      fctx.bezierCurveTo(s * 0.8, -s * 1.5, s * 1.4, -s * 0.2, 0, s);
      fctx.fill();
    } else if (p.kind === 'spark') {
      fctx.translate(p.x, p.y);
      fctx.fillStyle = p.color;
      const s = p.size;
      fctx.beginPath();
      fctx.moveTo(0, -s);
      fctx.quadraticCurveTo(0, 0, s, 0);
      fctx.quadraticCurveTo(0, 0, 0, s);
      fctx.quadraticCurveTo(0, 0, -s, 0);
      fctx.quadraticCurveTo(0, 0, 0, -s);
      fctx.fill();
    } else if (p.kind === 'sweat') {
      fctx.translate(p.x, p.y);
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.moveTo(0, -p.size);
      fctx.quadraticCurveTo(p.size * 0.8, 0, 0, p.size * 0.8);
      fctx.quadraticCurveTo(-p.size * 0.8, 0, 0, -p.size);
      fctx.fill();
    } else if (p.kind === 'confetti') {
      fctx.translate(p.x, p.y);
      fctx.rotate(p.rot || 0);
      fctx.fillStyle = p.color;
      fctx.fillRect(-p.size * 0.7, -p.size * 0.4, p.size * 1.4, p.size * 0.8);
    } else if (p.kind === 'ring') {
      fctx.strokeStyle = p.color;
      fctx.lineWidth = 1.4;
      fctx.beginPath();
      fctx.arc(p.x, p.y, p.size + pr * 20, 0, Math.PI * 2);
      fctx.stroke();
    } else if (p.kind === 'plane') {
      fctx.translate(p.x, p.y);
      fctx.rotate(Math.atan2(p.vy, p.vx));
      fctx.fillStyle = '#EFE9DF';
      fctx.strokeStyle = '#141620';
      fctx.lineWidth = 1.2;
      fctx.beginPath();
      fctx.moveTo(11, 0);
      fctx.lineTo(-9, -6);
      fctx.lineTo(-5, 0);
      fctx.lineTo(-9, 6);
      fctx.closePath();
      fctx.fill();
      fctx.stroke();
    } else if (p.kind === 'petal') {
      fctx.translate(p.x + Math.sin(pr * 7) * 5, p.y);
      fctx.rotate(p.rot || 0);
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
      fctx.fill();
    } else if (p.kind === 'firefly') {
      const pulse = 0.45 + 0.55 * Math.sin(pr * Math.PI * 5);
      fctx.globalAlpha = Math.max(0, Math.min(1, alpha * pulse));
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.arc(p.x + Math.sin(pr * 6) * 4, p.y, p.size, 0, Math.PI * 2);
      fctx.fill();
    } else if (p.kind === 'maple') {
      fctx.translate(p.x + Math.sin(pr * 6) * 6, p.y);
      fctx.rotate(p.rot || 0);
      fctx.fillStyle = p.color;
      const s = p.size;
      fctx.beginPath();
      fctx.moveTo(0, -s);
      fctx.lineTo(s * 0.65, -s * 0.2);
      fctx.lineTo(s * 0.35, s * 0.7);
      fctx.lineTo(0, s * 0.35);
      fctx.lineTo(-s * 0.35, s * 0.7);
      fctx.lineTo(-s * 0.65, -s * 0.2);
      fctx.closePath();
      fctx.fill();
    } else if (p.kind === 'snow') {
      fctx.fillStyle = p.color;
      fctx.beginPath();
      fctx.arc(p.x + Math.sin(pr * 5) * 3, p.y, p.size, 0, Math.PI * 2);
      fctx.fill();
    }
    fctx.restore();
  }

  // Render active tossed desk toy (yarn ball or paper airplane)
  if (activeToy) {
    fctx.save();
    fctx.translate(activeToy.x, activeToy.y);
    fctx.rotate(activeToy.rot);
    if (activeToy.kind === 'yarn') {
      fctx.fillStyle = '#C97A5C';
      fctx.strokeStyle = '#141620';
      fctx.lineWidth = 1.6;
      fctx.beginPath();
      fctx.arc(0, 0, 8, 0, Math.PI * 2);
      fctx.fill();
      fctx.stroke();
      fctx.strokeStyle = '#E9DEC9';
      fctx.lineWidth = 1.1;
      fctx.beginPath();
      fctx.arc(0, 0, 5.2, -0.5, 1.4);
      fctx.moveTo(-5, -3);
      fctx.quadraticCurveTo(0, 1, 5, 4);
      fctx.stroke();
    } else {
      fctx.fillStyle = '#EFE9DF';
      fctx.strokeStyle = '#141620';
      fctx.lineWidth = 1.3;
      fctx.beginPath();
      fctx.moveTo(12, 0);
      fctx.lineTo(-9, -6);
      fctx.lineTo(-5, 0);
      fctx.lineTo(-9, 6);
      fctx.closePath();
      fctx.fill();
      fctx.stroke();
    }
    fctx.restore();
  }
}

function updateDebugBadge(frame: ActorFrame) {
  if (!isDebug) return;
  if (!debugBadge && (debugForcedId || showDebugSurfaces)) {
    debugBadge = document.createElement('div');
    debugBadge.className = 'debug-badge';
    document.body.appendChild(debugBadge);
  }
  if (!debugBadge) return;
  if (!debugForcedId && !showDebugSurfaces) {
    debugBadge.hidden = true;
    return;
  }
  debugBadge.hidden = false;
  const body = brain.getBody();
  debugBadge.textContent = `DEBUG · ${debugForcedId ? `forced:${debugForcedId}` : `auto:${frame.behavior}`} · pose:${frame.pose} · mode:${body.mode}${showDebugSurfaces ? ' · surfaces:ON' : ''}`;
}

// Seed initial floor position inside brain before first frame
let lastFrameData: ActorFrame = brain.tick(
  {
    now: 0,
    snap,
    body: {
      pos: { x: Math.max(120, boundsW - 140), y: floorY() },
      vel: { x: 0, y: 0 },
      mode: 'ground',
      surfaceId: 'floor',
      facing: -1,
    },
    surfaces,
    bounds: { w: boundsW, h: boundsH },
    cursor: null,
    cursorMovedMs: 10_000,
    hoverMs: 0,
    anchor: null,
    daypart: cachedDaypart,
    buffs,
    rng,
  },
  FIXED_DT
);

let lastFrameTime = performance.now();
let simNowMs = 0;
let accumulator = 0;
let rafId = 0;
// Start hidden until main sends muka:visibility(true) so 0 frames render while hidden (stream window starts visible).
let isOverlayVisible = isStreamMode;

function scheduleTick() {
  if (!isOverlayVisible || rafId) return;
  lastFrameTime = performance.now();
  rafId = requestAnimationFrame(tick);
}

function handleIntroPhaseTransition(frame: ActorFrame, now: number) {
  const phase = frame.introPhase ?? null;
  if (phase === lastIntroPhase) return;
  lastIntroPhase = phase;
  if (!phase) return;

  if (phase === 'peek') {
    if (!snap.lockedIn && showBubble && !focusMode) {
      reactionKind = 'intro';
      reactionText = INTRO_PEEK_LINES[Math.floor(rng() * INTRO_PEEK_LINES.length)];
      reactionUntil = now + 1100;
    }
  } else if (phase === 'vault') {
    burst('spark', frame.pos.x, frame.pos.y - 54, 6);
  } else if (phase === 'land') {
    renderer.triggerSquish?.(0.24);
    burst('spark', frame.pos.x, frame.pos.y - 10, 10);
  } else if (phase === 'greet') {
    if (!snap.lockedIn && !focusMode && !isFocusSprintActive()) {
      const wallNow = Date.now();
      const ctxGreet = !isStreamMode && rng() < 0.35 ? contextLineFor(snap.context, rng) : null;
      const line =
        memoryLine ??
        ctxGreet ??
        (seasonalEnabled && rng() < 0.28
          ? seasonalLineFor(seasonOf(new Date(wallNow)), rng)
          : greetingFor(getDaypart(wallNow), rng));
      memoryLine = null;
      if (showBubble) {
        reactionKind = 'intro';
        reactionText = line;
        reactionUntil = now + 2200;
      }
      burst('spark', frame.pos.x, frame.pos.y - 78, 8);
      maybeSpeak(line, 'nene', false);
    }
  }
}

function startSessionIntro() {
  lastIntroPhase = null;
  brain.startIntro({ fast: snap.lockedIn });
  const wallNow = Date.now();
  const effectiveLayout = getEffectiveLayout(wallNow);
  const avoidRects = effectiveLayout?.chatInput
    ? [
        {
          x: effectiveLayout.chatInput.x - 16,
          y: effectiveLayout.chatInput.y - 16,
          width: effectiveLayout.chatInput.width + 32,
          height: effectiveLayout.chatInput.height + 48,
        },
      ]
    : undefined;
  const introCtx = {
    now: simNowMs,
    snap,
    body: brain.getBody(),
    surfaces,
    bounds: { w: boundsW, h: boundsH },
    cursor,
    cursorMovedMs,
    hoverMs,
    anchor: null,
    avoidRects,
    daypart: getDaypart(wallNow),
    buffs,
    parked: sprintActive,
    scale: avatarScale,
    rng,
  };
  lastFrameData = brain.tick(introCtx, 0);
  handleIntroPhaseTransition(lastFrameData, performance.now());
  renderer.draw(lastFrameData, snap, 0);
}

function tick(now: number) {
  rafId = 0;
  if (!isOverlayVisible) return;

  const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  accumulator += dt;

  syncBrainForce();

  if (cursor) {
    cursorMovedMs = Math.min(60_000, cursorMovedMs + dt * 1000);
    if (!isDragging && renderer.hitTest(cursor) === 'nene') {
      hoverMs = Math.min(60_000, hoverMs + dt * 1000);
      if (hoverMs >= 700 && !hoverNoticed) {
        hoverNoticed = true;
        setOneShot(null, 'happy', 900);
      }
    } else {
      hoverMs = 0;
      hoverNoticed = false;
    }
  } else {
    hoverMs = 0;
    hoverNoticed = false;
  }

  const wallNow = Date.now();
  const daypart = getDaypart(wallNow);
  const effectiveLayout = getEffectiveLayout(wallNow);
  const sig = layoutSig(effectiveLayout);
  if (sig !== lastLayoutSig) {
    lastLayoutSig = sig;
    surfaces = namedToSurfaces(effectiveLayout, windowSurfaces(boundsW, boundsH));
  }
  const sinceStopMs = lastStopAt > 0 ? Math.max(0, wallNow - lastStopAt) : undefined;
  const contextualAnchor = chooseAnchor(snap.state, effectiveLayout, lastFileWorkItem, { sinceStopMs });
  const frameAnchor = contextualAnchor ?? customAnchor;
  const avoidRects = effectiveLayout?.chatInput
    ? [
        {
          x: effectiveLayout.chatInput.x - 16,
          y: effectiveLayout.chatInput.y - 16,
          width: effectiveLayout.chatInput.width + 32,
          height: effectiveLayout.chatInput.height + 48,
        },
      ]
    : undefined;

  if (snap.lockedIn) {
    chatDwellMs = 0;
    lastChatDwellAt = -Infinity;
  } else if (cursor && effectiveLayout?.chatInput) {
    const ci = effectiveLayout.chatInput;
    const inChat =
      cursor.x >= ci.x - 24 &&
      cursor.x <= ci.x + ci.width + 24 &&
      cursor.y >= ci.y - 24 &&
      cursor.y <= ci.y + ci.height + 24;
    if (inChat) {
      chatDwellMs = Math.min(60_000, chatDwellMs + dt * 1000);
      lastChatDwellAt = now;
    } else if (now - lastChatDwellAt >= 20_000) {
      chatDwellMs = 0;
    }
  }
  const typingHint = !snap.lockedIn && chatDwellMs >= 1200 && now - lastChatDwellAt < 20_000;

  stepActiveToy(dt, now);
  if (leafAt && now >= leafExpiresAt) {
    leafAt = null;
  }
  let cardRect: Box | null = null;
  let cardId: string | null = null;
  if (hasVisibleWorkCards()) {
    const cw = cachedFirstCardW || cachedStackW;
    const ch = cachedFirstCardH || cachedStackH;
    if (cw > 0 && ch > 0) {
      cardRect = { x: cachedWorkStackLeft, y: cachedWorkStackTop, width: cw, height: ch };
      cardId = cachedFirstCardId;
    }
  }
  const mukaHints: MukaHints = {
    cardRect,
    cardId,
    shake: now < shakeLatchedUntil,
    leafAt,
    toyAt: activeToy && !snap.lockedIn ? { x: activeToy.x, y: activeToy.y } : null,
  };

  const brainSnap: PetSnapshot =
    isWaitingOnTeam(snap) && snap.state === 'celebrating'
      ? { ...snap, state: 'delegating' }
      : snap;
  const frameObstacles = extractObstacles(effectiveLayout, cardRect ? [cardRect] : undefined);

  while (accumulator >= FIXED_DT) {
    simNowMs += FIXED_DT * 1000;
    const stepCtx = {
      now: simNowMs,
      snap: brainSnap,
      body: brain.getBody(),
      surfaces,
      bounds: { w: boundsW, h: boundsH },
      cursor,
      cursorMovedMs,
      hoverMs,
      anchor: frameAnchor,
      avoidRects,
      obstacles: frameObstacles,
      daypart,
      muka: mukaHints,
      buffs,
      typingHint,
      parked: focusMode || isFocusSprintActive(),
      propHint: snap.context?.project?.propHint ?? null,
      projectArchetype: snap.context?.project?.archetype ?? null,
      scale: avatarScale,
      rng,
    };
    lastFrameData = brain.tick(stepCtx, FIXED_DT);
    handleIntroPhaseTransition(lastFrameData, now);
    accumulator -= FIXED_DT;
  }

  for (const ev of brain.drainEvents()) {
    if (ev.kind === 'transfer-depart-done') {
      finishTransferDepart();
      continue;
    }
    if (ev.kind === 'transfer-land') {
      finishTransferArrive(ev.x, ev.y, now);
      continue;
    }
    if (ev.kind === 'muka-munched') {
      leafAt = null;
    } else if (ev.kind === 'muka-toy-bat') {
      if (activeToy) {
        const head = lastFrameData.muka.points[0] || lastFrameData.pos;
        const kickDir = activeToy.x >= head.x ? 1 : -1;
        activeToy.vx = kickDir * (145 + rng() * 90);
        activeToy.vy = -195 - rng() * 65;
        activeToy.bats += 1;
        burst('spark', activeToy.x, activeToy.y, 7);
        maybeSpeak('boop', 'muka', false);
        playFoley('thump', 0.3, now);
        if (!activeToy.rewarded && !isStreamMode) {
          activeToy.rewarded = true;
          window.mukaOverlay?.reward?.('play').then((updated) => {
            if (updated) applySnapshot(updated);
          }).catch(() => {});
        }
      }
      continue;
    }
    executeFx(planActorEventFx(ev, makeFxCtx(now)), now);
  }

  const isReacting = now < reactionUntil && (reactionKind === 'pet' || reactionKind === 'snack');
  const hasOneShot = now < oneShotUntil && Boolean(oneShotPose || oneShotExpr);
  const drawFrame: ActorFrame = hasOneShot
    ? {
        ...lastFrameData,
        pose: oneShotPose ?? lastFrameData.pose,
        expr: oneShotExpr ?? lastFrameData.expr,
      }
    : isReacting
      ? { ...lastFrameData, expr: 'happy' }
      : lastFrameData;

  if (zoomActive(buffs, simNowMs) && drawFrame.pose === 'walk' && now - lastZoomSparkAt >= 350) {
    lastZoomSparkAt = now;
    burst('spark', drawFrame.pos.x, drawFrame.pos.y - 4, 1);
  }

  if (struggling && snap.lockedIn && now - lastStruggleSweatAt >= 1200) {
    lastStruggleSweatAt = now;
    burst('sweat', drawFrame.pos.x + 22, drawFrame.pos.y - 92, 1);
  }

  if (drawFrame.pose === 'sip') {
    if (prevDrawPose !== 'sip' || now - lastSipClinkAt >= 6000) {
      lastSipClinkAt = now;
      playFoley('clink', 1, now);
    }
  } else if (drawFrame.pose === 'type') {
    if (now >= nextKeyTapAt) {
      nextKeyTapAt = now + 120 + rng() * 140;
      if (rng() < 0.3) {
        playFoley('keyTap', 1, now);
      }
    }
  }
  prevDrawPose = drawFrame.pose;

  // Subtle directional sparkle trail while leaping across Antigravity windows
  if (
    (transferPhase === 'depart' || transferPhase === 'arrive') &&
    !reducedMotion &&
    !focusMode &&
    now - transferTrailLastAt >= 38
  ) {
    transferTrailLastAt = now;
    burst('spark', drawFrame.pos.x, drawFrame.pos.y - 44, 2);
  }

  // Step baby Mukas on the independent desk floor and notify main once when a returning baby reaches Nene
  const babyBounds = { w: boundsW, h: boundsH };
  const deskFloorY = floorY();
  for (const [id, baby] of Array.from(babyActors.entries())) {
    const prevFinished = isBabyFinished(baby);
    const nextBaby = stepBaby(baby, drawFrame, babyBounds, dt, deskFloorY);
    if (isBabyFinished(nextBaby)) {
      babyActors.delete(id);
      if (!prevFinished && !sentBabyHomeIds.has(id)) {
        sentBabyHomeIds.add(id);
        burst('spark', drawFrame.pos.x, drawFrame.pos.y - 68, 8);
        window.mukaOverlay?.markBabyHome?.(id);
      }
    } else {
      babyActors.set(id, nextBaby);
    }
  }
  const { visible: visBabies, overflow: babyOverflow } = visibleBabies(
    Array.from(babyActors.values()),
    6
  );

  // Double knock every 3s while actually knocking on glass for approval (suppressed in focus mode)
  if (
    drawFrame.behavior === 'tap-glass' &&
    drawFrame.pose === 'knock' &&
    !focusMode &&
    !sprintActive &&
    voiceEnabled &&
    !isStreamMode &&
    now - lastKnockSoundAt >= 3000
  ) {
    const v = ensureVoice();
    if (v) {
      lastKnockSoundAt = now;
      v.playDoubleKnock();
    }
  }

  evaluateWellbeing(wallNow);

  if (struggling || (lookTarget && now >= lookTargetUntil)) {
    lookTarget = null;
  }
  if (mukaOverrideVal && now >= mukaOverrideUntil) {
    mukaOverrideVal = null;
  }

  renderer.setCursor?.(cursor);
  renderer.setLookTarget?.(struggling ? null : lookTarget);
  renderer.setScoreboard?.(now < scoreboardUntil ? scoreboardText : null);
  renderer.setMukaOverride?.(mukaOverrideVal);
  renderer.setBabies?.(visBabies, babyOverflow);
  const isSpeakingNow = !exiting && !focusMode && now < speakingUntil && drawFrame.pose !== 'sleep';
  if (isSpeakingNow !== lastSpeakingSent) {
    lastSpeakingSent = isSpeakingNow;
    renderer.setSpeaking?.(isSpeakingNow);
  }
  renderer.draw(drawFrame, snap, dt);
  syncActorBoxToMain(drawFrame);
  const chipVisible = !exiting && (sprintActive || sprintPausedRemainingMs > 0 || wallNow < sprintBreakOfferUntil);
  const chipPhase = sprintActive
    ? sprintPhase
    : sprintPausedRemainingMs > 0
      ? 'paused'
      : wallNow < sprintBreakOfferUntil
        ? 'offer-break'
        : 'focus';
  sprintChip.update(chipVisible ? sprintChipText : null, drawFrame.pos, chipPhase);
  updateCtxWarnPill(drawFrame, chipVisible);
  updateBubble(now, drawFrame);
  syncInteractiveBoxesToMain();
  if (cursor && !pendingDrag && !isDragging && !mukaMouseDown && !babyMouseDownId && !calibration.isActive() && ctxMenu.hidden && (!babyCtxMenu || babyCtxMenu.hidden) && !timeline.isOpen()) {
    syncHoverInteraction(cursor);
  }
  spawnAmbientParticles(now, drawFrame);
  renderParticles(dt);
  updateDebugBadge(drawFrame);

  if (isOverlayVisible) {
    rafId = requestAnimationFrame(tick);
  }
}

// Pointer & click-through handling
window.addEventListener(
  'mousedown',
  (e) => {
    if (e.button === 0) sawDownSinceUp = true;
  },
  true
);
window.addEventListener(
  'mouseup',
  (e) => {
    // Windows can eat the press on this no-activate window after a hide/show cycle while still
    // delivering the release; remember that so the bubble handler can treat it as a tap.
    orphanUp = e.button === 0 && !sawDownSinceUp;
    if (e.button === 0) sawDownSinceUp = false;
  },
  true
);

window.addEventListener('mousemove', (e) => {
  if (calibration.isActive() || !ctxMenu.hidden || (babyCtxMenu && !babyCtxMenu.hidden) || timeline.isOpen()) {
    document.body.style.cursor = '';
    setClickThrough(false);
    return;
  }
  cursor = { x: e.clientX, y: e.clientY };
  cursorMovedMs = 0;
  if (shakeDetector.push(cursor, performance.now())) {
    shakeLatchedUntil = performance.now() + 600;
  }

  // Late grab: the button is held over her but the press itself never reached us.
  if (!pendingDrag && !isDragging && !mukaMouseDown && !sawDownSinceUp && (e.buttons & 1) !== 0) {
    const rawHit = renderer.hitTest(cursor);
    if (rawHit === 'nene' || isPointInBox(cursor, scaledActorHitBox(lastFrameData, GRAB_PAD))) {
      sawDownSinceUp = true;
      beginNeneGrab(cursor, rawHit === 'muka' ? null : rawHit);
    }
  }

  if (pendingDrag || isDragging) {
    if (isDragging && (e.buttons & 1) === 0 && performance.now() - dragStartedAt > 180) {
      zeroButtonMoves += 1;
      if (zeroButtonMoves >= 2) {
        // Left button was released while outside the window.
        const vel = flingVelocity(dragSamples, 100, 2400, performance.now());
        pendingDrag = false;
        isDragging = false;
        dragMoved = false;
        mukaMouseDown = false;
        zeroButtonMoves = 0;
        dragSamples = [];
        document.body.classList.remove('is-dragging');
        document.body.style.cursor = '';
        window.mukaOverlay?.setDragging?.(false);
        brain.fling(vel);
        const bPos = brain.getBody().pos;
        customAnchor = { x: bPos.x, y: floorY() };
        syncHoverInteraction(cursor);
        return;
      }
    } else if ((e.buttons & 1) !== 0) {
      zeroButtonMoves = 0;
    }
    updateActiveDrag(cursor);
    return;
  }

  syncHoverInteraction(cursor);
});

document.addEventListener('mouseleave', () => {
  if (pendingDrag || isDragging) return;
  cursor = null;
  hoverMs = 0;
  hoverNoticed = false;
  shakeDetector.reset();
  document.body.style.cursor = '';
});

window.addEventListener('blur', () => {
  if (calibration.isActive()) return;
  closeMenu(false);
  closeBabyMenu(false);
  timeline.close(false);
});

document.addEventListener('mousedown', (e) => {
  if (calibration.isActive()) return;
  const targetEl = e.target instanceof Element ? e.target : null;
  if (!ctxMenu.hidden && !targetEl?.closest('#ctx-menu')) {
    closeMenu(true);
    return;
  }
  if (babyCtxMenu && !babyCtxMenu.hidden && !targetEl?.closest('#baby-ctx-menu')) {
    closeBabyMenu(true);
    return;
  }
  if (timeline.isOpen() && !targetEl?.closest('.timeline-panel')) {
    timeline.close(true);
    return;
  }
  if (e.button !== 0) return;
  if (targetEl?.closest('#ctx-menu, #baby-ctx-menu, #thought-bubble, #work-stack, #recap-pill, #ctx-warn-pill, .sprint-chip, .timeline-panel, .baby-pill')) return;

  const pt = { x: e.clientX, y: e.clientY };
  const babyHit = resolveBabyHit(pt);
  if (babyHit) {
    e.preventDefault();
    closeMenu();
    closeBabyMenu();
    babyMouseDownId = babyHit.id;
    babyMouseDownPos = pt;
    setClickThrough(false, true);
    return;
  }

  const rawHit = renderer.hitTest(pt);
  const onNene = rawHit === 'nene' || isPointInBox(pt, scaledActorHitBox(lastFrameData, GRAB_PAD));

  if (onNene) {
    e.preventDefault();
    beginNeneGrab(pt, rawHit);
  } else if (rawHit === 'muka') {
    e.preventDefault();
    closeMenu();
    closeBabyMenu();
    mukaMouseDown = true;
    setClickThrough(false, true);
  }
});

function beginNeneGrab(pt: Vec, rawHit: 'nene' | 'muka' | null) {
  closeMenu();
  const body = brain.getBody();
  pendingDrag = true;
  isDragging = false;
  dragMoved = false;
  // If Muka overlaps Nene, a quick tap still pets Muka while dragging promotes cleanly to grabbing Nene.
  mukaMouseDown = rawHit === 'muka';
  dragStart = pt;
  dragStartedAt = performance.now();
  zeroButtonMoves = 0;
  dragOffset = { x: body.pos.x - pt.x, y: body.pos.y - pt.y };
  dragSamples = [{ t: performance.now(), x: body.pos.x, y: body.pos.y }];
  document.body.classList.add('is-dragging');
  document.body.style.cursor = 'grabbing';
  window.mukaOverlay?.setDragging?.(true);
  setClickThrough(false, true);
}

window.addEventListener('mouseup', async (e) => {
  const pt = { x: e.clientX, y: e.clientY };
  document.body.classList.remove('is-dragging');
  document.body.style.cursor = '';
  window.mukaOverlay?.setDragging?.(false);

  if (babyMouseDownId) {
    const clickedId = babyMouseDownId;
    babyMouseDownId = null;
    if (Math.hypot(pt.x - babyMouseDownPos.x, pt.y - babyMouseDownPos.y) <= 14) {
      const target = babyActors.get(clickedId) ?? resolveBabyHit(pt);
      if (target) inspectBaby(target);
    }
    syncHoverInteraction(pt);
    return;
  }

  if (mukaMouseDown && !isDragging) {
    mukaMouseDown = false;
    pendingDrag = false;
    dragMoved = false;
    dragSamples = [];
    if (renderer.hitTest(pt) === 'muka') {
      const nowClick = performance.now();
      if (nowClick - lastMukaClickAt < 360) {
        lastMukaClickAt = 0;
        brain.requestMukaSpin();
        const head = lastFrameData.muka.points[0] || lastFrameData.pos;
        burst('spark', head.x, head.y - 12, 10);
        maybeSpeak('wee', 'muka', false);
        window.mukaOverlay?.reward?.('play').then((updated) => {
          if (updated) applySnapshot(updated);
        }).catch(() => {});
      } else {
        lastMukaClickAt = nowClick;
        await triggerPet('muka');
      }
    }
    syncHoverInteraction(pt);
    return;
  }

  if (!pendingDrag && !isDragging) {
    if (orphanUp && e.button === 0 && ctxMenu.hidden && !timeline.isOpen() && !calibration.isActive() && isPointInBox(pt, scaledActorHitBox(lastFrameData, GRAB_PAD))) {
      orphanUp = false;
      await triggerPet('nene');
      syncHoverInteraction(pt);
    }
    return;
  }
  const didDrag = isDragging && dragMoved;
  pendingDrag = false;
  isDragging = false;
  dragMoved = false;
  mukaMouseDown = false;

  if (didDrag) {
    const vel = flingVelocity(dragSamples, 100, 2400, performance.now());
    brain.fling(vel);
    const bPos = brain.getBody().pos;
    customAnchor = { x: bPos.x, y: floorY() };
  } else {
    const nowClick = performance.now();
    if (nowClick - lastNeneClickAt < 360) {
      lastNeneClickAt = 0;
      await openTimelineFromOverlay();
    } else {
      lastNeneClickAt = nowClick;
      await triggerPet('nene');
    }
  }
  dragSamples = [];

  syncHoverInteraction(pt);
});

document.addEventListener('contextmenu', (e) => {
  const targetEl = e.target instanceof Element ? e.target : null;
  const pill = targetEl?.closest<HTMLElement>('.baby-pill') ?? null;
  const pt = { x: e.clientX, y: e.clientY };
  const babyHit = findBabyFromPill(pill) ?? resolveBabyHit(pt);
  if (babyHit) {
    e.preventDefault();
    modalFocus.beginTransition();
    try {
      closeMenu(false);
      timeline.close(false);
      openBabyMenu(babyHit, e.clientX, e.clientY);
    } finally {
      modalFocus.endTransition(true);
    }
    return;
  }
  const hit = resolveActorHit(pt);
  if (hit === 'nene' || hit === 'muka') {
    e.preventDefault();
    modalFocus.beginTransition();
    try {
      closeBabyMenu(false);
      timeline.close(false);
      openMenu(e.clientX, e.clientY);
    } finally {
      modalFocus.endTransition(true);
    }
  }
});

function handleDebugAction(action: 'cycle-behavior' | 'toggle-surfaces') {
  if (!isDebug) return;
  if (action === 'cycle-behavior') {
    debugBehaviorIdx = (debugBehaviorIdx + 2) % (behaviorIds.length + 1) - 1;
    debugForcedId = debugBehaviorIdx >= 0 ? behaviorIds[debugBehaviorIdx] : null;
    syncBrainForce();
    updateDebugBadge(lastFrameData);
  } else if (action === 'toggle-surfaces') {
    showDebugSurfaces = !showDebugSurfaces;
    updateDebugBadge(lastFrameData);
  }
}

if (isDebug) {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F9') {
      e.preventDefault();
      handleDebugAction('cycle-behavior');
    } else if (e.key === 'F10') {
      e.preventDefault();
      handleDebugAction('toggle-surfaces');
    }
  });
  window.mukaOverlay?.onDebugAction?.(handleDebugAction);
}

// Click thought bubble -> Expand / collapse full reasoning (skip if user is selecting text)
bubble.addEventListener('click', (e) => {
  e.stopPropagation();
  const sel = typeof window.getSelection === 'function' ? window.getSelection()?.toString() : '';
  if (sel && sel.length > 0) return;
  bubble.classList.toggle('expanded');
});

bubbleSub.addEventListener('click', (e) => {
  if (isStreamMode || bubbleSub.dataset.openable !== 'true' || !snap.activeFile?.fullPath) return;
  e.stopPropagation();
  void openFileTarget({
    filePath: snap.activeFile.fullPath,
    line: snap.activeFile.line,
    matchLine: snap.activeFile.matchLine,
  });
});

function inspectBaby(baby: BabyActor) {
  const willOpenWindow = !isStreamMode && Boolean(window.mukaOverlay?.openAgentWindow);
  const restoreFocus = !willOpenWindow;
  closeMenu(restoreFocus);
  closeBabyMenu(restoreFocus);
  burst('spark', baby.pos.x, baby.pos.y - 16, 5);
  if (willOpenWindow && window.mukaOverlay?.openAgentWindow) {
    fireIpc(window.mukaOverlay.openAgentWindow(baby.id));
    return;
  }
  const status = baby.workerStatus === 'waiting' ? 'waiting' : baby.state || 'working';
  const detail = baby.detail ? ` · ${baby.detail}` : '';
  reactionKind = 'pet';
  reactionText = `${baby.label.toLowerCase()}: ${status}${detail}`;
  reactionUntil = performance.now() + 3800;
}

function dismissBabyFromOverlay(baby: BabyActor) {
  closeBabyMenu(true);
  burst('spark', baby.pos.x, baby.pos.y - 12, 8);
  babyActors.delete(baby.id);
  fireIpc(window.mukaOverlay?.dismissBaby?.(baby.id));
}

function dismissAllBabiesFromOverlay() {
  closeBabyMenu(true);
  for (const b of babyActors.values()) {
    if (!isBabyFinished(b)) {
      burst('spark', b.pos.x, b.pos.y - 12, 6);
    }
  }
  babyActors.clear();
  fireIpc(window.mukaOverlay?.dismissAllBabies?.());
}

function closeBabyMenu(restoreFocus = true) {
  if (!babyCtxMenu || babyCtxMenu.hidden) return;
  babyCtxMenu.hidden = true;
  modalFocus.sync(restoreFocus);
  syncInteractiveBoxesToMain();
  if (!modalFocus.isFocused()) setClickThrough(true);
}

function openBabyMenu(baby: BabyActor, x: number, y: number) {
  if (!babyCtxMenu) return;
  babyCtxMenu.textContent = '';

  const head = document.createElement('div');
  head.className = 'baby-ctx-head';
  const dot = document.createElement('span');
  dot.className = 'baby-ctx-dot';
  dot.style.backgroundColor = baby.accentColor || pickBabyAccentColor(baby.id || baby.label);
  const name = document.createElement('span');
  name.className = 'baby-ctx-name';
  name.textContent = baby.label.toLowerCase();
  const status = document.createElement('span');
  status.className = 'baby-ctx-status';
  status.textContent = (baby.workerStatus || baby.state || 'working').toLowerCase();
  head.append(dot, name, status);
  babyCtxMenu.appendChild(head);

  const makeBtn = (label: string, iconSvg: string, onClick: () => void, danger = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'baby-ctx-btn' + (danger ? ' danger' : '');
    btn.setAttribute('role', 'menuitem');
    const ic = document.createElement('span');
    ic.className = 'baby-ctx-icon';
    ic.innerHTML = iconSvg;
    const txt = document.createElement('span');
    txt.textContent = label;
    btn.append(ic, txt);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick();
    });
    return btn;
  };

  const inspectBtn = makeBtn('inspect activity', UI_ICONS.inspect, () => inspectBaby(baby));
  const dismissBtn = makeBtn('dismiss copy', UI_ICONS.reset, () => dismissBabyFromOverlay(baby), true);
  babyCtxMenu.append(inspectBtn, dismissBtn);

  let activeCount = 0;
  for (const b of babyActors.values()) {
    if (!isBabyFinished(b) && b.phase !== 'away') activeCount++;
  }
  if (activeCount > 1) {
    const dismissAllBtn = makeBtn(
      'dismiss all copies',
      UI_ICONS.swarm,
      () => dismissAllBabiesFromOverlay(),
      true
    );
    babyCtxMenu.appendChild(dismissAllBtn);
  }

  babyCtxMenu.hidden = false;
  modalFocus.sync();
  const mw = babyCtxMenu.offsetWidth || 204;
  const mh = babyCtxMenu.offsetHeight || 114;
  const margin = 10;
  let mx = x - mw / 2;
  let my = y - mh - 10;
  if (my < margin) my = y + 12;
  mx = Math.max(margin, Math.min(boundsW - mw - margin, mx));
  my = Math.max(margin, Math.min(boundsH - mh - margin, my));
  babyCtxMenu.style.left = `${Math.round(mx)}px`;
  babyCtxMenu.style.top = `${Math.round(my)}px`;

  syncInteractiveBoxesToMain();
  setClickThrough(false);
  inspectBtn.focus();
}

// Clickable Baby Muka role pills -> open Subagent Inspector Window (fallback to bubble)
document.addEventListener('click', (e) => {
  const targetEl = e.target instanceof Element ? e.target : null;
  const pill = targetEl?.closest<HTMLElement>('.baby-pill') ?? null;
  const match = findBabyFromPill(pill);
  if (!match) return;
  e.stopPropagation();
  inspectBaby(match);
});

ctxWarnPill?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (window.mukaOverlay?.openPane) {
    fireIpc(window.mukaOverlay.openPane());
  } else {
    openMenu(lastFrameData.pos.x, lastFrameData.pos.y - 40);
  }
});

// Break nudge buttons inside bubble
nudgeStretchBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  breakNudgeActive = false;
  activeEventTimes = [];
  lastBreakNudgeAt = Date.now();
  reactionKind = 'pet';
  reactionText = 'nice! fresh shoulders (+15 stars)';
  reactionUntil = performance.now() + 2600;
  maybeSpeak(reactionText, 'nene', false);
  burst('heart', lastFrameData.pos.x, lastFrameData.pos.y - 90 * avatarScale, 5);
  window.mukaOverlay?.reward?.('stretch').then((updated) => {
    if (updated) applySnapshot(updated);
  }).catch(() => {});
});

nudgeLaterBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  breakNudgeActive = false;
  breakSnoozeUntil = Date.now() + 30 * 60 * 1000;
});

async function openTimelineFromOverlay() {
  modalFocus.beginTransition();
  try {
    const steps = (await window.mukaOverlay?.getTurn?.().catch(() => [])) || [];
    timeline.open(steps, brain.getBody().pos, {
      streamSafe: isStreamMode,
      onReplay: (step) => {
        const mapped = stateToReplayPose(step.state);
        setOneShot(mapped.pose, mapped.expr, 3000);
      },
      onOpenFile: (target) => {
        void openFileTarget(target);
      },
      onClose: (restoreFocus = true) => {
        modalFocus.sync(restoreFocus);
        if (!modalFocus.isFocused()) setClickThrough(true);
      },
    });
    modalFocus.sync();
    setClickThrough(false);
  } finally {
    modalFocus.endTransition(true);
  }
}

function getRespawnableAgents(): RespawnableAgent[] {
  if (isStreamMode) return [];
  const visibleIds = new Set<string>();
  for (const [id, b] of Object.entries(snap.babies || {})) {
    if (b && b.phase !== 'home' && b.phase !== 'done') visibleIds.add(id);
  }
  const dismissedSet = new Set(Array.isArray(snap.dismissedBabies) ? snap.dismissedBabies : []);
  const out: RespawnableAgent[] = [];
  const seen = new Set<string>();
  for (const ka of Array.isArray(snap.knownAgents) ? snap.knownAgents : []) {
    if (!ka || !ka.id || seen.has(ka.id)) continue;
    const isDismissed = dismissedSet.has(ka.id);
    if (!visibleIds.has(ka.id) || isDismissed) {
      seen.add(ka.id);
      out.push({
        id: ka.id,
        label: ka.label || ka.role || ka.id,
        dismissed: isDismissed,
        workerStatus: ka.workerStatus,
      });
    }
  }
  for (const id of dismissedSet) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: id.slice(0, 12), dismissed: true });
  }
  return out;
}

function getMenuModel() {
  const remLabel = sprintActive
    ? formatSprintClock(Math.max(0, sprintEndsAt - Date.now()))
    : sprintPausedRemainingMs > 0
      ? formatSprintClock(sprintPausedRemainingMs)
      : undefined;
  return buildMenuModel({
    level: snap.stats?.level || 1,
    stars: typeof snap.stats?.stars === 'number' ? snap.stats.stars : 0,
    ownedItems: Array.isArray(snap.stats?.ownedItems) ? snap.stats.ownedItems : [],
    outfit: currentOutfit,
    paperTheme,
    renderer: activeRendererKind,
    avatarScale,
    webglUnavailable,
    volume: voiceVolume,
    voice: voiceEnabled,
    foley: foleyEnabled,
    ambient: ambientMode,
    roam: roamEnabled,
    bubble: showBubble,
    seasonal: seasonalEnabled,
    narration: narrationMode,
    nudges: breakNudgesEnabled,
    focus: focusMode,
    dock: dockEnabled,
    stream: streamWindowEnabled,
    streamBg,
    streamMode: isStreamMode,
    autostart: autostartEnabled,
    autoUpdate: autoUpdateEnabled,
    remoteRelay: remoteRelayEnabled,
    updatePhase: updateStatus?.phase || 'idle',
    updateAvailable: Boolean(updateStatus?.available),
    updateCount: updateStatus?.updateCount || 0,
    updateVersion: updateStatus?.currentShort || updateStatus?.currentVersion || '',
    updateError: updateStatus?.error || '',
    sprintActive,
    sprintPaused: sprintPausedRemainingMs > 0,
    sprintRemainingLabel: remLabel,
    sprintPreset,
    sprintPhase,
    sprintBreakOffer: !sprintActive && sprintPausedRemainingMs <= 0 && Date.now() < sprintBreakOfferUntil,
    respawnableAgents: getRespawnableAgents(),
  });
}

function applyVolumeLive(nextVol: number, commit = false) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(nextVol) ? nextVol : 0.25));
  if (clamped > 0.001) lastNonZeroVolume = clamped;
  voiceVolume = clamped;
  voice?.setVolume(voiceVolume);
  foley?.setVolume(voiceVolume);
  syncAmbientAudio();
  if (commit) {
    if (volumeCommitTimer !== null) {
      window.clearTimeout(volumeCommitTimer);
      volumeCommitTimer = null;
    }
    fireIpc(window.mukaOverlay?.setPrefs({ volume: voiceVolume }));
  } else {
    if (volumeCommitTimer !== null) window.clearTimeout(volumeCommitTimer);
    volumeCommitTimer = window.setTimeout(() => {
      volumeCommitTimer = null;
      fireIpc(window.mukaOverlay?.setPrefs({ volume: voiceVolume }));
    }, 180);
  }
}

function toggleClosetItemLocal(item: Extract<MenuItem, { kind: 'swatch' }>, ownedNow: string[]): boolean {
  if (item.slot === 'theme') {
    const targetPaper = paperThemeForItem(item.id);
    const nextPaper = paperTheme === targetPaper ? 'default' : targetPaper;
    applyPaperTheme(nextPaper);
    fireIpc(window.mukaOverlay?.setPrefs({ paperTheme: nextPaper }));
    return true;
  }
  const nextOutfit = toggleEquip(currentOutfit, item.id, snap.stats?.level || 1, ownedNow) as ExtendedOutfit;
  currentOutfit = nextOutfit;
  renderer.setOutfit?.(effectiveOutfit());
  fireIpc(window.mukaOverlay?.setPrefs({ outfit: nextOutfit }));
  return true;
}

function applyOutfitPreset(slotIdx: number) {
  const preset = outfitPresets[slotIdx];
  if (!preset) return;
  const migrated = migrateOutfit(preset.outfit) as ExtendedOutfit;
  currentOutfit = migrated;
  const nextPaper = preset.paperTheme || paperTheme;
  applyPaperTheme(nextPaper);
  renderer.setOutfit?.(effectiveOutfit());
  fireIpc(window.mukaOverlay?.setPrefs({ outfit: migrated, paperTheme: nextPaper }));
  renderMenu(true);
}

function saveOutfitPreset(slotIdx: number) {
  const next = [...outfitPresets];
  while (next.length < 3) next.push(null);
  next[slotIdx] = {
    name: `look ${slotIdx + 1}`,
    outfit: migrateOutfit(currentOutfit) as ExtendedOutfit,
    paperTheme,
  };
  outfitPresets = next;
  fireIpc(window.mukaOverlay?.setPrefs({ outfitPresets: next }));
  renderMenu(true);
}

function clearClosetCategory(cat: ClosetCategory) {
  if (cat === 'paper') {
    applyPaperTheme('default');
    fireIpc(window.mukaOverlay?.setPrefs({ paperTheme: 'default' }));
    renderMenu(true);
    return;
  }
  const next = migrateOutfit(currentOutfit) as ExtendedOutfit;
  if (cat === 'head') {
    next.head = null;
    next.face = null;
  } else if (cat === 'wear') {
    next.neck = null;
    next.outerwear = null;
    next.hoodie = null;
  } else if (cat === 'muka') {
    next.muka = null;
    next.mukaSkin = null;
  } else if (cat === 'desk') {
    next.desk = null;
  }
  currentOutfit = next;
  renderer.setOutfit?.(effectiveOutfit());
  fireIpc(window.mukaOverlay?.setPrefs({ outfit: next }));
  renderMenu(true);
}

async function activateMenuItem(item: MenuItem, segValue?: string) {
  if (item.kind === 'action') {
    if (item.id === 'pet-nene') {
      closeMenu();
      await triggerPet('nene');
    } else if (item.id === 'pet-muka') {
      closeMenu();
      await triggerPet('muka');
    } else if (item.id === 'toss-toy') {
      closeMenu();
      tossToy();
    } else if (item.id === 'sprint') {
      closeMenu();
      if (sprintActive) {
        await endSprint();
      } else if (sprintPausedRemainingMs > 0) {
        await resumeSprintAction();
      } else if (Date.now() < sprintBreakOfferUntil) {
        await startBreak();
      } else {
        await startSprint();
      }
    } else if (item.id === 'sprint-pause') {
      if (sprintPausedRemainingMs > 0) {
        await endSprint();
      } else {
        await pauseSprintAction();
      }
      renderMenu(true);
    } else if (item.id === 'timeline') {
      modalFocus.beginTransition();
      try {
        closeMenu(false);
        await openTimelineFromOverlay();
      } finally {
        modalFocus.endTransition(true);
      }
    } else if (item.id === 'respawn-all') {
      fireIpc(window.mukaOverlay?.respawnBaby?.());
      closeMenu();
    } else if (item.id.startsWith('respawn:')) {
      const targetId = item.id.slice('respawn:'.length);
      if (targetId) fireIpc(window.mukaOverlay?.respawnBaby?.(targetId));
      closeMenu();
    } else if (item.id === 'load-update') {
      if (item.disabled) return;
      void triggerLoadUpdate();
    } else if (item.id === 'calibrate') {
      // Avoid blur/restoreFocus bounce right before setCalibrating(true) claims focus.
      closeMenu(false);
      if (!isStreamMode) calibration.start(calibratedLayout);
    } else if (item.id === 'drop-floor') {
      customAnchor = null;
      const cur = brain.getBody().pos;
      brain.summon({ x: cur.x, y: Math.min(cur.y, floorY() - 20) });
      closeMenu();
    } else if (item.id === 'close-stream') {
      closeMenu();
      streamWindowEnabled = false;
      fireIpc(window.mukaOverlay?.setPrefs({ streamWindow: false }));
    } else if (item.id === 'dismiss') {
      closeMenu(false);
      window.mukaOverlay?.quit();
    }
    return;
  }

  if (item.kind === 'slider') {
    if (item.id === 'volume' && segValue !== undefined) {
      applyVolumeLive(Number(segValue) / 100, true);
      renderMenu(true);
    }
    return;
  }

  if (item.kind === 'swatch') {
    if (item.locked) return;
    if (item.id.startsWith('snack:')) {
      const snackId = item.id.slice('snack:'.length);
      closeMenu();
      await triggerFeed(snackId);
      return;
    }
    if (item.buyable) {
      const updated = await window.mukaOverlay?.buyItem?.(item.id).catch(() => undefined);
      if (updated) applySnapshot(updated);
      const ownedNow = Array.isArray(snap.stats?.ownedItems) ? snap.stats.ownedItems : [];
      if (ownedNow.includes(item.id)) {
        try {
          toggleClosetItemLocal(item, ownedNow);
        } catch {
          // ignore if wardrobe rejects
        }
        burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 86, 12);
        burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 72, 8);
      }
      renderMenu(true);
      return;
    }
    try {
      const ownedNow = Array.isArray(snap.stats?.ownedItems) ? snap.stats.ownedItems : [];
      toggleClosetItemLocal(item, ownedNow);
      renderMenu(true);
    } catch {
      // locked
    }
    return;
  }

  if (item.kind === 'toggle') {
    if (item.id === 'voice') {
      voiceEnabled = !voiceEnabled;
      if (!voiceEnabled) {
        voice?.cancel();
        stopSpeakingMouth();
      }
      fireIpc(window.mukaOverlay?.setPrefs({ voice: voiceEnabled }));
    } else if (item.id === 'foley') {
      foleyEnabled = !foleyEnabled;
      if (!foleyEnabled) foley?.cancel();
      fireIpc(window.mukaOverlay?.setPrefs({ foley: foleyEnabled }));
    } else if (item.id === 'roam') {
      roamEnabled = !roamEnabled;
      if (roamEnabled) customAnchor = null;
      syncBrainForce();
      fireIpc(window.mukaOverlay?.setPrefs({ roam: roamEnabled }));
    } else if (item.id === 'bubble') {
      showBubble = !showBubble;
      fireIpc(window.mukaOverlay?.setPrefs({ bubble: showBubble }));
    } else if (item.id === 'seasonal') {
      seasonalEnabled = !seasonalEnabled;
      fireIpc(window.mukaOverlay?.setPrefs({ seasonal: seasonalEnabled }));
    } else if (item.id === 'nudges') {
      breakNudgesEnabled = !breakNudgesEnabled;
      if (!breakNudgesEnabled) breakNudgeActive = false;
      fireIpc(window.mukaOverlay?.setPrefs({ breakNudges: breakNudgesEnabled }));
    } else if (item.id === 'focus') {
      focusMode = !focusMode;
      applyFocusSideEffects();
      fireIpc(window.mukaOverlay?.setPrefs({ focusMode }));
    } else if (item.id === 'dock') {
      dockEnabled = !dockEnabled;
      fireIpc(window.mukaOverlay?.setPrefs({ dockEnabled }));
    } else if (item.id === 'autostart') {
      autostartEnabled = !autostartEnabled;
      fireIpc(window.mukaOverlay?.setPrefs({ autostart: autostartEnabled }));
    } else if (item.id === 'auto-update') {
      autoUpdateEnabled = !autoUpdateEnabled;
      fireIpc(window.mukaOverlay?.setPrefs({ autoUpdate: autoUpdateEnabled }));
    } else if (item.id === 'remote-relay') {
      remoteRelayEnabled = !remoteRelayEnabled;
      fireIpc(window.mukaOverlay?.setPrefs({ remoteRelayEnabled }));
      if (remoteRelayEnabled) {
        void window.mukaOverlay?.copyRemoteSetup?.().then((res) => {
          if (res?.ok && showBubble && !focusMode) {
            reactionKind = 'pet';
            reactionText = `remote relay on (port ${res.port || 18765} · ssh cmd copied!)`;
            reactionUntil = performance.now() + 4200;
          }
        });
      }
    }
    renderMenu(true);
    return;
  }

  if (item.kind === 'segmented') {
    const nextVal =
      segValue ??
      item.options[(item.options.findIndex((o) => o.value === item.value) + 1) % item.options.length]?.value;
    if (item.id === 'renderer') {
      userSetRenderer = true;
      rendererPref = nextVal === '3d' ? '3d' : 'svg';
      if (rendererPref === '3d') webglUnavailable = false;
      switchRenderer(rendererPref);
      fireIpc(window.mukaOverlay?.setPrefs({ renderer: activeRendererKind }));
    } else if (item.id === 'ambient') {
      ambientMode = isAmbientMode(nextVal) ? nextVal : 'off';
      syncAmbientAudio();
      fireIpc(window.mukaOverlay?.setPrefs({ ambient: ambientMode }));
    } else if (item.id === 'narration') {
      narrationMode = nextVal === 'cozy' ? 'cozy' : 'dev';
      if (!focusMode && !isStreamMode) {
        const sampleLine =
          narrationMode === 'cozy'
            ? 'tucking a tidy tweak into the notebook'
            : 'editing overlay/shimeji.ts · 12 lines';
        reactionKind = 'pet';
        reactionText = sampleLine;
        reactionUntil = performance.now() + 2500;
        pulseSpeakingMouth(sampleLine, performance.now(), false);
        maybeSpeak(sampleLine, 'nene', false);
      }
      fireIpc(window.mukaOverlay?.setPrefs({ narration: narrationMode }));
    } else if (item.id === 'avatarScale') {
      avatarScale = normalizeAvatarScale(Number(nextVal));
      renderer.setScale?.(avatarScale);
      fireIpc(window.mukaOverlay?.setPrefs({ avatarScale }));
    } else if (item.id === 'sprint-preset') {
      sprintPreset = normalizeSprintPreset(Number(nextVal));
      fireIpc(window.mukaOverlay?.setPrefs({ sprintPreset }));
    } else if (item.id === 'stream') {
      if (nextVal === 'off') {
        streamWindowEnabled = false;
        fireIpc(window.mukaOverlay?.setPrefs({ streamWindow: false }));
      } else {
        streamWindowEnabled = true;
        streamBg = nextVal === 'green' ? 'chroma' : nextVal === 'dark' ? 'dark' : 'transparent';
        applyStreamBackground();
        fireIpc(window.mukaOverlay?.setPrefs({ streamWindow: true, streamBg }));
      }
    }
    renderMenu(true);
  }
}

function applyFocusSideEffects() {
  if (focusMode) {
    voice?.cancel();
    stopSpeakingMouth();
    foley?.cancel();
    breakNudgeActive = false;
    activeToy = null;
    recapPill.hide();
    clearWorkCards(true);
  }
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
}

// Persistent context-menu shell so tab indicator slides cleanly and keyboard focus never nukes DOM.
let menuShell: {
  statsEl: HTMLSpanElement;
  teleEl: HTMLDivElement;
  teleDot: HTMLSpanElement;
  teleProj: HTMLSpanElement;
  teleCtxWrap: HTMLSpanElement;
  teleCtxText: HTMLSpanElement;
  teleBarFill: HTMLSpanElement;
  teleCost: HTMLSpanElement;
  teleSwarmBtn: HTMLButtonElement;
  tabBtns: Map<MenuTab, HTMLButtonElement>;
  tabIndicator: HTMLSpanElement;
  bodyEl: HTMLDivElement;
  footerEl: HTMLDivElement;
} | null = null;

let lastRenderedMenuTab: MenuTab | null = null;
let currentVisibleMenuItems: MenuItem[] = [];
let currentFocusEls: Array<HTMLElement | null> = [];
let activePresetSaveTarget = 0;

function formatUsdShort(usd?: number): string {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return '';
  if (usd < 0.01) return '<$0.01';
  return `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`;
}

function ensureMenuShell() {
  if (menuShell) return menuShell;
  ctxMenu.textContent = '';

  const headerWrap = document.createElement('div');
  headerWrap.className = 'ctx-header-wrap';

  const header = document.createElement('div');
  header.className = 'ctx-header';
  const title = document.createElement('span');
  title.className = 'ctx-title';
  title.textContent = 'nene & muka';
  const statsEl = document.createElement('span');
  statsEl.className = 'ctx-stats';
  header.append(title, statsEl);

  const teleEl = document.createElement('div');
  teleEl.className = 'ctx-telemetry';
  teleEl.hidden = true;

  const teleLeft = document.createElement('span');
  teleLeft.className = 'ctx-tele-left';
  const teleDot = document.createElement('span');
  teleDot.className = 'ctx-tele-dot';
  const teleProj = document.createElement('span');
  teleProj.className = 'ctx-tele-proj';
  teleLeft.append(teleDot, teleProj);

  const teleRight = document.createElement('span');
  teleRight.className = 'ctx-tele-right';
  const teleCtxWrap = document.createElement('span');
  teleCtxWrap.className = 'ctx-tele-ctx';
  const teleBar = document.createElement('span');
  teleBar.className = 'ctx-tele-bar';
  const teleBarFill = document.createElement('span');
  teleBarFill.className = 'ctx-tele-bar-fill';
  teleBar.appendChild(teleBarFill);
  const teleCtxText = document.createElement('span');
  teleCtxWrap.append(teleBar, teleCtxText);

  const teleCost = document.createElement('span');
  teleCost.className = 'ctx-tele-cost';

  const teleSwarmBtn = document.createElement('button');
  teleSwarmBtn.type = 'button';
  teleSwarmBtn.className = 'ctx-tele-swarm';
  teleSwarmBtn.hidden = true;
  teleSwarmBtn.title = 'inspect active swarm workers';
  teleSwarmBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const respawnables = getRespawnableAgents();
    const workers = Object.values(snap.babies || {}).filter((b) => b && b.phase !== 'home' && b.phase !== 'done');
    if (respawnables.length > 0 && activeMenuTab !== 'care') {
      activeMenuTab = 'care';
      menuFocusIdx = 0;
      renderMenu(true);
      return;
    }
    if (workers.length > 0) {
      closeMenu();
      reactionKind = 'pet';
      reactionText = workers
        .slice(0, 4)
        .map((w) => `${(w.label || w.role || 'worker').toLowerCase()} (${w.workerStatus || w.state})`)
        .join(' · ');
      reactionUntil = performance.now() + 4500;
    } else if (respawnables.length > 0) {
      fireIpc(window.mukaOverlay?.respawnBaby?.());
      closeMenu();
    }
  });

  teleRight.append(teleCtxWrap, teleCost, teleSwarmBtn);
  teleEl.append(teleLeft, teleRight);
  headerWrap.append(header, teleEl);

  const tabsBar = document.createElement('div');
  tabsBar.className = 'ctx-tabs';
  tabsBar.setAttribute('role', 'tablist');
  const tabBtns = new Map<MenuTab, HTMLButtonElement>();
  for (const tabId of MENU_TABS) {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = 'ctx-tab';
    tBtn.dataset.menuTab = tabId;
    tBtn.setAttribute('role', 'tab');
    tBtn.textContent = tabId;
    tBtn.addEventListener('click', () => {
      activeMenuTab = tabId;
      menuFocusIdx = 0;
      renderMenu(true);
    });
    tabBtns.set(tabId, tBtn);
    tabsBar.appendChild(tBtn);
  }
  const tabIndicator = document.createElement('span');
  tabIndicator.className = 'ctx-tab-indicator';
  tabsBar.appendChild(tabIndicator);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'ctx-body';

  const footerEl = document.createElement('div');
  footerEl.className = 'ctx-footer';
  footerEl.hidden = true;

  ctxMenu.append(headerWrap, tabsBar, bodyEl, footerEl);
  menuShell = {
    statsEl,
    teleEl,
    teleDot,
    teleProj,
    teleCtxWrap,
    teleCtxText,
    teleBarFill,
    teleCost,
    teleSwarmBtn,
    tabBtns,
    tabIndicator,
    bodyEl,
    footerEl,
  };
  return menuShell;
}

function updateMenuHeader(shell: NonNullable<typeof menuShell>) {
  const starCount = typeof snap.stats?.stars === 'number' ? snap.stats.stars : 0;
  shell.statsEl.textContent = `lv ${snap.stats.level} · ${starCount} ★`;

  const projName = !isStreamMode ? snap.context?.project?.name?.trim().toLowerCase() : '';
  const arch = snap.context?.project?.archetype?.trim().toLowerCase() || '';
  const ctxPct = snap.usage?.contextLeftPct;
  const hasCtx = typeof ctxPct === 'number' && Number.isFinite(ctxPct);
  const costStr = !isStreamMode ? formatUsdShort(snap.usage?.daily?.costUsd) : '';
  const activeWorkers = Object.values(snap.babies || {}).filter(
    (b) => b && b.phase !== 'home' && b.phase !== 'done'
  ).length;
  const respawnCount = getRespawnableAgents().length;

  const showTele = Boolean(projName || arch || hasCtx || costStr || activeWorkers > 0 || respawnCount > 0);
  shell.teleEl.hidden = !showTele;
  if (!showTele) return;

  shell.teleProj.textContent = projName || arch || 'desk';
  shell.teleProj.title = arch && projName ? `${projName} (${arch})` : projName || arch;

  if (hasCtx) {
    const pct = Math.max(0, Math.min(100, Math.round(ctxPct)));
    shell.teleCtxWrap.hidden = false;
    shell.teleCtxText.textContent = `ctx ${pct}%`;
    shell.teleBarFill.style.width = `${pct}%`;
    shell.teleBarFill.dataset.level = pct < 15 ? 'low' : pct < 40 ? 'warn' : 'ok';
    const modelLbl = snap.usage?.modelLabel || snap.usage?.model || 'model';
    shell.teleCtxWrap.title = `${modelLbl} · ${pct}% context left`;
  } else {
    shell.teleCtxWrap.hidden = true;
  }

  if (costStr) {
    shell.teleCost.hidden = false;
    shell.teleCost.textContent = costStr;
    shell.teleCost.title = `today's api equivalent value`;
  } else {
    shell.teleCost.hidden = true;
  }

  if (activeWorkers > 0 || respawnCount > 0) {
    shell.teleSwarmBtn.hidden = false;
    if (activeWorkers > 0 && respawnCount > 0) {
      shell.teleSwarmBtn.textContent = `⋔ ${activeWorkers} · +${respawnCount}`;
      shell.teleSwarmBtn.title = `${activeWorkers} active · ${respawnCount} recallable (click to respawn in care)`;
    } else if (activeWorkers > 0) {
      shell.teleSwarmBtn.textContent = `⋔ ${activeWorkers}`;
      shell.teleSwarmBtn.title = 'inspect active swarm workers';
    } else {
      shell.teleSwarmBtn.textContent = `⋔ +${respawnCount}`;
      shell.teleSwarmBtn.title = `respawn ${respawnCount} dismissed or completed copies`;
    }
  } else {
    shell.teleSwarmBtn.hidden = true;
  }
}

function buildToggleRow(item: Extract<MenuItem, { kind: 'toggle' }>, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ctx-toggle-row' + (item.on ? ' is-on' : '');
  btn.setAttribute('role', 'menuitemcheckbox');
  btn.setAttribute('aria-checked', String(item.on));
  const lbl = document.createElement('span');
  lbl.textContent = item.label;
  const sw = document.createElement('span');
  sw.className = 'ctx-switch';
  sw.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('span');
  thumb.className = 'ctx-switch-thumb';
  sw.appendChild(thumb);
  btn.append(lbl, sw);
  btn.addEventListener('click', onClick);
  return btn;
}

function buildSegmentedRow(item: Extract<MenuItem, { kind: 'segmented' }>): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'ctx-seg-row';
  row.tabIndex = 0;
  const lbl = document.createElement('span');
  lbl.className = 'ctx-seg-label';
  lbl.textContent = item.label;
  const grp = document.createElement('div');
  grp.className = 'ctx-seg-group';
  for (const opt of item.options) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'ctx-seg-chip' + (opt.value === item.value ? ' active' : '');
    chip.textContent = opt.label;
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      void activateMenuItem(item, opt.value);
    });
    grp.appendChild(chip);
  }
  row.append(lbl, grp);
  return row;
}

function buildSliderRow(item: Extract<MenuItem, { kind: 'slider' }>): { row: HTMLDivElement; input: HTMLInputElement } {
  const row = document.createElement('div');
  row.className = 'ctx-slider-row';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'ctx-mute-btn';
  muteBtn.innerHTML = item.value <= 0 ? UI_ICONS.volumeMute : UI_ICONS.volume;
  muteBtn.title = item.value <= 0 ? 'unmute volume' : 'mute volume';
  muteBtn.setAttribute('aria-label', muteBtn.title);

  const lbl = document.createElement('span');
  lbl.className = 'ctx-slider-label';
  lbl.textContent = item.label;

  const input = document.createElement('input');
  input.type = 'range';
  input.className = 'ctx-slider-input';
  input.min = String(item.min);
  input.max = String(item.max);
  input.step = String(item.step);
  input.value = String(item.value);
  input.setAttribute('aria-label', item.label);

  const valEl = document.createElement('span');
  valEl.className = 'ctx-slider-val';
  valEl.textContent = `${item.value}%`;

  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextVol = voiceVolume > 0.001 ? 0 : Math.max(0.15, lastNonZeroVolume);
    applyVolumeLive(nextVol, true);
    renderMenu(true);
  });
  input.addEventListener('pointerdown', () => {
    isDraggingVolume = true;
  });
  input.addEventListener('pointerup', () => {
    isDraggingVolume = false;
  });
  input.addEventListener('input', () => {
    const pct = Number(input.value);
    valEl.textContent = `${pct}%`;
    muteBtn.innerHTML = pct <= 0 ? UI_ICONS.volumeMute : UI_ICONS.volume;
    applyVolumeLive(pct / 100, false);
  });
  input.addEventListener('change', () => {
    isDraggingVolume = false;
    applyVolumeLive(Number(input.value) / 100, true);
  });

  row.append(muteBtn, lbl, input, valEl);
  return { row, input };
}

function buildSnackCard(
  item: Extract<MenuItem, { kind: 'swatch' }>,
  onClick: () => void
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ctx-snack-card';
  btn.disabled = item.locked;
  btn.title = `${item.label} (${item.hint})`;

  const iconWrap = document.createElement('span');
  iconWrap.className = 'ctx-snack-icon';
  iconWrap.innerHTML = item.icon;

  const lbl = document.createElement('span');
  lbl.className = 'ctx-swatch-label';
  lbl.textContent = item.label;

  const hint = document.createElement('span');
  hint.className = 'ctx-swatch-hint';
  hint.textContent = item.hint;

  btn.append(iconWrap, lbl, hint);
  btn.addEventListener('click', onClick);
  return btn;
}

function buildSwatchButton(
  item: Extract<MenuItem, { kind: 'swatch' }>,
  onClick: () => void
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ctx-swatch' + (item.equipped ? ' equipped' : '') + (item.buyable ? ' buyable' : '');
  btn.disabled = item.locked;
  btn.title = `${item.label} · ${item.hint}`;

  const iconWrap = document.createElement('span');
  iconWrap.className = 'ctx-swatch-icon';
  iconWrap.innerHTML = item.icon;

  if (Array.isArray(item.colors) && item.colors.length > 0) {
    const dots = document.createElement('span');
    dots.className = 'ctx-swatch-dots';
    dots.setAttribute('aria-hidden', 'true');
    for (const c of item.colors.slice(0, 2)) {
      const d = document.createElement('span');
      d.className = 'ctx-swatch-dot';
      d.style.backgroundColor = c;
      dots.appendChild(d);
    }
    iconWrap.appendChild(dots);
  }

  const textWrap = document.createElement('span');
  textWrap.className = 'ctx-swatch-text';
  const lbl = document.createElement('span');
  lbl.className = 'ctx-swatch-label';
  lbl.textContent = item.label;
  const hint = document.createElement('span');
  hint.className = 'ctx-swatch-hint';
  hint.textContent = item.hint;
  textWrap.append(lbl, hint);

  btn.append(iconWrap, textWrap);
  btn.addEventListener('click', onClick);
  return btn;
}

function repositionMenu(anchorX = menuAnchorX, anchorY = menuAnchorY) {
  if (ctxMenu.hidden) return;
  const mw = ctxMenu.offsetWidth || 356;
  const mh = ctxMenu.offsetHeight || 420;
  const margin = 10;
  let mx = anchorX - mw / 2;
  let my = anchorY - mh - 12;
  if (my < margin) {
    my = anchorY + 14;
  }
  if (my + mh > boundsH - margin) {
    my = boundsH - mh - margin;
  }
  mx = Math.max(margin, Math.min(boundsW - mw - margin, mx));
  my = Math.max(margin, Math.min(boundsH - mh - margin, my));
  ctxMenu.style.left = `${Math.round(mx)}px`;
  ctxMenu.style.top = `${Math.round(my)}px`;
}

function renderMenu(preserveFocus = false) {
  const shell = ensureMenuShell();
  const model = getMenuModel();
  const allTabItems = model[activeMenuTab];

  // Validate activeClosetCat before filtering visible items.
  if (activeMenuTab === 'closet') {
    const present = new Set<ClosetCategory>();
    for (const item of allTabItems) {
      if (item.kind === 'swatch' && item.category) present.add(item.category);
    }
    const available = CLOSET_CATEGORY_ORDER.filter((c) => present.has(c));
    if (available.length > 0 && !available.includes(activeClosetCat)) {
      activeClosetCat = available[0];
    }
  }

  const items = visibleMenuItems(allTabItems, activeMenuTab, activeClosetCat);
  currentVisibleMenuItems = items;
  if (menuFocusIdx < 0 || menuFocusIdx >= items.length) {
    menuFocusIdx = nextFocusIndex(items, -1, 'Home');
  }

  const prevScrollTop = lastRenderedMenuTab === activeMenuTab ? shell.bodyEl.scrollTop : 0;
  lastRenderedMenuTab = activeMenuTab;

  updateMenuHeader(shell);

  for (const [tabId, btn] of shell.tabBtns.entries()) {
    const isAct = tabId === activeMenuTab;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-selected', String(isAct));
  }
  const activeIdx = MENU_TABS.indexOf(activeMenuTab);
  shell.tabIndicator.style.transform = `translateX(${activeIdx * 100}%)`;

  const body = shell.bodyEl;
  const footer = shell.footerEl;
  body.textContent = '';
  footer.textContent = '';
  footer.hidden = true;

  const focusEls: Array<HTMLElement | null> = new Array(items.length).fill(null);

  if (activeMenuTab === 'care') {
    // Inline vitals mini-strip
    const vitals = document.createElement('div');
    vitals.className = 'ctx-vitals';
    const aff = Math.max(0, Math.min(100, Math.round(snap.stats.affection)));
    const eng = Math.max(0, Math.min(100, Math.round(snap.stats.energy)));
    const xpPct = Math.max(0, Math.min(100, Math.round((snap.stats.xp / Math.max(1, snap.stats.nextLevelXp)) * 100)));
    const vitalDefs: Array<{ kind: 'mood' | 'energy' | 'xp'; label: string; val: string; pct: number }> = [
      { kind: 'mood', label: 'mood', val: String(aff), pct: aff },
      { kind: 'energy', label: 'energy', val: String(eng), pct: eng },
      { kind: 'xp', label: 'xp', val: `${xpPct}%`, pct: xpPct },
    ];
    for (const v of vitalDefs) {
      const col = document.createElement('div');
      col.className = 'ctx-vital';
      const head = document.createElement('div');
      head.className = 'ctx-vital-head';
      const lEl = document.createElement('span');
      lEl.textContent = v.label;
      const vEl = document.createElement('span');
      vEl.className = 'ctx-vital-val';
      vEl.textContent = v.val;
      head.append(lEl, vEl);
      const track = document.createElement('div');
      track.className = 'ctx-vital-track';
      const fill = document.createElement('div');
      fill.className = 'ctx-vital-fill';
      fill.dataset.kind = v.kind;
      fill.style.width = `${v.pct}%`;
      track.appendChild(fill);
      col.append(head, track);
      vitals.appendChild(col);
    }
    body.appendChild(vitals);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'ctx-actions-row';
    const respawnStrip = document.createElement('div');
    respawnStrip.className = 'ctx-respawn-strip';
    const respawnLbl = document.createElement('span');
    respawnLbl.className = 'ctx-respawn-label';
    respawnLbl.textContent = 'respawn';
    respawnStrip.appendChild(respawnLbl);
    let respawnCountInStrip = 0;
    const segWrap = document.createElement('div');
    const snackGrid = document.createElement('div');
    snackGrid.className = 'ctx-snack-grid';

    items.forEach((item, idx) => {
      if (item.kind === 'action' && (item.id.startsWith('respawn:') || item.id === 'respawn-all')) {
        respawnCountInStrip++;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-respawn-btn' + (item.id === 'respawn-all' ? ' is-all' : '');
        btn.title = item.hint ? `${item.label} (${item.hint})` : item.label;
        btn.setAttribute('aria-label', item.label);
        if (item.icon) {
          const ic = document.createElement('span');
          ic.className = 'ctx-respawn-icon';
          ic.innerHTML = item.icon;
          btn.appendChild(ic);
        }
        const lbl = document.createElement('span');
        lbl.textContent = item.id === 'respawn-all' ? 'all' : item.label.replace(/^respawn\s+/, '');
        btn.appendChild(lbl);
        btn.addEventListener('click', () => void activateMenuItem(item));
        respawnStrip.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'action') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'ctx-action-btn' +
          (item.active ? ' is-active' : '') +
          (item.id === 'timeline' || item.id === 'sprint-pause' ? ' full-span' : '');
        if (item.icon) {
          const ic = document.createElement('span');
          ic.className = 'ctx-action-icon';
          ic.innerHTML = item.icon;
          btn.appendChild(ic);
        }
        const lbl = document.createElement('span');
        lbl.textContent = item.label;
        btn.appendChild(lbl);
        if (item.hint) {
          const h = document.createElement('span');
          h.className = 'ctx-action-hint';
          h.textContent = item.hint;
          btn.appendChild(h);
        }
        btn.addEventListener('click', () => void activateMenuItem(item));
        actionsRow.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'segmented') {
        const row = buildSegmentedRow(item);
        segWrap.appendChild(row);
        focusEls[idx] = row;
      } else if (item.kind === 'swatch') {
        const btn = buildSnackCard(item, () => void activateMenuItem(item));
        snackGrid.appendChild(btn);
        focusEls[idx] = btn;
      }
    });

    body.appendChild(actionsRow);
    if (respawnCountInStrip > 0) body.appendChild(respawnStrip);
    if (segWrap.childElementCount > 0) body.appendChild(segWrap);
    body.appendChild(snackGrid);
  } else if (activeMenuTab === 'closet') {
    const subBar = document.createElement('div');
    subBar.className = 'ctx-subtabs';
    for (const cat of CLOSET_CATEGORY_ORDER) {
      const sBtn = document.createElement('button');
      sBtn.type = 'button';
      sBtn.className = 'ctx-subtab' + (cat === activeClosetCat ? ' active' : '');
      sBtn.dataset.closetCat = cat;
      sBtn.textContent = cat;
      sBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        activeClosetCat = cat;
        menuFocusIdx = 0;
        renderMenu(true);
      });
      subBar.appendChild(sBtn);
    }
    body.appendChild(subBar);

    const presetsBar = document.createElement('div');
    presetsBar.className = 'ctx-presets';
    for (let i = 0; i < 3; i++) {
      const saved = outfitPresets[i];
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'ctx-preset-btn' + (saved ? ' has-saved' : '');
      pBtn.textContent = saved ? saved.name.toLowerCase() : `look ${i + 1}`;
      pBtn.title = saved ? `wear ${saved.name.toLowerCase()} (right-click to overwrite)` : `save current look to slot ${i + 1}`;
      pBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        activePresetSaveTarget = i;
        if (outfitPresets[i]) applyOutfitPreset(i);
        else saveOutfitPreset(i);
      });
      pBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activePresetSaveTarget = i;
        saveOutfitPreset(i);
      });
      presetsBar.appendChild(pBtn);
    }
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ctx-preset-util';
    saveBtn.textContent = 'save';
    saveBtn.title = `save current outfit into look ${activePresetSaveTarget + 1}`;
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      saveOutfitPreset(activePresetSaveTarget);
    });
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ctx-preset-util';
    clearBtn.textContent = 'clear';
    clearBtn.title = `clear ${activeClosetCat} items`;
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      clearClosetCategory(activeClosetCat);
    });
    presetsBar.append(saveBtn, clearBtn);
    body.appendChild(presetsBar);

    const grid = document.createElement('div');
    grid.className = 'ctx-swatch-grid';
    items.forEach((item, idx) => {
      if (item.kind === 'swatch') {
        const btn = buildSwatchButton(item, () => void activateMenuItem(item));
        grid.appendChild(btn);
        focusEls[idx] = btn;
      }
    });
    body.appendChild(grid);
  } else {
    const footerIds = new Set(['calibrate', 'drop-floor', 'dismiss', 'close-stream']);
    const sectionTitles: Record<'audio' | 'companion' | 'stream', string> = {
      audio: 'audio',
      companion: 'companion',
      stream: 'stream & updates',
    };
    const sectionContainers = new Map<string, HTMLDivElement>();
    const sectionToggleGrids = new Map<string, HTMLDivElement>();
    const ensureSection = (secKey: 'audio' | 'companion' | 'stream') => {
      let el = sectionContainers.get(secKey);
      if (!el) {
        el = document.createElement('div');
        el.className = 'ctx-section';
        const heading = document.createElement('div');
        heading.className = 'ctx-section-label';
        heading.textContent = sectionTitles[secKey];
        el.appendChild(heading);
        sectionContainers.set(secKey, el);
        body.appendChild(el);
      }
      return el;
    };
    const ensureToggleGrid = (secKey: 'audio' | 'companion' | 'stream') => {
      let grid = sectionToggleGrids.get(secKey);
      if (!grid) {
        const parent = ensureSection(secKey);
        grid = document.createElement('div');
        grid.className = 'ctx-toggle-grid';
        parent.appendChild(grid);
        sectionToggleGrids.set(secKey, grid);
      }
      return grid;
    };

    let companionPair: HTMLDivElement | null = null;
    let updateRow: HTMLDivElement | null = null;
    const ensureUpdateRow = () => {
      if (!updateRow) {
        const parent = ensureSection('stream');
        updateRow = document.createElement('div');
        updateRow.className = 'ctx-update-row';
        parent.appendChild(updateRow);
      }
      return updateRow;
    };

    items.forEach((item, idx) => {
      if (item.kind === 'slider') {
        const parent = ensureSection(item.section || 'audio');
        const { row, input } = buildSliderRow(item);
        parent.appendChild(row);
        focusEls[idx] = input;
      } else if (item.kind === 'toggle' && item.id === 'auto-update') {
        const row = ensureUpdateRow();
        const btn = buildToggleRow(item, () => void activateMenuItem(item));
        btn.title = 'automatically check and install updates from github';
        row.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'toggle') {
        const grid = ensureToggleGrid(item.section || 'companion');
        const btn = buildToggleRow(item, () => void activateMenuItem(item));
        grid.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'action' && item.id === 'load-update') {
        const row = ensureUpdateRow();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-update-btn' + (item.active ? ' is-active' : '');
        btn.disabled = Boolean(item.disabled);
        const ver = updateStatus?.currentShort || updateStatus?.currentVersion || '';
        const err = updateStatus?.error || '';
        const sum = updateStatus?.summary || '';
        btn.title = err
          ? err
          : updateStatus?.available && sum
            ? `${sum} (click to load)`
            : ver
              ? `current build ${ver} · click to check and load update`
              : 'check github and load latest update';
        if (item.icon) {
          const ic = document.createElement('span');
          ic.className = 'ctx-update-icon';
          ic.innerHTML = item.icon;
          btn.appendChild(ic);
        }
        const lbl = document.createElement('span');
        lbl.textContent = item.label;
        btn.appendChild(lbl);
        btn.addEventListener('click', () => void activateMenuItem(item));
        row.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'segmented') {
        const parent = ensureSection(item.section || 'companion');
        const row = buildSegmentedRow(item);
        if (item.id === 'renderer' || item.id === 'narration') {
          if (!companionPair) {
            companionPair = document.createElement('div');
            companionPair.className = 'ctx-seg-pair';
            parent.appendChild(companionPair);
          }
          companionPair.appendChild(row);
        } else {
          parent.appendChild(row);
        }
        focusEls[idx] = row;
      } else if (item.kind === 'action' && footerIds.has(item.id)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-footer-btn' + (item.danger ? ' danger' : '');
        btn.textContent = item.label;
        btn.addEventListener('click', () => void activateMenuItem(item));
        footer.appendChild(btn);
        focusEls[idx] = btn;
      }
    });
    footer.hidden = footer.childElementCount === 0;
  }

  currentFocusEls = focusEls;
  if (prevScrollTop > 0) body.scrollTop = prevScrollTop;
  repositionMenu();
  if (preserveFocus && focusEls[menuFocusIdx]) {
    focusEls[menuFocusIdx]?.focus();
  }
}

function refreshOpenMenu() {
  if (ctxMenu.hidden || isDraggingVolume) return;
  const activeEl = document.activeElement;
  const preserve = Boolean(activeEl && ctxMenu.contains(activeEl));
  renderMenu(preserve);
}

// Right-click menu
function openMenu(x: number, y: number) {
  menuAnchorX = x;
  menuAnchorY = y;
  menuFocusIdx = 0;
  ctxMenu.hidden = false;
  modalFocus.sync();
  renderMenu(true);
  repositionMenu(x, y);
  setClickThrough(false);
}

function closeMenu(restoreFocus = true) {
  if (!ctxMenu.hidden) {
    ctxMenu.hidden = true;
    isDraggingVolume = false;
    modalFocus.sync(restoreFocus);
    if (!modalFocus.isFocused()) setClickThrough(true);
  }
}

window.addEventListener('keydown', (e) => {
  if (babyCtxMenu && !babyCtxMenu.hidden && e.key === 'Escape') {
    e.preventDefault();
    closeBabyMenu(true);
    return;
  }
  if (ctxMenu.hidden) return;
  const items = currentVisibleMenuItems;

  if (e.key === 'Escape') {
    e.preventDefault();
    closeMenu();
    return;
  }
  if (e.key === '1' || e.key === '2' || e.key === '3') {
    e.preventDefault();
    activeMenuTab = MENU_TABS[Number(e.key) - 1];
    menuFocusIdx = 0;
    renderMenu(true);
    return;
  }
  if (e.key === '[' || e.key === ']') {
    e.preventDefault();
    const cur = MENU_TABS.indexOf(activeMenuTab);
    const next = (cur + (e.key === ']' ? 1 : -1) + MENU_TABS.length) % MENU_TABS.length;
    activeMenuTab = MENU_TABS[next];
    menuFocusIdx = 0;
    renderMenu(true);
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const focusedItem = items[menuFocusIdx];
    const keyTargetEl = e.target instanceof Element ? e.target : null;
    if (keyTargetEl?.classList.contains('ctx-slider-input')) {
      return;
    }
    e.preventDefault();
    const onSegRow =
      focusedItem?.kind === 'segmented' &&
      (keyTargetEl?.closest('.ctx-seg-row') !== null || e.target === document.body);
    if (onSegRow && focusedItem.kind === 'segmented' && focusedItem.options.length > 0) {
      const curOpt = focusedItem.options.findIndex((o) => o.value === focusedItem.value);
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const nextOpt =
        focusedItem.options[(Math.max(0, curOpt) + step + focusedItem.options.length) % focusedItem.options.length];
      if (nextOpt) {
        void activateMenuItem(focusedItem, nextOpt.value);
      }
      return;
    }
    if (focusedItem?.kind === 'swatch') {
      const nextIdx = nextFocusIndex(items, menuFocusIdx, e.key === 'ArrowRight' ? 'ArrowDown' : 'ArrowUp');
      if (nextIdx >= 0) {
        menuFocusIdx = nextIdx;
        currentFocusEls[menuFocusIdx]?.focus();
      }
      return;
    }
    const cur = MENU_TABS.indexOf(activeMenuTab);
    const next = (cur + (e.key === 'ArrowRight' ? 1 : -1) + MENU_TABS.length) % MENU_TABS.length;
    activeMenuTab = MENU_TABS[next];
    menuFocusIdx = 0;
    renderMenu(true);
    return;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    const nextIdx = nextFocusIndex(items, menuFocusIdx, e.key);
    if (nextIdx >= 0) {
      menuFocusIdx = nextIdx;
      currentFocusEls[menuFocusIdx]?.focus();
    }
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    const keyTargetEl = e.target instanceof Element ? e.target : null;
    if (keyTargetEl?.closest('.ctx-tab, .ctx-subtab, .ctx-preset-btn, .ctx-preset-util, .ctx-seg-chip, .ctx-slider-input, .ctx-mute-btn, .ctx-tele-swarm')) {
      return;
    }
    const active = items[menuFocusIdx];
    if (active) {
      e.preventDefault();
      void activateMenuItem(active);
    }
  }
});

async function triggerPet(target: 'nene' | 'muka') {
  const now = performance.now();
  reactionKind = target === 'muka' ? 'muka' : 'pet';
  reactionUntil = now + 3000;
  if (target === 'muka') {
    const head = lastFrameData.muka.points[0] || lastFrameData.pos;
    burst('spark', head.x, head.y - 14, 7);
  } else {
    renderer.triggerSquish?.(0.16);
    burst('heart', lastFrameData.pos.x, lastFrameData.pos.y - 96, 6);
  }
  const updated = await window.mukaOverlay?.pet(target).catch(() => undefined);
  if (updated) {
    applySnapshot(updated);
    if (updated.reaction?.text) reactionText = updated.reaction.text;
  } else {
    reactionText = target === 'muka' ? 'muka wiggled happily!' : 'nene smiled softly under her hoodie.';
  }
  maybeSpeak(reactionText, target === 'muka' ? 'muka' : 'nene', false);

  if (target === 'nene') {
    const petNow = performance.now();
    petTimes = petTimes.filter((t) => petNow - t <= 4000);
    petTimes.push(petNow);
    if (petTimes.length >= 3) {
      petTimes = [];
      executeFx(planPetComboFx(makeFxCtx(petNow)), petNow);
    }
  }
}

async function triggerFeed(snack: string) {
  const beforeStars = typeof snap.stats?.stars === 'number' ? snap.stats.stars : 0;
  const updated = await window.mukaOverlay?.feed(snack).catch(() => undefined);
  if (updated) {
    applySnapshot(updated);
    const shortMsg = updated.reaction?.text || '';
    if (shortMsg.startsWith('need ') && (updated.stats?.stars ?? beforeStars) === beforeStars) {
      reactionKind = 'pet';
      reactionText = shortMsg;
      reactionUntil = performance.now() + 2600;
      return;
    }
  }
  buffs = applySnackBuff(buffs, snack, simNowMs);
  if (snack === 'leaf') {
    const lx = Math.max(
      ACTOR_BOX.halfW,
      Math.min(boundsW - ACTOR_BOX.halfW, lastFrameData.pos.x + lastFrameData.facing * 70)
    );
    leafAt = { x: lx, y: floorY() - 6 };
    leafExpiresAt = performance.now() + 8000;
    for (let i = particles.length - 1; i >= 0; i--) {
      if (particles[i].kind === 'leaf') particles.splice(i, 1);
    }
    particles.push({
      x: leafAt.x,
      y: leafAt.y,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: Number.POSITIVE_INFINITY,
      size: 7,
      color: '#7EA88C',
      kind: 'leaf',
    });
    if (updated?.reaction?.text) {
      reactionKind = 'snack';
      reactionText = updated.reaction.text;
      reactionUntil = performance.now() + 3400;
    }
    return;
  }

  const now = performance.now();
  reactionKind = 'snack';
  reactionUntil = now + 3400;
  renderer.triggerSquish?.(0.15);
  burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 72, snack === 'ramen' ? 11 : 7);
  burst('heart', lastFrameData.pos.x, lastFrameData.pos.y - 95, snack === 'boba' ? 6 : 3);
  if (updated?.reaction?.text) reactionText = updated.reaction.text;
  maybeSpeak(reactionText || 'yum!', 'nene', false);
}

function applySnapshot(next: OverlaySnapshot) {
  const prevState = snap.state;
  const prevLocked = snap.lockedIn;
  const prevDetail = snap.detail;
  const prevReasoning = snap.reasoning;
  const prevTurnDotsLen = Array.isArray(snap.turnDots) ? snap.turnDots.length : 0;
  snap = next;
  if (next.detail !== prevDetail || next.reasoning !== prevReasoning) {
    bubble.classList.remove('expanded');
  }
  if (next.lockedIn) {
    recapPill.hide();
    chatDwellMs = 0;
    lastChatDwellAt = -Infinity;
  }
  if (typeof next.turnStartedAt === 'number' && next.turnStartedAt > lastTurnStartedAt) {
    if (lastTurnStartedAt > 0) {
      clearWorkCards(false);
    }
    lastTurnStartedAt = next.turnStartedAt;
  }
  if (next.state !== 'sleeping' && (next.lockedIn || next.state !== 'idle')) {
    recordActivitySample(Date.now());
  }
  if (prevLocked && !next.lockedIn) {
    lastStopAt = Date.now();
    settleWorkCards(5500);
  } else if (!next.lockedIn && (next.state === 'idle' || next.state === 'sleeping')) {
    clearWorkCards(false);
  }
  syncBabiesFromSnapshot(next);
  syncBrainForce();

  // Refresh cached context-aware remark when project archetype or activity intent changes.
  const ctxProj = next.context?.project?.name?.trim() || '';
  const ctxArch = next.context?.project?.archetype?.trim() || '';
  const ctxIntent = next.context?.activity?.intent?.trim() || '';
  const nextCtxSig = `${ctxProj}|${ctxArch}|${ctxIntent}`;
  if (nextCtxSig !== lastContextSig) {
    const hadPrevCtx = lastContextSig !== '';
    lastContextSig = nextCtxSig;
    cachedContextLine = !isStreamMode ? contextLineFor(next.context, rng) || '' : '';
    const nowPerf = performance.now();
    if (
      hadPrevCtx &&
      cachedContextLine &&
      !focusMode &&
      !isStreamMode &&
      !isFocusSprintActive() &&
      showBubble &&
      !next.awaitingApproval &&
      !next.lockedIn &&
      nowPerf >= reactionUntil &&
      nowPerf - lastContextRemarkAt >= 90_000
    ) {
      lastContextRemarkAt = nowPerf;
      reactionKind = 'pet';
      reactionText = cachedContextLine;
      reactionUntil = nowPerf + 3400;
      maybeSpeak(cachedContextLine, 'nene', true);
    }
  }

  // Gentle one-shot low-context nudge when dropping <= 15% outside focus/stream mode.
  const ctxPct = next.usage?.contextLeftPct;
  const compactions = next.usage?.compactions ?? 0;
  if (
    !focusMode &&
    !isStreamMode &&
    !isFocusSprintActive() &&
    showBubble &&
    typeof ctxPct === 'number' &&
    Number.isFinite(ctxPct) &&
    ctxPct <= 15
  ) {
    const key = `${compactions}:${next.usage?.model || ''}`;
    if (lowContextNudgedKey !== key) {
      lowContextNudgedKey = key;
      reactionKind = 'pet';
      reactionText = `${COPY.contextLow} (${Math.max(0, Math.round(ctxPct))}% left)`;
      reactionUntil = performance.now() + 4000;
    }
  } else if (typeof ctxPct === 'number' && ctxPct > 30) {
    lowContextNudgedKey = '';
  }

  const waitingNow = isWaitingOnTeam(next);
  const trueAllDoneNow = isTrulyAllDone(next);

  // Per-worker completion feedback (subtle sparkle + accurate progress line, never false all-done confetti)
  const workerEv = next.lastWorkerEvent;
  if (workerEv && typeof workerEv.ts === 'number' && workerEv.ts > lastHandledWorkerEventTs) {
    lastHandledWorkerEventTs = workerEv.ts;
    if (!focusMode) {
      burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 78, 8);
    }
    if (!focusMode && !isFocusSprintActive() && showBubble && !next.awaitingApproval) {
      const line = formatWorkerDoneLine(workerEv, isStreamMode);
      reactionKind = 'pet';
      reactionText = line;
      reactionUntil = performance.now() + 3600;
      if (!isStreamMode) maybeSpeak(line, 'nene', true);
    }
  }

  if (!focusMode) {
    if (trueAllDoneNow && !prevTrueAllDone) {
      burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 90, 14);
      if (wasWaitingOnTeam) {
        setOneShot('cheer', 'happy', 2600);
        if (!isStreamMode && !isFocusSprintActive() && showBubble && performance.now() >= reactionUntil) {
          reactionKind = 'pet';
          reactionText = 'all copies wrapped up!';
          reactionUntil = performance.now() + 3200;
        }
      }
    } else if (next.state === 'error' && prevState !== 'error') {
      brain.startle();
      setOneShot(null, 'surprised', 600);
      burst('sweat', lastFrameData.pos.x + 20, lastFrameData.pos.y - 90, 3);
    }
  }
  wasWaitingOnTeam = waitingNow;
  prevTrueAllDone = trueAllDoneNow;

  if (next.reaction && next.reaction.ts > lastReactionTs) {
    lastReactionTs = next.reaction.ts;
    reactionKind = next.reaction.kind;
    reactionText = next.reaction.text;
    reactionUntil = performance.now() + 3400;
    if (next.reaction.kind !== 'muka' && !(next.reaction.kind === 'snack' && leafAt)) {
      renderer.triggerSquish?.(0.14);
    }
    maybeSpeak(next.reaction.text, next.reaction.kind === 'muka' ? 'muka' : 'nene', false);
  }

  // Live-update open timeline panel when turn steps advance.
  const nextTurnDotsLen = Array.isArray(next.turnDots) ? next.turnDots.length : 0;
  if (
    timeline.isOpen() &&
    (nextTurnDotsLen !== prevTurnDotsLen || next.state !== prevState || next.detail !== prevDetail)
  ) {
    window.mukaOverlay?.getTurn?.().then((steps) => {
      if (steps && timeline.isOpen()) timeline.update(steps);
    }).catch(() => {});
  }

  if (!ctxMenu.hidden) {
    refreshOpenMenu();
  }
}

function layoutSig(n: NamedRects | null): string {
  if (!n) return 'none';
  const r = (x?: { x: number; y: number; width: number; height: number }) =>
    x ? `${Math.round(x.x)},${Math.round(x.y)},${Math.round(x.width)},${Math.round(x.height)}` : '';
  return `${r(n.chatInput)}|${r(n.sidePane)}|${r(n.terminal)}|${(n.editorTabs || [])
    .map((t) => `${t.label}:${r(t.rect)}`)
    .join(';')}`;
}

function getEffectiveLayout(now = Date.now()): NamedRects | null {
  return resolveEffectiveLayout({
    uiaLayout,
    calibratedLayout,
    win: { x: 0, y: 0, width: boundsW, height: boundsH },
    now,
    lastUiaMatchAt,
    firstVisibleAt,
    fallbackMs: UIA_FALLBACK_MS,
  });
}

function rebuildSurfaces() {
  const effective = getEffectiveLayout();
  lastLayoutSig = layoutSig(effective);
  const base = windowSurfaces(boundsW, boundsH);
  surfaces = namedToSurfaces(effective, base);
}

function updateViewport(w: number, h: number) {
  const nw = Math.max(300, w);
  const nh = Math.max(220, h);
  if (nw === boundsW && nh === boundsH) return;
  boundsW = nw;
  boundsH = nh;
  rebuildSurfaces();
  renderer.resize(boundsW, boundsH);
  resizeCanvas();

  const fy = floorY();
  if (customAnchor) {
    customAnchor = clampPosToWindow(customAnchor);
  }
  if (!brain.isTransferActive() && !isDragging && !pendingDrag) {
    const cur = brain.getBody().pos;
    const clamped = clampPosToWindow(cur);
    if (Math.hypot(clamped.x - cur.x, clamped.y - cur.y) > 4) {
      brain.summon(clamped);
    }
  }
  if (babyActors.size > 0) {
    const deskY = Math.max(40, fy - 6);
    for (const b of babyActors.values()) {
      b.pos.x = Math.max(28, Math.min(boundsW - 28, b.pos.x));
      b.pos.y = deskY;
      if (typeof b.stationX === 'number') {
        b.stationX = Math.max(42, Math.min(boundsW - 42, b.stationX));
      }
    }
  }
}

function clearTransferSafetyTimer() {
  if (transferSafetyTimer !== null) {
    window.clearTimeout(transferSafetyTimer);
    transferSafetyTimer = null;
  }
}

function finishTransferDepart() {
  clearTransferSafetyTimer();
  if (transferDepartAcked) return;
  transferDepartAcked = true;
  window.mukaOverlay?.ackTransferDepart?.();
}

function finishTransferArrive(landX: number, landY: number, now = performance.now()) {
  clearTransferSafetyTimer();
  transferPhase = 'idle';
  document.body.classList.remove('is-transferring');
  renderer.triggerSquish?.(0.18);
  if (!focusMode) {
    burst('spark', landX, landY - 10, 8);
    playFoley('thump', 0.35, now);
  }
  if (
    transferPendingArrivalLine &&
    !focusMode &&
    !isStreamMode &&
    !isFocusSprintActive() &&
    !snap.lockedIn &&
    showBubble &&
    now >= reactionUntil
  ) {
    reactionKind = 'pet';
    reactionText = transferPendingArrivalLine;
    reactionUntil = now + 1900;
  }
  transferPendingArrivalLine = '';
  syncBrainForce();
}

async function openFileTarget(target: OpenFileRequest) {
  if (isStreamMode || !target?.filePath) return;
  const res = await window.mukaOverlay?.openFile?.(target).catch(() => undefined);
  if (res && !res.ok && showBubble && !focusMode) {
    reactionKind = 'pet';
    reactionText = res.error ? `couldn't open file: ${res.error}` : "couldn't open that file";
    reactionUntil = performance.now() + 2600;
  }
}

mountWorkStack(workStack, {
  onOpenFile: (target) => {
    void openFileTarget(target);
  },
});
window.mukaOverlay?.onBounds((b) => updateViewport(b.width, b.height));
window.mukaOverlay?.onIgnoreMouseSync?.((effectiveIgnore) => {
  // Main reports its effective state; zone-forced input must not overwrite our own preference.
  document.body.classList.toggle('capture-surface', !effectiveIgnore);
  if (effectiveIgnore) ignoringMouse = true;
});
window.mukaOverlay?.onCursor?.((pt) => {
  if (pendingDrag || isDragging) {
    if (pt) {
      cursor = pt;
      cursorMovedMs = 0;
      updateActiveDrag(pt);
    }
    return;
  }
  if (mukaMouseDown) return;
  if (!pt) {
    cursor = null;
    hoverMs = 0;
    hoverNoticed = false;
    shakeDetector.reset();
    syncHoverInteraction(null);
    return;
  }
  if (!cursor || Math.hypot(pt.x - cursor.x, pt.y - cursor.y) > 1) {
    cursor = pt;
    cursorMovedMs = 0;
    if (shakeDetector.push(cursor, performance.now())) {
      shakeLatchedUntil = performance.now() + 600;
    }
  }
  syncHoverInteraction(cursor);
});
window.mukaOverlay?.onState((next) => applySnapshot(next));
window.mukaOverlay?.onReaction?.((r) => {
  if (!r) return;
  const now = performance.now();
  executeFx(planReactionFx(r, makeFxCtx(now)), now);
});
window.mukaOverlay?.onStruggle?.((flag) => {
  struggling = Boolean(flag);
  if (struggling) {
    lookTarget = null;
    renderer.setLookTarget?.(null);
  }
});
window.mukaOverlay?.onRecap?.((recap) => {
  if (isStreamMode) return;
  if (!recap) {
    recapPill.hide();
    return;
  }
  if (focusMode || sprintActive) return;
  if (recap.kind === 'done' && (isWaitingOnTeam(snap) || countWorkingBabies(snap) > 0)) {
    return;
  }
  recapPill.show(recap);
  if (recap.kind === 'welcome') {
    setOneShot('cheer', 'happy', 2200);
  }
});
window.mukaOverlay?.onMemory?.((payload) => {
  if (isStreamMode) return;
  if (payload && typeof payload.line === 'string' && payload.line.trim()) {
    memoryLine = payload.line.trim();
  }
});
window.mukaOverlay?.onLayout?.((layout) => {
  uiaLayout = layout;
  if (hasAnyLayoutRegion(layout)) {
    lastUiaMatchAt = Date.now();
  }
  rebuildSurfaces();
});
window.mukaOverlay?.onWork((item) => {
  recordActivitySample(Date.now());
  if (item?.file) lastFileWorkItem = item;
  if (!focusMode) {
    pushWorkCard(item);
    refreshFirstCardMetrics();
    if (!struggling && cachedFirstCardW > 0 && cachedFirstCardH > 0) {
      lookTarget = {
        x: cachedWorkStackLeft + cachedFirstCardW / 2,
        y: cachedWorkStackTop + cachedFirstCardH / 2,
      };
      lookTargetUntil = performance.now() + 1600;
    }
  }
});
window.mukaOverlay?.onWorkUpdate((upd) => {
  if (!focusMode && (snap.lockedIn || hasVisibleWorkCards())) {
    updateWorkCardOutput(upd.id, upd);
    refreshFirstCardMetrics();
  }
});
window.mukaOverlay?.onGitEvent?.((ev) => {
  if (!ev || focusMode || isFocusSprintActive()) return;
  const pos = lastFrameData.pos;
  if (ev.kind === 'commit' || ev.kind === 'initial') {
    const shortMsg = String(ev.msg || '').slice(0, 50);
    reactionKind = 'pet';
    reactionText = `committed: ${shortMsg}`;
    reactionUntil = performance.now() + 3200;
    setOneShot('cheer', 'happy', 3000);
    burst('confetti', pos.x, pos.y - 90, 16);
    maybeSpeak(reactionText, 'nene', false);
  } else if (ev.kind === 'amend') {
    reactionKind = 'pet';
    reactionText = 'quietly amended that commit...';
    reactionUntil = performance.now() + 3000;
    setOneShot('flustered', 'surprised', 3000);
    maybeSpeak(reactionText, 'nene', false);
  } else if (ev.kind === 'checkout') {
    reactionKind = 'pet';
    reactionText = `switched to ${ev.to || 'branch'}`;
    reactionUntil = performance.now() + 3000;
    setOneShot('peek', 'default', 3000);
    maybeSpeak(reactionText, 'nene', false);
  } else if (ev.kind === 'reset') {
    reactionKind = 'pet';
    reactionText = 'whoa, git reset!';
    reactionUntil = performance.now() + 3000;
    setOneShot('flustered', 'surprised', 3000);
    burst('sweat', pos.x + 20, pos.y - 90, 3);
    maybeSpeak(reactionText, 'nene', false);
  } else if (ev.kind === 'merge') {
    reactionKind = 'pet';
    reactionText = 'clean merge! high-five!';
    reactionUntil = performance.now() + 3000;
    setOneShot('cheer', 'happy', 3000);
    burst('spark', pos.x, pos.y - 80, 12);
    maybeSpeak(reactionText, 'muka', false);
  } else if (ev.kind === 'push') {
    reactionKind = 'pet';
    reactionText = 'pushed! paper plane away~';
    reactionUntil = performance.now() + 3000;
    setOneShot('cheer', 'happy', 3000);
    particles.push({
      x: pos.x + 18,
      y: pos.y - 88,
      vx: 70,
      vy: -150,
      life: 0,
      maxLife: 2.6,
      size: 10,
      color: '#EFE9DF',
      kind: 'plane',
    });
    maybeSpeak(reactionText, 'muka', false);
  }
});
window.mukaOverlay?.onTestSummary?.((summary) => {
  if (!summary || focusMode) return;
  scoreboardText = `✓ ${summary.passed}  ✗ ${summary.failed}`;
  scoreboardUntil = performance.now() + 6000;
  if (summary.failed > 0) {
    setOneShot('flustered', 'error', 3000);
    burst('sweat', lastFrameData.pos.x + 20, lastFrameData.pos.y - 90, 3);
    maybeSpeak('uh oh, tests failed', 'nene', false);
  } else {
    burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 80, 8);
    maybeSpeak('tests passed!', 'muka', false);
  }
});
window.mukaOverlay?.onUnlock?.((item) => {
  if (!item || focusMode) return;
  reactionKind = 'pet';
  reactionText = `unlocked: ${String(item.label || item.id).toLowerCase()}!`;
  reactionUntil = performance.now() + 4000;
  setOneShot('cheer', 'happy', 3000);
  burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 90, 16);
  maybeSpeak(reactionText, 'nene', false);
});

function applyPrefs(p: OverlayPrefs, initial = false) {
  const nextRoam = Boolean(p.roam);
  if (nextRoam && !roamEnabled) customAnchor = null;
  roamEnabled = nextRoam;
  showBubble = Boolean(p.bubble);
  const prevFocus = focusMode;
  focusMode = Boolean(p.focusMode);
  dockEnabled = Boolean(p.dockEnabled);
  voiceEnabled = p.voice !== false;
  foleyEnabled = p.foley !== false;
  ambientMode = isAmbientMode(p.ambient) ? p.ambient : 'off';
  seasonalEnabled = p.seasonal !== false;
  narrationMode = p.narration === 'cozy' ? 'cozy' : 'dev';
  applyPaperTheme(p.paperTheme);
  voiceVolume = typeof p.volume === 'number' ? p.volume : 0.25;
  if (voiceVolume > 0.001) lastNonZeroVolume = voiceVolume;
  voice?.setVolume(voiceVolume);
  foley?.setVolume(voiceVolume);
  if (focusMode || !voiceEnabled) voice?.cancel();
  if (focusMode || !foleyEnabled) foley?.cancel();
  breakNudgesEnabled = p.breakNudges !== false;
  if (!breakNudgesEnabled || focusMode) breakNudgeActive = false;
  if (focusMode && !prevFocus) {
    applyFocusSideEffects();
  } else if (focusMode) {
    recapPill.hide();
    clearWorkCards(true);
    activeToy = null;
  }
  streamWindowEnabled = Boolean(p.streamWindow);
  autostartEnabled = p.autostart !== false;
  autoUpdateEnabled = p.autoUpdate !== false;
  remoteRelayEnabled = Boolean(p.remoteRelayEnabled);
  if (Array.isArray(p.outfitPresets)) {
    outfitPresets = [p.outfitPresets[0] ?? null, p.outfitPresets[1] ?? null, p.outfitPresets[2] ?? null];
  }
  if (p.streamBg === 'transparent' || p.streamBg === 'chroma' || p.streamBg === 'dark') {
    streamBg = p.streamBg;
    applyStreamBackground();
  }
  sprintPreset = normalizeSprintPreset(p.sprintPreset);
  sprintPhase = normalizeSprintPhase(p.sprintPhase);
  sprintPausedRemainingMs =
    typeof p.sprintPausedRemainingMs === 'number' && Number.isFinite(p.sprintPausedRemainingMs) && p.sprintPausedRemainingMs > 0
      ? Math.floor(p.sprintPausedRemainingMs)
      : 0;
  const nextSprintEndsAt =
    typeof p.sprintEndsAt === 'number' && Number.isFinite(p.sprintEndsAt) && p.sprintEndsAt > 0
      ? p.sprintEndsAt
      : 0;
  sprintEndsAt = nextSprintEndsAt;
  if (sprintPausedRemainingMs > 0) {
    sprintActive = false;
    wasSprintActive = false;
    sprintChipText = `paused ${formatSprintClock(sprintPausedRemainingMs)}`;
  } else {
    const st = sprintPhaseStatus(sprintEndsAt, Date.now(), initial ? false : wasSprintActive, sprintPhase);
    sprintActive = st.active;
    wasSprintActive = st.active;
    if (!st.active) {
      sprintPhase = 'focus';
      sprintChipText = Date.now() < sprintBreakOfferUntil ? '5m break' : null;
    } else {
      sprintChipText = formatSprintChipLabel(st.remainingMs, st.phase);
    }
  }
  if (isFocusSprintActive()) {
    voice?.cancel();
    foley?.cancel();
    breakNudgeActive = false;
  } else if (!sprintChipText) {
    sprintChip.update(null, lastFrameData.pos);
  }
  syncAmbientAudio();
  currentOutfit = p.outfit ? (migrateOutfit(p.outfit) as ExtendedOutfit) : null;
  renderer.setOutfit?.(effectiveOutfit());
  const nextScale = normalizeAvatarScale(p.avatarScale);
  if (nextScale !== avatarScale) {
    avatarScale = nextScale;
    renderer.setScale?.(avatarScale);
  }
  if (p.layout !== undefined) {
    calibratedLayout = p.layout;
    rebuildSurfaces();
  }
  if ((!initial || !userSetRenderer) && (p.renderer === '3d' || p.renderer === 'svg')) {
    rendererPref = p.renderer;
    switchRenderer(rendererPref);
  }
  syncBrainForce();
  if (!ctxMenu.hidden) {
    refreshOpenMenu();
  }
}

function applyUpdateStatus(next: UpdateStatusPayload | null, fromBoot = false) {
  if (!next || isStreamMode) return;
  updateStatus = next;
  if (
    fromBoot &&
    !updateWelcomeShown &&
    next.phase === 'updated' &&
    typeof next.lastUpdatedAt === 'number' &&
    Date.now() - next.lastUpdatedAt < 30_000
  ) {
    updateWelcomeShown = true;
    const tag = next.currentShort || next.currentVersion || 'latest';
    if (!focusMode && showBubble) {
      reactionKind = 'pet';
      reactionText = `updated to ${tag} — fresh coat of paint!`;
      reactionUntil = performance.now() + 4200;
      burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 76, 10);
    }
  }
  if (!ctxMenu.hidden) {
    refreshOpenMenu();
  }
}

async function triggerLoadUpdate() {
  if (isStreamMode || !window.mukaOverlay?.loadUpdate) return;
  updateStatus = {
    ...(updateStatus || { phase: 'checking', available: false }),
    phase: 'checking',
    error: '',
  };
  if (!ctxMenu.hidden) refreshOpenMenu();

  const res = await window.mukaOverlay.loadUpdate().catch((err) => ({
    ok: false,
    updated: false,
    error: err instanceof Error ? err.message : 'update failed',
  }));
  if (res && 'status' in res && res.status) {
    applyUpdateStatus(res.status, false);
  }
  if (!focusMode && showBubble) {
    if (res?.ok && !res?.updated) {
      const tag = updateStatus?.currentShort || updateStatus?.currentVersion || '';
      reactionKind = 'pet';
      reactionText = tag ? `already up to date (${tag})!` : 'already on the latest build!';
      reactionUntil = performance.now() + 3200;
    } else if (!res?.ok) {
      const errMsg =
        (res && 'status' in res && res.status?.error) ||
        (res && 'error' in res && res.error) ||
        'update check failed';
      reactionKind = 'pet';
      reactionText = errMsg.toLowerCase();
      reactionUntil = performance.now() + 4000;
    }
  }
  if (!ctxMenu.hidden) refreshOpenMenu();
}

window.mukaOverlay?.onPrefsChanged((p) => {
  if (p) applyPrefs(p, false);
});
window.mukaOverlay?.getPrefs().then((p) => {
  if (p) applyPrefs(p, true);
}).catch(() => {});
window.mukaOverlay?.onUpdateStatus?.((st) => {
  applyUpdateStatus(st, false);
});
window.mukaOverlay?.getUpdateStatus?.().then((st) => {
  applyUpdateStatus(st, true);
}).catch(() => {});
window.mukaOverlay?.onExit(() => {
  closeMenu(false);
  closeBabyMenu(false);
  timeline.close(false);
  calibration.cancel();
  cancelActivePointer();
  cancelExitTimer();
  voice?.cancel();
  stopSpeakingMouth();
  foley?.cancel();
  ambient?.stop();
  exiting = true;
  renderer.setOpacity?.(0);
  exitFadeTimer = window.setTimeout(() => {
    exitFadeTimer = null;
    exiting = false;
    window.mukaOverlay?.ackExit();
  }, 205);
});
window.mukaOverlay?.onEnter(() => {
  cancelExitTimer();
  clearTransferSafetyTimer();
  transferPhase = 'idle';
  document.body.classList.remove('is-transferring');
  exiting = false;
  renderer.setOpacity?.(1);
  // Recover body inside visible bounds if an aborted depart left Nene off-edge.
  const b = brain.getBody();
  if (b.pos.x < 10 || b.pos.x > boundsW - 10 || b.pos.y < 10 || b.pos.y > boundsH + 20) {
    brain.summon(clampPosToWindow({ x: boundsW * 0.65, y: floorY() }));
  }
  if (!snap.lockedIn) {
    clearWorkCards(true);
  }
});
window.mukaOverlay?.onWindowTransfer?.((ev) => {
  if (!ev || isStreamMode) return;
  if (ev.phase === 'cancel') {
    cancelExitTimer();
    clearTransferSafetyTimer();
    transferPhase = 'idle';
    document.body.classList.remove('is-transferring');
    exiting = false;
    renderer.setOpacity?.(1);
    const b = brain.getBody();
    if (b.pos.x < 10 || b.pos.x > boundsW - 10 || b.pos.y < 10 || b.pos.y > boundsH + 20) {
      brain.summon(clampPosToWindow({ x: boundsW * 0.65, y: floorY() }));
    }
    return;
  }
  if (ev.phase === 'depart') {
    cancelExitTimer();
    clearTransferSafetyTimer();
    closeMenu(false);
    closeBabyMenu(false);
    timeline.close(false);
    calibration.cancel();
    cancelActivePointer();
    customAnchor = null;
    uiaLayout = null;
    lastLayoutSig = '';
    transferDepartAcked = false;
    transferPhase = 'depart';
    if (appliedForceId !== null) {
      appliedForceId = null;
      brain.forceBehavior(null);
    }
    document.body.classList.add('is-transferring');

    if (reducedMotion) {
      brain.startTransferDepart({
        direction: ev.direction || 'right',
        reducedMotion: true,
        fromKind: ev.fromKind,
        toKind: ev.toKind,
      });
      finishTransferDepart();
      return;
    }
    if (!focusMode) {
      burst('spark', lastFrameData.pos.x, lastFrameData.pos.y - 48, 6);
    }
    brain.startTransferDepart({
      direction: ev.direction || 'right',
      reducedMotion: false,
      fromKind: ev.fromKind,
      toKind: ev.toKind,
    });
    const capMs = Math.max(120, Math.min(240, (ev.durationMs ?? 180) + 30));
    transferSafetyTimer = window.setTimeout(() => {
      finishTransferDepart();
    }, capMs);
    return;
  }

  if (ev.phase === 'arrive') {
    cancelExitTimer();
    clearTransferSafetyTimer();
    exiting = false;
    renderer.setOpacity?.(1);
    uiaLayout = null;
    lastLayoutSig = '';
    if (ev.toRect && ev.toRect.width > 0 && ev.toRect.height > 0) {
      updateViewport(ev.toRect.width, ev.toRect.height);
    } else {
      rebuildSurfaces();
    }

    const deskY = floorY();
    const entrySide: -1 | 1 =
      ev.entryEdge === 'right' || ev.direction === 'left' ? 1 : -1;
    if (babyActors.size > 0) {
      const eff = getEffectiveLayout(Date.now());
      const avoid = eff?.chatInput ? [eff.chatInput] : undefined;
      const transferred = transferBabiesToWindow(
        Array.from(babyActors.values()),
        { w: boundsW, h: boundsH },
        entrySide,
        avoid,
        deskY
      );
      babyActors.clear();
      for (const tb of transferred) {
        babyActors.set(tb.id, tb);
      }
    }

    transferPendingArrivalLine =
      ev.fromKind && ev.toKind && ev.fromKind !== ev.toKind
        ? ev.toKind === 'app'
          ? 'over in app'
          : 'over in ide'
        : 'hopped over';

    transferPhase = 'arrive';
    brain.startTransferArrive({
      direction: ev.direction || 'right',
      reducedMotion,
      fromKind: ev.fromKind,
      toKind: ev.toKind,
    });
    if (reducedMotion) {
      finishTransferArrive(brain.getBody().pos.x, brain.getBody().pos.y, performance.now());
      return;
    }
    const capMs = Math.max(300, Math.min(540, (ev.durationMs ?? 380) + 90));
    transferSafetyTimer = window.setTimeout(() => {
      if (transferPhase === 'arrive') {
        finishTransferArrive(lastFrameData.pos.x, lastFrameData.pos.y, performance.now());
      }
    }, capMs);
  }
});
window.mukaOverlay?.onSummon((pt) => {
  if (!pt) return;
  cancelExitTimer();
  exiting = false;
  renderer.setOpacity?.(1);
  const clamped = clampPosToWindow(pt);
  brain.summon(clamped);
  customAnchor = { x: clamped.x, y: floorY() };
  renderer.triggerSquish?.(0.16);
  burst('spark', clamped.x, clamped.y - 70, 9);
});
window.mukaOverlay?.onRasterizeLogo((svgText) => {
  if (!svgText) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(img, 0, 0, 128, 128);
      window.mukaOverlay?.sendIconDataUrl(c.toDataURL('image/png'));
    }
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
});
window.mukaOverlay?.onRasterizeAvatar?.((payload) => {
  if (!payload || typeof payload.svgText !== 'string' || !payload.svgText) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(img, 0, 0, 128, 128);
      window.mukaOverlay?.sendAvatarIconReady?.({
        hash: payload.hash,
        mood: payload.mood,
        dataUrl: c.toDataURL('image/png'),
      });
    }
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(payload.svgText)}`;
});
window.mukaOverlay?.onSprintEvent?.((ev) => {
  if (!ev) return;
  if (typeof ev.endsAt === 'number') sprintEndsAt = ev.endsAt;
  if (typeof ev.pausedRemainingMs === 'number') sprintPausedRemainingMs = ev.pausedRemainingMs;
  if (ev.phase === 'focus' || ev.phase === 'break') sprintPhase = ev.phase;
  if (ev.presetMin === 15 || ev.presetMin === 25 || ev.presetMin === 50) sprintPreset = ev.presetMin;
  if (ev.kind === 'focus-done' || ev.kind === 'finished') {
    sprintEndsAt = 0;
    sprintActive = false;
    wasSprintActive = false;
    sprintBreakOfferUntil = Date.now() + 45_000;
    sprintChipText = '5m break';
    setOneShot('cheer', 'happy', 3200);
    burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 90, 18);
    if (!focusMode && !isStreamMode && showBubble) {
      reactionKind = 'pet';
      reactionText = SPRINT_LINES.done;
      reactionUntil = performance.now() + 3600;
    }
  } else if (ev.kind === 'break-done') {
    sprintEndsAt = 0;
    sprintActive = false;
    wasSprintActive = false;
    sprintPhase = 'focus';
    sprintBreakOfferUntil = 0;
    sprintChipText = null;
    sprintChip.update(null, lastFrameData.pos);
    setOneShot('stretch', 'happy', 2400);
    if (!focusMode && !isStreamMode && showBubble) {
      reactionKind = 'pet';
      reactionText = BREAK_LINES.done;
      reactionUntil = performance.now() + 3200;
    }
  } else if (ev.kind === 'ended') {
    sprintEndsAt = 0;
    sprintPausedRemainingMs = 0;
    sprintActive = false;
    wasSprintActive = false;
    sprintPhase = 'focus';
    sprintBreakOfferUntil = 0;
    sprintChipText = null;
    sprintChip.update(null, lastFrameData.pos);
  } else {
    checkSprintStatus(Date.now());
  }
  renderer.setOutfit?.(effectiveOutfit());
  syncBrainForce();
  syncAmbientAudio();
  if (!ctxMenu.hidden) refreshOpenMenu();
});
window.mukaOverlay?.onVisibility((visible) => {
  isOverlayVisible = visible;
  renderer.setVisible?.(visible);
  syncAmbientAudio();
  if (visible) {
    if (firstVisibleAt === 0) firstVisibleAt = Date.now();
    cancelExitTimer();
    clearTransferSafetyTimer();
    exiting = false;
    if (transferPhase !== 'arrive') {
      transferPhase = 'idle';
      document.body.classList.remove('is-transferring');
    }
    if (!snap.lockedIn) clearWorkCards(true);
    renderer.setOpacity?.(1);
    const b = brain.getBody();
    if (transferPhase === 'idle' && (b.pos.x < 10 || b.pos.x > boundsW - 10 || b.pos.y < 10 || b.pos.y > boundsH + 20)) {
      brain.summon(clampPosToWindow({ x: boundsW * 0.65, y: floorY() }));
    }
    if (!hasPlayedSessionIntro && !isStreamMode) {
      hasPlayedSessionIntro = true;
      startSessionIntro();
    }
    scheduleTick();
  } else {
    if (!snap.lockedIn) clearWorkCards(true);
    closeMenu(false);
    closeBabyMenu(false);
    timeline.close(false);
    calibration.cancel();
    cancelActivePointer();
    cancelExitTimer();
    clearTransferSafetyTimer();
    transferPhase = 'idle';
    document.body.classList.remove('is-transferring');
    voice?.cancel();
    stopSpeakingMouth();
    foley?.cancel();
    if (!dockEnabled || focusMode) {
      ambient?.stop();
    }
    exiting = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }
});

window.addEventListener('resize', () => {
  updateViewport(window.innerWidth, window.innerHeight);
});

window.setInterval(() => {
  checkSprintStatus(Date.now());
}, 1000);

resizeCanvas();
scheduleTick();

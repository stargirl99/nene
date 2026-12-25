import {
  createBabyActor,
  stepBaby,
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
  hasAnyLayoutRegion,
  namedToSurfaces,
  resolveEffectiveLayout,
  type NamedRects,
} from './actor/layout.ts';
import {
  BREAK_LINES,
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
import { bubbleHead, STATE_LABELS } from './bubble-copy.ts';
import {
  createCalibrationUi,
  layoutToNamed,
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
  MENU_TABS,
  nextFocusIndex,
  paperThemeForItem,
  type ClosetCategory,
  type MenuItem,
  type MenuTab,
} from './menu-model.ts';
import { mountRecapPill, type Recap } from './recap-pill.ts';
import { SvgRenderer } from './render/svg-renderer.ts';
import { ThreeRenderer } from './render/three-renderer.ts';
import type { Renderer, RendererOutfit } from './render/types.ts';
import {
  formatSprintChipLabel,
  normalizeSprintPhase,
  normalizeSprintPreset,
  sprintPhaseStatus,
  startBreakSprint,
  startFocusSprint,
  type SprintPhase,
  type SprintPreset,
} from './sprint.ts';
import { mountSprintChip } from './sprint-chip.ts';
import { createTimelinePanel, type TimelineStep } from './timeline.ts';
import { createVoice, type VoiceHandle } from './voice.ts';
import { toggleEquip } from './wardrobe.mjs';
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

interface OverlayPrefs {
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
  renderer?: 'svg' | '3d';
  outfit?: RendererOutfit;
  layout?: CalibratedLayout | null;
  lastMemoryDate?: string;
  sprintEndsAt?: number;
  sprintPreset?: SprintPreset;
  sprintPhase?: SprintPhase;
  roam: boolean;
  bubble: boolean;
  onlyInAntigravity: boolean;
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

interface OverlayApi {
  isDebug?: boolean;
  setIgnoreMouse: (ignore: boolean) => void;
  setDragging?: (dragging: boolean) => void;
  setActorBox?: (box: Box | null) => void;
  pet: (target: 'nene' | 'muka') => Promise<PetSnapshot>;
  feed: (snack: string) => Promise<PetSnapshot>;
  buyItem?: (itemId: string) => Promise<PetSnapshot>;
  reward?: (kind: 'sprint' | 'stretch' | 'play') => Promise<PetSnapshot>;
  setPreview: (state: string) => Promise<PetSnapshot>;
  getPrefs: () => Promise<OverlayPrefs>;
  setPrefs: (patch: Partial<OverlayPrefs>) => Promise<OverlayPrefs>;
  openFile?: (target: OpenFileRequest) => Promise<{ ok: boolean; line?: number; error?: string }>;
  sendIconDataUrl: (url: string) => void;
  ackExit: () => void;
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
  onSummon: (cb: (pt: { x: number; y: number }) => void) => () => void;
  onRasterizeLogo: (cb: (svgText: string) => void) => () => void;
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
const canvas = document.getElementById('fx-canvas') as HTMLCanvasElement;
const fctx = canvas.getContext('2d')!;

const isStreamMode = new URLSearchParams(window.location.search).get('stream') === '1';
if (isStreamMode) {
  setWorkStackStreamSafe(true);
  document.body.classList.add('stream-mode');
}

const timeline = createTimelinePanel(document.body);
const recapPillEl = document.getElementById('recap-pill') as HTMLElement | null;
const recapPill = mountRecapPill(recapPillEl ?? document.body);
const sprintChip = mountSprintChip(document.body, {
  onClick: () => {
    if (!sprintActive && Date.now() < sprintBreakOfferUntil) {
      void startBreak();
    } else if (sprintActive && sprintPhase === 'break') {
      void endSprint();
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
let webglUnavailable = false;
let userSetRenderer = false;
let currentOutfit: RendererOutfit | null = null;
let renderer: Renderer = new SvgRenderer();
renderer.mount(actorStage);
renderer.resize(boundsW, boundsH);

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
let breakNudgesEnabled = true;
let seasonalEnabled = true;
let narrationMode: NarrationMode = 'dev';
let paperTheme = 'default';
let streamWindowEnabled = false;
let streamBg: 'transparent' | 'chroma' | 'dark' = 'transparent';
let autostartEnabled = true;
let activeMenuTab: MenuTab = 'care';
let activeClosetCat: ClosetCategory = 'nene';
let menuFocusIdx = 0;
let blanketActive = false;
let lastBreakNudgeAt = 0;
let breakSnoozeUntil = 0;
let breakNudgeActive = false;
let lastWellbeingCheckAt = 0;
let activeEventTimes: number[] = [];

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
let sprintPreset: SprintPreset = 25;
let sprintPhase: SprintPhase = 'focus';
let sprintActive = false;
let wasSprintActive = false;
let sprintChipText: string | null = null;
let sprintBannerUntil = 0;
let sprintBreakOfferUntil = 0;
let activeToy: ActiveToy | null = null;
let lastSeasonalSpawnAt = 0;

const babyActors = new Map<string, BabyActor>();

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
  return {
    head: currentOutfit?.head ?? null,
    neck: currentOutfit?.neck ?? null,
    muka: currentOutfit?.muka ?? null,
    hoodie: currentOutfit?.hoodie ?? null,
    desk: currentOutfit?.desk ?? null,
    mukaSkin: currentOutfit?.mukaSkin ?? null,
    coat: Boolean(currentOutfit?.coat || currentOutfit?.neck === 'winter-coat'),
    blanket: blanketActive,
    headphones: isFocusSprintActive(),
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
  const gate = {
    mode: ambientMode,
    focusMode,
    streamMode: isStreamMode,
    sprintActive,
    sprintPhase,
    muted: !isOverlayVisible || exiting,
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

function maybeSpeak(text: string, who: 'nene' | 'muka' = 'nene', isReasoning = false) {
  const clean = String(text || '').trim();
  if (!clean || focusMode || isFocusSprintActive() || !voiceEnabled || isStreamMode) return;
  const now = performance.now();
  if (isReasoning) {
    if (clean === lastSpokenReason) return;
    if (now - lastReasonVoiceAt < 4000) return;
  }
  const v = ensureVoice();
  if (!v) return;
  lastSpokenText = clean;
  if (isReasoning) {
    lastSpokenReason = clean;
    lastReasonVoiceAt = now;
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
      if (!isStreamMode) {
        window.mukaOverlay?.reward?.('sprint').then((updated) => {
          if (updated) applySnapshot(updated);
        });
        window.mukaOverlay?.notify?.({
          title: 'Sprint done',
          body: `${sprintPreset} minutes (+40 stars). take a 5m break?`,
        });
        window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' });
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
      if (!isStreamMode) {
        window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' });
      }
    }
    syncAmbientAudio();
  }
}

async function startSprint(presetOverride?: SprintPreset) {
  const started = startFocusSprint(Date.now(), presetOverride ?? sprintPreset);
  sprintEndsAt = started.sprintEndsAt;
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
  await window.mukaOverlay?.setPrefs({ sprintEndsAt, sprintPreset, sprintPhase });
}

async function startBreak() {
  const started = startBreakSprint(Date.now());
  sprintEndsAt = started.sprintEndsAt;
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
  await window.mukaOverlay?.setPrefs({ sprintEndsAt, sprintPhase });
}

async function endSprint() {
  sprintEndsAt = 0;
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
  await window.mukaOverlay?.setPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' });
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

  for (const [childId, rec] of Object.entries(incoming)) {
    if (!rec || rec.phase === 'home') continue;
    liveIds.add(childId);
    const existing = babyActors.get(childId);
    if (!existing) {
      const created = createBabyActor(
        childId,
        rec.label || 'agent',
        lastFrameData ? lastFrameData.pos : { x: boundsW / 2, y: floorY() },
        rec.state || 'thinking'
      );
      if (rec.phase === 'returning') {
        // Leave carryingScroll=false so stepBaby places it at the side edge and walks in with the scroll.
        created.phase = 'returning';
      }
      babyActors.set(childId, created);
    } else {
      existing.label = rec.label || existing.label;
      existing.state = rec.state || existing.state;
      if (rec.phase === 'returning' && existing.phase !== 'returning' && existing.phase !== 'home') {
        existing.phase = 'returning';
        // Reset carryingScroll so stepBaby re-enters cleanly from existing.exitSide (-1 left, 1 right).
        existing.carryingScroll = false;
      }
    }
  }

  for (const id of Array.from(babyActors.keys())) {
    if (!liveIds.has(id)) {
      babyActors.delete(id);
    }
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
    await window.mukaOverlay?.setPrefs({ layout: nextLayout });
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

let snap: PetSnapshot = {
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
  return {
    x: Math.max(ACTOR_BOX.halfW, Math.min(boundsW - ACTOR_BOX.halfW, p.x)),
    y: Math.max(32, Math.min(floorY(), p.y)),
  };
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(boundsW * dpr));
  canvas.height = Math.max(1, Math.floor(boundsH * dpr));
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function syncBrainForce() {
  const activeBehavior = lastFrameData ? lastFrameData.behavior : '';
  const shouldAllowFlee = hoverMs > FLEE_HOVER_MS || activeBehavior === 'flee-cursor';
  const holdBreak = sprintActive && sprintPhase === 'break' && !snap.lockedIn;
  const holdIdle = !roamEnabled && !snap.lockedIn && snap.state === 'idle' && !shouldAllowFlee && !isFocusSprintActive();
  const nextForce = debugForcedId ?? (holdBreak || holdIdle ? 'sip' : null);
  if (nextForce !== appliedForceId) {
    appliedForceId = nextForce;
    brain.forceBehavior(nextForce);
  }
}

function syncActorBoxToMain(frame: ActorFrame) {
  if (isStreamMode) return;
  const next = actorHitBox(frame, 14);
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
  return isPointOnNene(pt, lastFrameData, HOVER_PAD) ? 'nene' : null;
}

let sawDownSinceUp = false;
let orphanUp = false;

let cachedBubbleW = 248;
let cachedBubbleH = 72;
let cachedStackW = 300;
let cachedStackH = 120;
let cachedWorkStackLeft = 0;
let cachedWorkStackTop = 0;
let cachedFirstCardW = 0;
let cachedFirstCardH = 0;
let cachedFirstCardId: string | null = null;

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
      }
    }
  });
  layoutObserver.observe(bubble);
  layoutObserver.observe(workStack);
}

function syncHoverInteraction(pt: Vec | null) {
  if (calibration.isActive() || !ctxMenu.hidden || timeline.isOpen()) {
    document.body.style.cursor = '';
    setClickThrough(false);
    return;
  }
  if (pendingDrag || isDragging || mukaMouseDown) {
    setClickThrough(false);
    return;
  }
  if (!pt) {
    document.body.style.cursor = '';
    setClickThrough(true);
    return;
  }
  const hit = resolveActorHit(pt);
  const target = document.elementFromPoint(pt.x, pt.y);
  const overInteractive = Boolean(hit || target?.closest('.interactive'));
  document.body.style.cursor = hit === 'nene' ? 'grab' : hit === 'muka' ? 'pointer' : '';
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

function burst(kind: Particle['kind'], x: number, y: number, count: number) {
  const palette = ['#D9A45B', '#C97A5C', '#7EA88C', '#E9DEC9'];
  for (let i = 0; i < count; i++) {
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
  const anchor = !bubble.hidden && typeof bubbleTop === 'number'
    ? { x: frame.bubbleAnchor.x, y: belowActor ? bubbleTop + bubbleHeight : bubbleTop }
    : frame.bubbleAnchor;
  recapPill.position(anchor, { w: boundsW, h: boundsH }, !belowActor);
}

function updateBubble(now: number, frame: ActorFrame) {
  if (focusMode || exiting) {
    bubble.hidden = true;
    bubbleActions.hidden = true;
    positionWorkStack(frame);
    updateRecapPill(frame);
    return;
  }

  const awaitingApproval = Boolean(snap.awaitingApproval);
  const focusSprint = isFocusSprintActive();
  const showSprintStart =
    focusSprint && now < sprintBannerUntil && reactionText === sprintStartLine(sprintPreset) && showBubble && !isStreamMode;
  const hasReaction = focusSprint ? showSprintStart : now < reactionUntil && Boolean(reactionText);
  const showNudge =
    !focusSprint && !awaitingApproval && !hasReaction && breakNudgeActive && breakNudgesEnabled && !isStreamMode;
  const showForTask = focusSprint
    ? awaitingApproval || (showBubble && snap.state === 'error')
    : awaitingApproval ||
      (showBubble && (snap.lockedIn || snap.state === 'celebrating' || snap.state === 'error'));

  if (!hasReaction && !showForTask && !showNudge) {
    bubble.hidden = true;
    bubbleActions.hidden = true;
    positionWorkStack(frame);
    updateRecapPill(frame, undefined, 72, frame.bubbleAnchor.y > frame.pos.y);
    return;
  }

  bubble.hidden = false;
  bubbleActions.hidden = !showNudge;
  bubble.dataset.approval = awaitingApproval ? 'true' : 'false';

  const stepCount = Array.isArray(snap.turnDots) ? snap.turnDots.length : 0;

  if (awaitingApproval) {
    bubble.dataset.state = 'running';
    bubbleTag.textContent = bubbleHead(snap, stepCount);
    bubbleBody.textContent = 'antigravity needs your ok';
    bubbleSub.dataset.openable = 'false';
    bubbleSub.title = '';
    const pendingCmd = isStreamMode
      ? ''
      : snap.commands?.[0]?.command || snap.work?.find((w) => w.kind === 'command')?.command || snap.detail || '';
    if (pendingCmd) {
      bubbleSub.hidden = false;
      bubbleSub.textContent = pendingCmd;
    } else {
      bubbleSub.hidden = true;
    }
  } else if (showNudge) {
    bubble.dataset.state = 'idle';
    bubbleTag.textContent = 'break nudge';
    bubbleBody.textContent = '90 minutes straight at the desk... stretch your shoulders for a minute?';
    bubbleSub.dataset.openable = 'false';
    bubbleSub.title = '';
    bubbleSub.hidden = true;
  } else if (hasReaction) {
    bubble.dataset.state = 'celebrating';
    bubbleTag.textContent = 'nene & muka';
    bubbleBody.textContent = reactionText;
    bubbleSub.dataset.openable = 'false';
    bubbleSub.title = '';
    bubbleSub.hidden = true;
  } else {
    bubble.dataset.state = snap.state;
    bubbleTag.textContent = bubbleHead(snap, stepCount);
    if (isStreamMode) {
      // Stream-safe mode never prints raw prompts, command lines, or error output in bubbles.
      bubbleBody.textContent = STATE_LABELS[snap.state] || snap.state;
      bubbleSub.dataset.openable = 'false';
      bubbleSub.title = '';
      bubbleSub.hidden = true;
    } else {
      const primaryReason = snap.reasoning?.trim() || snap.detail;
      const shownReason =
        narrationMode === 'cozy'
          ? narrateDetail('cozy', snap.state, primaryReason, snap.tool)
          : primaryReason;
      bubbleBody.textContent = shownReason;
      maybeSpeak(shownReason, 'nene', true);
      if (snap.activeFile?.fullPath) {
        const lbl = formatFileLabel(snap.activeFile.file, snap.activeFile.line);
        bubbleSub.hidden = false;
        bubbleSub.dataset.openable = 'true';
        bubbleSub.textContent = `${lbl} ↗`;
        bubbleSub.title = `open ${snap.activeFile.fullPath}:${snap.activeFile.line || 1}`;
      } else if (snap.reasoning && snap.detail && snap.detail !== primaryReason) {
        bubbleSub.hidden = false;
        bubbleSub.dataset.openable = 'false';
        bubbleSub.title = '';
        bubbleSub.textContent = snap.detail;
      } else {
        bubbleSub.dataset.openable = 'false';
        bubbleSub.title = '';
        bubbleSub.hidden = true;
      }
    }
  }

  const bw = cachedBubbleW || 248;
  const bh = cachedBubbleH || 72;
  const ax = frame.bubbleAnchor.x;
  const ay = frame.bubbleAnchor.y;
  const clampedLeft = Math.max(10, Math.min(boundsW - bw - 10, ax - bw / 2));
  const belowActor = ay > frame.pos.y;
  bubble.classList.toggle('below', belowActor);
  const rawTop = belowActor ? ay : ay - bh - 8;
  const top = Math.max(10, Math.min(boundsH - bh - 10, rawTop));

  bubble.style.transform = `translate3d(${Math.round(clampedLeft)}px, ${Math.round(top)}px, 0)`;

  const tailOffset = Math.max(18, Math.min(bw - 18, ax - clampedLeft));
  bubbleTail.style.left = `${Math.round(tailOffset)}px`;

  positionWorkStack(frame, top, bh, belowActor);
  updateRecapPill(frame, top, bh, belowActor);
}

function positionWorkStack(frame: ActorFrame, bubbleTop?: number, bubbleHeight = 72, belowActor = false) {
  if (focusMode || exiting || !hasVisibleWorkCards()) {
    workStack.style.visibility = 'hidden';
    return;
  }
  workStack.style.visibility = 'visible';
  const sw = cachedStackW || Math.min(300, Math.max(160, boundsW - 20));
  const sh = cachedStackH || 120;
  const left = Math.max(10, Math.min(boundsW - sw - 10, frame.bubbleAnchor.x - sw / 2));
  let rawTop: number;
  if (belowActor) {
    rawTop = typeof bubbleTop === 'number' && !bubble.hidden ? bubbleTop + bubbleHeight + 8 : frame.bubbleAnchor.y + 8;
  } else {
    const anchorY = typeof bubbleTop === 'number' && !bubble.hidden ? bubbleTop - 8 : frame.bubbleAnchor.y - 12;
    rawTop = anchorY - sh;
  }
  const top = Math.max(10, Math.min(boundsH - sh - 10, rawTop));
  cachedWorkStackLeft = Math.round(left);
  cachedWorkStackTop = Math.round(top);
  workStack.style.transform = `translate3d(${cachedWorkStackLeft}px, ${cachedWorkStackTop}px, 0)`;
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

  if (frame.pose === 'sip') {
    particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y: y - 46,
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
      x: x + (Math.random() - 0.5) * 52,
      y: y - 42,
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
      x: x + (Math.random() - 0.5) * 44,
      y: y - 46,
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
      x: x + facing * 28,
      y: y - 96,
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
      x: x + facing * 18,
      y: y - 56,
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
      x: x + 22,
      y: y - 92,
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
      x: x + (Math.random() - 0.5) * 76,
      y: y - 115,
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
      x: x + 18,
      y: y - 82,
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
      const line =
        memoryLine ??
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
  lastFrameData = brain.tick(
    {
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
      rng,
    },
    0
  );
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

  while (accumulator >= FIXED_DT) {
    simNowMs += FIXED_DT * 1000;
    lastFrameData = brain.tick(
      {
        now: simNowMs,
        snap,
        body: brain.getBody(),
        surfaces,
        bounds: { w: boundsW, h: boundsH },
        cursor,
        cursorMovedMs,
        hoverMs,
        anchor: frameAnchor,
        avoidRects,
        daypart,
        muka: mukaHints,
        buffs,
        typingHint,
        parked: isFocusSprintActive(),
        rng,
      },
      FIXED_DT
    );
    handleIntroPhaseTransition(lastFrameData, now);
    accumulator -= FIXED_DT;
  }

  for (const ev of brain.drainEvents()) {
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
          });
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

  // Step baby Mukas and notify main when a returning baby reaches Nene
  const babyBounds = { w: boundsW, h: boundsH };
  for (const [id, baby] of Array.from(babyActors.entries())) {
    const prevPhase = baby.phase;
    const nextBaby = stepBaby(baby, drawFrame, babyBounds, dt);
    if (nextBaby.phase === 'home') {
      babyActors.delete(id);
      if (prevPhase !== 'home') {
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
  renderer.draw(drawFrame, snap, dt);
  syncActorBoxToMain(drawFrame);
  const chipVisible = !exiting && (sprintActive || wallNow < sprintBreakOfferUntil);
  const chipPhase = sprintActive
    ? sprintPhase
    : wallNow < sprintBreakOfferUntil
      ? 'offer-break'
      : 'focus';
  sprintChip.update(chipVisible ? sprintChipText : null, drawFrame.pos, chipPhase);
  if (cursor && !pendingDrag && !isDragging && !mukaMouseDown && !calibration.isActive() && ctxMenu.hidden && !timeline.isOpen()) {
    syncHoverInteraction(cursor);
  }
  updateBubble(now, drawFrame);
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
  if (calibration.isActive() || !ctxMenu.hidden || timeline.isOpen()) {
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
    if (rawHit === 'nene' || isPointInBox(cursor, actorHitBox(lastFrameData, GRAB_PAD))) {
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
  timeline.close(false);
});

document.addEventListener('mousedown', (e) => {
  if (calibration.isActive()) return;
  if (!ctxMenu.hidden && !(e.target as HTMLElement)?.closest('#ctx-menu')) {
    closeMenu(true);
    return;
  }
  if (timeline.isOpen() && !(e.target as HTMLElement)?.closest('.timeline-panel')) {
    timeline.close(true);
    return;
  }
  if (e.button !== 0) return;
  if ((e.target as HTMLElement)?.closest('#ctx-menu, #thought-bubble, #work-stack, #recap-pill, .sprint-chip, .timeline-panel')) return;

  const pt = { x: e.clientX, y: e.clientY };
  const rawHit = renderer.hitTest(pt);
  const onNene = rawHit === 'nene' || isPointInBox(pt, actorHitBox(lastFrameData, GRAB_PAD));

  if (onNene) {
    e.preventDefault();
    beginNeneGrab(pt, rawHit);
  } else if (rawHit === 'muka') {
    e.preventDefault();
    closeMenu();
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
        });
      } else {
        lastMukaClickAt = nowClick;
        await triggerPet('muka');
      }
    }
    syncHoverInteraction(pt);
    return;
  }

  if (!pendingDrag && !isDragging) {
    if (orphanUp && e.button === 0 && ctxMenu.hidden && !timeline.isOpen() && !calibration.isActive() && isPointInBox(pt, actorHitBox(lastFrameData, GRAB_PAD))) {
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
      const steps = (await window.mukaOverlay?.getTurn?.()) || [];
      if (!isStreamMode) {
        window.mukaOverlay?.setMenuFocus?.(true);
      }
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
          if (!isStreamMode) {
            window.mukaOverlay?.setMenuFocus?.(false, restoreFocus);
          }
          setClickThrough(true);
        },
      });
      setClickThrough(false);
    } else {
      lastNeneClickAt = nowClick;
      await triggerPet('nene');
    }
  }
  dragSamples = [];

  syncHoverInteraction(pt);
});

document.addEventListener('contextmenu', (e) => {
  const pt = { x: e.clientX, y: e.clientY };
  const hit = resolveActorHit(pt);
  if (hit === 'nene' || hit === 'muka') {
    e.preventDefault();
    openMenu(e.clientX, e.clientY);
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

// Click thought bubble -> Expand / collapse full reasoning
bubble.addEventListener('click', (e) => {
  e.stopPropagation();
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
  burst('heart', lastFrameData.pos.x, lastFrameData.pos.y - 90, 5);
  window.mukaOverlay?.reward?.('stretch').then((updated) => {
    if (updated) applySnapshot(updated);
  });
});

nudgeLaterBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  breakNudgeActive = false;
  breakSnoozeUntil = Date.now() + 30 * 60 * 1000;
});

function getMenuModel() {
  return buildMenuModel({
    level: snap.stats?.level || 1,
    stars: typeof snap.stats?.stars === 'number' ? snap.stats.stars : 0,
    ownedItems: Array.isArray(snap.stats?.ownedItems) ? snap.stats.ownedItems : [],
    outfit: currentOutfit,
    paperTheme,
    renderer: activeRendererKind,
    webglUnavailable,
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
    autostart: autostartEnabled,
    sprintActive,
    sprintPreset,
    sprintPhase,
    sprintBreakOffer: !sprintActive && Date.now() < sprintBreakOfferUntil,
  });
}

function toggleClosetItemLocal(item: Extract<MenuItem, { kind: 'swatch' }>, ownedNow: string[]): boolean {
  if (item.slot === 'theme') {
    const targetPaper = paperThemeForItem(item.id);
    const nextPaper = paperTheme === targetPaper ? 'default' : targetPaper;
    applyPaperTheme(nextPaper);
    void window.mukaOverlay?.setPrefs({ paperTheme: nextPaper });
    return true;
  }
  if (item.slot === 'desk' || item.slot === 'mukaSkin') {
    const base: RendererOutfit = {
      head: currentOutfit?.head ?? null,
      neck: currentOutfit?.neck ?? null,
      muka: currentOutfit?.muka ?? null,
      hoodie: currentOutfit?.hoodie ?? null,
      desk: currentOutfit?.desk ?? null,
      mukaSkin: currentOutfit?.mukaSkin ?? null,
    };
    base[item.slot] = base[item.slot] === item.id ? null : item.id;
    currentOutfit = base;
    renderer.setOutfit?.(effectiveOutfit());
    void window.mukaOverlay?.setPrefs({ outfit: base });
    return true;
  }
  const nextOutfit = toggleEquip(currentOutfit, item.id, snap.stats?.level || 1, ownedNow);
  const merged: RendererOutfit = {
    ...nextOutfit,
    desk: currentOutfit?.desk ?? null,
    mukaSkin: currentOutfit?.mukaSkin ?? null,
  };
  currentOutfit = merged;
  renderer.setOutfit?.(effectiveOutfit());
  void window.mukaOverlay?.setPrefs({ outfit: merged });
  return true;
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
      } else if (Date.now() < sprintBreakOfferUntil) {
        await startBreak();
      } else {
        await startSprint();
      }
    } else if (item.id === 'calibrate') {
      closeMenu();
      calibration.start(calibratedLayout);
    } else if (item.id === 'drop-floor') {
      customAnchor = null;
      const cur = brain.getBody().pos;
      brain.summon({ x: cur.x, y: Math.min(cur.y, floorY() - 20) });
      closeMenu();
    } else if (item.id === 'dismiss') {
      window.mukaOverlay?.quit();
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
      const updated = await window.mukaOverlay?.buyItem?.(item.id);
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
      if (!voiceEnabled) voice?.cancel();
      await window.mukaOverlay?.setPrefs({ voice: voiceEnabled });
    } else if (item.id === 'foley') {
      foleyEnabled = !foleyEnabled;
      if (!foleyEnabled) foley?.cancel();
      await window.mukaOverlay?.setPrefs({ foley: foleyEnabled });
    } else if (item.id === 'roam') {
      roamEnabled = !roamEnabled;
      if (roamEnabled) customAnchor = null;
      syncBrainForce();
      await window.mukaOverlay?.setPrefs({ roam: roamEnabled });
    } else if (item.id === 'bubble') {
      showBubble = !showBubble;
      await window.mukaOverlay?.setPrefs({ bubble: showBubble });
    } else if (item.id === 'seasonal') {
      seasonalEnabled = !seasonalEnabled;
      await window.mukaOverlay?.setPrefs({ seasonal: seasonalEnabled });
    } else if (item.id === 'nudges') {
      breakNudgesEnabled = !breakNudgesEnabled;
      if (!breakNudgesEnabled) breakNudgeActive = false;
      await window.mukaOverlay?.setPrefs({ breakNudges: breakNudgesEnabled });
    } else if (item.id === 'focus') {
      focusMode = !focusMode;
      if (focusMode) {
        voice?.cancel();
        foley?.cancel();
        breakNudgeActive = false;
        recapPill.hide();
      }
      syncAmbientAudio();
      await window.mukaOverlay?.setPrefs({ focusMode });
    } else if (item.id === 'dock') {
      dockEnabled = !dockEnabled;
      await window.mukaOverlay?.setPrefs({ dockEnabled });
    } else if (item.id === 'autostart') {
      autostartEnabled = !autostartEnabled;
      await window.mukaOverlay?.setPrefs({ autostart: autostartEnabled });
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
      await window.mukaOverlay?.setPrefs({ renderer: activeRendererKind });
    } else if (item.id === 'ambient') {
      ambientMode = isAmbientMode(nextVal) ? nextVal : 'off';
      syncAmbientAudio();
      await window.mukaOverlay?.setPrefs({ ambient: ambientMode });
    } else if (item.id === 'narration') {
      narrationMode = nextVal === 'cozy' ? 'cozy' : 'dev';
      await window.mukaOverlay?.setPrefs({ narration: narrationMode });
    } else if (item.id === 'sprint-preset') {
      sprintPreset = normalizeSprintPreset(Number(nextVal));
      await window.mukaOverlay?.setPrefs({ sprintPreset });
    } else if (item.id === 'stream') {
      if (nextVal === 'off') {
        streamWindowEnabled = false;
        await window.mukaOverlay?.setPrefs({ streamWindow: false });
      } else {
        streamWindowEnabled = true;
        streamBg = nextVal === 'green' ? 'chroma' : nextVal === 'dark' ? 'dark' : 'transparent';
        applyStreamBackground();
        await window.mukaOverlay?.setPrefs({ streamWindow: true, streamBg });
      }
    }
    renderMenu(true);
  }
}

let lastRenderedMenuTab: MenuTab | null = null;

function renderMenu(preserveFocus = false) {
  const model = getMenuModel();
  const items = model[activeMenuTab];
  if (menuFocusIdx < 0 || menuFocusIdx >= items.length) {
    menuFocusIdx = nextFocusIndex(items, -1, 'Home');
  }

  const prevBody = ctxMenu.querySelector<HTMLElement>('.ctx-body');
  const prevScrollTop = lastRenderedMenuTab === activeMenuTab && prevBody ? prevBody.scrollTop : 0;
  lastRenderedMenuTab = activeMenuTab;

  ctxMenu.textContent = '';

  // Header
  const header = document.createElement('div');
  header.className = 'ctx-header';
  const title = document.createElement('span');
  title.className = 'ctx-title';
  title.textContent = 'nene & muka';
  const stats = document.createElement('span');
  stats.className = 'ctx-stats';
  const starCount = typeof snap.stats?.stars === 'number' ? snap.stats.stars : 0;
  stats.textContent = `lv ${snap.stats.level} · ${starCount} ★ · mood ${Math.round(snap.stats.affection)}`;
  header.append(title, stats);
  ctxMenu.appendChild(header);

  // Tab strip with sliding underline
  const tabsBar = document.createElement('div');
  tabsBar.className = 'ctx-tabs';
  tabsBar.setAttribute('role', 'tablist');
  MENU_TABS.forEach((tabId, tIdx) => {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = 'ctx-tab' + (tabId === activeMenuTab ? ' active' : '');
    tBtn.dataset.menuTab = tabId;
    tBtn.setAttribute('role', 'tab');
    tBtn.setAttribute('aria-selected', String(tabId === activeMenuTab));
    tBtn.textContent = tabId;
    tBtn.addEventListener('click', () => {
      activeMenuTab = tabId;
      menuFocusIdx = nextFocusIndex(model[tabId], -1, 'Home');
      renderMenu(true);
    });
    tabsBar.appendChild(tBtn);
    if (tabId === activeMenuTab) {
      tabsBar.dataset.activeIdx = String(tIdx);
    }
  });
  const indicator = document.createElement('span');
  indicator.className = 'ctx-tab-indicator';
  const activeIdx = MENU_TABS.indexOf(activeMenuTab);
  indicator.style.transform = `translateX(${activeIdx * 100}%)`;
  tabsBar.appendChild(indicator);
  ctxMenu.appendChild(tabsBar);

  // Body
  const body = document.createElement('div');
  body.className = 'ctx-body';
  const focusEls: Array<HTMLElement | null> = new Array(items.length).fill(null);

  if (activeMenuTab === 'care') {
    const actionsRow = document.createElement('div');
    actionsRow.className = 'ctx-actions-row';
    const segWrap = document.createElement('div');
    const grid = document.createElement('div');
    grid.className = 'ctx-swatch-grid';

    items.forEach((item, idx) => {
      if (item.kind === 'action') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-action-btn';
        btn.textContent = item.label;
        btn.addEventListener('click', () => activateMenuItem(item));
        actionsRow.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'segmented') {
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
            activateMenuItem(item, opt.value);
          });
          grp.appendChild(chip);
        }
        row.append(lbl, grp);
        segWrap.appendChild(row);
        focusEls[idx] = row;
      } else if (item.kind === 'swatch') {
        const btn = buildSwatchButton(item, () => activateMenuItem(item));
        grid.appendChild(btn);
        focusEls[idx] = btn;
      }
    });
    body.append(actionsRow);
    if (segWrap.childElementCount > 0) body.append(segWrap);
    body.append(grid);
  } else if (activeMenuTab === 'closet') {
    const categoriesPresent = new Set<ClosetCategory>();
    for (const item of items) {
      if (item.kind === 'swatch' && item.category) {
        categoriesPresent.add(item.category);
      }
    }
    const showSubtabs =
      categoriesPresent.has('desk') ||
      categoriesPresent.has('paper') ||
      items.length > 10;
    if (showSubtabs) {
      const order: ClosetCategory[] = ['nene', 'desk', 'muka', 'paper'];
      const available = order.filter((c) => categoriesPresent.has(c));
      if (!available.includes(activeClosetCat)) {
        activeClosetCat = available[0] || 'nene';
      }
      const subBar = document.createElement('div');
      subBar.className = 'ctx-subtabs';
      for (const cat of available) {
        const sBtn = document.createElement('button');
        sBtn.type = 'button';
        sBtn.className = 'ctx-subtab' + (cat === activeClosetCat ? ' active' : '');
        sBtn.dataset.closetCat = cat;
        sBtn.textContent = cat;
        sBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          activeClosetCat = cat;
          renderMenu(true);
        });
        subBar.appendChild(sBtn);
      }
      body.appendChild(subBar);
    }

    const grid = document.createElement('div');
    grid.className = 'ctx-swatch-grid';
    items.forEach((item, idx) => {
      if (item.kind === 'swatch') {
        if (showSubtabs && item.category && item.category !== activeClosetCat) return;
        const btn = buildSwatchButton(item, () => activateMenuItem(item));
        grid.appendChild(btn);
        focusEls[idx] = btn;
      }
    });
    body.appendChild(grid);
  } else {
    const footerIds = new Set(['calibrate', 'drop-floor', 'dismiss']);
    const footer = document.createElement('div');
    footer.className = 'ctx-footer';

    items.forEach((item, idx) => {
      if (item.kind === 'toggle') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-toggle-row' + (item.on ? ' is-on' : '');
        btn.setAttribute('role', 'menuitemcheckbox');
        btn.setAttribute('aria-checked', String(item.on));
        const lbl = document.createElement('span');
        lbl.textContent = item.label;
        const pill = document.createElement('span');
        pill.className = 'ctx-toggle-pill';
        pill.textContent = item.on ? 'on' : 'off';
        btn.append(lbl, pill);
        btn.addEventListener('click', () => activateMenuItem(item));
        body.appendChild(btn);
        focusEls[idx] = btn;
      } else if (item.kind === 'segmented') {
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
            activateMenuItem(item, opt.value);
          });
          grp.appendChild(chip);
        }
        row.append(lbl, grp);
        body.appendChild(row);
        focusEls[idx] = row;
      } else if (item.kind === 'action' && footerIds.has(item.id)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-footer-btn' + (item.danger ? ' danger' : '');
        btn.textContent = item.label;
        btn.addEventListener('click', () => activateMenuItem(item));
        footer.appendChild(btn);
        focusEls[idx] = btn;
      }
    });
    ctxMenu.append(body, footer);
    if (prevScrollTop > 0) body.scrollTop = prevScrollTop;
    if (preserveFocus && focusEls[menuFocusIdx]) {
      focusEls[menuFocusIdx]?.focus();
    }
    return;
  }

  ctxMenu.appendChild(body);
  if (prevScrollTop > 0) body.scrollTop = prevScrollTop;
  if (preserveFocus && focusEls[menuFocusIdx]) {
    focusEls[menuFocusIdx]?.focus();
  }
}

function buildSwatchButton(
  item: Extract<MenuItem, { kind: 'swatch' }>,
  onClick: () => void
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ctx-swatch' + (item.equipped ? ' equipped' : '') + (item.buyable ? ' buyable' : '');
  btn.disabled = item.locked;

  const iconWrap = document.createElement('span');
  iconWrap.className = 'ctx-swatch-icon';
  iconWrap.innerHTML = item.icon;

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

// Right-click menu
function openMenu(x: number, y: number) {
  menuFocusIdx = 0;
  ctxMenu.hidden = false;
  if (!isStreamMode) {
    window.mukaOverlay?.setMenuFocus?.(true);
  }
  renderMenu(true);
  const mw = ctxMenu.offsetWidth || 232;
  const mh = ctxMenu.offsetHeight || 276;
  const mx = Math.max(8, Math.min(boundsW - mw - 8, x - mw / 2));
  const my = Math.max(8, Math.min(boundsH - mh - 8, y - mh - 8));
  ctxMenu.style.left = `${Math.round(mx)}px`;
  ctxMenu.style.top = `${Math.round(my)}px`;
  setClickThrough(false);
}

function closeMenu(restoreFocus = true) {
  if (!ctxMenu.hidden) {
    ctxMenu.hidden = true;
    if (!isStreamMode) {
      window.mukaOverlay?.setMenuFocus?.(false, restoreFocus);
    }
    setClickThrough(true);
  }
}

window.addEventListener('keydown', (e) => {
  if (ctxMenu.hidden) return;
  const model = getMenuModel();
  const items = model[activeMenuTab];

  if (e.key === 'Escape') {
    e.preventDefault();
    closeMenu();
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const focusedItem = items[menuFocusIdx];
    const onSegRow =
      focusedItem?.kind === 'segmented' &&
      ((e.target as HTMLElement)?.closest('.ctx-seg-row') !== null || e.target === document.body);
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
    const cur = MENU_TABS.indexOf(activeMenuTab);
    const next = (cur + (e.key === 'ArrowRight' ? 1 : -1) + MENU_TABS.length) % MENU_TABS.length;
    activeMenuTab = MENU_TABS[next];
    menuFocusIdx = nextFocusIndex(model[activeMenuTab], -1, 'Home');
    renderMenu(true);
    return;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    menuFocusIdx = nextFocusIndex(items, menuFocusIdx, e.key);
    renderMenu(true);
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    // Let focused tab buttons and individual segmented chips handle their own click activation.
    if ((e.target as HTMLElement)?.closest('.ctx-tab, .ctx-seg-chip')) return;
    const active = items[menuFocusIdx];
    if (active) {
      e.preventDefault();
      activateMenuItem(active);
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
  const updated = await window.mukaOverlay?.pet(target);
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
  const updated = await window.mukaOverlay?.feed(snack);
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

function applySnapshot(next: PetSnapshot) {
  const prevState = snap.state;
  const prevLocked = snap.lockedIn;
  const prevDetail = snap.detail;
  const prevReasoning = snap.reasoning;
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

  if (next.state === 'celebrating' && prevState !== 'celebrating') {
    burst('confetti', lastFrameData.pos.x, lastFrameData.pos.y - 90, 14);
  } else if (next.state === 'error' && prevState !== 'error') {
    brain.startle();
    setOneShot(null, 'surprised', 600);
    burst('sweat', lastFrameData.pos.x + 20, lastFrameData.pos.y - 90, 3);
  }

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
}

async function openFileTarget(target: OpenFileRequest) {
  if (isStreamMode || !target?.filePath) return;
  await window.mukaOverlay?.openFile?.(target);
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
    if (!struggling) {
      const firstCard = workStack.firstElementChild as HTMLElement | null;
      const r = firstCard?.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        lookTarget = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        lookTargetUntil = performance.now() + 1600;
      }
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
  if (!ev) return;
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
  if (!summary) return;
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
  if (!item) return;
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
  focusMode = Boolean(p.focusMode);
  dockEnabled = Boolean(p.dockEnabled);
  voiceEnabled = p.voice !== false;
  foleyEnabled = p.foley !== false;
  ambientMode = isAmbientMode(p.ambient) ? p.ambient : 'off';
  seasonalEnabled = p.seasonal !== false;
  narrationMode = p.narration === 'cozy' ? 'cozy' : 'dev';
  applyPaperTheme(p.paperTheme);
  voiceVolume = typeof p.volume === 'number' ? p.volume : 0.25;
  voice?.setVolume(voiceVolume);
  foley?.setVolume(voiceVolume);
  if (focusMode || !voiceEnabled) voice?.cancel();
  if (focusMode || !foleyEnabled) foley?.cancel();
  breakNudgesEnabled = p.breakNudges !== false;
  if (!breakNudgesEnabled || focusMode) breakNudgeActive = false;
  if (focusMode) recapPill.hide();
  streamWindowEnabled = Boolean(p.streamWindow);
  autostartEnabled = p.autostart !== false;
  if (p.streamBg === 'transparent' || p.streamBg === 'chroma' || p.streamBg === 'dark') {
    streamBg = p.streamBg;
    applyStreamBackground();
  }
  sprintPreset = normalizeSprintPreset(p.sprintPreset);
  sprintPhase = normalizeSprintPhase(p.sprintPhase);
  const nextSprintEndsAt =
    typeof p.sprintEndsAt === 'number' && Number.isFinite(p.sprintEndsAt) && p.sprintEndsAt > 0
      ? p.sprintEndsAt
      : 0;
  sprintEndsAt = nextSprintEndsAt;
  const st = sprintPhaseStatus(sprintEndsAt, Date.now(), initial ? false : wasSprintActive, sprintPhase);
  sprintActive = st.active;
  wasSprintActive = st.active;
  if (!st.active) {
    sprintPhase = 'focus';
    sprintChipText = Date.now() < sprintBreakOfferUntil ? '5m break' : null;
  } else {
    sprintChipText = formatSprintChipLabel(st.remainingMs, st.phase);
  }
  if (isFocusSprintActive()) {
    voice?.cancel();
    foley?.cancel();
    breakNudgeActive = false;
  } else if (!sprintChipText) {
    sprintChip.update(null, lastFrameData.pos);
  }
  syncAmbientAudio();
  currentOutfit = p.outfit ?? null;
  renderer.setOutfit?.(effectiveOutfit());
  if (p.layout !== undefined) {
    calibratedLayout = p.layout;
    rebuildSurfaces();
  }
  if ((!initial || !userSetRenderer) && (p.renderer === '3d' || p.renderer === 'svg')) {
    rendererPref = p.renderer;
    switchRenderer(rendererPref);
  }
  syncBrainForce();
}

window.mukaOverlay?.onPrefsChanged((p) => {
  if (p) applyPrefs(p, false);
});
window.mukaOverlay?.getPrefs().then((p) => {
  if (p) applyPrefs(p, true);
});
window.mukaOverlay?.onExit(() => {
  closeMenu(false);
  timeline.close(false);
  calibration.cancel();
  cancelActivePointer();
  cancelExitTimer();
  voice?.cancel();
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
  exiting = false;
  renderer.setOpacity?.(1);
  if (!snap.lockedIn) {
    clearWorkCards(true);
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
window.mukaOverlay?.onVisibility((visible) => {
  isOverlayVisible = visible;
  renderer.setVisible?.(visible);
  syncAmbientAudio();
  if (visible) {
    if (firstVisibleAt === 0) firstVisibleAt = Date.now();
    if (!snap.lockedIn) clearWorkCards(true);
    renderer.setOpacity?.(1);
    if (!hasPlayedSessionIntro && !isStreamMode) {
      hasPlayedSessionIntro = true;
      startSessionIntro();
    }
    scheduleTick();
  } else {
    if (!snap.lockedIn) clearWorkCards(true);
    closeMenu(false);
    timeline.close(false);
    calibration.cancel();
    cancelActivePointer();
    cancelExitTimer();
    voice?.cancel();
    foley?.cancel();
    ambient?.stop();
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

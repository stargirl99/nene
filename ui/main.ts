import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { cardTitle, collapseDiff } from '../server/work-items.mjs';
import { listStickers } from '../server/stickers.mjs';
import {
  CATALOG,
  closetCategoryForSlot,
  isItemUnlocked,
  migrateOutfit,
  paperThemeForItem,
} from '../overlay/wardrobe.mjs';
import { narrateDetail } from '../overlay/actor/lines.ts';
import {
  countWorkingBabies,
  formatWaitingOnCopies,
  formatWorkerDoneLine,
  isWaitingOnTeam,
  type TurnCompletionKind,
  type WorkerEventInfo,
} from '../overlay/bubble-copy.ts';
import type {
  AgentDetailSnapshot,
  BabySnapshotRecord,
  KnownAgentRecord,
  ProjectContextSnapshot,
  SwarmSummary,
  UsageMetricsSnapshot,
} from '../overlay/actor/types.ts';
import { pickBabyAccentColor } from '../overlay/render/types.ts';
import { formatSprintClock, pauseSprint, resumeSprint } from '../overlay/sprint.ts';
import {
  formatFileLabel,
  formatHeaderMeta,
  type FileTarget,
  type OpenFileRequest,
  type WorkItem,
} from '../overlay/work-card-helpers.ts';
import { resolveEffectiveAppearance } from '../ui-shared/appearance.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import {
  SNACK_ICONS,
  STATE_GLYPH,
  STICKER_ICONS,
  UI_ICONS,
  WARDROBE_ICONS,
  tickMeter,
  type SnackId,
  type StickerIconId,
  type WardrobeIconId,
} from '../ui-shared/icons.ts';
import { SWATCH_COLORS } from '../ui-shared/wardrobe-palettes.mjs';
import { MascotStage, type MascotOutfit, type MascotState } from './mascot';

interface ErrorLocation {
  file: string;
  line: number;
}

interface TurnStep {
  ts: number;
  state: string;
  tool: string;
  reason: string;
  fileTarget?: FileTarget;
  work: WorkItem | null;
  error?: string;
  errorLoc?: ErrorLocation | null;
  errorLocation?: ErrorLocation | null;
  errorDigest?: string | null;
}

interface DiaryProjectSummary {
  name: string;
  edits?: number;
  commands?: number;
  tasks?: number;
  activeMinutes?: number;
  wordsWritten?: number;
}

interface DiaryDayData {
  date: string;
  edits?: number;
  commands?: number;
  tasks?: number;
  errors?: number;
  commits?: number;
  sprints?: number;
  testsPassed?: number;
  testsFailed?: number;
  activeMinutes?: number;
  activity?: number;
  wordsWritten?: number;
  wordsNet?: number;
  peakHour?: number | null;
  projects?: DiaryProjectSummary[];
}

interface DiaryRangeData {
  days: DiaryDayData[];
  streak: number;
  maxActivity: number;
}

interface DiaryResponse {
  date: string;
  markdown: string;
  recap?: string;
  day?: DiaryDayData | null;
  availableDates?: string[];
  range?: DiaryRangeData;
}

interface NoteItem {
  id: string;
  text: string;
  done: boolean;
  ts: number;
}

interface SidePaneOutfit extends MascotOutfit {
  face?: string | null;
  outerwear?: string | null;
  desk?: string | null;
  mukaSkin?: string | null;
}

interface OutfitPreset {
  name: string;
  outfit: SidePaneOutfit;
  paperTheme?: string;
}

type AvatarScaleValue = 0.75 | 1 | 1.25;

interface SafePrefs {
  focusMode: boolean;
  dockEnabled: boolean;
  autoUpdate?: boolean;
  avatarScale?: AvatarScaleValue;
  sprintEndsAt: number;
  sprintPausedRemainingMs?: number;
  sprintPreset: 15 | 25 | 50;
  sprintPhase: 'focus' | 'break';
  sprintAutoBreak?: boolean;
  sprintAutoFocus?: boolean;
  sprintsCompletedToday?: number;
  sprintsDate?: string;
  pinnedNoteId?: string | null;
  paperTheme: string;
  narration: 'dev' | 'cozy';
  outfit: SidePaneOutfit;
  outfitPresets?: Array<OutfitPreset | null>;
}

interface LogEntry {
  id: string;
  ts: number;
  state: MascotState;
  event: string;
  tool: string;
  detail: string;
  fileTarget?: FileTarget;
}

interface RecentFileEntry {
  id: string;
  ts: number;
  kind: 'edit' | 'write' | 'read' | 'analyze';
  file: string;
  fullPath: string;
  line: number;
  endLine?: number;
  matchLine?: string;
  added?: number;
  removed?: number;
}

interface CommandItem {
  id: string;
  ts: number;
  conv?: string;
  kind: 'command';
  command: string;
  status: 'running' | 'ok' | 'error';
  exitCode?: number;
  output?: string;
  error?: string;
  errorLoc?: ErrorLocation | null;
  errorLocation?: ErrorLocation | null;
  errorDigest?: string | null;
  finishedAt?: number;
  durationMs?: number;
}

interface UpdateStatusInfo {
  phase: string;
  available: boolean;
  canApply?: boolean;
  currentVersion?: string;
  currentShort?: string;
  updateCount?: number;
  summary?: string;
  error?: string;
}

interface LoadUpdateResult {
  ok?: boolean;
  updated?: boolean;
  busy?: boolean;
  status?: UpdateStatusInfo;
  error?: string;
}

interface SnackInfo {
  id: string;
  label: string;
  cost: number;
  energy: number;
  affection: number;
}

type ExtendedContextSnapshot = ProjectContextSnapshot & {
  writing?: {
    activeFileWords: number;
    wordsWrittenToday: number;
    wordsNetToday: number;
  } | null;
};

type ExtendedUsageSnapshot = UsageMetricsSnapshot & {
  avgStepContextDelta?: number | null;
  turnsLeftEst?: number | null;
  cacheHitPct?: number;
  byProject?: Array<{ project: string; costUsd: number; calls: number }>;
};

interface PetSnapshot {
  now: number;
  names: { girl: string; pet: string };
  state: MascotState;
  detail: string;
  reasoning?: string;
  tool: string;
  activeFile?: FileTarget | null;
  isPreview: boolean;
  reaction: { kind: 'pet' | 'muka' | 'snack'; text: string; ts: number } | null;
  idleSeconds: number;
  stats: {
    affection: number;
    energy: number;
    xp: number;
    level: number;
    nextLevelXp: number;
    stars?: number;
    ownedItems?: string[];
    badges?: string[];
    pats: number;
    snacks: number;
    tasksCompleted: number;
    toolsObserved: number;
    errorsSurvived: number;
    streak: number;
  };
  snacks?: SnackInfo[];
  prefs?: SafePrefs;
  outfit?: SidePaneOutfit | null;
  notes?: NoteItem[];
  work?: WorkItem[];
  commands?: CommandItem[];
  recentFiles?: RecentFileEntry[];
  babies?: Record<string, BabySnapshotRecord>;
  knownAgents?: KnownAgentRecord[];
  dismissedBabies?: string[];
  turnCompletion?: TurnCompletionKind;
  activeWorkersCount?: number;
  lastWorkerEvent?: WorkerEventInfo | null;
  swarm?: SwarmSummary;
  remote?: {
    active: boolean;
    source: string;
    host: string;
    label: string;
  };
  context?: ExtendedContextSnapshot;
  usage?: ExtendedUsageSnapshot;
  appearance?: {
    outfit?: SidePaneOutfit;
    blanket?: boolean;
    headphones?: boolean;
    paperTheme?: string;
    focusMode?: boolean;
    sprintActive?: boolean;
  };
  log: LogEntry[];
}

const SNACK_COSTS: Record<SnackId, number> = {
  pocky: 0,
  leaf: 4,
  matcha: 6,
  espresso: 10,
  boba: 12,
  ramen: 16,
};

const ALL_STATES: Array<{ id: MascotState | null; label: string }> = [
  { id: null, label: 'live' },
  { id: 'idle', label: 'idle' },
  { id: 'thinking', label: 'thinking' },
  { id: 'reading', label: 'reading' },
  { id: 'analyzing', label: 'analyzing' },
  { id: 'coding', label: 'coding' },
  { id: 'running', label: 'running' },
  { id: 'browsing', label: 'browsing' },
  { id: 'delegating', label: 'agents' },
  { id: 'error', label: 'error' },
  { id: 'celebrating', label: 'done' },
  { id: 'sleeping', label: 'sleep' },
];

const STATE_LABELS: Record<MascotState, string> = {
  idle: 'idle',
  thinking: 'thinking',
  reading: 'reading',
  analyzing: 'analyzing',
  coding: 'coding',
  running: 'running',
  browsing: 'browsing',
  delegating: 'delegating',
  error: 'error',
  celebrating: 'done',
  sleeping: 'asleep',
};

const el = {
  shell: document.getElementById('app') as HTMLElement,
  stageFrame: document.getElementById('stage-frame') as HTMLElement,
  fxCanvas: document.getElementById('fx-canvas') as HTMLCanvasElement,
  puppetMount: document.getElementById('puppet-mount') as HTMLElement,
  levelPill: document.getElementById('level-pill') as HTMLElement,
  statusLine: document.getElementById('status-line') as HTMLElement,
  stateGlyph: document.getElementById('state-glyph') as HTMLElement,
  captionText: document.getElementById('caption-text') as HTMLElement,
  pinBtn: document.getElementById('toggle-pin') as HTMLButtonElement,
  focusBtn: document.getElementById('toggle-focus') as HTMLButtonElement,
  sprintBtn: document.getElementById('toggle-sprint') as HTMLButtonElement,
  sprintIcon: document.getElementById('sprint-icon') as HTMLElement,
  sprintBadge: document.getElementById('sprint-badge') as HTMLElement,
  sprintProgressBar: document.getElementById('sprint-progress-bar') as HTMLElement,
  sprintProgressFill: document.getElementById('sprint-progress-fill') as HTMLElement,
  closetBtn: document.getElementById('toggle-closet') as HTMLButtonElement,
  compactBtn: document.getElementById('toggle-compact') as HTMLButtonElement,
  previewBtn: document.getElementById('toggle-preview') as HTMLButtonElement,
  contextRibbon: document.getElementById('context-ribbon') as HTMLElement,
  ctxArchDot: document.getElementById('ctx-arch-dot') as HTMLElement,
  ctxProjName: document.getElementById('ctx-proj-name') as HTMLElement,
  ctxProjBranch: document.getElementById('ctx-proj-branch') as HTMLElement | null,
  ctxProjArch: document.getElementById('ctx-proj-arch') as HTMLElement,
  ctxWritingPill: document.getElementById('ctx-writing-pill') as HTMLElement | null,
  ctxActiveIntent: document.getElementById('ctx-active-intent') as HTMLButtonElement,
  previewBar: document.getElementById('preview-bar') as HTMLElement,
  previewChips: document.getElementById('preview-chips') as HTMLElement,
  sprintBar: document.getElementById('sprint-bar') as HTMLElement,
  sprintCountdown: document.getElementById('sprint-countdown') as HTMLElement,
  btnSprintPause: document.getElementById('btn-sprint-pause') as HTMLButtonElement,
  btnSprintToggle: document.getElementById('btn-sprint-toggle') as HTMLButtonElement,
  btnSprintBreak: document.getElementById('btn-sprint-break') as HTMLButtonElement,
  btnSprintAuto: document.getElementById('btn-sprint-auto') as HTMLButtonElement,
  sprintToday: document.getElementById('sprint-today') as HTMLElement,
  closetDrawer: document.getElementById('closet-drawer') as HTMLElement,
  closetPresets: document.getElementById('closet-presets') as HTMLElement,
  closetGrid: document.getElementById('closet-grid') as HTMLElement,
  scaleBtn: document.getElementById('toggle-scale') as HTMLButtonElement | null,
  dockBtn: document.getElementById('toggle-dock') as HTMLButtonElement | null,
  narrationBtn: document.getElementById('toggle-narration') as HTMLButtonElement,
  autoUpdateBtn: document.getElementById('toggle-auto-update') as HTMLButtonElement | null,
  updateStatus: document.getElementById('update-status') as HTMLElement | null,
  loadUpdateBtn: document.getElementById('btn-load-update') as HTMLButtonElement | null,
  previewIndicator: document.getElementById('preview-indicator') as HTMLElement,
  focusIndicator: document.getElementById('focus-indicator') as HTMLElement,
  exitPreviewBtn: document.getElementById('exit-preview') as HTMLButtonElement,
  telemetryLedger: document.getElementById('telemetry-ledger') as HTMLElement,
  teleCtxRow: document.getElementById('tele-ctx-row') as HTMLElement,
  teleModel: document.getElementById('tele-model') as HTMLElement,
  teleCtxFill: document.getElementById('tele-ctx-fill') as HTMLElement,
  teleCtxTurns: document.getElementById('tele-ctx-turns') as HTMLElement | null,
  teleCtxPct: document.getElementById('tele-ctx-pct') as HTMLElement,
  teleCostRow: document.getElementById('tele-cost-row') as HTMLButtonElement,
  teleCostVals: document.getElementById('tele-cost-vals') as HTMLElement,
  meterAffection: document.getElementById('meter-affection') as HTMLElement,
  valAffection: document.getElementById('val-affection') as HTMLElement,
  meterEnergy: document.getElementById('meter-energy') as HTMLElement,
  valEnergy: document.getElementById('val-energy') as HTMLElement,
  meterXp: document.getElementById('meter-xp') as HTMLElement,
  valXp: document.getElementById('val-xp') as HTMLElement,
  btnPetNene: document.getElementById('btn-pet-nene') as HTMLButtonElement,
  btnPetMuka: document.getElementById('btn-pet-muka') as HTMLButtonElement,
  btnStretch: document.getElementById('btn-stretch') as HTMLButtonElement | null,
  btnTossToy: document.getElementById('btn-toss-toy') as HTMLButtonElement | null,
  notesHead: document.getElementById('notes-head') as HTMLElement,
  notesPinnedPreview: document.getElementById('notes-pinned-preview') as HTMLElement,
  notesClearDone: document.getElementById('notes-clear-done') as HTMLButtonElement,
  notesList: document.getElementById('notes-list') as HTMLElement,
  noteForm: document.getElementById('note-form') as HTMLFormElement,
  noteInput: document.getElementById('note-input') as HTMLInputElement,
  noteAddBtn: document.getElementById('note-add-btn') as HTMLButtonElement,
  swarmRoster: document.getElementById('swarm-roster') as HTMLElement,
  swarmRosterToggle: document.getElementById('swarm-roster-toggle') as HTMLButtonElement,
  swarmRosterTitle: document.getElementById('swarm-roster-title') as HTMLElement,
  swarmRosterCaret: document.getElementById('swarm-roster-caret') as HTMLElement,
  swarmRosterList: document.getElementById('swarm-roster-list') as HTMLElement,
  statSummary: document.getElementById('stat-summary') as HTMLElement,
  folderTabs: document.querySelector('.folder-tabs') as HTMLElement,
  tabLog: document.getElementById('tab-log') as HTMLButtonElement,
  tabWork: document.getElementById('tab-work') as HTMLButtonElement,
  tabCommands: document.getElementById('tab-commands') as HTMLButtonElement,
  tabTurn: document.getElementById('tab-turn') as HTMLButtonElement,
  tabDiary: document.getElementById('tab-diary') as HTMLButtonElement,
  activityPane: document.getElementById('activity-pane') as HTMLElement,
  activityFilter: document.getElementById('activity-filter') as HTMLInputElement | null,
  activityFilterClear: document.getElementById('activity-filter-clear') as HTMLButtonElement | null,
  activityLog: document.getElementById('activity-log') as HTMLElement,
  workFeed: document.getElementById('work-feed') as HTMLElement,
  commandsFeed: document.getElementById('commands-feed') as HTMLElement,
  commandsFilter: document.getElementById('commands-filter') as HTMLInputElement | null,
  commandsFilterClear: document.getElementById('commands-filter-clear') as HTMLButtonElement | null,
  commandsList: (document.getElementById('commands-list') || document.getElementById('commands-feed')) as HTMLElement,
  turnFeed: document.getElementById('turn-feed') as HTMLElement,
  diaryFeed: document.getElementById('diary-feed') as HTMLElement,
};

el.focusBtn.innerHTML = UI_ICONS.focus;
el.sprintIcon.innerHTML = UI_ICONS.sprint;
el.closetBtn.innerHTML = UI_ICONS.closet;
el.pinBtn.innerHTML = UI_ICONS.pin;
el.compactBtn.innerHTML = UI_ICONS.mini;
el.previewBtn.innerHTML = UI_ICONS.poses;
const presetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.preset-chip'));
const closetCatButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.closet-cat'));
const snackButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.snack-btn'));
snackButtons.forEach((btn) => {
  const id = btn.dataset.snack as SnackId | undefined;
  if (id && SNACK_ICONS[id]) {
    const cost = SNACK_COSTS[id] ?? 0;
    const costLabel = cost === 0 ? 'free' : `${cost}★`;
    btn.innerHTML = `${SNACK_ICONS[id]}<span class="snack-cost" aria-hidden="true">${costLabel}</span>`;
  }
});

type TabId = 'log' | 'work' | 'commands' | 'turn' | 'diary';
type ClosetCategory = 'head' | 'wear' | 'muka' | 'desk' | 'paper';

let transportMode: 'none' | 'mcp' | 'http' = 'none';
let activeTab: TabId = 'log';
let activeClosetCat: ClosetCategory = 'head';
let activityFilterQuery = '';
let commandsFilterQuery = '';
let latestLogItems: LogEntry[] = [];
let latestCommandItems: CommandItem[] = [];
let localCaptionText = '';
let localCaptionUntil = 0;
let selectedDiaryDate = '';
let pinned = true;
let pollInFlight = false;
let stateMutationSeq = 0;
let lastState: MascotState = 'idle';
let lastReactionTs = 0;
let currentPreview: MascotState | null = null;
let latestStars: number | null = null;
let latestLevel = 1;
let latestOwnedItems: string[] = [];
let latestBadges: string[] = [];
let latestNotes: NoteItem[] = [];
let latestUsage: ExtendedUsageSnapshot | null = null;
let latestActiveFile: FileTarget | null = null;
let selectedWorkerLabel: string | null = null;
let selectedWorkerId: string | null = null;
let selectedWorkerDetail: AgentDetailSnapshot | null = null;
let selectedWorkerLoading = false;
let agentDetailReqSeq = 0;
let lastAgentDetailFetchAt = 0;
let lastBabiesMap: Record<string, BabySnapshotRecord> | undefined;
let lastSwarmObj: SwarmSummary | undefined;
let lastSnapNow = 0;
let swarmRosterExpanded: boolean | null = null;
let activePresetSlot = 0;
let sprintTickTimer: number | null = null;
let clearingExpiredSprint = false;

let currentPrefs: SafePrefs = {
  focusMode: false,
  dockEnabled: true,
  autoUpdate: true,
  avatarScale: 1,
  sprintEndsAt: 0,
  sprintPausedRemainingMs: 0,
  sprintPreset: 25,
  sprintPhase: 'focus',
  sprintAutoBreak: true,
  sprintAutoFocus: false,
  sprintsCompletedToday: 0,
  sprintsDate: '',
  pinnedNoteId: null,
  paperTheme: 'default',
  narration: 'dev',
  outfit: { head: null, face: null, neck: null, outerwear: null, hoodie: null, muka: null, desk: null, mukaSkin: null },
  outfitPresets: [null, null, null],
};

let lastLogSignature = '';
let lastWorkSignature = '';
let lastCommandsSignature = '';
let lastNotesSignature = '';
let lastClosetSignature = '';
let lastPresetsSignature = '';
let lastBadgesSignature = '';
let lastTurnSignature = '';
let lastOutfitSignature = '';
let lastContextSignature = '';
let lastTelemetrySignature = '';
let lastSwarmSignature = '';
let lastVitalsSignature = '';
let lastCaptionText = '';
let lastLevelPillText = '';
let lastStatSummaryText = '';
let diaryReqSeq = 0;
const expandedCmdIds = new Set<string>();
let latestUpdateStatus: UpdateStatusInfo | null = null;
let updateLoadInFlight = false;

const stage = new MascotStage(el.puppetMount, el.fxCanvas, {
  onPetNene: () => handlePet('nene'),
  onPetMuka: () => handlePet('muka'),
});

const app = new App({ name: 'Nene & Muka', version: '1.0.0' }, {});

function applyTheme(ctx: { theme?: string; styles?: { variables?: Record<string, string | undefined> } } | undefined) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme as 'light' | 'dark');
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatUsd(usd?: number): string {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return '$0.00';
  if (usd > 0 && usd < 0.01) return '<$0.01';
  return `$${usd < 100 ? usd.toFixed(2) : usd.toFixed(0)}`;
}

function formatTokens(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}

function formatAge(spawnedAt?: number, nowMs?: number): string {
  if (typeof spawnedAt !== 'number' || !Number.isFinite(spawnedAt) || spawnedAt <= 0) return '';
  const ref = typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const delta = Math.max(0, ref - spawnedAt);
  if (delta > 48 * 3600_000) return '';
  const sec = Math.floor(delta / 1000);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) {
    const rem = sec % 60;
    return `${mins}m${rem > 0 ? ` ${rem}s` : ''}`;
  }
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `${hrs}h${remM > 0 ? ` ${remM}m` : ''}`;
}

function bindOpenAction(elTarget: HTMLElement, req: OpenFileRequest) {
  const trigger = () => {
    void handleOpenFile(req, elTarget);
  };
  elTarget.setAttribute('role', 'button');
  elTarget.tabIndex = 0;
  elTarget.addEventListener('click', (e) => {
    e.stopPropagation();
    trigger();
  });
  elTarget.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      trigger();
    }
  });
}

function formatDuration(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) {
    const secs = ms / 1000;
    return `${secs < 10 ? secs.toFixed(1) : Math.round(secs)}s`;
  }
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function syncSnackShelf(stars: number | null, snacks?: SnackInfo[]) {
  const costMap = new Map<string, number>();
  if (Array.isArray(snacks)) {
    for (const s of snacks) {
      if (s && typeof s.id === 'string' && typeof s.cost === 'number') {
        costMap.set(s.id, s.cost);
      }
    }
  }
  for (const btn of snackButtons) {
    const id = btn.dataset.snack as SnackId | undefined;
    if (!id) continue;
    const cost = costMap.has(id) ? costMap.get(id)! : (SNACK_COSTS[id] ?? 0);
    const cantAfford = cost > 0 && stars !== null && stars < cost;
    btn.disabled = cantAfford;
    btn.setAttribute('aria-disabled', String(cantAfford));
  }
}

function applyPaperTheme(paperTheme: string | undefined) {
  const next = typeof paperTheme === 'string' && paperTheme.trim() ? paperTheme.trim() : 'default';
  if (next === 'default') {
    delete document.documentElement.dataset.paper;
  } else {
    document.documentElement.dataset.paper = next;
  }
}

async function copyTextToClipboard(text: string, btn?: HTMLButtonElement, doneLabel = 'copied') {
  const payload = String(text || '');
  if (!payload) return;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = payload;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch {
      ok = false;
    }
  }
  if (btn && ok) {
    const prev = btn.textContent || 'copy';
    btn.textContent = doneLabel;
    btn.classList.add('is-copied');
    window.setTimeout(() => {
      btn.textContent = prev;
      btn.classList.remove('is-copied');
    }, 1100);
  }
}

function stopSprintInterval() {
  if (sprintTickTimer !== null) {
    window.clearInterval(sprintTickTimer);
    sprintTickTimer = null;
  }
}

function ensureSprintInterval() {
  if (sprintTickTimer !== null) return;
  sprintTickTimer = window.setInterval(() => {
    syncSprintUi();
  }, 1000);
}

function syncEffectiveStageOutfit() {
  const ap = resolveEffectiveAppearance(currentPrefs, null, Date.now());
  const eff: SidePaneOutfit = {
    ...(ap.outfit as SidePaneOutfit),
    blanket: ap.blanket,
    headphones: ap.headphones,
  };
  const sig = JSON.stringify(eff);
  if (sig !== lastOutfitSignature) {
    lastOutfitSignature = sig;
    stage.setOutfit(eff);
  }
}

function syncSprintUi() {
  const now = Date.now();
  const pausedMs = currentPrefs.sprintPausedRemainingMs || 0;
  const rawEnds = currentPrefs.sprintEndsAt || 0;
  const active = rawEnds > now && pausedMs <= 0;
  // Give overlay/sprint-controller.mjs 3s to award +40* and increment sprintsCompletedToday first.
  const inExpiryGrace = rawEnds > 0 && rawEnds <= now && rawEnds > now - 3000 && pausedMs <= 0;
  const remaining = active ? rawEnds - now : pausedMs;

  if (rawEnds > 0 && rawEnds <= now - 3000 && pausedMs <= 0 && !clearingExpiredSprint) {
    clearingExpiredSprint = true;
    stopSprintInterval();
    const wasFocus = currentPrefs.sprintPhase !== 'break';
    const nextPatch: Record<string, unknown> =
      wasFocus && currentPrefs.sprintAutoBreak
        ? { sprintEndsAt: now + 5 * 60_000, sprintPausedRemainingMs: 0, sprintPhase: 'break' }
        : { sprintEndsAt: 0, sprintPausedRemainingMs: 0, sprintPhase: 'focus' };
    void handleSetPrefs(nextPatch).finally(() => {
      clearingExpiredSprint = false;
    });
  }

  for (const btn of presetButtons) {
    const presetVal = Number(btn.dataset.preset);
    btn.classList.toggle('active', presetVal === currentPrefs.sprintPreset);
  }

  const autoOn = currentPrefs.sprintAutoBreak !== false;
  el.btnSprintAuto.setAttribute('aria-pressed', String(autoOn));
  el.btnSprintAuto.textContent = `auto-break: ${autoOn ? 'on' : 'off'}`;
  el.sprintToday.textContent = `today: ${currentPrefs.sprintsCompletedToday || 0}`;

  const totalMs = (currentPrefs.sprintPhase === 'break' ? 5 : currentPrefs.sprintPreset || 25) * 60_000;

  if (active || inExpiryGrace) {
    ensureSprintInterval();
    const text = formatSprintClock(active ? remaining : 0);
    const pct = active
      ? Math.max(0, Math.min(100, Math.round(((totalMs - remaining) / Math.max(1, totalMs)) * 100)))
      : 100;
    el.sprintBadge.hidden = false;
    el.sprintBadge.textContent = currentPrefs.sprintPhase === 'break' ? `brk ${text}` : text;
    el.sprintCountdown.textContent =
      currentPrefs.sprintPhase === 'break' ? `break · ${text}` : `focus · ${text}`;
    el.btnSprintPause.hidden = false;
    el.btnSprintPause.textContent = 'pause';
    el.btnSprintToggle.textContent = 'end';
    el.btnSprintBreak.hidden = currentPrefs.sprintPhase === 'break';
    el.sprintProgressBar.hidden = false;
    el.sprintProgressFill.dataset.phase = currentPrefs.sprintPhase;
    el.sprintProgressFill.style.width = `${pct}%`;
  } else if (pausedMs > 0) {
    stopSprintInterval();
    const text = formatSprintClock(pausedMs);
    const pct = Math.max(0, Math.min(100, Math.round(((totalMs - pausedMs) / Math.max(1, totalMs)) * 100)));
    el.sprintBadge.hidden = false;
    el.sprintBadge.textContent = `|| ${text}`;
    el.sprintCountdown.textContent = `paused · ${text}`;
    el.btnSprintPause.hidden = false;
    el.btnSprintPause.textContent = 'resume';
    el.btnSprintToggle.textContent = 'end';
    el.btnSprintBreak.hidden = true;
    el.sprintProgressBar.hidden = false;
    el.sprintProgressFill.dataset.phase = currentPrefs.sprintPhase;
    el.sprintProgressFill.style.width = `${pct}%`;
  } else {
    stopSprintInterval();
    el.sprintBadge.hidden = true;
    el.sprintBadge.textContent = '';
    el.sprintCountdown.textContent = `${currentPrefs.sprintPreset}m ready`;
    el.btnSprintPause.hidden = true;
    el.btnSprintToggle.textContent = `start ${currentPrefs.sprintPreset}m`;
    el.btnSprintBreak.hidden = false;
    el.sprintProgressBar.hidden = true;
    el.sprintProgressFill.style.width = '0%';
  }
  syncEffectiveStageOutfit();
}

function normalizeAvatarScale(v: unknown): AvatarScaleValue {
  return v === 0.75 || v === 1.25 ? v : 1;
}

function showTemporaryCaption(text: string, ms = 2500) {
  localCaptionText = text;
  localCaptionUntil = Date.now() + ms;
  lastCaptionText = text;
  el.captionText.textContent = text;
  el.captionText.title = text;
}

function syncPrefsUi() {
  el.focusBtn.setAttribute('aria-pressed', String(currentPrefs.focusMode));
  el.shell.classList.toggle('is-focus', currentPrefs.focusMode);
  el.focusIndicator.hidden = !currentPrefs.focusMode;
  el.narrationBtn.textContent = currentPrefs.narration === 'cozy' ? 'cozy' : 'dev';
  el.narrationBtn.setAttribute('aria-pressed', String(currentPrefs.narration === 'cozy'));
  if (el.scaleBtn) {
    const sc = normalizeAvatarScale(currentPrefs.avatarScale);
    el.scaleBtn.textContent = `${sc}x`;
    el.scaleBtn.setAttribute('aria-pressed', String(sc !== 1));
  }
  if (el.dockBtn) {
    const on = currentPrefs.dockEnabled !== false;
    el.dockBtn.textContent = on ? 'dock on' : 'dock off';
    el.dockBtn.setAttribute('aria-pressed', String(on));
  }
  if (el.autoUpdateBtn) {
    const autoOn = currentPrefs.autoUpdate !== false;
    el.autoUpdateBtn.textContent = autoOn ? 'auto-update: on' : 'auto-update: off';
    el.autoUpdateBtn.setAttribute('aria-pressed', String(autoOn));
  }
  applyPaperTheme(currentPrefs.paperTheme);
  syncSprintUi();
}

function renderUpdateStrip() {
  const st = latestUpdateStatus;
  const phase = st?.phase || 'idle';
  const busy =
    updateLoadInFlight ||
    phase === 'checking' ||
    phase === 'pulling' ||
    phase === 'deps' ||
    phase === 'building' ||
    phase === 'installing' ||
    phase === 'restarting';
  const count = typeof st?.updateCount === 'number' && st.updateCount > 0 ? st.updateCount : 0;

  if (el.updateStatus) {
    if (busy) {
      el.updateStatus.textContent = phase === 'checking' ? 'checking…' : `${phase}…`;
    } else if (phase === 'error' && st?.error) {
      el.updateStatus.textContent = st.error;
    } else if (st?.available) {
      el.updateStatus.textContent = count > 1 ? `${count} updates ready` : 'update ready';
    } else if (phase === 'up-to-date') {
      el.updateStatus.textContent = st?.currentShort ? `up to date · ${st.currentShort}` : 'up to date';
    } else if (phase === 'updated') {
      el.updateStatus.textContent = st?.currentShort ? `updated · ${st.currentShort}` : 'updated';
    } else {
      el.updateStatus.textContent = st?.currentShort
        ? `${st.currentVersion || 'v0.9'} · ${st.currentShort}`
        : st?.currentVersion || '';
    }
    el.updateStatus.dataset.state = phase === 'error' ? 'error' : st?.available ? 'available' : 'idle';
    el.updateStatus.title = st?.error || st?.summary || el.updateStatus.textContent || '';
  }

  if (el.loadUpdateBtn) {
    el.loadUpdateBtn.disabled = busy;
    el.loadUpdateBtn.textContent = busy
      ? phase === 'checking'
        ? 'checking…'
        : 'loading…'
      : st?.available
        ? count > 1
          ? `load update (${count})`
          : 'load update'
        : phase === 'error'
          ? 'retry update'
          : 'load update';
    el.loadUpdateBtn.classList.toggle('is-update-ready', Boolean(st?.available && !busy));
  }
}

async function refreshUpdateStatus() {
  if (transportMode === 'none') return;
  const st = await callTool<UpdateStatusInfo>('app_get_update_status');
  if (st) {
    latestUpdateStatus = st;
    renderUpdateStrip();
  }
}

async function handleLoadUpdate() {
  if (transportMode === 'none' || updateLoadInFlight) return;
  updateLoadInFlight = true;
  latestUpdateStatus = {
    ...(latestUpdateStatus || { phase: 'checking', available: false }),
    phase: 'checking',
    error: '',
  };
  renderUpdateStrip();
  try {
    const res = await callTool<LoadUpdateResult>('app_load_update');
    if (res?.status) {
      latestUpdateStatus = res.status;
    }
    if (res?.ok && res?.updated) {
      const tag = res.status?.currentShort || res.status?.currentVersion || 'latest';
      showTemporaryCaption(`updated to ${tag} · restarting overlay`, 3800);
    } else if (res?.ok && !res?.updated) {
      const tag = res.status?.currentShort || res.status?.currentVersion || '';
      showTemporaryCaption(tag ? `already up to date (${tag})` : 'already up to date', 2800);
    } else if (res && !res.ok) {
      const msg = res.status?.error || res.error || 'update failed';
      showTemporaryCaption(msg.toLowerCase(), 3800);
    }
  } finally {
    updateLoadInFlight = false;
    renderUpdateStrip();
  }
}

function mapSlotToClosetCategory(slot: string): ClosetCategory {
  if (slot === 'head' || slot === 'face') return 'head';
  if (slot === 'desk') return 'desk';
  if (slot === 'muka' || slot === 'mukaSkin') return 'muka';
  if (slot === 'theme') return 'paper';
  const mapped = closetCategoryForSlot(slot);
  if (mapped === 'head' || mapped === 'wear' || mapped === 'muka' || mapped === 'desk' || mapped === 'paper') {
    return mapped;
  }
  return 'wear';
}

function closetItemsForCategory(cat: ClosetCategory) {
  return CATALOG.filter((item) => mapSlotToClosetCategory(item.slot) === cat);
}

function renderClosetPresets() {
  const presets = Array.isArray(currentPrefs.outfitPresets) ? currentPrefs.outfitPresets : [null, null, null];
  const sig = `${activePresetSlot}|${activeClosetCat}|${presets.map((p) => p?.name || '').join('|')}`;
  if (sig === lastPresetsSignature) return;
  lastPresetsSignature = sig;

  const frag = document.createDocumentFragment();
  for (let i = 0; i < 3; i++) {
    const saved = presets[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'closet-preset-btn' + (saved ? ' has-saved' : '');
    btn.textContent = saved ? saved.name.toLowerCase() : `look ${i + 1}`;
    btn.title = saved ? `wear ${saved.name.toLowerCase()} (right-click to overwrite)` : `save current look to slot ${i + 1}`;
    btn.addEventListener('click', () => {
      activePresetSlot = i;
      if (saved) {
        void handleSetPrefs({
          outfit: migrateOutfit(saved.outfit),
          ...(saved.paperTheme ? { paperTheme: saved.paperTheme } : {}),
        });
      } else {
        void handleSavePreset(i);
      }
    });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      activePresetSlot = i;
      void handleSavePreset(i);
    });
    frag.appendChild(btn);
  }

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'closet-preset-util';
  saveBtn.textContent = 'save';
  saveBtn.title = `save current look to slot ${activePresetSlot + 1}`;
  saveBtn.addEventListener('click', () => {
    void handleSavePreset(activePresetSlot);
  });

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'closet-preset-util';
  clearBtn.textContent = 'clear';
  clearBtn.title = `clear ${activeClosetCat} items`;
  clearBtn.addEventListener('click', () => {
    void handleClearClosetCategory(activeClosetCat);
  });

  frag.append(saveBtn, clearBtn);
  el.closetPresets.replaceChildren(frag);
}

function renderClosetGrid() {
  renderClosetPresets();
  const items = closetItemsForCategory(activeClosetCat);
  const outfit = migrateOutfit(currentPrefs.outfit) as SidePaneOutfit;
  const sig = [
    activeClosetCat,
    latestLevel,
    latestStars ?? '',
    latestOwnedItems.join(','),
    currentPrefs.paperTheme,
    JSON.stringify(outfit),
  ].join('|');
  if (sig === lastClosetSignature) return;
  lastClosetSignature = sig;

  const swatches = SWATCH_COLORS as Record<string, readonly string[]>;
  const frag = document.createDocumentFragment();
  for (const item of items) {
    const unlockedItem = isItemUnlocked(item, latestLevel, latestOwnedItems);
    const canBuy = !unlockedItem && latestStars !== null && latestStars >= item.price;
    const locked = !unlockedItem && !canBuy;
    const isTheme = item.slot === 'theme';
    const equipped = isTheme
      ? currentPrefs.paperTheme === paperThemeForItem(item.id)
      : outfit[item.slot as keyof SidePaneOutfit] === item.id;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'closet-swatch';
    if (equipped) btn.classList.add('is-equipped');
    if (canBuy) btn.classList.add('is-buyable');
    if (locked) {
      btn.classList.add('is-locked');
      btn.disabled = true;
    }

    const iconWrap = document.createElement('span');
    iconWrap.className = 'closet-swatch-icon';
    iconWrap.innerHTML = WARDROBE_ICONS[item.id as WardrobeIconId] || '';

    const colors = swatches[item.id];
    if (Array.isArray(colors) && colors.length > 0) {
      const dots = document.createElement('span');
      dots.className = 'closet-swatch-dots';
      dots.setAttribute('aria-hidden', 'true');
      for (const c of colors.slice(0, 2)) {
        const dot = document.createElement('span');
        dot.className = 'closet-swatch-dot';
        dot.style.backgroundColor = c;
        dots.appendChild(dot);
      }
      iconWrap.appendChild(dots);
    }

    const label = document.createElement('span');
    label.className = 'closet-swatch-label';
    label.textContent = item.label.toLowerCase();

    const hint = document.createElement('span');
    hint.className = 'closet-swatch-hint';
    if (equipped) {
      hint.textContent = isTheme ? 'active' : item.slot === 'desk' ? 'placed' : 'on';
    } else if (unlockedItem) {
      hint.textContent = isTheme ? 'use' : item.slot === 'desk' ? 'place' : 'wear';
    } else if (canBuy) {
      hint.textContent = `buy ${item.price} ★`;
    } else {
      hint.textContent = item.shopOnly ? `${item.price} ★` : `${item.price} ★ · lv ${item.level}`;
    }

    btn.title = `${item.label.toLowerCase()} · ${hint.textContent}`;
    btn.append(iconWrap, label, hint);
    btn.addEventListener('click', () => {
      if (canBuy) {
        void handleBuyItem(item.id);
      } else if (unlockedItem) {
        void handleEquipItem(item.id);
      }
    });
    frag.appendChild(btn);
  }
  el.closetGrid.replaceChildren(frag);
}

function renderContextRibbon(snap: PetSnapshot) {
  const proj = snap.context?.project;
  const act = snap.context?.activity;
  const writing = snap.context?.writing ?? null;
  const name = proj?.name?.trim().toLowerCase() || '';
  const arch = proj?.archetype?.trim().toLowerCase() || '';
  const branch = proj?.branch?.trim() || '';
  const remoteLabel = snap.remote?.active ? (snap.remote.label || 'remote').toLowerCase() : '';
  const wordsToday = typeof writing?.wordsWrittenToday === 'number' && writing.wordsWrittenToday > 0 ? writing.wordsWrittenToday : 0;
  const fileWords = typeof writing?.activeFileWords === 'number' && writing.activeFileWords > 0 ? writing.activeFileWords : 0;
  const intent = act?.why?.trim().toLowerCase() || act?.intent?.trim().toLowerCase() || '';
  const activeFile = snap.activeFile?.fullPath ? snap.activeFile : null;
  latestActiveFile = activeFile;

  const sig = `${name}|${branch}|${remoteLabel}|${arch}|${wordsToday}:${fileWords}|${intent}|${activeFile?.file || ''}:${activeFile?.line || ''}`;
  if (sig === lastContextSignature) return;
  lastContextSignature = sig;

  if (!name && !arch && !remoteLabel) {
    el.contextRibbon.hidden = true;
    return;
  }
  el.contextRibbon.hidden = false;
  el.ctxArchDot.dataset.arch = arch || 'code';
  el.ctxProjName.textContent = name || (remoteLabel ? 'remote' : 'workspace');
  el.ctxProjName.title = proj?.summary || name || 'workspace';

  if (el.ctxProjBranch) {
    if (remoteLabel) {
      el.ctxProjBranch.hidden = false;
      el.ctxProjBranch.textContent = remoteLabel;
      el.ctxProjBranch.title = `remote task (${snap.remote?.source || 'remote'})`;
    } else if (branch) {
      el.ctxProjBranch.hidden = false;
      el.ctxProjBranch.textContent = branch;
      el.ctxProjBranch.title = `git branch: ${branch}`;
    } else {
      el.ctxProjBranch.hidden = true;
    }
  }

  if (arch) {
    el.ctxProjArch.hidden = false;
    el.ctxProjArch.textContent = arch;
  } else {
    el.ctxProjArch.hidden = true;
  }

  if (el.ctxWritingPill) {
    if (wordsToday > 0 || fileWords > 0) {
      el.ctxWritingPill.hidden = false;
      el.ctxWritingPill.textContent = wordsToday > 0 ? `+${wordsToday} words` : `${fileWords}w`;
      const parts: string[] = [];
      if (wordsToday > 0) parts.push(`+${wordsToday} words written today`);
      if (fileWords > 0) parts.push(`${fileWords} words in active file`);
      el.ctxWritingPill.title = parts.join(' · ');
    } else {
      el.ctxWritingPill.hidden = true;
    }
  }

  if (activeFile) {
    const lbl = formatFileLabel(activeFile.file, activeFile.line);
    el.ctxActiveIntent.hidden = false;
    el.ctxActiveIntent.dataset.openable = 'true';
    el.ctxActiveIntent.textContent = intent ? `${lbl} · ${intent} ↗` : `${lbl} ↗`;
    el.ctxActiveIntent.title = `open ${activeFile.fullPath}:${activeFile.line || 1}`;
  } else if (intent) {
    el.ctxActiveIntent.hidden = false;
    el.ctxActiveIntent.dataset.openable = 'false';
    el.ctxActiveIntent.textContent = intent;
    el.ctxActiveIntent.title = intent;
  } else {
    el.ctxActiveIntent.hidden = true;
  }
}

function renderTelemetryLedger(usage?: ExtendedUsageSnapshot | null) {
  latestUsage = usage ?? null;
  const hasCtx = typeof usage?.contextLeftPct === 'number' && Number.isFinite(usage.contextLeftPct);
  const turnsLeft =
    typeof usage?.turnsLeftEst === 'number' && Number.isFinite(usage.turnsLeftEst) ? usage.turnsLeftEst : null;
  const cacheHit =
    typeof usage?.cacheHitPct === 'number' && Number.isFinite(usage.cacheHitPct) ? Math.round(usage.cacheHitPct) : null;
  const hasCost =
    Boolean(usage?.daily || usage?.weekly || usage?.allTime) &&
    ((usage?.daily?.costUsd ?? 0) > 0 ||
      (usage?.weekly?.costUsd ?? 0) > 0 ||
      (usage?.allTime?.costUsd ?? 0) > 0 ||
      (usage?.daily?.calls ?? 0) > 0);

  const sig = [
    hasCtx ? Math.round(usage!.contextLeftPct!) : '',
    turnsLeft ?? '',
    cacheHit ?? '',
    usage?.modelLabel || usage?.model || '',
    usage?.estimated ? 1 : 0,
    usage?.compactions ?? 0,
    usage?.contextUsed ?? 0,
    usage?.contextWindow ?? 0,
    hasCost ? `${usage?.daily?.costUsd?.toFixed(3)}:${usage?.weekly?.costUsd?.toFixed(3)}:${usage?.allTime?.costUsd?.toFixed(3)}` : '',
  ].join('|');
  if (sig === lastTelemetrySignature) return;
  lastTelemetrySignature = sig;

  if (!hasCtx && !hasCost) {
    el.telemetryLedger.hidden = true;
    return;
  }
  el.telemetryLedger.hidden = false;

  if (hasCtx && usage) {
    const pct = Math.max(0, Math.min(100, Math.round(usage.contextLeftPct!)));
    const modelLbl = (usage.modelLabel || usage.model || 'model').toLowerCase();
    const estPrefix = usage.estimated ? '~' : '';
    el.teleCtxRow.hidden = false;
    el.teleModel.textContent = modelLbl;
    el.teleCtxFill.style.width = `${pct}%`;
    el.teleCtxFill.dataset.level = pct < 15 ? 'low' : pct < 40 ? 'warn' : 'ok';
    el.teleCtxPct.textContent = `${estPrefix}${pct}% left`;
    if (el.teleCtxTurns) {
      if (turnsLeft !== null && turnsLeft < 15) {
        el.teleCtxTurns.hidden = false;
        el.teleCtxTurns.dataset.level = turnsLeft <= 5 ? 'low' : 'warn';
        el.teleCtxTurns.textContent = `~${turnsLeft}t`;
      } else {
        el.teleCtxTurns.hidden = true;
      }
    }
    const extraParts = [
      `${modelLbl}: ${formatTokens(usage.contextUsed)} / ${formatTokens(usage.contextWindow)} tokens`,
      turnsLeft !== null ? `~${turnsLeft} turns left` : '',
      cacheHit !== null ? `cache ${cacheHit}%` : '',
      usage.compactions ? `${usage.compactions} compactions` : '',
    ].filter(Boolean);
    el.teleCtxRow.title = extraParts.join(' · ');
  } else {
    el.teleCtxRow.hidden = true;
    if (el.teleCtxTurns) el.teleCtxTurns.hidden = true;
  }

  if (hasCost && usage) {
    el.teleCostRow.hidden = false;
    const d = formatUsd(usage.daily?.costUsd);
    const w = formatUsd(usage.weekly?.costUsd);
    const a = formatUsd(usage.allTime?.costUsd);
    el.teleCostVals.textContent = `today ${d} · 7d ${w} · all ${a}`;
    if (Array.isArray(usage.byProject) && usage.byProject.length > 0) {
      const topProj = usage.byProject
        .slice(0, 4)
        .map((p) => `${p.project}: ${formatUsd(p.costUsd)}`)
        .join(' · ');
      el.teleCostRow.title = `open diary breakdown · ${topProj}`;
    } else {
      el.teleCostRow.title = 'open api value breakdown in diary';
    }
  } else {
    el.teleCostRow.hidden = true;
  }
}

function fileBasename(filePath: string): string {
  const parts = String(filePath).split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

async function fetchSelectedWorkerDetail(workerId: string, silent = false) {
  if (!workerId) return;
  const seq = ++agentDetailReqSeq;
  lastAgentDetailFetchAt = Date.now();
  if (!silent) {
    selectedWorkerLoading = true;
    lastSwarmSignature = '';
    renderSwarmRoster(lastBabiesMap, lastSwarmObj, lastSnapNow);
  }
  const detail =
    transportMode !== 'none'
      ? await callTool<AgentDetailSnapshot>('app_get_agent_detail', { id: workerId })
      : undefined;
  if (seq !== agentDetailReqSeq || selectedWorkerId !== workerId) return;
  selectedWorkerLoading = false;
  selectedWorkerDetail = detail ?? null;
  lastSwarmSignature = '';
  renderSwarmRoster(lastBabiesMap, lastSwarmObj, lastSnapNow);
}

function buildInlineWorkerDrawer(worker: BabySnapshotRecord, detail: AgentDetailSnapshot | null, loading: boolean): HTMLElement {
  const drawer = document.createElement('div');
  drawer.className = 'swarm-detail-drawer';

  const meta = document.createElement('div');
  meta.className = 'swarm-detail-meta';
  const modelLbl = (detail?.modelLabel || detail?.model || worker.model || worker.kind || 'worker').toLowerCase();
  const modelSpan = document.createElement('span');
  modelSpan.className = 'swarm-detail-model';
  modelSpan.textContent = modelLbl;
  meta.appendChild(modelSpan);

  const tok = detail?.tokens;
  if (tok && typeof tok.contextWindow === 'number' && tok.contextWindow > 0 && typeof tok.contextUsed === 'number') {
    const pct = Math.max(0, Math.min(100, Math.round(((tok.contextWindow - tok.contextUsed) / tok.contextWindow) * 100)));
    const ctxSpan = document.createElement('span');
    ctxSpan.className = 'swarm-detail-ctx';
    ctxSpan.dataset.level = pct < 15 ? 'low' : pct < 40 ? 'warn' : 'ok';
    ctxSpan.textContent = `ctx ${pct}%`;
    meta.appendChild(ctxSpan);
  }
  if (tok && typeof tok.costUsd === 'number' && Number.isFinite(tok.costUsd) && tok.costUsd > 0) {
    const costSpan = document.createElement('span');
    costSpan.className = 'swarm-detail-cost';
    costSpan.textContent = formatUsd(tok.costUsd);
    meta.appendChild(costSpan);
  }
  drawer.appendChild(meta);

  const steps = Array.isArray(detail?.recentSteps) ? detail!.recentSteps : [];
  if (loading && steps.length === 0) {
    const loadEl = document.createElement('div');
    loadEl.className = 'swarm-detail-empty';
    loadEl.textContent = 'loading recent activity';
    drawer.appendChild(loadEl);
    return drawer;
  }

  if (steps.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'swarm-detail-empty';
    emptyEl.textContent = detail?.detail || worker.detail || 'waiting for first tool call';
    drawer.appendChild(emptyEl);
    return drawer;
  }

  const list = document.createElement('div');
  list.className = 'swarm-detail-steps';
  for (const step of [...steps].reverse().slice(0, 6)) {
    const row = document.createElement('div');
    row.className = 'swarm-step-row';
    row.dataset.kind = step.kind || 'tool';

    const head = document.createElement('div');
    head.className = 'swarm-step-head';
    const ts = document.createElement('span');
    ts.className = 'swarm-step-ts';
    ts.textContent = formatTime(step.ts);
    const title = document.createElement('span');
    title.className = 'swarm-step-title';
    title.textContent = String(step.title || step.kind || 'step').toLowerCase();
    title.title = step.title || '';
    head.append(ts, title);
    row.appendChild(head);

    if (step.detail) {
      const det = document.createElement('div');
      det.className = 'swarm-step-detail';
      det.textContent = step.detail;
      det.title = step.detail;
      row.appendChild(det);
    }

    if (step.filePath) {
      const fp = step.filePath;
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'swarm-step-file';
      openBtn.textContent = `${fileBasename(fp)} ↗`;
      openBtn.title = `open ${fp}`;
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void handleOpenFile({ filePath: fp }, openBtn);
      });
      row.appendChild(openBtn);
    }

    list.appendChild(row);
  }
  drawer.appendChild(list);
  return drawer;
}

function renderSwarmRoster(babies?: Record<string, BabySnapshotRecord>, swarm?: SwarmSummary, nowMs?: number) {
  lastBabiesMap = babies;
  lastSwarmObj = swarm;
  lastSnapNow = nowMs || Date.now();

  const active = Object.entries(babies || {})
    .filter(([, b]) => b && b.phase !== 'home' && b.phase !== 'done')
    .map(([id, b]) => ({ ...b, id: b.id || id }));

  if (active.length === 0) {
    if (selectedWorkerLabel || selectedWorkerId) {
      selectedWorkerLabel = null;
      selectedWorkerId = null;
      selectedWorkerDetail = null;
      selectedWorkerLoading = false;
      lastLogSignature = '';
    }
    if (!el.swarmRoster.hidden) {
      el.swarmRoster.hidden = true;
      lastSwarmSignature = '';
    }
    return;
  }

  if (selectedWorkerId && !active.some((w) => w.id === selectedWorkerId)) {
    selectedWorkerId = null;
    selectedWorkerLabel = null;
    selectedWorkerDetail = null;
    selectedWorkerLoading = false;
  }

  if (swarmRosterExpanded === null) {
    swarmRosterExpanded = window.innerHeight >= 860 && active.length <= 4;
  }

  const detailSig = selectedWorkerId
    ? `${selectedWorkerId}:${selectedWorkerLoading ? 1 : 0}:${selectedWorkerDetail?.recentSteps?.length ?? 0}:${selectedWorkerDetail?.recentSteps?.slice(-1)[0]?.ts ?? 0}:${selectedWorkerDetail?.tokens?.costUsd ?? ''}`
    : '';
  const sig = [
    swarmRosterExpanded ? 1 : 0,
    selectedWorkerLabel || '',
    detailSig,
    swarm?.title || '',
    ...active.map((b) => `${b.id}:${b.label}:${b.state}:${b.workerStatus || ''}:${b.detail || ''}:${formatAge(b.spawnedAt, nowMs)}`),
  ].join('|');
  if (sig === lastSwarmSignature) return;
  lastSwarmSignature = sig;

  el.swarmRoster.hidden = false;
  const hasSwarm = Boolean(swarm?.active) || active.some((b) => b.kind === 'swarm');
  const titleSuffix = hasSwarm && swarm?.title ? ` · ${swarm.title.toLowerCase()}` : '';
  el.swarmRosterTitle.textContent = `⋔ ${hasSwarm ? 'swarm' : 'agents'} · ${active.length} active${titleSuffix}`;
  el.swarmRosterToggle.setAttribute('aria-expanded', String(swarmRosterExpanded));
  el.swarmRosterCaret.textContent = swarmRosterExpanded ? '▾' : '▸';
  el.swarmRosterList.hidden = !swarmRosterExpanded;

  const frag = document.createDocumentFragment();
  for (const w of active) {
    const label = (w.label || w.role || 'agent').toLowerCase();
    const isSelected = selectedWorkerId === w.id;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'swarm-worker-row' + (isSelected ? ' is-selected' : '');
    row.setAttribute('aria-expanded', String(isSelected));

    const dot = document.createElement('span');
    dot.className = 'swarm-worker-dot';
    dot.style.backgroundColor = pickBabyAccentColor(w.id || label);

    const name = document.createElement('span');
    name.className = 'swarm-worker-name';
    name.textContent = label;

    const status = document.createElement('span');
    status.className = 'swarm-worker-status';
    const st = w.workerStatus === 'waiting' ? 'waiting' : w.state || 'working';
    const glyph = STATE_GLYPH[(w.state as MascotState) || 'thinking'] || '·';
    status.textContent = w.detail ? `${glyph} ${st} · ${w.detail}` : `${glyph} ${st}`;
    status.title = status.textContent;

    const age = document.createElement('span');
    age.className = 'swarm-worker-age';
    age.textContent = formatAge(w.spawnedAt, nowMs);

    row.append(dot, name, status, age);
    row.addEventListener('click', () => {
      if (selectedWorkerId === w.id) {
        selectedWorkerId = null;
        selectedWorkerLabel = null;
        selectedWorkerDetail = null;
        selectedWorkerLoading = false;
      } else {
        selectedWorkerId = w.id;
        selectedWorkerLabel = label;
        selectedWorkerDetail = null;
        void fetchSelectedWorkerDetail(w.id, false);
      }
      lastSwarmSignature = '';
      lastLogSignature = '';
      renderSwarmRoster(babies, swarm, nowMs);
      setActiveTab('log');
    });
    frag.appendChild(row);

    if (isSelected) {
      frag.appendChild(buildInlineWorkerDrawer(w, selectedWorkerDetail, selectedWorkerLoading));
    }
  }
  el.swarmRosterList.replaceChildren(frag);
}

function renderNotesStrip(notes: NoteItem[]) {
  latestNotes = notes;
  const pinnedId = currentPrefs.pinnedNoteId || null;
  const sig = `${pinnedId || ''}|${notes.map((n) => `${n.id}:${n.done ? 1 : 0}:${n.text}`).join('|')}`;
  if (sig === lastNotesSignature) return;
  lastNotesSignature = sig;

  const activeCount = notes.filter((n) => !n.done).length;
  const hasDone = notes.some((n) => n.done);
  const pinnedNote = pinnedId ? notes.find((n) => n.id === pinnedId) : null;

  const full = activeCount >= 3;
  el.noteInput.disabled = full;
  el.noteAddBtn.disabled = full;
  el.noteInput.placeholder = full
    ? '3 active notes pinned'
    : notes.length === 0
      ? COPY.notesEmpty
      : 'pin a quick note';

  el.notesHead.hidden = !pinnedNote && !hasDone;
  el.notesPinnedPreview.textContent = pinnedNote ? `pinned: ${pinnedNote.text}` : '';
  el.notesClearDone.hidden = !hasDone;

  if (!notes.length) {
    el.notesList.hidden = true;
    el.notesList.replaceChildren();
    return;
  }
  el.notesList.hidden = false;

  const frag = document.createDocumentFragment();
  for (const note of notes) {
    const isPinned = pinnedId === note.id;
    const row = document.createElement('div');
    row.className = 'note-row' + (note.done ? ' is-done' : '') + (isPinned ? ' is-pinned' : '');

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'note-check';
    checkBtn.setAttribute('aria-pressed', String(note.done));
    checkBtn.setAttribute('aria-label', note.done ? `uncheck ${note.text}` : `check off ${note.text}`);
    checkBtn.textContent = note.done ? '✓' : '';
    checkBtn.addEventListener('click', () => {
      void handleToggleNote(note.id);
    });

    const textSpan = document.createElement('span');
    textSpan.className = 'note-text';
    textSpan.textContent = note.text;
    textSpan.title = note.text;

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'note-pin';
    pinBtn.innerHTML = UI_ICONS.pin;
    pinBtn.title = isPinned ? 'unpin note' : 'pin note to top';
    pinBtn.setAttribute('aria-label', pinBtn.title);
    pinBtn.addEventListener('click', () => {
      void handleSetPrefs({ pinnedNoteId: isPinned ? null : note.id });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'note-del';
    delBtn.setAttribute('aria-label', `remove ${note.text}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => {
      void handleRemoveNote(note.id);
    });

    row.append(checkBtn, textSpan, pinBtn, delBtn);
    frag.appendChild(row);
  }
  el.notesList.replaceChildren(frag);
}

function renderSnapshot(snap: PetSnapshot | undefined) {
  if (!snap || !snap.state) return;

  const prevState = lastState;
  lastState = snap.state;
  currentPreview = snap.isPreview ? snap.state : null;

  if (snap.prefs) {
    currentPrefs = {
      ...currentPrefs,
      ...snap.prefs,
      outfit: migrateOutfit({ ...currentPrefs.outfit, ...(snap.prefs.outfit || {}) }) as SidePaneOutfit,
      outfitPresets: Array.isArray(snap.prefs.outfitPresets)
        ? [
            snap.prefs.outfitPresets[0] ?? null,
            snap.prefs.outfitPresets[1] ?? null,
            snap.prefs.outfitPresets[2] ?? null,
          ]
        : currentPrefs.outfitPresets,
    };
    syncPrefsUi();
  } else if (snap.outfit) {
    currentPrefs = {
      ...currentPrefs,
      outfit: migrateOutfit(snap.outfit) as SidePaneOutfit,
    };
    syncEffectiveStageOutfit();
  }

  const workingCount = countWorkingBabies(snap);
  const waitingOnTeam = !snap.isPreview && isWaitingOnTeam(snap);
  const effectiveStageState: MascotState =
    currentPrefs.focusMode && !snap.isPreview
      ? 'idle'
      : waitingOnTeam
        ? 'delegating'
        : snap.state;
  stage.setContextProp(currentPrefs.focusMode ? null : (snap.context?.project?.propHint ?? null));
  stage.setState(effectiveStageState);

  if (snap.state === 'error' && prevState !== 'error' && !currentPrefs.focusMode) {
    el.stageFrame.classList.remove('shake');
    void el.stageFrame.offsetWidth;
    el.stageFrame.classList.add('shake');
  }

  if (snap.reaction && snap.reaction.ts > lastReactionTs) {
    lastReactionTs = snap.reaction.ts;
    if (!String(snap.reaction.text || '').startsWith('need ') && !currentPrefs.focusMode) {
      stage.triggerReaction(snap.reaction.kind);
    }
  }

  el.stageFrame.dataset.state = effectiveStageState;
  el.statusLine.dataset.state = effectiveStageState;
  el.stateGlyph.textContent = STATE_GLYPH[effectiveStageState] || '·';
  latestLevel = Number.isFinite(snap.stats.level) ? snap.stats.level : 1;
  latestOwnedItems = Array.isArray(snap.stats.ownedItems) ? snap.stats.ownedItems : [];
  latestBadges = Array.isArray(snap.stats.badges) ? snap.stats.badges : [];
  const badgesSig = latestBadges.join(',');
  if (badgesSig !== lastBadgesSignature) {
    lastBadgesSignature = badgesSig;
    if (activeTab === 'diary') {
      void loadDiaryTab(selectedDiaryDate || undefined);
    }
  }
  latestStars = typeof snap.stats.stars === 'number' && Number.isFinite(snap.stats.stars) ? snap.stats.stars : null;
  const starSuffix = latestStars !== null ? ` · ${latestStars} ★` : '';
  const nextLevelPill = `lv ${snap.stats.level}${starSuffix}`;
  if (nextLevelPill !== lastLevelPillText) {
    lastLevelPillText = nextLevelPill;
    el.levelPill.textContent = nextLevelPill;
  }
  syncSnackShelf(latestStars, snap.snacks);
  if (!el.closetDrawer.hidden) {
    renderClosetGrid();
    renderUpdateStrip();
    void refreshUpdateStatus();
  }
  renderContextRibbon(snap);
  renderTelemetryLedger(snap.usage);
  renderSwarmRoster(snap.babies, snap.swarm, snap.now);
  renderNotesStrip(Array.isArray(snap.notes) ? snap.notes : []);

  const freshWorkerEv =
    snap.lastWorkerEvent && Date.now() - snap.lastWorkerEvent.ts <= 8000 ? snap.lastWorkerEvent : null;
  const rawCaption =
    snap.reaction?.text ||
    (waitingOnTeam
      ? freshWorkerEv
        ? formatWorkerDoneLine(freshWorkerEv, false)
        : formatWaitingOnCopies(workingCount)
      : snap.reasoning || snap.detail);
  const caption =
    Date.now() < localCaptionUntil && localCaptionText
      ? localCaptionText
      : currentPrefs.focusMode && !snap.isPreview && !snap.reaction?.text
        ? COPY.focusBanner
        : waitingOnTeam && !snap.reaction?.text
          ? rawCaption
          : currentPrefs.narration === 'cozy' && !snap.reaction?.text && !snap.isPreview
            ? narrateDetail('cozy', effectiveStageState, rawCaption, snap.tool)
            : rawCaption;
  if (caption !== lastCaptionText) {
    lastCaptionText = caption;
    el.captionText.textContent = caption;
    el.captionText.title = caption;
  }

  el.previewIndicator.hidden = !snap.isPreview;
  syncPreviewChipHighlight();

  // Vitals dirty-check before touching DOM
  const aff = Math.max(0, Math.min(100, Math.round(snap.stats.affection)));
  const eng = Math.max(0, Math.min(100, Math.round(snap.stats.energy)));
  const xpPct = Math.max(0, Math.min(100, Math.round((snap.stats.xp / Math.max(1, snap.stats.nextLevelXp)) * 100)));
  const vitalsSig = `${aff}:${eng}:${snap.stats.xp}/${snap.stats.nextLevelXp}`;
  if (vitalsSig !== lastVitalsSignature) {
    lastVitalsSignature = vitalsSig;
    el.meterAffection.textContent = tickMeter(aff);
    el.valAffection.textContent = String(aff);
    el.meterEnergy.textContent = tickMeter(eng);
    el.valEnergy.textContent = String(eng);
    el.meterXp.textContent = tickMeter(xpPct);
    el.valXp.textContent = `${snap.stats.xp}/${snap.stats.nextLevelXp}`;
  }

  const tCount = snap.stats.tasksCompleted;
  const nextSummary = `${tCount} ${tCount === 1 ? 'task' : 'tasks'} · ${snap.stats.toolsObserved} tool calls · streak ${snap.stats.streak}`;
  if (nextSummary !== lastStatSummaryText) {
    lastStatSummaryText = nextSummary;
    el.statSummary.textContent = nextSummary;
  }

  // Fast raw signature checks BEFORE array copy + sort
  const rawLog = Array.isArray(snap.log) ? snap.log : [];
  latestLogItems = rawLog;
  const logSig = `${selectedWorkerLabel || ''}|${activityFilterQuery}|${rawLog.map((item) => `${item.id}:${item.fileTarget ? 1 : 0}`).join('|')}`;
  if (logSig !== lastLogSignature) {
    lastLogSignature = logSig;
    renderActivityFeed(rawLog);
  }

  const rawWork = Array.isArray(snap.work) ? snap.work : [];
  const rawRecent = Array.isArray(snap.recentFiles) ? snap.recentFiles : [];
  const workSig =
    rawWork.map((w) => `${w.id}:${w.kind}:${w.fullPath ? 1 : 0}`).join('|') +
    '||' +
    rawRecent.map((f) => `${f.id}:${f.line}`).join('|');
  if (workSig !== lastWorkSignature) {
    lastWorkSignature = workSig;
    const workItems = rawWork
      .filter((w) => w.kind === 'edit' || w.kind === 'write')
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const recentFiles = [...rawRecent].sort((a, b) => (b.ts || 0) - (a.ts || 0));
    renderWorkFeed(workItems, recentFiles);
  }

  const rawCmds = Array.isArray(snap.commands) ? snap.commands : [];
  latestCommandItems = rawCmds;
  const cmdSig =
    `${commandsFilterQuery}|` +
    rawCmds
      .map(
        (c) =>
          `${c.id}:${c.status}:${c.exitCode ?? ''}:${c.durationMs ?? ''}:${c.output?.length ?? 0}:${c.error?.length ?? 0}:${c.errorDigest ?? ''}:${c.errorLoc?.line ?? ''}`
      )
      .join('|');
  if (cmdSig !== lastCommandsSignature) {
    lastCommandsSignature = cmdSig;
    const commandItems = [...rawCmds].sort((a, b) => (b.ts || 0) - (a.ts || 0));
    renderCommandsFeed(commandItems);
  }
}

function renderActivityFeed(rawLog: LogEntry[]) {
  const q = activityFilterQuery.trim().toLowerCase();
  const sortedLog = [...rawLog]
    .filter((item) => {
      if (!q) return true;
      return `${item.detail || ''} ${item.tool || ''} ${item.state || ''}`.toLowerCase().includes(q);
    })
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  if (!sortedLog.length) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = q && rawLog.length > 0 ? 'no matching activity entries.' : COPY.logEmpty;
    el.activityLog.replaceChildren(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of sortedLog) {
    const row = document.createElement('div');
    row.className = 'log-item';
    if (
      selectedWorkerLabel &&
      `${item.detail} ${item.tool}`.toLowerCase().includes(selectedWorkerLabel)
    ) {
      row.classList.add('is-worker-match');
    }

    const tsSpan = document.createElement('span');
    tsSpan.className = 'log-ts';
    tsSpan.textContent = formatTime(item.ts);

    const glyphSpan = document.createElement('span');
    glyphSpan.className = 'log-glyph';
    glyphSpan.dataset.state = item.state;
    glyphSpan.textContent = STATE_GLYPH[item.state] || '·';

    const detailSpan = document.createElement('span');
    detailSpan.className = 'log-detail';
    detailSpan.textContent = item.detail;
    detailSpan.title = item.fileTarget?.fullPath
      ? `open ${item.fileTarget.fullPath}:${item.fileTarget.line || 1}`
      : item.detail;

    row.append(tsSpan, glyphSpan, detailSpan);
    if (item.fileTarget?.fullPath) {
      row.classList.add('is-openable');
      const cue = document.createElement('span');
      cue.className = 'open-cue';
      cue.textContent = '↗';
      cue.setAttribute('aria-hidden', 'true');
      row.appendChild(cue);
      bindOpenAction(row, {
        filePath: item.fileTarget.fullPath,
        line: item.fileTarget.line,
        matchLine: item.fileTarget.matchLine,
      });
    }
    frag.appendChild(row);
  }
  el.activityLog.replaceChildren(frag);
}

function renderWorkFeed(items: WorkItem[], recentFiles: RecentFileEntry[] = []) {
  if (!items.length && !recentFiles.length) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = COPY.workEmpty;
    el.workFeed.replaceChildren(empty);
    return;
  }
  const frag = document.createDocumentFragment();

  if (recentFiles.length) {
    const section = document.createElement('div');
    section.className = 'recent-files-list';
    for (const rf of recentFiles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-file-row';
      btn.dataset.kind = rf.kind;
      btn.title = `open ${rf.fullPath}:${rf.line || 1}`;

      const badge = document.createElement('span');
      badge.className = 'recent-file-kind';
      badge.textContent = rf.kind === 'write' ? 'new' : rf.kind;

      const name = document.createElement('span');
      name.className = 'recent-file-name';
      name.textContent = formatFileLabel(rf.file, rf.line);

      const meta = document.createElement('span');
      meta.className = 'recent-file-meta';
      if (rf.kind === 'edit' && (rf.added || rf.removed)) {
        const a = document.createElement('span');
        a.className = 'pane-add';
        a.textContent = `+${rf.added || 0}`;
        const r = document.createElement('span');
        r.className = 'pane-del';
        r.textContent = `−${rf.removed || 0}`;
        meta.append(a, r);
      } else if (rf.endLine && rf.endLine > (rf.line || 1)) {
        const rng = document.createElement('span');
        rng.className = 'pane-badge';
        rng.textContent = `L${rf.line || 1}–${rf.endLine}`;
        meta.appendChild(rng);
      }
      const cue = document.createElement('span');
      cue.className = 'open-cue';
      cue.textContent = '↗';
      cue.setAttribute('aria-hidden', 'true');
      meta.appendChild(cue);

      btn.append(badge, name, meta);
      btn.addEventListener('click', () => {
        void handleOpenFile(
          {
            filePath: rf.fullPath,
            line: rf.line,
            matchLine: rf.matchLine,
          },
          btn
        );
      });
      section.appendChild(btn);
    }
    frag.appendChild(section);
  }

  for (const item of items) {
    const meta = formatHeaderMeta(item);
    const card = document.createElement('div');
    card.className = 'pane-card';
    card.dataset.kind = item.kind;
    const canOpen = (item.kind === 'edit' || item.kind === 'write') && Boolean(item.fullPath);

    const head = document.createElement('div');
    head.className = 'pane-card-head';
    const fileEl = document.createElement('span');
    fileEl.className = 'pane-card-file';
    fileEl.textContent = meta.label;
    fileEl.title = canOpen ? `open ${item.fullPath}:${item.line || 1}` : meta.label;
    head.appendChild(fileEl);
    if (canOpen) {
      const cue = document.createElement('span');
      cue.className = 'open-cue';
      cue.textContent = '↗';
      cue.setAttribute('aria-hidden', 'true');
      head.appendChild(cue);
    }
    const metaEl = document.createElement('span');
    metaEl.className = 'pane-card-meta';
    if (meta.added) {
      const a = document.createElement('span');
      a.className = 'pane-add';
      a.textContent = meta.added;
      metaEl.appendChild(a);
    }
    if (meta.removed) {
      const r = document.createElement('span');
      r.className = 'pane-del';
      r.textContent = meta.removed;
      metaEl.appendChild(r);
    }
    if (meta.badge) {
      const b = document.createElement('span');
      b.className = 'pane-badge';
      b.textContent = meta.badge;
      metaEl.appendChild(b);
    }
    head.appendChild(metaEl);
    card.appendChild(head);

    const body = document.createElement('div');
    body.className = 'pane-card-body';
    if (item.kind === 'edit') {
      const lines = collapseDiff(item.diff || [], 2, 10);
      for (const l of lines) {
        const row = document.createElement('div');
        row.className = l.op === '+' ? 'pane-line add' : l.op === '-' ? 'pane-line del' : 'pane-line';
        row.textContent = l.op === '…' ? '…' : `${l.op} ${l.text}`;
        body.appendChild(row);
      }
    } else if (item.kind === 'write') {
      const allLines = (item.preview || '').split('\n');
      const lines = allLines.slice(0, 8);
      for (const l of lines) {
        const row = document.createElement('div');
        row.className = item.hidden ? 'pane-line' : 'pane-line add';
        row.textContent = item.hidden ? l : `+ ${l}`;
        body.appendChild(row);
      }
      if (allLines.length > 8 || item.truncated) {
        const more = document.createElement('div');
        more.className = 'pane-line';
        more.textContent = item.truncated ? '… [truncated]' : `… +${allLines.length - 8} lines`;
        body.appendChild(more);
      }
    }
    card.appendChild(body);
    if (canOpen && item.fullPath) {
      card.classList.add('is-openable');
      card.title = `open ${item.fullPath}:${item.line || 1}`;
      bindOpenAction(card, {
        filePath: item.fullPath,
        line: item.line,
        matchLine: item.matchLine,
      });
    }
    frag.appendChild(card);
  }
  el.workFeed.replaceChildren(frag);
}

function populateCommandBody(body: HTMLElement, item: CommandItem, expanded: boolean) {
  body.textContent = '';
  if (item.output) {
    const lines = item.output.split('\n');
    const visible = expanded ? lines.slice(-15) : lines.slice(-6);
    if (!expanded && lines.length > 6) {
      const more = document.createElement('div');
      more.className = 'cmd-muted';
      more.textContent = `… +${lines.length - 6} earlier lines`;
      body.appendChild(more);
    }
    for (const line of visible) {
      const row = document.createElement('div');
      row.className = 'cmd-out-line';
      row.textContent = line;
      body.appendChild(row);
    }
  } else if (item.error) {
    const errRow = document.createElement('div');
    errRow.className = 'cmd-error';
    errRow.textContent = item.error;
    body.appendChild(errRow);
  } else {
    const emptyRow = document.createElement('div');
    emptyRow.className = 'cmd-muted';
    emptyRow.textContent = item.status === 'running' ? 'running' : '(no output)';
    body.appendChild(emptyRow);
  }
}

function renderCommandsFeed(items: CommandItem[]) {
  const q = commandsFilterQuery.trim().toLowerCase();
  const filtered = q
    ? items.filter((item) =>
        `${item.command || ''} ${item.output || ''} ${item.error || ''} ${item.status || ''}`
          .toLowerCase()
          .includes(q)
      )
    : items;

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = q && items.length > 0 ? 'no matching commands.' : COPY.commandsEmpty;
    el.commandsList.replaceChildren(empty);
    return;
  }

  const activeIds = new Set(items.map((c) => c.id));
  for (const id of Array.from(expandedCmdIds)) {
    if (!activeIds.has(id)) expandedCmdIds.delete(id);
  }

  const frag = document.createDocumentFragment();
  for (const item of filtered) {
    const statusKey =
      item.status === 'running'
        ? 'running'
        : item.status === 'error' || (typeof item.exitCode === 'number' && item.exitCode !== 0)
          ? 'err'
          : 'ok';

    const card = document.createElement('div');
    card.className = 'cmd-card';
    card.dataset.status = statusKey;

    const head = document.createElement('div');
    head.className = 'cmd-head';

    const firstLine = String(item.command || '').replace(/\r\n/g, '\n').split('\n')[0].trim();
    const cmdLine = document.createElement('span');
    cmdLine.className = 'cmd-line';
    cmdLine.textContent = `$ ${firstLine}`;
    cmdLine.title = item.command || firstLine;

    const meta = document.createElement('span');
    meta.className = 'cmd-meta';

    const dur = formatDuration(item.durationMs);
    if (dur) {
      const durEl = document.createElement('span');
      durEl.className = 'cmd-duration';
      durEl.textContent = dur;
      meta.appendChild(durEl);
    }

    const badge = document.createElement('span');
    badge.className = 'cmd-badge';
    badge.dataset.status = statusKey;
    badge.textContent =
      item.status === 'running'
        ? 'running'
        : typeof item.exitCode === 'number'
          ? `exit ${item.exitCode}`
          : statusKey === 'err'
            ? 'error'
            : 'exit 0';
    meta.appendChild(badge);

    head.append(cmdLine, meta);

    if (statusKey === 'err' && item.errorDigest) {
      const digestEl = document.createElement('div');
      digestEl.className = 'error-digest';
      digestEl.textContent = item.errorDigest;
      card.append(head, digestEl);
    } else {
      card.appendChild(head);
    }

    const body = document.createElement('div');
    body.className = 'cmd-body';
    const isExpanded = expandedCmdIds.has(item.id);
    populateCommandBody(body, item, isExpanded);

    const hasExpandable = Boolean(item.output && item.output.split('\n').length > 6);
    if (hasExpandable) {
      card.classList.add('is-expandable');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.setAttribute('aria-expanded', String(isExpanded));
      const toggle = () => {
        const next = !expandedCmdIds.has(item.id);
        if (next) expandedCmdIds.add(item.id);
        else expandedCmdIds.delete(item.id);
        card.setAttribute('aria-expanded', String(next));
        populateCommandBody(body, item, next);
      };
      card.addEventListener('click', toggle);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    }

    card.appendChild(body);

    if (statusKey === 'err') {
      const errLoc = item.errorLoc || item.errorLocation || null;
      const copyPayload = item.output || item.error || item.command || '';
      const actions = document.createElement('div');
      actions.className = 'error-actions';
      if (errLoc?.file) {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'error-action-btn is-jump';
        jumpBtn.textContent = 'jump to error ↗';
        jumpBtn.title = `open ${errLoc.file}:${errLoc.line || 1}`;
        jumpBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void handleOpenFile({ filePath: errLoc.file, line: errLoc.line }, jumpBtn);
        });
        actions.appendChild(jumpBtn);
      }
      if (copyPayload) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'error-action-btn';
        copyBtn.textContent = 'copy';
        copyBtn.title = 'copy error output';
        copyBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void copyTextToClipboard(copyPayload, copyBtn);
        });
        actions.appendChild(copyBtn);
      }
      if (actions.childElementCount > 0) {
        card.appendChild(actions);
      }
    }

    frag.appendChild(card);
  }
  el.commandsList.replaceChildren(frag);
}

function buildPreviewChips() {
  const frag = document.createDocumentFragment();
  for (const item of ALL_STATES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preview-chip';
    btn.dataset.preview = item.id ?? 'live';
    btn.textContent = item.label;
    btn.addEventListener('click', () => handlePreview(item.id));
    frag.appendChild(btn);
  }
  el.previewChips.replaceChildren(frag);
  syncPreviewChipHighlight();
}

function syncPreviewChipHighlight() {
  const activeKey = currentPreview ?? 'live';
  el.previewChips.querySelectorAll<HTMLButtonElement>('.preview-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preview === activeKey);
  });
}

async function callTool<T = PetSnapshot>(name: string, args: Record<string, unknown> = {}): Promise<T | undefined> {
  if (transportMode === 'mcp') {
    try {
      const res = await app.callServerTool({ name, arguments: args });
      return res?.structuredContent as T | undefined;
    } catch {
      return undefined;
    }
  }
  if (transportMode === 'http') {
    const endpointMap: Record<string, string> = {
      app_get_state: '/api/state',
      app_pet: '/api/pet',
      app_feed: '/api/feed',
      app_set_preview: '/api/preview',
      app_get_diary: '/api/diary',
      app_get_turn: '/api/turn',
      app_get_agent_detail: '/api/agent-detail',
      app_open_file: '/api/open-file',
      app_buy_item: '/api/buy',
      app_get_prefs: '/api/prefs',
      app_set_prefs: '/api/prefs',
      app_add_note: '/api/notes',
      app_toggle_note: '/api/notes',
      app_remove_note: '/api/notes',
      app_clear_done_notes: '/api/notes',
      app_get_update_status: '/api/update-status',
      app_check_update: '/api/update-check',
      app_load_update: '/api/update-load',
    };
    const url = endpointMap[name];
    if (!url) return undefined;
    try {
      const isGet =
        name === 'app_get_state' ||
        name === 'app_get_turn' ||
        name === 'app_get_prefs' ||
        name === 'app_get_agent_detail' ||
        name === 'app_get_update_status';
      const reqUrl =
        name === 'app_get_diary' && typeof args.date === 'string' && args.date
          ? `${url}?date=${encodeURIComponent(args.date)}`
          : name === 'app_get_agent_detail' && typeof args.id === 'string' && args.id
            ? `${url}?id=${encodeURIComponent(args.id)}`
            : url;
      const method = isGet || name === 'app_get_diary' ? 'GET' : 'POST';
      let payload = args;
      if (name === 'app_add_note') payload = { action: 'add', ...args };
      else if (name === 'app_toggle_note') payload = { action: 'toggle', ...args };
      else if (name === 'app_remove_note') payload = { action: 'remove', ...args };
      else if (name === 'app_clear_done_notes') payload = { action: 'clear_done' };
      const res = await fetch(reqUrl, {
        method,
        headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(payload),
      });
      if (!res.ok) return undefined;
      return (await res.json()) as T;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

async function handleOpenFile(req: OpenFileRequest, sourceEl?: HTMLElement) {
  if (!req?.filePath || transportMode === 'none') return;
  const res = await callTool<{ ok?: boolean }>('app_open_file', {
    filePath: req.filePath,
    ...(typeof req.line === 'number' && req.line >= 1 ? { line: req.line } : {}),
    ...(req.matchLine ? { matchLine: req.matchLine } : {}),
  });
  if (sourceEl && res?.ok) {
    sourceEl.classList.add('is-opened');
    window.setTimeout(() => sourceEl.classList.remove('is-opened'), 650);
  }
}

async function handlePet(target: 'nene' | 'muka') {
  stateMutationSeq++;
  stage.triggerReaction(target === 'muka' ? 'muka' : 'pet');
  if (transportMode === 'none') {
    el.captionText.textContent =
      target === 'muka'
        ? 'muka wiggled all its tiny legs happily!'
        : 'nene smiled softly under her hoodie.';
    return;
  }
  const snap = await callTool<PetSnapshot>('app_pet', { target });
  if (snap) renderSnapshot(snap);
}

async function handleFeed(snackId: string) {
  stateMutationSeq++;
  if (transportMode === 'none') {
    stage.triggerReaction('snack');
    el.captionText.textContent = `tossed ${snackId} onto the desk!`;
    return;
  }
  const beforeStars = latestStars;
  const snap = await callTool<PetSnapshot>('app_feed', { snack: snackId });
  if (!snap) return;
  const rejected =
    Boolean(snap.reaction?.text?.startsWith('need ')) &&
    beforeStars !== null &&
    snap.stats?.stars === beforeStars;
  renderSnapshot(snap);
  if (rejected && snap.reaction?.text) {
    lastCaptionText = snap.reaction.text;
    el.captionText.textContent = snap.reaction.text;
    el.captionText.title = snap.reaction.text;
  }
}

async function handleSetPrefs(patch: Record<string, unknown>) {
  stateMutationSeq++;
  const nextOutfit =
    patch.outfit && typeof patch.outfit === 'object'
      ? (migrateOutfit({ ...currentPrefs.outfit, ...(patch.outfit as Partial<SidePaneOutfit>) }) as SidePaneOutfit)
      : currentPrefs.outfit;
  currentPrefs = {
    ...currentPrefs,
    ...(patch as Partial<SafePrefs>),
    outfit: nextOutfit,
  };
  syncPrefsUi();
  syncEffectiveStageOutfit();
  if (!el.closetDrawer.hidden) {
    lastClosetSignature = '';
    lastPresetsSignature = '';
    renderClosetGrid();
  }
  if (transportMode === 'none') return;
  const snap = await callTool<PetSnapshot>('app_set_prefs', patch);
  if (snap) {
    renderSnapshot(snap);
    if (!el.closetDrawer.hidden) renderClosetGrid();
  }
}

async function handleSavePreset(slotIdx: number) {
  const existing = Array.isArray(currentPrefs.outfitPresets) ? [...currentPrefs.outfitPresets] : [null, null, null];
  while (existing.length < 3) existing.push(null);
  existing[slotIdx] = {
    name: `look ${slotIdx + 1}`,
    outfit: migrateOutfit(currentPrefs.outfit) as SidePaneOutfit,
    paperTheme: currentPrefs.paperTheme,
  };
  await handleSetPrefs({ outfitPresets: existing });
}

async function handleClearClosetCategory(cat: ClosetCategory) {
  if (cat === 'paper') {
    await handleSetPrefs({ paperTheme: 'default' });
    return;
  }
  if (cat === 'head') {
    await handleSetPrefs({ outfit: { head: null, face: null } });
  } else if (cat === 'wear') {
    await handleSetPrefs({ outfit: { neck: null, outerwear: null, hoodie: null } });
  } else if (cat === 'muka') {
    await handleSetPrefs({ outfit: { muka: null, mukaSkin: null } });
  } else if (cat === 'desk') {
    await handleSetPrefs({ outfit: { desk: null } });
  }
}

async function handleBuyItem(itemId: string) {
  stateMutationSeq++;
  if (transportMode === 'none') return;
  const snap = await callTool<PetSnapshot>('app_buy_item', { itemId });
  if (!snap) return;
  renderSnapshot(snap);
  const owned = Array.isArray(snap.stats?.ownedItems) ? snap.stats.ownedItems : [];
  if (owned.includes(itemId)) {
    await handleEquipItem(itemId);
  }
}

async function handleEquipItem(itemId: string) {
  const theme = paperThemeForItem(itemId);
  if (theme) {
    const nextTheme = currentPrefs.paperTheme === theme ? 'default' : theme;
    await handleSetPrefs({ paperTheme: nextTheme });
    return;
  }
  const item = CATALOG.find((c) => c.id === itemId);
  if (!item) return;
  const slot = item.slot as keyof SidePaneOutfit;
  const migrated = migrateOutfit(currentPrefs.outfit) as SidePaneOutfit;
  const nextVal = migrated[slot] === item.id ? null : item.id;
  await handleSetPrefs({ outfit: { [slot]: nextVal } });
}

async function handleAddNote(text: string) {
  const clean = text.trim();
  if (!clean || transportMode === 'none') return;
  stateMutationSeq++;
  const snap = await callTool<PetSnapshot>('app_add_note', { text: clean });
  if (snap) renderSnapshot(snap);
}

async function handleToggleNote(id: string) {
  if (!id || transportMode === 'none') return;
  stateMutationSeq++;
  const snap = await callTool<PetSnapshot>('app_toggle_note', { id });
  if (snap) renderSnapshot(snap);
}

async function handleRemoveNote(id: string) {
  if (!id || transportMode === 'none') return;
  stateMutationSeq++;
  const snap = await callTool<PetSnapshot>('app_remove_note', { id });
  if (snap) renderSnapshot(snap);
}

async function handleClearDoneNotes() {
  if (transportMode === 'none') return;
  stateMutationSeq++;
  if (transportMode === 'http') {
    const snap = await callTool<PetSnapshot>('app_clear_done_notes');
    if (snap) renderSnapshot(snap);
    return;
  }
  const doneIds = latestNotes.filter((n) => n.done).map((n) => n.id);
  let lastSnap: PetSnapshot | undefined;
  for (const id of doneIds) {
    lastSnap = await callTool<PetSnapshot>('app_remove_note', { id });
  }
  if (lastSnap) renderSnapshot(lastSnap);
}

async function handlePreview(state: MascotState | null) {
  stateMutationSeq++;
  currentPreview = state;
  syncPreviewChipHighlight();
  if (transportMode === 'none') {
    const next = state ?? 'idle';
    stage.setState(next);
    el.stageFrame.dataset.state = next;
    el.statusLine.dataset.state = next;
    el.stateGlyph.textContent = STATE_GLYPH[next] || '·';
    el.previewIndicator.hidden = !state;
    el.captionText.textContent = state ? `previewing ${STATE_LABELS[next]} pose` : 'keeping an eye on things.';
    return;
  }
  const snap = await callTool<PetSnapshot>('app_set_preview', { state: state ?? '' });
  if (snap) renderSnapshot(snap);
}

async function pollState() {
  if (transportMode === 'none' || pollInFlight || document.hidden) return;
  pollInFlight = true;
  const startSeq = stateMutationSeq;
  try {
    const snap = await callTool<PetSnapshot>('app_get_state');
    // Discard stale poll snapshots if a user mutation landed while this poll was in flight.
    if (snap && startSeq === stateMutationSeq) {
      renderSnapshot(snap);
    }
    if (activeTab === 'turn') {
      await loadTurnTab();
    }
    if (selectedWorkerId && swarmRosterExpanded && Date.now() - lastAgentDetailFetchAt >= 2400) {
      void fetchSelectedWorkerDetail(selectedWorkerId, true);
    }
  } finally {
    pollInFlight = false;
  }
}

function renderTurnSteps(steps: TurnStep[]) {
  if (!steps.length) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = COPY.turnEmpty;
    el.turnFeed.replaceChildren(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  for (const step of [...steps].reverse()) {
    const row = document.createElement('div');
    row.className = 'turn-step-card' + (step.state === 'error' || step.error ? ' is-error' : '');

    const head = document.createElement('div');
    head.className = 'turn-step-head';

    const tsSpan = document.createElement('span');
    tsSpan.className = 'log-ts';
    tsSpan.textContent = formatTime(step.ts);

    const tagSpan = document.createElement('span');
    tagSpan.className = 'turn-step-state';
    tagSpan.textContent = step.state;

    const toolSpan = document.createElement('span');
    toolSpan.className = 'turn-step-tool';
    toolSpan.textContent = step.tool;

    head.append(tsSpan, tagSpan, toolSpan);
    row.appendChild(head);

    const reason = document.createElement('div');
    reason.className = 'turn-step-reason';
    reason.textContent = step.reason;
    row.appendChild(reason);

    const fileTarget: FileTarget | null = step.fileTarget?.fullPath
      ? step.fileTarget
      : step.work?.fullPath
        ? {
            fullPath: step.work.fullPath,
            file: step.work.file || 'file',
            line: step.work.line || 1,
            matchLine: step.work.matchLine,
          }
        : null;

    if (fileTarget) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'turn-step-open';
      const lbl = formatFileLabel(fileTarget.file, fileTarget.line);
      openBtn.textContent = step.work ? `${cardTitle(step.work)} ↗` : `open ${lbl} ↗`;
      openBtn.title = `open ${fileTarget.fullPath}:${fileTarget.line || 1}`;
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void handleOpenFile(
          {
            filePath: fileTarget.fullPath,
            line: fileTarget.line,
            matchLine: fileTarget.matchLine,
          },
          openBtn
        );
      });
      row.appendChild(openBtn);
    } else if (step.work) {
      const workMeta = document.createElement('div');
      workMeta.className = 'turn-step-work';
      workMeta.textContent = cardTitle(step.work);
      row.appendChild(workMeta);
    }

    if (step.error) {
      if (step.errorDigest) {
        const digestEl = document.createElement('div');
        digestEl.className = 'error-digest';
        digestEl.textContent = step.errorDigest;
        row.appendChild(digestEl);
      }
      const errEl = document.createElement('div');
      errEl.className = 'turn-step-error';
      errEl.textContent = step.error;
      row.appendChild(errEl);

      const errLoc = step.errorLoc || step.errorLocation || null;
      const actions = document.createElement('div');
      actions.className = 'error-actions';
      if (errLoc?.file) {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'error-action-btn is-jump';
        jumpBtn.textContent = 'jump to error ↗';
        jumpBtn.title = `open ${errLoc.file}:${errLoc.line || 1}`;
        jumpBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void handleOpenFile({ filePath: errLoc.file, line: errLoc.line }, jumpBtn);
        });
        actions.appendChild(jumpBtn);
      }
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'error-action-btn';
      copyBtn.textContent = 'copy';
      copyBtn.title = 'copy error details';
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void copyTextToClipboard(step.error, copyBtn);
      });
      actions.appendChild(copyBtn);
      row.appendChild(actions);
    }

    frag.appendChild(row);
  }
  el.turnFeed.replaceChildren(frag);
}

async function loadTurnTab() {
  if (transportMode === 'none') {
    if (lastTurnSignature !== 'offline') {
      lastTurnSignature = 'offline';
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = COPY.turnEmpty;
      el.turnFeed.replaceChildren(empty);
    }
    return;
  }
  const res = await callTool<{ steps?: TurnStep[] }>('app_get_turn');
  const steps = Array.isArray(res?.steps) ? res.steps : [];
  const sig = steps
    .map(
      (s) =>
        `${s.ts}:${s.state}:${s.tool}:${s.error ? 1 : 0}:${s.errorDigest ?? ''}:${s.errorLoc?.line ?? ''}:${s.work?.id ?? ''}:${s.fileTarget?.line ?? ''}`
    )
    .join('|');
  if (sig === lastTurnSignature) return;
  lastTurnSignature = sig;
  renderTurnSteps(steps);
}

async function loadDiaryTab(date?: string) {
  const reqSeq = ++diaryReqSeq;
  if (transportMode === 'none') {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = COPY.diaryOffline;
    el.diaryFeed.replaceChildren(empty);
    return;
  }
  const res = await callTool<DiaryResponse>('app_get_diary', date ? { date } : {});
  if (reqSeq !== diaryReqSeq) return;
  if (!res) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = 'no diary entry available yet.';
    el.diaryFeed.replaceChildren(empty);
    return;
  }
  selectedDiaryDate = res.date;
  const page = document.createElement('div');
  page.className = 'diary-page';

  const bar = document.createElement('div');
  bar.className = 'diary-toolbar';
  const heading = document.createElement('span');
  heading.className = 'diary-date-heading';
  heading.textContent = res.date;

  const controls = document.createElement('div');
  controls.className = 'diary-toolbar-actions';

  const copyRecapBtn = document.createElement('button');
  copyRecapBtn.type = 'button';
  copyRecapBtn.className = 'diary-recap-btn';
  copyRecapBtn.textContent = 'copy recap';
  copyRecapBtn.title = 'copy standup recap to clipboard';
  copyRecapBtn.addEventListener('click', () => {
    void copyTextToClipboard(res.recap || res.markdown || '', copyRecapBtn, 'copied');
  });

  const select = document.createElement('select');
  select.className = 'diary-select';
  select.setAttribute('aria-label', 'select diary date');
  const dates = Array.isArray(res.availableDates) && res.availableDates.length ? res.availableDates : [res.date];
  for (const d of dates) {
    const opt = document.createElement('option');
    opt.value = d;
    opt.textContent = d;
    opt.selected = d === res.date;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => {
    void loadDiaryTab(select.value);
  });
  controls.append(copyRecapBtn, select);
  bar.append(heading, controls);
  page.appendChild(bar);

  if (res.range && Array.isArray(res.range.days) && res.range.days.length) {
    const sparkWrap = document.createElement('div');
    sparkWrap.className = 'diary-spark';

    const sparkHead = document.createElement('div');
    sparkHead.className = 'diary-spark-head';
    const streakLabel = document.createElement('span');
    streakLabel.className = 'diary-streak';
    const streak = Number(res.range.streak || 0);
    streakLabel.textContent = `7-day rhythm · ${streak}d streak`;
    sparkHead.appendChild(streakLabel);

    const dayMetrics: string[] = [];
    if (res.day?.activeMinutes) dayMetrics.push(`${res.day.activeMinutes}m`);
    if (res.day?.wordsWritten) dayMetrics.push(`+${res.day.wordsWritten}w`);
    if (res.day?.commits) dayMetrics.push(`${res.day.commits}c`);
    if (res.day?.sprints) dayMetrics.push(`${res.day.sprints}sp`);
    if (res.day?.testsPassed || res.day?.testsFailed) {
      dayMetrics.push(`${res.day.testsPassed || 0}✓/${res.day.testsFailed || 0}✕`);
    }
    if (typeof res.day?.peakHour === 'number' && Number.isFinite(res.day.peakHour)) {
      const hh = String(Math.max(0, Math.min(23, Math.floor(res.day.peakHour)))).padStart(2, '0');
      dayMetrics.push(`peak ${hh}:00`);
    }
    if (dayMetrics.length) {
      const metricsEl = document.createElement('span');
      metricsEl.className = 'diary-metrics';
      metricsEl.textContent = dayMetrics.join(' · ');
      sparkHead.appendChild(metricsEl);
    }

    const bars = document.createElement('div');
    bars.className = 'spark-bars';
    const maxAct = Math.max(1, Number(res.range.maxActivity || 0));
    const dayLetters = ['s', 'm', 't', 'w', 't', 'f', 's'];
    for (const d of res.range.days) {
      const col = document.createElement('div');
      col.className = 'spark-col' + (d.date === res.date ? ' is-selected' : '');
      const act = Number(d.activity || 0);
      col.title = `${d.date}: ${d.tasks || 0} tasks, ${d.edits || 0} edits, ${d.commands || 0} cmds, ${d.activeMinutes || 0}m`;

      const track = document.createElement('div');
      track.className = 'spark-track';
      const fill = document.createElement('div');
      fill.className = 'spark-bar' + (act > 0 ? ' is-active' : '');
      const pct = act > 0 ? Math.max(14, Math.round((act / maxAct) * 100)) : 6;
      fill.style.height = `${pct}%`;
      track.appendChild(fill);

      const dow = document.createElement('span');
      dow.className = 'spark-dow';
      const [yy, mm, dd] = d.date.split('-').map((n) => Number.parseInt(n, 10));
      dow.textContent = dayLetters[new Date(yy, mm - 1, dd).getDay()] || '·';

      col.append(track, dow);
      bars.appendChild(col);
    }

    sparkWrap.append(sparkHead, bars);
    page.appendChild(sparkWrap);
  }

  const body = document.createElement('div');
  body.className = 'diary-body';
  const lines = String(res.markdown || '').trim().split(/\r?\n/).filter((l) => !l.startsWith('# '));
  body.textContent = lines.join('\n').trim() || 'quiet day today.';
  page.appendChild(body);

  // Per-project breakdown from diary day + usage.byProject
  const diaryProjects = Array.isArray(res.day?.projects) ? res.day.projects : [];
  const usageProjects = Array.isArray(latestUsage?.byProject) ? latestUsage.byProject : [];
  if (diaryProjects.length > 0 || usageProjects.length > 0) {
    const costByProj = new Map<string, number>();
    for (const up of usageProjects) {
      if (up?.project) costByProj.set(up.project.toLowerCase(), up.costUsd);
    }
    const projBox = document.createElement('div');
    projBox.className = 'diary-projects';
    const pHead = document.createElement('div');
    pHead.className = 'diary-projects-head';
    const pTitle = document.createElement('span');
    pTitle.textContent = 'projects today';
    pHead.appendChild(pTitle);
    if (typeof res.day?.peakHour === 'number' && Number.isFinite(res.day.peakHour)) {
      const peakSpan = document.createElement('span');
      peakSpan.className = 'diary-peak';
      peakSpan.textContent = `peak ${String(Math.floor(res.day.peakHour)).padStart(2, '0')}:00`;
      pHead.appendChild(peakSpan);
    }
    projBox.appendChild(pHead);

    const seenProj = new Set<string>();
    for (const dp of diaryProjects.slice(0, 6)) {
      if (!dp?.name) continue;
      const key = dp.name.toLowerCase();
      seenProj.add(key);
      const row = document.createElement('div');
      row.className = 'diary-project-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'diary-project-name';
      nameEl.textContent = key;
      const metaParts: string[] = [];
      if (dp.edits) metaParts.push(`${dp.edits}ed`);
      if (dp.commands) metaParts.push(`${dp.commands}cmd`);
      if (dp.wordsWritten) metaParts.push(`+${dp.wordsWritten}w`);
      if (dp.activeMinutes) metaParts.push(`${dp.activeMinutes}m`);
      const projCost = costByProj.get(key);
      const metaEl = document.createElement('span');
      metaEl.className = 'diary-project-meta';
      metaEl.textContent = metaParts.join(' · ') || 'active';
      if (typeof projCost === 'number' && projCost > 0) {
        const costSpan = document.createElement('span');
        costSpan.className = 'diary-project-cost';
        costSpan.textContent = ` · ${formatUsd(projCost)}`;
        metaEl.appendChild(costSpan);
      }
      row.append(nameEl, metaEl);
      projBox.appendChild(row);
    }
    for (const up of usageProjects.slice(0, 6)) {
      const key = (up?.project || '').toLowerCase();
      if (!key || seenProj.has(key)) continue;
      const row = document.createElement('div');
      row.className = 'diary-project-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'diary-project-name';
      nameEl.textContent = key;
      const metaEl = document.createElement('span');
      metaEl.className = 'diary-project-meta';
      metaEl.textContent = `${up.calls} calls`;
      const costSpan = document.createElement('span');
      costSpan.className = 'diary-project-cost';
      costSpan.textContent = ` · ${formatUsd(up.costUsd)}`;
      metaEl.appendChild(costSpan);
      row.append(nameEl, metaEl);
      projBox.appendChild(row);
    }
    page.appendChild(projBox);
  }

  // API equivalent value breakdown by model when usage metrics exist
  if (latestUsage && (latestUsage.byModel?.length || latestUsage.allTime)) {
    const usageBox = document.createElement('div');
    usageBox.className = 'usage-breakdown';
    const uHead = document.createElement('div');
    uHead.className = 'usage-breakdown-head';
    const uTitle = document.createElement('span');
    uTitle.textContent = `api equivalent value · all ${formatUsd(latestUsage.allTime?.costUsd)}`;
    const uSub = document.createElement('span');
    uSub.className = 'usage-breakdown-sub';
    uSub.textContent = `today ${formatUsd(latestUsage.daily?.costUsd)} · 7d ${formatUsd(latestUsage.weekly?.costUsd)}`;
    uHead.append(uTitle, uSub);
    usageBox.appendChild(uHead);

    for (const m of (latestUsage.byModel || []).slice(0, 6)) {
      const mRow = document.createElement('div');
      mRow.className = 'usage-model-row';
      const mName = document.createElement('span');
      mName.className = 'usage-model-name';
      mName.textContent = (m.label || m.model || 'model').toLowerCase();
      const mTok = document.createElement('span');
      mTok.className = 'usage-model-tokens';
      mTok.textContent = `${formatTokens(m.tokens)} tok · ${m.calls}`;
      const mCost = document.createElement('span');
      mCost.className = 'usage-model-cost';
      mCost.textContent = formatUsd(m.costUsd);
      mRow.append(mName, mTok, mCost);
      usageBox.appendChild(mRow);
    }
    page.appendChild(usageBox);
  }

  const allStickers = listStickers();
  const earnedSet = new Set(latestBadges);
  const stickerSec = document.createElement('div');
  stickerSec.className = 'sticker-section';

  const stickerHead = document.createElement('div');
  stickerHead.className = 'sticker-head';
  stickerHead.textContent = `stickers · ${earnedSet.size}/${allStickers.length}`;
  stickerSec.appendChild(stickerHead);

  const stickerGrid = document.createElement('div');
  stickerGrid.className = 'sticker-grid';
  for (const s of allStickers) {
    const earned = earnedSet.has(s.id);
    const stamp = document.createElement('div');
    stamp.className = 'sticker-stamp' + (earned ? ' is-earned' : '');
    stamp.title = earned ? `${s.label} — ${s.desc}` : `${s.label} (locked) — ${s.desc} (+${s.bonus} ★)`;

    const icon = document.createElement('span');
    icon.className = 'sticker-icon';
    icon.innerHTML = STICKER_ICONS[s.id as StickerIconId] || '';

    const lbl = document.createElement('span');
    lbl.className = 'sticker-label';
    lbl.textContent = s.label;

    stamp.append(icon, lbl);
    stickerGrid.appendChild(stamp);
  }
  stickerSec.appendChild(stickerGrid);
  page.appendChild(stickerSec);

  el.diaryFeed.replaceChildren(page);
}

// Wire controls
el.btnPetNene.addEventListener('click', () => handlePet('nene'));
el.btnPetMuka.addEventListener('click', () => handlePet('muka'));
el.btnStretch?.addEventListener('click', () => {
  stage.triggerReaction('pet');
  showTemporaryCaption('rolling her shoulders out~', 2400);
  if (transportMode !== 'none') {
    void callTool<PetSnapshot>('app_pet', { target: 'nene' }).then((snap) => {
      if (snap) renderSnapshot(snap);
    });
  }
});
el.btnTossToy?.addEventListener('click', () => {
  stage.triggerReaction('snack');
  stage.triggerReaction('muka');
  showTemporaryCaption('tossed a yarn ball — muka pounced!', 2400);
  if (transportMode !== 'none') {
    void callTool<PetSnapshot>('app_pet', { target: 'muka' }).then((snap) => {
      if (snap) renderSnapshot(snap);
    });
  }
});
document.querySelectorAll<HTMLButtonElement>('.snack-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const snackId = btn.dataset.snack;
    if (snackId) void handleFeed(snackId);
  });
});

el.ctxActiveIntent.addEventListener('click', () => {
  if (!latestActiveFile?.fullPath) return;
  void handleOpenFile(
    {
      filePath: latestActiveFile.fullPath,
      line: latestActiveFile.line,
      matchLine: latestActiveFile.matchLine,
    },
    el.ctxActiveIntent
  );
});

el.teleCostRow.addEventListener('click', () => {
  setActiveTab('diary');
});

el.swarmRosterToggle.addEventListener('click', () => {
  swarmRosterExpanded = !swarmRosterExpanded;
  el.swarmRosterToggle.setAttribute('aria-expanded', String(swarmRosterExpanded));
  el.swarmRosterCaret.textContent = swarmRosterExpanded ? '▾' : '▸';
  el.swarmRosterList.hidden = !swarmRosterExpanded;
});

el.notesClearDone.addEventListener('click', () => {
  void handleClearDoneNotes();
});

el.compactBtn.addEventListener('click', () => {
  const isCompact = el.shell.classList.toggle('compact');
  el.compactBtn.setAttribute('aria-pressed', String(isCompact));
  if (isCompact) {
    el.previewBar.hidden = true;
    el.sprintBar.hidden = true;
    el.closetDrawer.hidden = true;
    el.previewBtn.setAttribute('aria-expanded', 'false');
    el.sprintBtn.setAttribute('aria-expanded', 'false');
    el.closetBtn.setAttribute('aria-expanded', 'false');
  }
  if (transportMode === 'http') {
    fetch('/api/compact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ compact: isCompact }),
    }).catch(() => {});
  }
});

el.pinBtn.addEventListener('click', async () => {
  if (transportMode !== 'http') return;
  pinned = !pinned;
  el.pinBtn.setAttribute('aria-pressed', String(pinned));
  try {
    await fetch('/api/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned }),
    });
  } catch {
    // ignore
  }
});

function toggleDrawer(which: 'preview' | 'sprint' | 'closet') {
  const drawers: Array<[typeof which, HTMLButtonElement, HTMLElement]> = [
    ['preview', el.previewBtn, el.previewBar],
    ['sprint', el.sprintBtn, el.sprintBar],
    ['closet', el.closetBtn, el.closetDrawer],
  ];
  for (const [id, btn, panel] of drawers) {
    const isTarget = id === which;
    const willOpen = isTarget && panel.hidden;
    panel.hidden = !willOpen;
    btn.setAttribute('aria-expanded', String(willOpen));
  }
  if (!el.closetDrawer.hidden) {
    renderClosetGrid();
    renderUpdateStrip();
    void refreshUpdateStatus();
  }
  if (!el.sprintBar.hidden) {
    syncSprintUi();
  }
}

el.focusBtn.addEventListener('click', () => {
  void handleSetPrefs({ focusMode: !currentPrefs.focusMode });
});

el.sprintBtn.addEventListener('click', () => toggleDrawer('sprint'));
el.closetBtn.addEventListener('click', () => toggleDrawer('closet'));
el.previewBtn.addEventListener('click', () => toggleDrawer('preview'));

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = Number(btn.dataset.preset);
    if (preset === 15 || preset === 25 || preset === 50) {
      void handleSetPrefs({ sprintPreset: preset });
    }
  });
});

el.btnSprintPause.addEventListener('click', () => {
  const now = Date.now();
  if ((currentPrefs.sprintPausedRemainingMs || 0) > 0) {
    const resumed = resumeSprint(currentPrefs.sprintPausedRemainingMs || 0, now);
    void handleSetPrefs(resumed);
  } else if (currentPrefs.sprintEndsAt > now) {
    const paused = pauseSprint(currentPrefs.sprintEndsAt, now);
    void handleSetPrefs(paused);
  }
});

el.btnSprintToggle.addEventListener('click', () => {
  const now = Date.now();
  if (currentPrefs.sprintEndsAt > now || (currentPrefs.sprintPausedRemainingMs || 0) > 0) {
    void handleSetPrefs({ sprintEndsAt: 0, sprintPausedRemainingMs: 0, sprintPhase: 'focus' });
  } else {
    const mins = currentPrefs.sprintPreset || 25;
    void handleSetPrefs({
      sprintPhase: 'focus',
      sprintPausedRemainingMs: 0,
      sprintEndsAt: now + mins * 60_000,
    });
  }
});

el.btnSprintBreak.addEventListener('click', () => {
  const now = Date.now();
  void handleSetPrefs({
    sprintPhase: 'break',
    sprintPausedRemainingMs: 0,
    sprintEndsAt: now + 5 * 60_000,
  });
});

el.btnSprintAuto.addEventListener('click', () => {
  const nextAuto = currentPrefs.sprintAutoBreak === false;
  void handleSetPrefs({ sprintAutoBreak: nextAuto });
});

closetCatButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const cat = btn.dataset.cat as ClosetCategory | undefined;
    if (!cat) return;
    activeClosetCat = cat;
    closetCatButtons.forEach((b) => {
      const active = b.dataset.cat === cat;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    lastClosetSignature = '';
    lastPresetsSignature = '';
    renderClosetGrid();
  });
});

el.narrationBtn.addEventListener('click', () => {
  const next = currentPrefs.narration === 'cozy' ? 'dev' : 'cozy';
  const sampleLine =
    next === 'cozy'
      ? 'tucking a tidy tweak into the notebook'
      : 'editing overlay/shimeji.ts · 12 lines';
  showTemporaryCaption(sampleLine, 2500);
  void handleSetPrefs({ narration: next });
});

el.scaleBtn?.addEventListener('click', () => {
  const cur = normalizeAvatarScale(currentPrefs.avatarScale);
  const next: AvatarScaleValue = cur === 0.75 ? 1 : cur === 1 ? 1.25 : 0.75;
  void handleSetPrefs({ avatarScale: next });
});

el.dockBtn?.addEventListener('click', () => {
  const next = currentPrefs.dockEnabled === false;
  void handleSetPrefs({ dockEnabled: next });
});

el.autoUpdateBtn?.addEventListener('click', () => {
  const next = currentPrefs.autoUpdate === false;
  void handleSetPrefs({ autoUpdate: next });
});

el.loadUpdateBtn?.addEventListener('click', () => {
  void handleLoadUpdate();
});

el.activityFilter?.addEventListener('input', () => {
  activityFilterQuery = el.activityFilter?.value || '';
  if (el.activityFilterClear) el.activityFilterClear.hidden = !activityFilterQuery;
  lastLogSignature = '';
  renderActivityFeed(latestLogItems);
});

el.activityFilterClear?.addEventListener('click', () => {
  if (el.activityFilter) el.activityFilter.value = '';
  activityFilterQuery = '';
  if (el.activityFilterClear) el.activityFilterClear.hidden = true;
  lastLogSignature = '';
  renderActivityFeed(latestLogItems);
  el.activityFilter?.focus();
});

el.commandsFilter?.addEventListener('input', () => {
  commandsFilterQuery = el.commandsFilter?.value || '';
  if (el.commandsFilterClear) el.commandsFilterClear.hidden = !commandsFilterQuery;
  lastCommandsSignature = '';
  renderCommandsFeed([...latestCommandItems].sort((a, b) => (b.ts || 0) - (a.ts || 0)));
});

el.commandsFilterClear?.addEventListener('click', () => {
  if (el.commandsFilter) el.commandsFilter.value = '';
  commandsFilterQuery = '';
  if (el.commandsFilterClear) el.commandsFilterClear.hidden = true;
  lastCommandsSignature = '';
  renderCommandsFeed([...latestCommandItems].sort((a, b) => (b.ts || 0) - (a.ts || 0)));
  el.commandsFilter?.focus();
});

el.noteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = el.noteInput.value.trim();
  if (!val) return;
  el.noteInput.value = '';
  void handleAddNote(val);
});

el.exitPreviewBtn.addEventListener('click', () => handlePreview(null));

const TAB_ORDER: Array<[TabId, HTMLButtonElement, HTMLElement]> = [
  ['log', el.tabLog, el.activityPane],
  ['work', el.tabWork, el.workFeed],
  ['commands', el.tabCommands, el.commandsFeed],
  ['turn', el.tabTurn, el.turnFeed],
  ['diary', el.tabDiary, el.diaryFeed],
];

function setActiveTab(tab: TabId, focusBtn = false) {
  activeTab = tab;
  for (const [id, btn, panel] of TAB_ORDER) {
    const active = id === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    panel.hidden = !active;
    if (active && focusBtn) btn.focus();
  }
  if (tab === 'turn') {
    void loadTurnTab();
  } else if (tab === 'diary') {
    void loadDiaryTab(selectedDiaryDate || undefined);
  }
}

el.tabLog.addEventListener('click', () => setActiveTab('log'));
el.tabWork.addEventListener('click', () => setActiveTab('work'));
el.tabCommands.addEventListener('click', () => setActiveTab('commands'));
el.tabTurn.addEventListener('click', () => setActiveTab('turn'));
el.tabDiary.addEventListener('click', () => setActiveTab('diary'));

el.folderTabs?.addEventListener('keydown', (e) => {
  const idx = TAB_ORDER.findIndex(([id]) => id === activeTab);
  if (idx === -1) return;
  let nextIdx = -1;
  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
  if (nextIdx >= 0) {
    e.preventDefault();
    setActiveTab(TAB_ORDER[nextIdx][0], true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void pollState();
  }
});

buildPreviewChips();

// Register MCP App handlers BEFORE connect() so initial tool payloads are never dropped.
app.ontoolinput = () => {};
app.ontoolresult = (result) => {
  const snap = result?.structuredContent as PetSnapshot | undefined;
  if (snap) renderSnapshot(snap);
};
app.onhostcontextchanged = (ctx) => applyTheme(ctx);

async function boot() {
  const isLocalHttp =
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
    window.parent === window;

  if (isLocalHttp) {
    transportMode = 'http';
    el.pinBtn.hidden = false;
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    const syncLocalTheme = () => {
      document.documentElement.dataset.theme = mq?.matches ? 'light' : 'dark';
    };
    if (mq) {
      syncLocalTheme();
      mq.addEventListener?.('change', syncLocalTheme);
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('compact') === '1') {
      el.shell.classList.add('compact');
      el.compactBtn.setAttribute('aria-pressed', 'true');
    }
    await pollState();
    void refreshUpdateStatus();
    window.setInterval(pollState, 900);
    return;
  }

  try {
    await app.connect();
    transportMode = 'mcp';
    applyTheme(app.getHostContext());
    await pollState();
    void refreshUpdateStatus();
    window.setInterval(pollState, 1200);
  } catch {
    transportMode = 'none';
  }
}

boot();

import { cardTitle, collapseDiff } from '../server/work-items.mjs';
import { resolveEffectiveAppearance } from '../ui-shared/appearance.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import { STATE_GLYPH, UI_ICONS, type MascotStateId } from '../ui-shared/icons.ts';
import { narrateDetail, type NarrationMode } from './actor/lines.ts';
import type {
  BabySnapshotRecord,
  KnownAgentRecord,
  MicroNote,
  ProjectContextSnapshot,
  SwarmSummary,
  UsageMetricsSnapshot,
} from './actor/types.ts';
import {
  STATE_LABELS,
  countWorkingBabies,
  formatWaitingOnCopies,
  formatWorkerDoneLine,
  isWaitingOnTeam,
  type TurnCompletionKind,
  type WorkerEventInfo,
} from './bubble-copy.ts';
import { mountDockPortrait, type DockPortraitOutfit } from './dock-portrait.ts';
import { formatLongRunningBadge } from './momentum.mjs';
import { pickBabyAccentColor } from './render/types.ts';
import { formatSprintChipLabel, formatSprintClock, type SprintPhase } from './sprint.ts';
import {
  formatFileLabel,
  type OpenFileRequest,
  type WorkItem,
} from './work-card-helpers.ts';

interface RecentFileItem {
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

interface TurnDot {
  error?: boolean;
}

type DockWritingSnapshot = {
  activeFileWords: number;
  wordsWrittenToday: number;
  wordsNetToday: number;
};

type DockContextSnapshot = ProjectContextSnapshot & {
  writing?: DockWritingSnapshot | null;
};

type DockUsageSnapshot = UsageMetricsSnapshot & {
  turnsLeftEst?: number | null;
  cacheHitPct?: number;
};

interface DockSnapshot {
  now?: number;
  state: string;
  lockedIn?: boolean;
  awaitingApproval?: boolean;
  detail: string;
  reasoning?: string;
  tool?: string;
  stats: { level: number; affection: number; energy: number };
  work?: WorkItem[];
  commands?: WorkItem[];
  notes?: MicroNote[];
  longRunningMs?: number;
  gitDirtyCount?: number;
  recentFiles?: RecentFileItem[];
  turnDots?: TurnDot[];
  babies?: Record<string, BabySnapshotRecord>;
  knownAgents?: KnownAgentRecord[];
  dismissedBabies?: string[];
  recalledBabies?: string[];
  turnCompletion?: TurnCompletionKind;
  activeWorkersCount?: number;
  lastWorkerEvent?: WorkerEventInfo | null;
  swarm?: SwarmSummary;
  context?: DockContextSnapshot;
  usage?: DockUsageSnapshot;
  appearance?: {
    outfit?: DockPortraitOutfit;
    blanket?: boolean;
    headphones?: boolean;
    paperTheme?: string;
    focusMode?: boolean;
    sprintActive?: boolean;
  };
}

interface DockPrefs {
  focusMode: boolean;
  dockEnabled: boolean;
  outfit?: DockPortraitOutfit;
  paperTheme?: string;
  narration?: NarrationMode;
  sprintEndsAt?: number;
  sprintPausedRemainingMs?: number;
  sprintPhase?: SprintPhase;
}

interface DockSprintEvent {
  endsAt?: number;
  pausedRemainingMs?: number;
  phase?: SprintPhase;
}

interface DockApi {
  pet: (target: 'nene' | 'muka') => Promise<DockSnapshot>;
  focusAntigravity: () => Promise<boolean>;
  openAgentWindow?: (id: string) => Promise<unknown> | void;
  dismissBaby?: (id: string) => Promise<unknown> | void;
  dismissAllBabies?: () => Promise<unknown> | void;
  respawnBaby?: (id?: string) => Promise<unknown> | void;
  openFile?: (target: OpenFileRequest) => Promise<{ ok: boolean; line?: number; error?: string }>;
  getPrefs: () => Promise<DockPrefs>;
  setPrefs: (patch: Partial<DockPrefs>) => Promise<DockPrefs>;
  ackDockExit: () => void;
  onState: (cb: (snap: DockSnapshot) => void) => () => void;
  onPrefsChanged: (cb: (prefs: DockPrefs) => void) => () => void;
  onSprintEvent?: (cb: (ev: DockSprintEvent) => void) => () => void;
  onDockEnter: (cb: () => void) => () => void;
  onDockExit: (cb: () => void) => () => void;
  onGitDirty?: (cb: (payload: { count: number }) => void) => () => void;
  onDockPulse?: (cb: (payload: { kind: string; ts: number }) => void) => () => void;
}

declare global {
  interface Window {
    mukaOverlay?: DockApi;
  }
}

const cardEl = document.getElementById('dock-card') as HTMLElement;
const mascotEl = document.getElementById('dock-mascot') as HTMLElement;
const glyphEl = document.getElementById('dock-glyph') as HTMLElement;
const tagEl = document.getElementById('dock-tag') as HTMLElement;
const sprintPillEl = document.getElementById('dock-sprint-pill') as HTMLElement;
const levelEl = document.getElementById('dock-level') as HTMLElement;
const focusBtn = document.getElementById('dock-focus-btn') as HTMLButtonElement;
const disableDockBtn = document.getElementById('dock-disable-btn') as HTMLButtonElement | null;
const reasonEl = document.getElementById('dock-reason') as HTMLElement;
const tickerEl = document.getElementById('dock-ticker') as HTMLElement;
const expandEl = document.getElementById('dock-expand') as HTMLElement;
const dotsEl = document.getElementById('dock-dots') as HTMLElement;
const teleEl = document.getElementById('dock-tele') as HTMLElement;
const footerBottomEl = document.getElementById('dock-footer-bottom') as HTMLElement;
const pillsEl = document.getElementById('dock-pills') as HTMLElement;
const babiesEl = document.getElementById('dock-babies') as HTMLElement;

focusBtn.innerHTML = UI_ICONS.focus;
if (disableDockBtn) disableDockBtn.innerHTML = UI_ICONS.close;

let focusMode = false;
let narrationMode: NarrationMode = 'dev';
let gitDirtyCount = 0;
let latestPrefs: DockPrefs = { focusMode: false, dockEnabled: true };
let latestSnap: DockSnapshot | null = null;
let expandedWorkId: string | null = null;
let expandedSwarm = false;
let dockExitTimer: number | null = null;
let pulseTimer: number | null = null;
let sprintTickTimer: number | null = null;

// Section-level signature caches to avoid unnecessary DOM teardown & scroll resets.
let lastTickerSig = '';
let lastExpandSig = '';
let lastDotsSig = '';
let lastTeleSig = '';
let lastPillsSig = '';
let lastBabiesSig = '';
let lastOutfitSig = '';

function fireIpc<T>(p: Promise<T> | void | undefined): void {
  if (p && typeof (p as Promise<T>).catch === 'function') {
    (p as Promise<T>).catch(() => {});
  }
}

function applyPaperTheme(theme?: string) {
  const clean = typeof theme === 'string' && theme.trim() ? theme.trim() : 'default';
  if (clean === 'default') {
    delete document.documentElement.dataset.paper;
  } else {
    document.documentElement.dataset.paper = clean;
  }
}

function triggerDockPulse() {
  if (focusMode) return;
  cardEl.classList.add('is-pulsing');
  if (pulseTimer !== null) window.clearTimeout(pulseTimer);
  pulseTimer = window.setTimeout(() => {
    pulseTimer = null;
    cardEl.classList.remove('is-pulsing');
  }, 3600);
}

const portrait = mountDockPortrait(mascotEl);
window.addEventListener('beforeunload', () => {
  if (sprintTickTimer !== null) window.clearInterval(sprintTickTimer);
  portrait.destroy();
});

function syncPortraitAppearance() {
  const ap = resolveEffectiveAppearance(latestPrefs, latestSnap, Date.now());
  const eff: DockPortraitOutfit = {
    ...(ap.outfit as DockPortraitOutfit),
    blanket: ap.blanket,
    headphones: ap.headphones,
  };
  const sig = JSON.stringify(eff);
  if (sig !== lastOutfitSig) {
    lastOutfitSig = sig;
    portrait.setOutfit(eff);
  }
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
    return `${mins}m${rem > 0 ? `${rem}s` : ''}`;
  }
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `${hrs}h${remM > 0 ? `${remM}m` : ''}`;
}

function formatUsdCompact(usd?: number): string {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return '';
  if (usd < 0.01) return '<$0.01';
  return `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`;
}

function syncSprintPill() {
  const now = Date.now();
  const endsAt = latestPrefs.sprintEndsAt || 0;
  const pausedMs = latestPrefs.sprintPausedRemainingMs || 0;
  const phase: SprintPhase = latestPrefs.sprintPhase === 'break' ? 'break' : 'focus';

  if (endsAt > now && pausedMs <= 0) {
    sprintPillEl.hidden = false;
    sprintPillEl.dataset.phase = phase;
    sprintPillEl.textContent = formatSprintChipLabel(endsAt - now, phase);
    if (sprintTickTimer === null) {
      sprintTickTimer = window.setInterval(() => {
        syncSprintPill();
        syncPortraitAppearance();
      }, 1000);
    }
  } else if (pausedMs > 0) {
    sprintPillEl.hidden = false;
    sprintPillEl.dataset.phase = 'focus';
    sprintPillEl.textContent = `|| ${formatSprintClock(pausedMs)}`;
    if (sprintTickTimer !== null) {
      window.clearInterval(sprintTickTimer);
      sprintTickTimer = null;
    }
  } else {
    sprintPillEl.hidden = true;
    sprintPillEl.textContent = '';
    if (sprintTickTimer !== null) {
      window.clearInterval(sprintTickTimer);
      sprintTickTimer = null;
    }
  }
}

function getRespawnCount(activeBabies: BabySnapshotRecord[]): number {
  const activeIds = new Set(activeBabies.map((b) => b.id).filter(Boolean));
  const dismissed = Array.isArray(latestSnap?.dismissedBabies) ? latestSnap.dismissedBabies : [];
  const known = Array.isArray(latestSnap?.knownAgents) ? latestSnap.knownAgents : [];
  const ids = new Set<string>(dismissed);
  for (const k of known) {
    if (k?.id && !activeIds.has(k.id)) ids.add(k.id);
  }
  return ids.size;
}

function renderExpandedSwarm(babies: BabySnapshotRecord[]) {
  const respawnCount = getRespawnCount(babies);
  if (focusMode || !expandedSwarm || (babies.length === 0 && respawnCount === 0)) {
    if (expandedSwarm && babies.length === 0 && respawnCount === 0) expandedSwarm = false;
    return false;
  }
  const sig = `swarm:${respawnCount}:${babies.map((b) => `${b.id || b.label}:${b.workerStatus || b.state}:${b.detail || ''}`).join('|')}`;
  if (sig === lastExpandSig && !expandEl.hidden) return true;
  lastExpandSig = sig;

  const frag = document.createDocumentFragment();
  const bar = document.createElement('div');
  bar.className = 'dock-expand-bar';
  const titleSpan = document.createElement('span');
  titleSpan.className = 'dock-expand-title';
  const swarmTitle = latestSnap?.swarm?.title ? ` · ${latestSnap.swarm.title.toLowerCase()}` : '';
  titleSpan.textContent = `swarm (${babies.length})${swarmTitle}`;
  bar.appendChild(titleSpan);

  if (respawnCount > 0 && window.mukaOverlay?.respawnBaby) {
    const respawnBtn = document.createElement('button');
    respawnBtn.type = 'button';
    respawnBtn.className = 'dock-expand-open';
    respawnBtn.textContent = `respawn (${respawnCount})`;
    respawnBtn.title = 'respawn dismissed or completed copies onto the desk';
    respawnBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fireIpc(window.mukaOverlay?.respawnBaby?.());
    });
    bar.appendChild(respawnBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dock-expand-close';
  closeBtn.textContent = '×';
  closeBtn.title = 'close swarm roster';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    expandedSwarm = false;
    lastExpandSig = '';
    render();
  });
  bar.appendChild(closeBtn);
  frag.appendChild(bar);

  const listWrap = document.createElement('div');
  listWrap.className = 'dock-expand-lines';
  for (const b of babies) {
    const row = document.createElement('div');
    row.className = 'dock-swarm-row is-clickable';
    row.title = 'click to inspect activity';
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      if (b.id) fireIpc(window.mukaOverlay?.openAgentWindow?.(b.id));
    });
    const dot = document.createElement('span');
    dot.className = 'dock-swarm-dot';
    dot.style.backgroundColor = pickBabyAccentColor(b.id || b.label || 'worker');
    const name = document.createElement('span');
    name.className = 'dock-swarm-name';
    name.textContent = (b.label || b.role || 'agent').toLowerCase();
    const detail = document.createElement('span');
    detail.className = 'dock-swarm-detail';
    const st = b.workerStatus === 'waiting' ? 'waiting' : b.state || 'working';
    detail.textContent = b.detail ? `${st} · ${b.detail}` : st;
    detail.title = detail.textContent;
    const age = document.createElement('span');
    age.className = 'dock-swarm-age';
    age.textContent = formatAge(b.spawnedAt, latestSnap?.now);
    row.append(dot, name, detail, age);

    if (b.id && window.mukaOverlay?.dismissBaby) {
      const disBtn = document.createElement('button');
      disBtn.type = 'button';
      disBtn.className = 'dock-swarm-dismiss';
      disBtn.textContent = '×';
      disBtn.title = `dismiss ${(b.label || 'copy').toLowerCase()}`;
      disBtn.setAttribute('aria-label', disBtn.title);
      disBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fireIpc(window.mukaOverlay?.dismissBaby?.(b.id!));
      });
      row.appendChild(disBtn);
    }
    listWrap.appendChild(row);
  }
  frag.appendChild(listWrap);

  expandEl.replaceChildren(frag);
  cardEl.classList.add('showing-diff');
  expandEl.hidden = false;
  return true;
}

function renderExpandedDiff(items: WorkItem[]) {
  if (focusMode || !expandedWorkId) {
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
    lastExpandSig = '';
    return;
  }
  const item = items.find((w) => w.id === expandedWorkId);
  if (!item) {
    expandedWorkId = null;
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
    lastExpandSig = '';
    return;
  }

  const sig = `diff:${item.id}:${item.output?.length ?? 0}:${item.diff?.length ?? 0}:${item.preview?.length ?? 0}`;
  if (sig === lastExpandSig && !expandEl.hidden) return;
  lastExpandSig = sig;

  const frag = document.createDocumentFragment();
  const bar = document.createElement('div');
  bar.className = 'dock-expand-bar';
  const titleSpan = document.createElement('span');
  titleSpan.className = 'dock-expand-title';
  titleSpan.textContent = cardTitle(item);
  bar.appendChild(titleSpan);

  if ((item.kind === 'edit' || item.kind === 'write') && item.fullPath) {
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'dock-expand-open';
    openBtn.textContent = 'open ↗';
    openBtn.title = `open ${item.fullPath}:${item.line || 1}`;
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fireIpc(
        window.mukaOverlay?.openFile?.({
          filePath: item.fullPath!,
          line: item.line,
          matchLine: item.matchLine,
        })
      );
    });
    bar.appendChild(openBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dock-expand-close';
  closeBtn.textContent = '×';
  closeBtn.title = 'collapse diff';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    expandedWorkId = null;
    lastExpandSig = '';
    render();
  });
  bar.appendChild(closeBtn);
  frag.appendChild(bar);

  const linesWrap = document.createElement('div');
  linesWrap.className = 'dock-expand-lines';
  if (item.kind === 'edit') {
    for (const l of collapseDiff(item.diff || [], 2, 8)) {
      const row = document.createElement('div');
      row.className = l.op === '+' ? 'dock-diff-line add' : l.op === '-' ? 'dock-diff-line del' : 'dock-diff-line';
      row.textContent = l.op === '…' ? '…' : `${l.op} ${l.text}`;
      linesWrap.appendChild(row);
    }
  } else if (item.kind === 'write') {
    for (const l of (item.preview || '').split('\n').slice(0, 8)) {
      const row = document.createElement('div');
      row.className = item.hidden ? 'dock-diff-line' : 'dock-diff-line add';
      row.textContent = item.hidden ? l : `+ ${l}`;
      linesWrap.appendChild(row);
    }
  } else if (item.kind === 'command') {
    const lines = (item.output || item.command || '').split('\n').slice(-8);
    for (const l of lines) {
      const row = document.createElement('div');
      row.className = 'dock-diff-line';
      row.textContent = l;
      linesWrap.appendChild(row);
    }
  }
  frag.appendChild(linesWrap);

  expandEl.replaceChildren(frag);
  cardEl.classList.add('showing-diff');
  expandEl.hidden = false;
}

function render() {
  const snap = latestSnap;
  if (!snap) return;

  const rawStateKey = (snap.state || 'idle') as MascotStateId;
  const workingCount = countWorkingBabies(snap);
  const waitingOnTeam = isWaitingOnTeam(snap);
  const stateKey: MascotStateId = waitingOnTeam ? 'delegating' : rawStateKey;
  const longBadge = !focusMode ? formatLongRunningBadge(snap.longRunningMs ?? 0) : '';
  cardEl.dataset.state = stateKey;
  cardEl.dataset.approval = snap.awaitingApproval ? 'true' : 'false';
  cardEl.dataset.longRunning = longBadge ? 'true' : 'false';
  cardEl.classList.toggle('is-focus', focusMode);
  glyphEl.textContent = STATE_GLYPH[stateKey] || '·';
  tagEl.textContent = snap.awaitingApproval
    ? COPY.approvalHead
    : STATE_LABELS[stateKey] || stateKey;
  levelEl.textContent = `lv ${snap.stats?.level || 1}`;
  focusBtn.setAttribute('aria-pressed', String(focusMode));

  syncSprintPill();
  syncPortraitAppearance();
  portrait.setState(focusMode && !snap.awaitingApproval ? 'idle' : stateKey);

  const activeBabies = Object.entries(snap.babies || {})
    .filter(([, b]) => b && b.phase !== 'home' && b.phase !== 'done')
    .map(([id, b]) => ({ ...b, id: b.id || id }));

  if (focusMode) {
    reasonEl.textContent = COPY.dockFocus;
    if (lastTickerSig !== 'focus') {
      lastTickerSig = 'focus';
      tickerEl.replaceChildren();
    }
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
    lastExpandSig = '';
    if (lastDotsSig !== 'focus') {
      lastDotsSig = 'focus';
      dotsEl.replaceChildren();
    }
    if (lastTeleSig !== 'focus') {
      lastTeleSig = 'focus';
      teleEl.replaceChildren();
    }
    if (lastPillsSig !== 'focus') {
      lastPillsSig = 'focus';
      pillsEl.replaceChildren();
    }
    if (lastBabiesSig !== 'focus') {
      lastBabiesSig = 'focus';
      babiesEl.replaceChildren();
    }
    footerBottomEl.hidden = true;
    return;
  }

  const freshWorkerEv =
    snap.lastWorkerEvent && Date.now() - snap.lastWorkerEvent.ts <= 8000 ? snap.lastWorkerEvent : null;
  const rawReason = waitingOnTeam
    ? freshWorkerEv
      ? formatWorkerDoneLine(freshWorkerEv, false)
      : formatWaitingOnCopies(workingCount)
    : freshWorkerEv && workingCount > 0 && !snap.reasoning
      ? formatWorkerDoneLine(freshWorkerEv, false)
      : snap.reasoning || snap.detail || COPY.dockIdle;
  reasonEl.textContent =
    waitingOnTeam || (freshWorkerEv && workingCount > 0 && !snap.reasoning)
      ? rawReason
      : narrationMode === 'cozy'
        ? narrateDetail('cozy', stateKey, rawReason, snap.tool || '')
        : rawReason;

  const merged = [...(snap.work || []), ...(snap.commands || [])].sort(
    (a, b) => (b.ts || 0) - (a.ts || 0)
  );
  const items = snap.lockedIn ? merged.slice(0, 3) : [];
  const recentFiles = Array.isArray(snap.recentFiles) ? snap.recentFiles.slice(0, 3) : [];

  const tickerSig = items.length > 0
    ? `work:${expandedWorkId || ''}:${items.map((w) => `${w.id}:${w.exitCode ?? ''}:${w.added ?? ''}`).join('|')}`
    : `rf:${recentFiles.map((f) => `${f.id}:${f.line}`).join('|')}`;

  if (tickerSig !== lastTickerSig) {
    lastTickerSig = tickerSig;
    const frag = document.createDocumentFragment();
    if (items.length > 0) {
      for (const item of items) {
        const canOpen = (item.kind === 'edit' || item.kind === 'write') && Boolean(item.fullPath);
        const row = document.createElement('div');
        row.className = 'ticker-row' + (expandedWorkId === item.id ? ' active' : '') + (canOpen ? ' is-openable' : '');
        row.dataset.kind = item.kind;

        const baseTitle = cardTitle(item);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'ticker-label';
        toggleBtn.textContent = baseTitle;
        toggleBtn.title = expandedWorkId === item.id ? 'collapse preview' : `preview ${baseTitle}`;
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          expandedSwarm = false;
          expandedWorkId = expandedWorkId === item.id ? null : item.id;
          lastTickerSig = '';
          lastExpandSig = '';
          render();
        });
        row.appendChild(toggleBtn);

        if (canOpen && item.fullPath) {
          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'ticker-open-btn';
          openBtn.textContent = '↗';
          openBtn.title = `open ${item.fullPath}:${item.line || 1}`;
          openBtn.setAttribute('aria-label', `open ${item.file || 'file'}`);
          openBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            fireIpc(
              window.mukaOverlay?.openFile?.({
                filePath: item.fullPath!,
                line: item.line,
                matchLine: item.matchLine,
              })
            );
          });
          row.appendChild(openBtn);
        }
        frag.appendChild(row);
      }
    } else if (recentFiles.length > 0) {
      for (const rf of recentFiles) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ticker-row is-openable';
        btn.dataset.kind = rf.kind === 'analyze' ? 'read' : rf.kind;
        const lbl = formatFileLabel(rf.file, rf.line);
        const delta =
          rf.kind === 'edit' && (rf.added || rf.removed)
            ? ` +${rf.added || 0} −${rf.removed || 0}`
            : ` ${rf.kind}`;
        btn.textContent = `${lbl}${delta} ↗`;
        btn.title = `open ${rf.fullPath}:${rf.line || 1}`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          fireIpc(
            window.mukaOverlay?.openFile?.({
              filePath: rf.fullPath,
              line: rf.line,
              matchLine: rf.matchLine,
            })
          );
        });
        frag.appendChild(btn);
      }
    }
    tickerEl.replaceChildren(frag);
  }

  if (!renderExpandedSwarm(activeBabies)) {
    renderExpandedDiff(merged);
  }

  // Row A Left: turn progress dots (max 10 dots + "+N")
  const dots = Array.isArray(snap.turnDots) ? snap.turnDots : [];
  const dotsSig = dots.map((d) => (d?.error ? '1' : '0')).join('');
  if (dotsSig !== lastDotsSig) {
    lastDotsSig = dotsSig;
    const dFrag = document.createDocumentFragment();
    for (const d of dots.slice(0, 10)) {
      if (!d || typeof d !== 'object') continue;
      const dot = document.createElement('span');
      dot.className = d.error ? 'turn-dot err' : 'turn-dot';
      dFrag.appendChild(dot);
    }
    if (dots.length > 10) {
      const more = document.createElement('span');
      more.className = 'turn-more';
      more.textContent = `+${dots.length - 10}`;
      dFrag.appendChild(more);
    }
    dotsEl.replaceChildren(dFrag);
  }

  // Row A Right: project + context % + today API value
  const projName = snap.context?.project?.name?.trim().toLowerCase() || '';
  const ctxPct = snap.usage?.contextLeftPct;
  const hasCtx = typeof ctxPct === 'number' && Number.isFinite(ctxPct);
  const turnsLeft = typeof snap.usage?.turnsLeftEst === 'number' && Number.isFinite(snap.usage.turnsLeftEst) ? snap.usage.turnsLeftEst : null;
  const costStr = formatUsdCompact(snap.usage?.daily?.costUsd);
  const teleSig = `${projName}|${hasCtx ? Math.round(ctxPct) : ''}|${turnsLeft ?? ''}|${costStr}`;
  if (teleSig !== lastTeleSig) {
    lastTeleSig = teleSig;
    const tFrag = document.createDocumentFragment();
    if (projName) {
      const pEl = document.createElement('span');
      pEl.className = 'dock-proj-pill';
      pEl.textContent = projName;
      pEl.title = snap.context?.project?.archetype ? `${projName} · ${snap.context.project.archetype}` : projName;
      tFrag.appendChild(pEl);
    }
    if (hasCtx) {
      const pct = Math.max(0, Math.min(100, Math.round(ctxPct)));
      const cEl = document.createElement('span');
      cEl.className = 'dock-ctx-pill';
      cEl.dataset.level = pct < 15 ? 'low' : pct < 40 ? 'warn' : 'ok';
      cEl.textContent = `ctx ${pct}%`;
      const turnsNote = turnsLeft !== null ? ` · ~${turnsLeft} turns left` : '';
      cEl.title = `${snap.usage?.modelLabel || snap.usage?.model || 'model'} · ${pct}% context left${turnsNote}`;
      tFrag.appendChild(cEl);
    }
    if (costStr) {
      const costEl = document.createElement('span');
      costEl.className = 'dock-cost-pill';
      costEl.textContent = costStr;
      costEl.title = `today's api equivalent value`;
      tFrag.appendChild(costEl);
    }
    teleEl.replaceChildren(tFrag);
  }

  // Row B Left: long-running command, git dirty, writing word count, micro-notes
  const dirtyCount =
    typeof snap.gitDirtyCount === 'number' && Number.isFinite(snap.gitDirtyCount)
      ? snap.gitDirtyCount
      : gitDirtyCount;
  const writing = snap.context?.writing ?? null;
  const wordsToday = typeof writing?.wordsWrittenToday === 'number' && writing.wordsWrittenToday > 0 ? writing.wordsWrittenToday : 0;
  const fileWords = typeof writing?.activeFileWords === 'number' && writing.activeFileWords > 0 ? writing.activeFileWords : 0;
  const notes = Array.isArray(snap.notes) ? snap.notes : [];
  const openNotesCount = notes.filter((n) => n && !n.done).length;
  const pillsSig = `${longBadge}|${dirtyCount}|${wordsToday}:${fileWords}|${notes.length}:${openNotesCount}`;
  if (pillsSig !== lastPillsSig) {
    lastPillsSig = pillsSig;
    const pFrag = document.createDocumentFragment();
    if (longBadge) {
      const lrEl = document.createElement('span');
      lrEl.className = 'dock-pill dock-long-badge';
      lrEl.textContent = longBadge;
      lrEl.title = 'long-running command in progress';
      pFrag.appendChild(lrEl);
    }
    if (wordsToday > 0 || fileWords > 0) {
      const wEl = document.createElement('span');
      wEl.className = 'dock-pill dock-words-pill';
      wEl.textContent = wordsToday > 0 ? `+${wordsToday}w` : `${fileWords}w`;
      const parts: string[] = [];
      if (wordsToday > 0) parts.push(`+${wordsToday} words written today`);
      if (fileWords > 0) parts.push(`${fileWords} words in active file`);
      wEl.title = parts.join(' · ');
      pFrag.appendChild(wEl);
    }
    if (dirtyCount > 0) {
      const dirtyEl = document.createElement('span');
      dirtyEl.className = 'dock-pill dock-dirty-pill';
      dirtyEl.textContent = `${dirtyCount} dirty`;
      dirtyEl.title = `${dirtyCount} uncommitted git changes`;
      pFrag.appendChild(dirtyEl);
    }
    if (notes.length > 0) {
      const doneCount = notes.length - openNotesCount;
      const notesEl = document.createElement('span');
      notesEl.className = 'dock-pill dock-notes-pill';
      notesEl.textContent = openNotesCount > 0 ? `${openNotesCount} todo` : `${doneCount}/${notes.length} done`;
      notesEl.title = notes.map((n) => `${n.done ? '[x]' : '[ ]'} ${n.text}`).join('\n');
      pFrag.appendChild(notesEl);
    }
    pillsEl.replaceChildren(pFrag);
  }

  // Row B Right: clickable labeled Baby Muka chips (click -> inspector, shift+click -> roster, right-click -> dismiss)
  const respawnCount = getRespawnCount(activeBabies);
  const dismissedCount = Array.isArray(snap.dismissedBabies) ? snap.dismissedBabies.length : 0;
  const babiesSig = `${expandedSwarm ? '1' : '0'}:${respawnCount}:${dismissedCount}:${activeBabies.map((b) => `${b.id}:${b.label}:${b.state}:${b.workerStatus || ''}`).join('|')}`;
  if (babiesSig !== lastBabiesSig) {
    lastBabiesSig = babiesSig;
    const bFrag = document.createDocumentFragment();
    const maxChips = 2;
    for (const b of activeBabies.slice(0, maxChips)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'dock-baby-chip' + (expandedSwarm ? ' active' : '');
      chip.dataset.state = b.state || 'thinking';
      chip.title = `${(b.label || 'agent').toLowerCase()} · click inspect · shift+click list · right-click dismiss`;
      const dot = document.createElement('span');
      dot.className = 'dock-baby-dot';
      dot.style.backgroundColor = pickBabyAccentColor(b.id || b.label || 'worker');
      const name = document.createElement('span');
      name.className = 'dock-baby-name';
      name.textContent = (b.label || b.role || 'agent').toLowerCase();
      chip.append(dot, name);
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!e.shiftKey && b.id && window.mukaOverlay?.openAgentWindow) {
          fireIpc(window.mukaOverlay.openAgentWindow(b.id));
          return;
        }
        expandedWorkId = null;
        expandedSwarm = !expandedSwarm;
        lastExpandSig = '';
        lastBabiesSig = '';
        render();
      });
      chip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (b.id) fireIpc(window.mukaOverlay?.dismissBaby?.(b.id));
      });
      bFrag.appendChild(chip);
    }
    if (activeBabies.length > maxChips) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'dock-baby-more';
      more.textContent = `+${activeBabies.length - maxChips}`;
      more.title = 'view all active swarm workers';
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        expandedWorkId = null;
        expandedSwarm = !expandedSwarm;
        lastExpandSig = '';
        lastBabiesSig = '';
        render();
      });
      bFrag.appendChild(more);
    } else if (activeBabies.length === 0 && dismissedCount > 0 && window.mukaOverlay?.respawnBaby) {
      const respawnChip = document.createElement('button');
      respawnChip.type = 'button';
      respawnChip.className = 'dock-baby-more';
      respawnChip.textContent = `⋔ +${dismissedCount}`;
      respawnChip.title = `respawn ${dismissedCount} dismissed ${dismissedCount === 1 ? 'copy' : 'copies'}`;
      respawnChip.addEventListener('click', (e) => {
        e.stopPropagation();
        fireIpc(window.mukaOverlay?.respawnBaby?.());
      });
      bFrag.appendChild(respawnChip);
    }
    babiesEl.replaceChildren(bFrag);
  }

  footerBottomEl.hidden = pillsEl.childElementCount === 0 && babiesEl.childElementCount === 0;
}

cardEl.addEventListener('click', () => {
  fireIpc(window.mukaOverlay?.focusAntigravity());
});

mascotEl.addEventListener('click', (e) => {
  e.stopPropagation();
  fireIpc(window.mukaOverlay?.pet('nene'));
});

focusBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  focusMode = !focusMode;
  latestPrefs = { ...latestPrefs, focusMode };
  if (focusMode) {
    expandedWorkId = null;
    expandedSwarm = false;
  }
  render();
  fireIpc(window.mukaOverlay?.setPrefs({ focusMode }));
});

disableDockBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  latestPrefs = { ...latestPrefs, dockEnabled: false };
  fireIpc(window.mukaOverlay?.setPrefs({ dockEnabled: false }));
});

expandEl.addEventListener('click', (e) => {
  e.stopPropagation();
});

window.mukaOverlay?.onState((snap) => {
  latestSnap = snap;
  if (typeof snap.gitDirtyCount === 'number' && Number.isFinite(snap.gitDirtyCount)) {
    gitDirtyCount = Math.max(0, Math.floor(snap.gitDirtyCount));
  }
  render();
});

window.mukaOverlay?.onGitDirty?.((payload) => {
  const n = Number(payload?.count);
  gitDirtyCount = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  render();
});

window.mukaOverlay?.onDockPulse?.(() => {
  triggerDockPulse();
});

window.mukaOverlay?.onPrefsChanged((prefs) => {
  if (!prefs) return;
  latestPrefs = { ...latestPrefs, ...prefs };
  focusMode = Boolean(prefs.focusMode);
  narrationMode = prefs.narration === 'cozy' ? 'cozy' : 'dev';
  applyPaperTheme(prefs.paperTheme);
  if (focusMode) {
    expandedWorkId = null;
    expandedSwarm = false;
  }
  syncPortraitAppearance();
  render();
});

window.mukaOverlay?.onSprintEvent?.((ev) => {
  if (!ev) return;
  latestPrefs = {
    ...latestPrefs,
    ...(typeof ev.endsAt === 'number' ? { sprintEndsAt: ev.endsAt } : {}),
    ...(typeof ev.pausedRemainingMs === 'number' ? { sprintPausedRemainingMs: ev.pausedRemainingMs } : {}),
    ...(ev.phase ? { sprintPhase: ev.phase } : {}),
  };
  syncSprintPill();
  syncPortraitAppearance();
});

window.mukaOverlay?.onDockEnter(() => {
  if (dockExitTimer !== null) {
    window.clearTimeout(dockExitTimer);
    dockExitTimer = null;
  }
  cardEl.classList.remove('exiting');
  cardEl.classList.remove('entering');
  void cardEl.offsetWidth;
  cardEl.classList.add('entering');
});

window.mukaOverlay?.onDockExit(() => {
  if (dockExitTimer !== null) {
    window.clearTimeout(dockExitTimer);
    dockExitTimer = null;
  }
  cardEl.classList.remove('entering');
  cardEl.classList.add('exiting');
  dockExitTimer = window.setTimeout(() => {
    dockExitTimer = null;
    window.mukaOverlay?.ackDockExit();
  }, 165);
});

window.mukaOverlay?.getPrefs().then((p) => {
  if (p) {
    latestPrefs = { ...latestPrefs, ...p };
    focusMode = Boolean(p.focusMode);
    narrationMode = p.narration === 'cozy' ? 'cozy' : 'dev';
    applyPaperTheme(p.paperTheme);
    syncPortraitAppearance();
    render();
  }
}).catch(() => {});

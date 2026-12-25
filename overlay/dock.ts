import { cardTitle, collapseDiff } from '../server/work-items.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import { STATE_GLYPH, UI_ICONS, type MascotStateId } from '../ui-shared/icons.ts';
import { narrateDetail, type NarrationMode } from './actor/lines.ts';
import type { MicroNote } from './actor/types.ts';
import { STATE_LABELS } from './bubble-copy.ts';
import { mountDockPortrait, type DockPortraitOutfit } from './dock-portrait.ts';
import { formatLongRunningBadge } from './momentum.mjs';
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

interface DockBaby {
  label: string;
  phase: string;
  state: string;
}

interface DockSnapshot {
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
  babies?: Record<string, DockBaby>;
}

interface DockPrefs {
  focusMode: boolean;
  dockEnabled: boolean;
  outfit?: DockPortraitOutfit;
  paperTheme?: string;
  narration?: NarrationMode;
}

interface DockApi {
  pet: (target: 'nene' | 'muka') => Promise<DockSnapshot>;
  focusAntigravity: () => Promise<boolean>;
  openFile?: (target: OpenFileRequest) => Promise<{ ok: boolean; line?: number; error?: string }>;
  getPrefs: () => Promise<DockPrefs>;
  setPrefs: (patch: Partial<DockPrefs>) => Promise<DockPrefs>;
  ackDockExit: () => void;
  onState: (cb: (snap: DockSnapshot) => void) => () => void;
  onPrefsChanged: (cb: (prefs: DockPrefs) => void) => () => void;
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
const levelEl = document.getElementById('dock-level') as HTMLElement;
const focusBtn = document.getElementById('dock-focus-btn') as HTMLButtonElement;
const reasonEl = document.getElementById('dock-reason') as HTMLElement;
const tickerEl = document.getElementById('dock-ticker') as HTMLElement;
const expandEl = document.getElementById('dock-expand') as HTMLElement;
const dotsEl = document.getElementById('dock-dots') as HTMLElement;
const babiesEl = document.getElementById('dock-babies') as HTMLElement;
const footerEl = dotsEl.parentElement as HTMLElement;
const pillsEl = document.createElement('div');
pillsEl.className = 'dock-pills';
footerEl.insertBefore(pillsEl, babiesEl);

focusBtn.innerHTML = UI_ICONS.focus;

let focusMode = false;
let narrationMode: NarrationMode = 'dev';
let gitDirtyCount = 0;
let latestSnap: DockSnapshot | null = null;
let expandedWorkId: string | null = null;
let dockExitTimer: number | null = null;
let pulseTimer: number | null = null;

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
window.addEventListener('beforeunload', () => portrait.destroy());

function renderExpandedDiff(items: WorkItem[]) {
  if (focusMode || !expandedWorkId) {
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
    return;
  }
  const item = items.find((w) => w.id === expandedWorkId);
  if (!item) {
    expandedWorkId = null;
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
    return;
  }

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
      void window.mukaOverlay?.openFile?.({
        filePath: item.fullPath!,
        line: item.line,
        matchLine: item.matchLine,
      });
    });
    bar.appendChild(openBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dock-expand-close';
  closeBtn.textContent = '×';
  closeBtn.title = 'Collapse diff';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    expandedWorkId = null;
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

  const stateKey = (snap.state || 'idle') as MascotStateId;
  const longBadge = !focusMode ? formatLongRunningBadge(snap.longRunningMs ?? 0) : '';
  cardEl.dataset.state = stateKey;
  cardEl.dataset.approval = snap.awaitingApproval ? 'true' : 'false';
  cardEl.dataset.longRunning = longBadge ? 'true' : 'false';
  glyphEl.textContent = STATE_GLYPH[stateKey] || '·';
  tagEl.textContent = snap.awaitingApproval
    ? COPY.approvalHead
    : STATE_LABELS[stateKey] || stateKey;
  levelEl.textContent = `lv ${snap.stats?.level || 1}`;
  focusBtn.setAttribute('aria-pressed', String(focusMode));

  portrait.setState(stateKey);

  if (focusMode) {
    reasonEl.textContent = COPY.dockFocus;
    tickerEl.replaceChildren();
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
  } else {
    const rawReason = snap.reasoning || snap.detail || COPY.dockIdle;
    reasonEl.textContent =
      narrationMode === 'cozy'
        ? narrateDetail('cozy', stateKey, rawReason, snap.tool || '')
        : rawReason;

    const merged = [...(snap.work || []), ...(snap.commands || [])].sort(
      (a, b) => (b.ts || 0) - (a.ts || 0)
    );
    const items = snap.lockedIn ? merged.slice(0, 3) : [];
    const recentFiles = Array.isArray(snap.recentFiles) ? snap.recentFiles.slice(0, 3) : [];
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
          expandedWorkId = expandedWorkId === item.id ? null : item.id;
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
            void window.mukaOverlay?.openFile?.({
              filePath: item.fullPath!,
              line: item.line,
              matchLine: item.matchLine,
            });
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
          void window.mukaOverlay?.openFile?.({
            filePath: rf.fullPath,
            line: rf.line,
            matchLine: rf.matchLine,
          });
        });
        frag.appendChild(btn);
      }
    }
    tickerEl.replaceChildren(frag);
    renderExpandedDiff(merged);
  }

  // Turn progress dots (max 12 dots + "+N")
  const dots = Array.isArray(snap.turnDots) ? snap.turnDots : [];
  const dFrag = document.createDocumentFragment();
  const visibleDots = dots.slice(0, 12);
  for (const d of visibleDots) {
    if (!d || typeof d !== 'object') continue;
    const dot = document.createElement('span');
    dot.className = d.error ? 'turn-dot err' : 'turn-dot';
    dFrag.appendChild(dot);
  }
  if (dots.length > 12) {
    const more = document.createElement('span');
    more.className = 'turn-more';
    more.textContent = `+${dots.length - 12}`;
    dFrag.appendChild(more);
  }
  dotsEl.replaceChildren(dFrag);

  // Compact footer badges: long-running command, git uncommitted count, and micro-notes summary
  const pFrag = document.createDocumentFragment();
  if (!focusMode) {
    if (longBadge) {
      const lrEl = document.createElement('span');
      lrEl.className = 'dock-pill dock-long-badge';
      lrEl.textContent = longBadge;
      lrEl.title = 'long-running command in progress';
      pFrag.appendChild(lrEl);
    }
    const dirtyCount =
      typeof snap.gitDirtyCount === 'number' && Number.isFinite(snap.gitDirtyCount)
        ? snap.gitDirtyCount
        : gitDirtyCount;
    if (dirtyCount > 0) {
      const dirtyEl = document.createElement('span');
      dirtyEl.className = 'dock-pill dock-dirty-pill';
      dirtyEl.textContent = `${dirtyCount} uncommitted`;
      dirtyEl.title = `${dirtyCount} uncommitted git changes`;
      pFrag.appendChild(dirtyEl);
    }
    const notes = Array.isArray(snap.notes) ? snap.notes : [];
    if (notes.length > 0) {
      const openNotes = notes.filter((n) => n && !n.done);
      const doneCount = notes.length - openNotes.length;
      const notesEl = document.createElement('span');
      notesEl.className = 'dock-pill dock-notes-pill';
      notesEl.textContent =
        openNotes.length > 0
          ? `${openNotes.length} todo`
          : `${doneCount}/${notes.length} done`;
      notesEl.title = notes.map((n) => `${n.done ? '[x]' : '[ ]'} ${n.text}`).join('\n');
      pFrag.appendChild(notesEl);
    }
  }
  pillsEl.replaceChildren(pFrag);

  // Away baby Mukas (max 6 icons with state dot + "+N")
  const awayBabies = Object.values(snap.babies || {}).filter(
    (b) => b && b.phase !== 'home'
  );
  const bFrag = document.createDocumentFragment();
  for (const b of awayBabies.slice(0, 6)) {
    const badge = document.createElement('span');
    badge.className = 'dock-baby';
    badge.dataset.state = b.state || 'thinking';
    badge.title = `${b.label || 'agent'} · ${b.state || 'working'}`;
    const dot = document.createElement('span');
    dot.className = 'dock-baby-dot';
    badge.appendChild(dot);
    bFrag.appendChild(badge);
  }
  if (awayBabies.length > 6) {
    const more = document.createElement('span');
    more.className = 'dock-baby-more';
    more.textContent = `+${awayBabies.length - 6}`;
    bFrag.appendChild(more);
  }
  babiesEl.replaceChildren(bFrag);
}

// Click dock background -> focus Antigravity
cardEl.addEventListener('click', () => {
  window.mukaOverlay?.focusAntigravity();
});

mascotEl.addEventListener('click', (e) => {
  e.stopPropagation();
  window.mukaOverlay?.pet('nene');
});

focusBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  focusMode = !focusMode;
  if (focusMode) expandedWorkId = null;
  render();
  await window.mukaOverlay?.setPrefs({ focusMode });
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
  focusMode = Boolean(prefs?.focusMode);
  narrationMode = prefs?.narration === 'cozy' ? 'cozy' : 'dev';
  applyPaperTheme(prefs?.paperTheme);
  if (focusMode) expandedWorkId = null;
  portrait.setOutfit(prefs?.outfit);
  render();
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
    focusMode = Boolean(p.focusMode);
    narrationMode = p.narration === 'cozy' ? 'cozy' : 'dev';
    applyPaperTheme(p.paperTheme);
    portrait.setOutfit(p.outfit);
    render();
  }
});


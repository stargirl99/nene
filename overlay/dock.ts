import { cardTitle, collapseDiff } from '../server/work-items.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import { STATE_GLYPH, UI_ICONS, type MascotStateId } from '../ui-shared/icons.ts';
import { STATE_LABELS } from './bubble-copy.ts';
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
  stats: { level: number; affection: number; energy: number };
  work?: WorkItem[];
  commands?: WorkItem[];
  recentFiles?: RecentFileItem[];
  turnDots?: TurnDot[];
  babies?: Record<string, DockBaby>;
}

interface DockPrefs {
  focusMode: boolean;
  dockEnabled: boolean;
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

focusBtn.innerHTML = UI_ICONS.focus;

let focusMode = false;
let latestSnap: DockSnapshot | null = null;
let expandedWorkId: string | null = null;
let dockExitTimer: number | null = null;

// Compact mini Nene & Muka SVG (0.55x scale state-reactive portrait)
mascotEl.innerHTML = `
  <svg viewBox="0 0 130 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="dk-hair" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#363B50"/>
        <stop offset="100%" stop-color="#1A1D29"/>
      </linearGradient>
      <linearGradient id="dk-hoodie" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3A3E50"/>
        <stop offset="100%" stop-color="#262A38"/>
      </linearGradient>
      <linearGradient id="dk-iris" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#76492B"/>
        <stop offset="55%" stop-color="#C98A49"/>
        <stop offset="100%" stop-color="#E7B973"/>
      </linearGradient>
    </defs>
    <g id="dk-root">
      <path d="M31 54 C25 76, 26 98, 36 108 C47 113, 83 113, 94 108 C104 98, 105 76, 99 54 C94 24, 36 24, 31 54 Z"
            fill="url(#dk-hair)" stroke="#141620" stroke-width="2.4"/>
      <path d="M40 94 C31 102, 28 122, 32 136 L98 136 C102 122, 99 102, 90 94 C80 89, 50 89, 40 94 Z"
            fill="url(#dk-hoodie)" stroke="#141620" stroke-width="2.4"/>
      <path d="M56 93 Q65 103 74 93 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.5"/>
      <g id="dk-hp-on" visibility="hidden">
        <path d="M28 56 C28 18, 102 18, 102 56" fill="none" stroke="#3F4457" stroke-width="5.5" stroke-linecap="round"/>
        <rect x="20" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2"/>
        <rect x="99" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2"/>
        <rect x="23" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
        <rect x="103.5" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
      </g>
      <path d="M34 54 C34 30, 96 30, 96 54 C96 76, 87 90, 65 91 C43 90, 34 76, 34 54 Z"
            fill="#FDECE1" stroke="#141620" stroke-width="2.2"/>
      <ellipse cx="45" cy="73" rx="6.5" ry="3.2" fill="#DF887C" opacity="0.65"/>
      <ellipse cx="85" cy="73" rx="6.5" ry="3.2" fill="#DF887C" opacity="0.65"/>
      <g id="dk-eyes-default">
        <ellipse cx="51" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
        <ellipse cx="79" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
        <ellipse cx="51.4" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
        <ellipse cx="51.4" cy="63.4" rx="3" ry="3.6" fill="#231917"/>
        <circle cx="49" cy="60.4" r="2" fill="#FFF"/>
        <ellipse cx="78.6" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
        <ellipse cx="78.6" cy="63.4" rx="3" ry="3.6" fill="#231917"/>
        <circle cx="76" cy="60.4" r="2" fill="#FFF"/>
        <path d="M42 60 Q51 52 59 59" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M71 59 Q79 52 88 60" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <g id="dk-eyes-happy" visibility="hidden">
        <path d="M44 65 Q51 56 58 65" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M72 65 Q79 56 86 65" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <g id="dk-eyes-error" visibility="hidden">
        <path d="M45 59 L56 64 L45 69" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M85 59 L74 64 L85 69" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
      </g>
      <g id="dk-eyes-sleep" visibility="hidden">
        <path d="M44 64 Q51 70 58 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
        <path d="M72 64 Q79 70 86 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
      </g>
      <g id="dk-glasses" visibility="hidden">
        <circle cx="51" cy="64" r="10.2" fill="none" stroke="#C89E60" stroke-width="1.5"/>
        <circle cx="79" cy="64" r="10.2" fill="none" stroke="#C89E60" stroke-width="1.5"/>
        <path d="M61.2 63 Q65 61 68.8 63" fill="none" stroke="#C89E60" stroke-width="1.4"/>
      </g>
      <path d="M60 78 Q65 82 70 78" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M29 59 C27 24, 47 15, 65 15 C83 15, 103 24, 101 59 C97 46, 89 38, 80 36 C75 48, 72 54, 69 55 C67 46, 65 39, 63 35 C60 47, 57 54, 52 56 C50 47, 48 40, 44 37 C38 45, 34 52, 30 58 Z"
            fill="url(#dk-hair)" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
      <g transform="rotate(-14 84 41)">
        <rect x="78" y="39" width="11" height="2.4" rx="1.2" fill="#D9A45B" stroke="#181620" stroke-width="0.9"/>
      </g>
      <g transform="translate(96, 122)">
        <circle cx="14" cy="4" r="6" fill="#6F4634" stroke="#141620" stroke-width="1.6"/>
        <circle cx="6" cy="5" r="7" fill="#7F513D" stroke="#141620" stroke-width="1.6"/>
        <circle cx="-3" cy="2" r="8" fill="#8C5B44" stroke="#141620" stroke-width="1.8"/>
        <circle cx="-5.5" cy="1.5" r="1.4" fill="#18151C"/>
        <circle cx="-0.5" cy="1.5" r="1.4" fill="#18151C"/>
        <path d="M-5 -5 Q-8 -11 -11 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M0 -5 Q3 -11 6 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
      </g>
    </g>
  </svg>
`;

const hpOn = mascotEl.querySelector('#dk-hp-on') as SVGGElement;
const glasses = mascotEl.querySelector('#dk-glasses') as SVGGElement;
const eyesDefault = mascotEl.querySelector('#dk-eyes-default') as SVGGElement;
const eyesHappy = mascotEl.querySelector('#dk-eyes-happy') as SVGGElement;
const eyesError = mascotEl.querySelector('#dk-eyes-error') as SVGGElement;
const eyesSleep = mascotEl.querySelector('#dk-eyes-sleep') as SVGGElement;

function renderMascotState(state: string) {
  const active = ['thinking', 'coding', 'running', 'analyzing', 'browsing', 'delegating'].includes(state);
  hpOn.setAttribute('visibility', active ? 'visible' : 'hidden');
  glasses.setAttribute('visibility', state === 'reading' || state === 'analyzing' ? 'visible' : 'hidden');

  const mode =
    state === 'celebrating'
      ? 'happy'
      : state === 'error'
        ? 'error'
        : state === 'sleeping'
          ? 'sleep'
          : 'default';
  eyesDefault.setAttribute('visibility', mode === 'default' ? 'visible' : 'hidden');
  eyesHappy.setAttribute('visibility', mode === 'happy' ? 'visible' : 'hidden');
  eyesError.setAttribute('visibility', mode === 'error' ? 'visible' : 'hidden');
  eyesSleep.setAttribute('visibility', mode === 'sleep' ? 'visible' : 'hidden');
}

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
  cardEl.dataset.state = stateKey;
  cardEl.dataset.approval = snap.awaitingApproval ? 'true' : 'false';
  glyphEl.textContent = STATE_GLYPH[stateKey] || '·';
  tagEl.textContent = snap.awaitingApproval
    ? COPY.approvalHead
    : STATE_LABELS[stateKey] || stateKey;
  levelEl.textContent = `lv ${snap.stats?.level || 1}`;
  focusBtn.setAttribute('aria-pressed', String(focusMode));

  renderMascotState(stateKey);

  if (focusMode) {
    reasonEl.textContent = COPY.dockFocus;
    tickerEl.replaceChildren();
    cardEl.classList.remove('showing-diff');
    expandEl.hidden = true;
  } else {
    reasonEl.textContent = snap.reasoning || snap.detail || COPY.dockIdle;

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
  render();
});

window.mukaOverlay?.onPrefsChanged((prefs) => {
  focusMode = Boolean(prefs?.focusMode);
  if (focusMode) expandedWorkId = null;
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
    render();
  }
});


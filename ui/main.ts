import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { cardTitle, collapseDiff } from '../server/work-items.mjs';
import { listStickers } from '../server/stickers.mjs';
import {
  CATALOG,
  isItemUnlocked,
  paperThemeForItem,
} from '../overlay/wardrobe.mjs';
import { narrateDetail } from '../overlay/actor/lines.ts';
import {
  formatFileLabel,
  formatHeaderMeta,
  type FileTarget,
  type OpenFileRequest,
  type WorkItem,
} from '../overlay/work-card-helpers.ts';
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
  desk?: string | null;
  mukaSkin?: string | null;
}

interface SafePrefs {
  focusMode: boolean;
  sprintEndsAt: number;
  sprintPreset: 15 | 25 | 50;
  sprintPhase: 'focus' | 'break';
  paperTheme: string;
  narration: 'dev' | 'cozy';
  outfit: SidePaneOutfit;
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

interface SnackInfo {
  id: string;
  label: string;
  cost: number;
  energy: number;
  affection: number;
}

interface PetSnapshot {
  now: number;
  names: { girl: string; pet: string };
  state: MascotState;
  detail: string;
  reasoning?: string;
  tool: string;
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
  closetBtn: document.getElementById('toggle-closet') as HTMLButtonElement,
  compactBtn: document.getElementById('toggle-compact') as HTMLButtonElement,
  previewBtn: document.getElementById('toggle-preview') as HTMLButtonElement,
  previewBar: document.getElementById('preview-bar') as HTMLElement,
  previewChips: document.getElementById('preview-chips') as HTMLElement,
  sprintBar: document.getElementById('sprint-bar') as HTMLElement,
  sprintCountdown: document.getElementById('sprint-countdown') as HTMLElement,
  btnSprintToggle: document.getElementById('btn-sprint-toggle') as HTMLButtonElement,
  btnSprintBreak: document.getElementById('btn-sprint-break') as HTMLButtonElement,
  closetDrawer: document.getElementById('closet-drawer') as HTMLElement,
  closetGrid: document.getElementById('closet-grid') as HTMLElement,
  narrationBtn: document.getElementById('toggle-narration') as HTMLButtonElement,
  previewIndicator: document.getElementById('preview-indicator') as HTMLElement,
  exitPreviewBtn: document.getElementById('exit-preview') as HTMLButtonElement,
  meterAffection: document.getElementById('meter-affection') as HTMLElement,
  valAffection: document.getElementById('val-affection') as HTMLElement,
  meterEnergy: document.getElementById('meter-energy') as HTMLElement,
  valEnergy: document.getElementById('val-energy') as HTMLElement,
  meterXp: document.getElementById('meter-xp') as HTMLElement,
  valXp: document.getElementById('val-xp') as HTMLElement,
  btnPetNene: document.getElementById('btn-pet-nene') as HTMLButtonElement,
  btnPetMuka: document.getElementById('btn-pet-muka') as HTMLButtonElement,
  notesList: document.getElementById('notes-list') as HTMLElement,
  noteForm: document.getElementById('note-form') as HTMLFormElement,
  noteInput: document.getElementById('note-input') as HTMLInputElement,
  noteAddBtn: document.getElementById('note-add-btn') as HTMLButtonElement,
  statSummary: document.getElementById('stat-summary') as HTMLElement,
  folderTabs: document.querySelector('.folder-tabs') as HTMLElement,
  tabLog: document.getElementById('tab-log') as HTMLButtonElement,
  tabWork: document.getElementById('tab-work') as HTMLButtonElement,
  tabCommands: document.getElementById('tab-commands') as HTMLButtonElement,
  tabTurn: document.getElementById('tab-turn') as HTMLButtonElement,
  tabDiary: document.getElementById('tab-diary') as HTMLButtonElement,
  activityPane: document.getElementById('activity-pane') as HTMLElement,
  activityLog: document.getElementById('activity-log') as HTMLElement,
  workFeed: document.getElementById('work-feed') as HTMLElement,
  commandsFeed: document.getElementById('commands-feed') as HTMLElement,
  turnFeed: document.getElementById('turn-feed') as HTMLElement,
  diaryFeed: document.getElementById('diary-feed') as HTMLElement,
};

// Mount hand-drawn SVG icons and star cost labels on header buttons and snack shelf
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
type ClosetCategory = 'wear' | 'desk' | 'muka' | 'paper';

let transportMode: 'none' | 'mcp' | 'http' = 'none';
let activeTab: TabId = 'log';
let activeClosetCat: ClosetCategory = 'wear';
let selectedDiaryDate = '';
let pinned = true;
let pollInFlight = false;
let lastState: MascotState = 'idle';
let lastReactionTs = 0;
let currentPreview: MascotState | null = null;
let latestStars: number | null = null;
let latestLevel = 1;
let latestOwnedItems: string[] = [];
let latestBadges: string[] = [];
let currentPrefs: SafePrefs = {
  focusMode: false,
  sprintEndsAt: 0,
  sprintPreset: 25,
  sprintPhase: 'focus',
  paperTheme: 'default',
  narration: 'dev',
  outfit: { head: null, neck: null, muka: null, hoodie: null, desk: null, mukaSkin: null },
};
let lastLogSignature = '';
let lastWorkSignature = '';
let lastCommandsSignature = '';
let lastNotesSignature = '';
let lastClosetSignature = '';
let lastBadgesSignature = '';
let lastTurnSignature = '';
let lastOutfitSignature = '';
let diaryReqSeq = 0;
const expandedCmdIds = new Set<string>();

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

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function syncSprintUi() {
  const now = Date.now();
  const active = currentPrefs.sprintEndsAt > now;
  const remaining = active ? currentPrefs.sprintEndsAt - now : 0;

  for (const btn of presetButtons) {
    const presetVal = Number(btn.dataset.preset);
    btn.classList.toggle('active', presetVal === currentPrefs.sprintPreset);
  }

  if (active) {
    const text = formatCountdown(remaining);
    el.sprintBadge.hidden = false;
    el.sprintBadge.textContent = currentPrefs.sprintPhase === 'break' ? `brk ${text}` : text;
    el.sprintCountdown.textContent =
      currentPrefs.sprintPhase === 'break' ? `break · ${text}` : `focus · ${text}`;
    el.btnSprintToggle.textContent = 'end';
    el.btnSprintBreak.hidden = currentPrefs.sprintPhase === 'break';
  } else {
    el.sprintBadge.hidden = true;
    el.sprintBadge.textContent = '';
    el.sprintCountdown.textContent = `${currentPrefs.sprintPreset}m ready`;
    el.btnSprintToggle.textContent = `start ${currentPrefs.sprintPreset}m`;
    el.btnSprintBreak.hidden = false;
  }
}

function syncPrefsUi() {
  el.focusBtn.setAttribute('aria-pressed', String(currentPrefs.focusMode));
  el.narrationBtn.textContent = currentPrefs.narration === 'cozy' ? 'cozy' : 'dev';
  el.narrationBtn.setAttribute('aria-pressed', String(currentPrefs.narration === 'cozy'));
  applyPaperTheme(currentPrefs.paperTheme);
  syncSprintUi();
}

function closetItemsForCategory(cat: ClosetCategory) {
  if (cat === 'desk') return CATALOG.filter((item) => item.slot === 'desk');
  if (cat === 'muka') return CATALOG.filter((item) => item.slot === 'mukaSkin');
  if (cat === 'paper') return CATALOG.filter((item) => item.slot === 'theme');
  return CATALOG.filter((item) =>
    item.slot === 'head' || item.slot === 'neck' || item.slot === 'hoodie' || item.slot === 'muka'
  );
}

function renderClosetGrid() {
  const items = closetItemsForCategory(activeClosetCat);
  const sig = [
    activeClosetCat,
    latestLevel,
    latestStars ?? '',
    latestOwnedItems.join(','),
    currentPrefs.paperTheme,
    JSON.stringify(currentPrefs.outfit),
  ].join('|');
  if (sig === lastClosetSignature) return;
  lastClosetSignature = sig;

  const frag = document.createDocumentFragment();
  for (const item of items) {
    const unlockedItem = isItemUnlocked(item, latestLevel, latestOwnedItems);
    const canBuy = !unlockedItem && latestStars !== null && latestStars >= item.price;
    const locked = !unlockedItem && !canBuy;
    const isTheme = item.slot === 'theme';
    const equipped = isTheme
      ? currentPrefs.paperTheme === paperThemeForItem(item.id)
      : currentPrefs.outfit[item.slot as keyof SidePaneOutfit] === item.id;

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

    const label = document.createElement('span');
    label.className = 'closet-swatch-label';
    label.textContent = item.label.toLowerCase();

    const hint = document.createElement('span');
    hint.className = 'closet-swatch-hint';
    if (equipped) {
      hint.textContent = 'on';
    } else if (unlockedItem) {
      hint.textContent = isTheme ? 'use' : 'wear';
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

function renderNotesStrip(notes: NoteItem[]) {
  const sig = notes.map((n) => `${n.id}:${n.done ? 1 : 0}:${n.text}`).join('|');
  if (sig === lastNotesSignature) return;
  lastNotesSignature = sig;

  const activeCount = notes.filter((n) => !n.done).length;
  const full = activeCount >= 3;
  el.noteInput.disabled = full;
  el.noteAddBtn.disabled = full;
  el.noteInput.placeholder = full ? '3 active notes pinned' : 'pin a quick note...';

  if (!notes.length) {
    el.notesList.replaceChildren();
    return;
  }

  const frag = document.createDocumentFragment();
  for (const note of notes) {
    const row = document.createElement('div');
    row.className = 'note-row' + (note.done ? ' is-done' : '');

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

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'note-del';
    delBtn.setAttribute('aria-label', `remove ${note.text}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => {
      void handleRemoveNote(note.id);
    });

    row.append(checkBtn, textSpan, delBtn);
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
      outfit: { ...currentPrefs.outfit, ...(snap.prefs.outfit || {}) },
    };
    syncPrefsUi();
  }

  stage.setState(snap.state);
  const effectiveOutfit = snap.prefs?.outfit ?? snap.outfit;
  if (effectiveOutfit !== undefined) {
    const outfitSig = JSON.stringify(effectiveOutfit ?? null);
    if (outfitSig !== lastOutfitSignature) {
      lastOutfitSignature = outfitSig;
      stage.setOutfit(effectiveOutfit);
    }
  }

  if (snap.state === 'error' && prevState !== 'error') {
    el.stageFrame.classList.remove('shake');
    void el.stageFrame.offsetWidth;
    el.stageFrame.classList.add('shake');
  }

  if (snap.reaction && snap.reaction.ts > lastReactionTs) {
    lastReactionTs = snap.reaction.ts;
    if (!String(snap.reaction.text || '').startsWith('need ')) {
      stage.triggerReaction(snap.reaction.kind);
    }
  }

  el.stageFrame.dataset.state = snap.state;
  el.statusLine.dataset.state = snap.state;
  el.stateGlyph.textContent = STATE_GLYPH[snap.state] || '·';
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
  el.levelPill.textContent = `lv ${snap.stats.level}${starSuffix}`;
  syncSnackShelf(latestStars, snap.snacks);
  if (!el.closetDrawer.hidden) {
    renderClosetGrid();
  }
  renderNotesStrip(Array.isArray(snap.notes) ? snap.notes : []);

  const rawCaption = snap.reaction?.text || snap.reasoning || snap.detail;
  const caption =
    currentPrefs.narration === 'cozy' && !snap.reaction?.text && !snap.isPreview
      ? narrateDetail('cozy', snap.state, rawCaption, snap.tool)
      : rawCaption;
  el.captionText.textContent = caption;
  el.captionText.title = caption;

  el.previewIndicator.hidden = !snap.isPreview;
  syncPreviewChipHighlight();

  // Vitals as Departure Mono pixel tick meters
  const aff = Math.max(0, Math.min(100, Math.round(snap.stats.affection)));
  const eng = Math.max(0, Math.min(100, Math.round(snap.stats.energy)));
  const xpPct = Math.max(0, Math.min(100, Math.round((snap.stats.xp / Math.max(1, snap.stats.nextLevelXp)) * 100)));

  el.meterAffection.textContent = tickMeter(aff);
  el.valAffection.textContent = String(aff);
  el.meterEnergy.textContent = tickMeter(eng);
  el.valEnergy.textContent = String(eng);
  el.meterXp.textContent = tickMeter(xpPct);
  el.valXp.textContent = `${snap.stats.xp}/${snap.stats.nextLevelXp}`;

  // Quiet single-sentence counters summary
  const tCount = snap.stats.tasksCompleted;
  el.statSummary.textContent = `${tCount} ${tCount === 1 ? 'task' : 'tasks'} · ${snap.stats.toolsObserved} tool calls · streak ${snap.stats.streak}`;

  // Activity Log (only repaint DOM when entries change, newest at top)
  const sortedLog = [...snap.log].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const sig = sortedLog.map((item) => `${item.id}:${item.fileTarget ? 1 : 0}`).join('|');
  if (sig !== lastLogSignature) {
    lastLogSignature = sig;
    if (!sortedLog.length) {
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = COPY.logEmpty;
      el.activityLog.replaceChildren(empty);
    } else {
      const frag = document.createDocumentFragment();
      for (const item of sortedLog) {
        const row = document.createElement('div');
        row.className = 'log-item';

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
  }

  const workItems = Array.isArray(snap.work)
    ? [...snap.work].filter((w) => w.kind === 'edit' || w.kind === 'write').sort((a, b) => (b.ts || 0) - (a.ts || 0))
    : [];
  const recentFiles = Array.isArray(snap.recentFiles)
    ? [...snap.recentFiles].sort((a, b) => (b.ts || 0) - (a.ts || 0))
    : [];
  const workSig =
    workItems.map((w) => `${w.id}:${w.fullPath ? 1 : 0}`).join('|') +
    '||' +
    recentFiles.map((f) => `${f.id}:${f.line}`).join('|');
  if (workSig !== lastWorkSignature) {
    lastWorkSignature = workSig;
    renderWorkFeed(workItems, recentFiles);
  }

  const commandItems = Array.isArray(snap.commands)
    ? [...snap.commands].sort((a, b) => (b.ts || 0) - (a.ts || 0))
    : [];
  const cmdSig = commandItems
    .map(
      (c) =>
        `${c.id}:${c.status}:${c.exitCode ?? ''}:${c.durationMs ?? ''}:${c.output?.length ?? 0}:${c.error?.length ?? 0}:${c.errorDigest ?? ''}:${c.errorLoc?.line ?? ''}`
    )
    .join('|');
  if (cmdSig !== lastCommandsSignature) {
    lastCommandsSignature = cmdSig;
    renderCommandsFeed(commandItems);
  }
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
    emptyRow.textContent = item.status === 'running' ? 'running...' : '(no output)';
    body.appendChild(emptyRow);
  }
}

function renderCommandsFeed(items: CommandItem[]) {
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = COPY.commandsEmpty;
    el.commandsFeed.replaceChildren(empty);
    return;
  }

  const activeIds = new Set(items.map((c) => c.id));
  for (const id of Array.from(expandedCmdIds)) {
    if (!activeIds.has(id)) expandedCmdIds.delete(id);
  }

  const frag = document.createDocumentFragment();
  for (const item of items) {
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
  el.commandsFeed.replaceChildren(frag);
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
      app_open_file: '/api/open-file',
      app_buy_item: '/api/buy',
      app_get_prefs: '/api/prefs',
      app_set_prefs: '/api/prefs',
      app_add_note: '/api/notes',
      app_toggle_note: '/api/notes',
      app_remove_note: '/api/notes',
    };
    const url = endpointMap[name];
    if (!url) return undefined;
    try {
      const isGet = name === 'app_get_state' || name === 'app_get_turn' || name === 'app_get_prefs';
      const reqUrl =
        name === 'app_get_diary' && typeof args.date === 'string' && args.date
          ? `${url}?date=${encodeURIComponent(args.date)}`
          : url;
      const method = isGet || name === 'app_get_diary' ? 'GET' : 'POST';
      let payload = args;
      if (name === 'app_add_note') payload = { action: 'add', ...args };
      else if (name === 'app_toggle_note') payload = { action: 'toggle', ...args };
      else if (name === 'app_remove_note') payload = { action: 'remove', ...args };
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
    el.captionText.textContent = snap.reaction.text;
    el.captionText.title = snap.reaction.text;
  }
}

async function handleSetPrefs(patch: Record<string, unknown>) {
  if (transportMode === 'none') {
    currentPrefs = {
      ...currentPrefs,
      ...(patch as Partial<SafePrefs>),
      outfit: {
        ...currentPrefs.outfit,
        ...((patch.outfit as Partial<SidePaneOutfit> | undefined) || {}),
      },
    };
    syncPrefsUi();
    stage.setOutfit(currentPrefs.outfit);
    renderClosetGrid();
    return;
  }
  const snap = await callTool<PetSnapshot>('app_set_prefs', patch);
  if (snap) {
    renderSnapshot(snap);
    renderClosetGrid();
  }
}

async function handleBuyItem(itemId: string) {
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
  const nextVal = currentPrefs.outfit[slot] === item.id ? null : item.id;
  await handleSetPrefs({ outfit: { [slot]: nextVal } });
}

async function handleAddNote(text: string) {
  const clean = text.trim();
  if (!clean || transportMode === 'none') return;
  const snap = await callTool<PetSnapshot>('app_add_note', { text: clean });
  if (snap) renderSnapshot(snap);
}

async function handleToggleNote(id: string) {
  if (!id || transportMode === 'none') return;
  const snap = await callTool<PetSnapshot>('app_toggle_note', { id });
  if (snap) renderSnapshot(snap);
}

async function handleRemoveNote(id: string) {
  if (!id || transportMode === 'none') return;
  const snap = await callTool<PetSnapshot>('app_remove_note', { id });
  if (snap) renderSnapshot(snap);
}

async function handlePreview(state: MascotState | null) {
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
  try {
    const snap = await callTool<PetSnapshot>('app_get_state');
    if (snap) renderSnapshot(snap);
    if (activeTab === 'turn') {
      await loadTurnTab();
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
    loadDiaryTab(select.value);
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
    if (res.day?.commits) dayMetrics.push(`${res.day.commits}c`);
    if (res.day?.sprints) dayMetrics.push(`${res.day.sprints}sp`);
    if (res.day?.testsPassed || res.day?.testsFailed) {
      dayMetrics.push(`${res.day.testsPassed || 0}✓/${res.day.testsFailed || 0}✕`);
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
document.querySelectorAll<HTMLButtonElement>('.snack-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const snackId = btn.dataset.snack;
    if (snackId) handleFeed(snackId);
  });
});

el.compactBtn.addEventListener('click', () => {
  const isCompact = el.shell.classList.toggle('compact');
  el.compactBtn.setAttribute('aria-pressed', String(isCompact));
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

el.btnSprintToggle.addEventListener('click', () => {
  const now = Date.now();
  if (currentPrefs.sprintEndsAt > now) {
    void handleSetPrefs({ sprintEndsAt: 0, sprintPhase: 'focus' });
  } else {
    const mins = currentPrefs.sprintPreset || 25;
    void handleSetPrefs({
      sprintPhase: 'focus',
      sprintEndsAt: now + mins * 60_000,
    });
  }
});

el.btnSprintBreak.addEventListener('click', () => {
  const now = Date.now();
  void handleSetPrefs({
    sprintPhase: 'break',
    sprintEndsAt: now + 5 * 60_000,
  });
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
    renderClosetGrid();
  });
});

el.narrationBtn.addEventListener('click', () => {
  const next = currentPrefs.narration === 'cozy' ? 'dev' : 'cozy';
  void handleSetPrefs({ narration: next });
});

el.noteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = el.noteInput.value.trim();
  if (!val) return;
  el.noteInput.value = '';
  void handleAddNote(val);
});

window.setInterval(() => {
  if (currentPrefs.sprintEndsAt > 0) {
    syncSprintUi();
  }
}, 1000);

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
    window.setInterval(pollState, 900);
    return;
  }

  try {
    await app.connect();
    transportMode = 'mcp';
    applyTheme(app.getHostContext());
    await pollState();
    window.setInterval(pollState, 1200);
  } catch {
    transportMode = 'none';
  }
}

boot();


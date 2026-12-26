import { roleBadgeFor } from './actor/babies.ts';
import { pickBabyAccentColor } from './render/types.ts';
import type { OpenFileRequest } from './work-card-helpers.ts';

interface AgentStep {
  ts: number;
  kind: 'tool' | 'thought' | 'board' | 'error';
  title: string;
  detail?: string;
  filePath?: string;
}

interface AgentTokens {
  input?: number;
  cacheRead?: number;
  output?: number;
  contextUsed?: number;
  contextWindow?: number;
  costUsd?: number;
}

interface AgentDetailPayload {
  id: string;
  label?: string;
  role?: string;
  kind?: 'swarm' | 'subagent';
  model?: string;
  modelLabel?: string;
  workerStatus?: 'working' | 'waiting' | 'done' | 'killed';
  state?: string;
  spawnedAt?: number;
  lastActiveAt?: number;
  detail?: string;
  resultStatus?: 'ok' | 'error';
  dismissed?: boolean;
  active?: boolean;
  tokens?: AgentTokens | null;
  recentSteps?: AgentStep[];
}

interface AgentBridgeApi {
  focusAntigravity?: () => Promise<unknown> | void;
  openFile?: (target: OpenFileRequest) => Promise<unknown> | void;
  dismissBaby?: (id: string) => Promise<unknown> | void;
  respawnBaby?: (id?: string) => Promise<unknown> | void;
  getPrefs?: () => Promise<{ paperTheme?: string } | null>;
  onAgentDetail?: (cb: (detail: AgentDetailPayload) => void) => () => void;
  onPrefsChanged?: (cb: (prefs: { paperTheme?: string } | null) => void) => () => void;
}

const api: AgentBridgeApi | undefined =
  (window as unknown as { mukaOverlay?: AgentBridgeApi; muka?: AgentBridgeApi }).mukaOverlay ||
  (window as unknown as { muka?: AgentBridgeApi }).muka;

const appEl = document.getElementById('agent-app') as HTMLElement;
const dotEl = document.getElementById('agent-dot') as HTMLElement;
const nameEl = document.getElementById('agent-name') as HTMLElement;
const roleEl = document.getElementById('agent-role') as HTMLElement;
const statusEl = document.getElementById('agent-status') as HTMLElement;
const modelEl = document.getElementById('agent-model') as HTMLElement;
const elapsedEl = document.getElementById('agent-elapsed') as HTMLElement;
const summaryEl = document.getElementById('agent-summary') as HTMLElement;
const ctxWrapEl = document.getElementById('agent-ctx-wrap') as HTMLElement;
const ctxFillEl = document.getElementById('agent-ctx-fill') as HTMLElement;
const ctxTextEl = document.getElementById('agent-ctx-text') as HTMLElement;
const tokensEl = document.getElementById('agent-tokens') as HTMLElement;
const costEl = document.getElementById('agent-cost') as HTMLElement;
const focusBtn = document.getElementById('btn-focus-ide') as HTMLButtonElement;
const toggleCopyBtn = document.getElementById('btn-toggle-copy') as HTMLButtonElement;
const stepCountEl = document.getElementById('agent-step-count') as HTMLElement;
const filtersEl = document.getElementById('agent-filters') as HTMLElement | null;
const jumpNewBtn = document.getElementById('agent-jump-new') as HTMLButtonElement | null;
const stepsEl = document.getElementById('agent-steps') as HTMLElement;

type StepFilter = 'all' | 'tool' | 'thought' | 'board' | 'error';

let latestDetail: AgentDetailPayload | null = null;
let activeFilter: StepFilter = 'all';
let lastAgentId = '';
let lastStepsSig = '';
let seenStepCount = 0;
let unseenNewCount = 0;
let elapsedTimer: number | null = null;

function fireIpc<T>(p: Promise<T> | void | undefined): void {
  if (p && typeof (p as Promise<T>).catch === 'function') {
    (p as Promise<T>).catch(() => {});
  }
}

function copyText(text: string, btn?: HTMLButtonElement): void {
  if (!text) return;
  const finish = () => {
    if (!btn) return;
    btn.textContent = 'copied';
    btn.classList.add('is-copied');
    window.setTimeout(() => {
      btn.textContent = 'copy';
      btn.classList.remove('is-copied');
    }, 1200);
  };
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(finish).catch(() => {});
    return;
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    finish();
  } catch {
    // ignore clipboard fallback failure
  }
}

function syncJumpButton() {
  if (!jumpNewBtn) return;
  if (stepsEl.scrollTop <= 24) {
    unseenNewCount = 0;
    jumpNewBtn.hidden = true;
    return;
  }
  jumpNewBtn.hidden = false;
  jumpNewBtn.textContent = unseenNewCount > 0 ? `↑ ${unseenNewCount} new` : '↑ latest';
}

function applyPaperTheme(theme?: string) {
  const clean = typeof theme === 'string' && theme.trim() ? theme.trim() : 'default';
  if (clean === 'default') {
    delete document.documentElement.dataset.paper;
  } else {
    document.documentElement.dataset.paper = clean;
  }
}

function formatTime(ts?: number): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '--:--:--';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatElapsed(spawnedAt?: number, endAt?: number): string {
  if (typeof spawnedAt !== 'number' || !Number.isFinite(spawnedAt) || spawnedAt <= 0) return '0s';
  const ref = typeof endAt === 'number' && Number.isFinite(endAt) && endAt > spawnedAt ? endAt : Date.now();
  const delta = Math.max(0, ref - spawnedAt);
  if (delta > 48 * 3600_000) return '';
  const sec = Math.floor(delta / 1000);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) {
    const rem = sec % 60;
    return `${mins}m ${rem}s`;
  }
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `${hrs}h ${remM}m`;
}

function formatTokens(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}

function formatUsd(usd?: number): string {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return '';
  if (usd === 0) return '$0.00';
  if (usd < 0.01) return '<$0.01';
  return `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`;
}

function fileBasename(filePath: string): string {
  const parts = String(filePath).split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function updateElapsedTick() {
  if (!latestDetail) return;
  const finished = latestDetail.workerStatus === 'done' || latestDetail.workerStatus === 'killed' || !latestDetail.active;
  const endRef = finished ? latestDetail.lastActiveAt : undefined;
  const text = formatElapsed(latestDetail.spawnedAt, endRef);
  elapsedEl.textContent = text ? `elapsed ${text}` : 'idle';
}

function renderDetail(detail: AgentDetailPayload | null | undefined) {
  if (!detail || !detail.id) return;
  latestDetail = detail;

  const label = (detail.label || detail.role || detail.id).toLowerCase();
  const badge = roleBadgeFor(detail.label || '', detail.role || '');
  const statusKey = detail.dismissed
    ? 'dismissed'
    : detail.resultStatus === 'error'
      ? 'error'
      : detail.workerStatus || detail.state || 'working';

  appEl.dataset.status = statusKey;
  dotEl.style.backgroundColor = pickBabyAccentColor(detail.id || label);
  nameEl.textContent = label;
  nameEl.title = detail.id;
  document.title = `Nene & Muka — ${label}`;

  if (badge && badge !== label) {
    roleEl.hidden = false;
    roleEl.textContent = badge;
  } else {
    roleEl.hidden = true;
  }

  statusEl.dataset.status = statusKey;
  statusEl.textContent = statusKey;

  const modelText = (detail.modelLabel || detail.model || (detail.kind === 'swarm' ? 'swarm worker' : 'subagent')).toLowerCase();
  modelEl.textContent = modelText;
  updateElapsedTick();

  const summary = String(detail.detail || '').trim();
  if (summary) {
    summaryEl.hidden = false;
    summaryEl.textContent = summary;
  } else {
    summaryEl.hidden = true;
  }

  const tok = detail.tokens;
  const ctxWin = typeof tok?.contextWindow === 'number' && tok.contextWindow > 0 ? tok.contextWindow : 0;
  const ctxUsed = typeof tok?.contextUsed === 'number' && tok.contextUsed >= 0 ? tok.contextUsed : 0;
  if (ctxWin > 0) {
    const leftPct = Math.max(0, Math.min(100, Math.round(((ctxWin - ctxUsed) / ctxWin) * 100)));
    ctxWrapEl.hidden = false;
    ctxFillEl.style.width = `${leftPct}%`;
    ctxFillEl.dataset.level = leftPct < 15 ? 'low' : leftPct < 40 ? 'warn' : 'ok';
    ctxTextEl.textContent = `${leftPct}% left`;
    ctxWrapEl.title = `${formatTokens(ctxUsed)} / ${formatTokens(ctxWin)} context tokens`;
  } else {
    ctxWrapEl.hidden = true;
  }

  const totalTok = (tok?.input || 0) + (tok?.cacheRead || 0) + (tok?.output || 0);
  if (totalTok > 0) {
    tokensEl.hidden = false;
    tokensEl.textContent = `${formatTokens(totalTok)} tok`;
    tokensEl.title = `in ${formatTokens(tok?.input)} · cache ${formatTokens(tok?.cacheRead)} · out ${formatTokens(tok?.output)}`;
  } else {
    tokensEl.hidden = true;
  }

  const costText = formatUsd(tok?.costUsd);
  if (costText) {
    costEl.hidden = false;
    costEl.textContent = costText;
    costEl.title = 'estimated api equivalent value';
  } else {
    costEl.hidden = true;
  }

  const canRespawn = Boolean(detail.dismissed) || !detail.active;
  toggleCopyBtn.disabled = false;
  toggleCopyBtn.classList.toggle('danger', !canRespawn);
  toggleCopyBtn.classList.toggle('is-respawn', canRespawn);
  toggleCopyBtn.textContent = canRespawn ? 'respawn copy' : 'dismiss copy';
  toggleCopyBtn.title = canRespawn
    ? 'place this copy back onto the desk'
    : 'dismiss this copy from the desk';

  const allSteps = Array.isArray(detail.recentSteps) ? detail.recentSteps : [];
  const filteredSteps =
    activeFilter === 'all' ? allSteps : allSteps.filter((s) => (s.kind || 'tool') === activeFilter);

  stepCountEl.textContent =
    activeFilter === 'all'
      ? `${allSteps.length} ${allSteps.length === 1 ? 'step' : 'steps'}`
      : `${filteredSteps.length}/${allSteps.length} ${activeFilter}`;

  const stepsSig = `${detail.id}|${activeFilter}|${filteredSteps.map((s) => `${s.ts}:${s.kind}:${s.title}:${s.detail || ''}:${s.filePath || ''}`).join('|')}`;
  if (stepsSig === lastStepsSig) return;

  const sameAgent = detail.id === lastAgentId;
  const deltaNew = sameAgent ? Math.max(0, allSteps.length - seenStepCount) : 0;
  lastAgentId = detail.id;
  seenStepCount = allSteps.length;
  lastStepsSig = stepsSig;

  const wasScrolledDown = sameAgent && stepsEl.scrollTop > 24;
  const prevScrollHeight = stepsEl.scrollHeight;
  const prevScrollTop = stepsEl.scrollTop;

  if (filteredSteps.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'agent-empty';
    empty.textContent =
      allSteps.length === 0
        ? 'waiting for the first step from this copy.'
        : `no ${activeFilter} steps recorded yet.`;
    stepsEl.replaceChildren(empty);
    unseenNewCount = 0;
    syncJumpButton();
    return;
  }

  const frag = document.createDocumentFragment();
  for (const step of [...filteredSteps].reverse()) {
    const row = document.createElement('article');
    row.className = 'step-row';
    row.dataset.kind = step.kind || 'tool';

    const head = document.createElement('div');
    head.className = 'step-head';

    const ts = document.createElement('span');
    ts.className = 'step-ts';
    ts.textContent = formatTime(step.ts);

    const kind = document.createElement('span');
    kind.className = 'step-kind';
    kind.textContent = (step.kind || 'tool').toLowerCase();

    const title = document.createElement('span');
    title.className = 'step-title';
    title.textContent = String(step.title || step.kind || 'step').toLowerCase();
    title.title = step.title || '';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'step-copy-btn';
    copyBtn.textContent = 'copy';
    copyBtn.title = 'copy step details';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const payload = [
        `[${formatTime(step.ts)}] [${step.kind || 'tool'}] ${step.title || ''}`.trim(),
        step.detail || '',
        step.filePath || '',
      ]
        .filter(Boolean)
        .join('\n');
      copyText(payload, copyBtn);
    });

    head.append(ts, kind, title, copyBtn);
    row.appendChild(head);

    if (step.detail) {
      const det = document.createElement('div');
      det.className = 'step-detail';
      det.textContent = step.detail;
      row.appendChild(det);
    }

    if (step.filePath) {
      const fp = step.filePath;
      const baseLabel = `${fileBasename(fp)} ↗`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'step-file-btn';
      btn.textContent = baseLabel;
      btn.title = `open ${fp}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        fireIpc(api?.openFile?.({ filePath: fp }));
        btn.classList.add('is-opened');
        btn.textContent = 'opened';
        window.setTimeout(() => {
          btn.classList.remove('is-opened');
          btn.textContent = baseLabel;
        }, 900);
      });
      row.appendChild(btn);
    }

    frag.appendChild(row);
  }
  stepsEl.replaceChildren(frag);

  if (wasScrolledDown) {
    const heightDelta = Math.max(0, stepsEl.scrollHeight - prevScrollHeight);
    stepsEl.scrollTop = prevScrollTop + heightDelta;
    if (deltaNew > 0) unseenNewCount += deltaNew;
  } else if (!sameAgent) {
    stepsEl.scrollTop = 0;
    unseenNewCount = 0;
  }
  syncJumpButton();
}

filtersEl?.addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.agent-filter-pill') : null;
  const next = target?.dataset.filter as StepFilter | undefined;
  if (!next || next === activeFilter) return;
  activeFilter = next;
  filtersEl.querySelectorAll<HTMLButtonElement>('.agent-filter-pill').forEach((btn) => {
    const isAct = btn.dataset.filter === activeFilter;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-pressed', String(isAct));
  });
  lastStepsSig = '';
  stepsEl.scrollTop = 0;
  unseenNewCount = 0;
  if (latestDetail) renderDetail(latestDetail);
});

stepsEl.addEventListener('scroll', () => {
  syncJumpButton();
});

jumpNewBtn?.addEventListener('click', () => {
  stepsEl.scrollTop = 0;
  unseenNewCount = 0;
  syncJumpButton();
});

focusBtn.addEventListener('click', () => {
  fireIpc(api?.focusAntigravity?.());
});

toggleCopyBtn.addEventListener('click', () => {
  if (!latestDetail?.id) return;
  const canRespawn = Boolean(latestDetail.dismissed) || !latestDetail.active;
  if (canRespawn) {
    fireIpc(api?.respawnBaby?.(latestDetail.id));
  } else {
    fireIpc(api?.dismissBaby?.(latestDetail.id));
  }
});

api?.onAgentDetail?.((payload) => {
  renderDetail(payload);
});

api?.onPrefsChanged?.((prefs) => {
  applyPaperTheme(prefs?.paperTheme);
});

api?.getPrefs?.().then((prefs) => {
  applyPaperTheme(prefs?.paperTheme);
}).catch(() => {});

elapsedTimer = window.setInterval(updateElapsedTick, 1000);
window.addEventListener('beforeunload', () => {
  if (elapsedTimer !== null) window.clearInterval(elapsedTimer);
});

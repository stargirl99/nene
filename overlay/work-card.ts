import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import json from 'highlight.js/lib/languages/json';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import powershell from 'highlight.js/lib/languages/powershell';
import bash from 'highlight.js/lib/languages/bash';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import { collapseDiff } from '../server/work-items.mjs';
import {
  formatHeaderMeta,
  formatWorkCardCopyPayload,
  streamSafeActionLabel,
  trimCardIds,
  type DiffLine,
  type ErrorLocation,
  type OpenFileRequest,
  type WorkItem,
} from './work-card-helpers.ts';

hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('python', python);
hljs.registerLanguage('json', json);
hljs.registerLanguage('css', css);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('plaintext', plaintext);

const MAX_CARDS = 3;
const FADE_MS = 10000;
const RUNNING_CMD_FADE_MS = 25000;
const HIGHLIGHT_CACHE_MAX = 256;

interface CardEntry {
  item: WorkItem;
  el: HTMLElement;
  expanded: boolean;
  hovered: boolean;
  remainingMs: number;
  timerStartedAt: number;
  timerId: number | null;
  openedTimerId: number | null;
}

let stackEl: HTMLElement | null = null;
let streamSafeMode = false;
let openFileHandler: ((target: OpenFileRequest) => void) | null = null;
const entries = new Map<string, CardEntry>();
let order: string[] = [];
const highlightCache = new Map<string, string>();

function canOpenItem(item: WorkItem): boolean {
  return (
    !streamSafeMode &&
    (item.kind === 'edit' || item.kind === 'write' || item.kind === 'read') &&
    Boolean(item.fullPath)
  );
}

export function setWorkStackStreamSafe(on: boolean) {
  streamSafeMode = Boolean(on);
}

function highlightLine(text: string, lang: string): string {
  const safeLang = hljs.getLanguage(lang) ? lang : 'plaintext';
  const cacheKey = `${safeLang}\0${text}`;
  const cached = highlightCache.get(cacheKey);
  if (cached !== undefined) {
    highlightCache.delete(cacheKey);
    highlightCache.set(cacheKey, cached);
    return cached;
  }
  let html: string;
  try {
    html = hljs.highlight(text, { language: safeLang, ignoreIllegals: true }).value;
  } catch {
    html = text.replace(/[&<>]/g, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;'));
  }
  if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
    const oldest = highlightCache.keys().next().value;
    if (oldest !== undefined) highlightCache.delete(oldest);
  }
  highlightCache.set(cacheKey, html);
  return html;
}

function copyToClipboard(text: string): void {
  if (!text) return;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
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
  } catch {
    // ignore clipboard fallback failure
  }
}

function buildBody(item: WorkItem, expanded: boolean, animate = true): HTMLElement {
  const body = document.createElement('div');
  body.className = 'wc-body';

  if (item.kind === 'edit') {
    const rawDiff = Array.isArray(item.diff) ? item.diff : [];
    const lines: DiffLine[] = expanded ? collapseDiff(rawDiff, 4, 40) : collapseDiff(rawDiff, 2, 12);
    const lang = item.lang || 'plaintext';
    let addIdx = 0;

    for (const line of lines) {
      const row = document.createElement('div');
      row.className =
        line.op === '+'
          ? 'wc-line wc-add'
          : line.op === '-'
            ? 'wc-line wc-del'
            : line.op === '…'
              ? 'wc-line wc-sep'
              : 'wc-line wc-ctx';

      if (line.op === '…') {
        row.textContent = '…';
      } else {
        const prefix = document.createElement('span');
        prefix.className = 'wc-op';
        prefix.textContent = line.op;
        const code = document.createElement('span');
        code.className = 'wc-code';
        code.innerHTML = highlightLine(line.text, lang);
        row.append(prefix, code);

        if (animate && line.op === '+' && !expanded) {
          row.classList.add('wc-reveal');
          row.style.animationDelay = `${addIdx * 40}ms`;
          addIdx++;
        }
      }
      body.appendChild(row);
    }
    return body;
  }

  if (item.kind === 'write') {
    const allLines = (item.preview || '').split('\n');
    const visible = expanded ? allLines.slice(0, 40) : allLines.slice(0, 10);
    const lang = item.lang || 'plaintext';

    visible.forEach((line, idx) => {
      const row = document.createElement('div');
      row.className = item.hidden ? 'wc-line wc-ctx' : 'wc-line wc-add';
      const prefix = document.createElement('span');
      prefix.className = 'wc-op';
      prefix.textContent = item.hidden ? ' ' : '+';
      const code = document.createElement('span');
      code.className = 'wc-code';
      code.innerHTML = highlightLine(line, item.hidden ? 'plaintext' : lang);
      row.append(prefix, code);
      if (animate && !item.hidden && !expanded) {
        row.classList.add('wc-reveal');
        row.style.animationDelay = `${idx * 40}ms`;
      }
      body.appendChild(row);
    });

    if ((!expanded && allLines.length > 10) || item.truncated) {
      const sep = document.createElement('div');
      sep.className = 'wc-line wc-sep';
      sep.textContent = item.truncated ? '… [truncated]' : `… +${allLines.length - 10} lines`;
      body.appendChild(sep);
    }
    return body;
  }

  // command card
  const isError = typeof item.exitCode === 'number' && item.exitCode !== 0;
  const errLoc = item.errorLocation ?? item.errorLoc ?? null;
  if (isError && !streamSafeMode) {
    if (item.errorDigest) {
      const digest = document.createElement('div');
      digest.className = 'wc-digest';
      digest.textContent = item.errorDigest;
      body.appendChild(digest);
    }

    if (errLoc && errLoc.file && openFileHandler) {
      const actions = document.createElement('div');
      actions.className = 'wc-err-actions';
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'wc-err-btn wc-jump-btn';
      jumpBtn.textContent = 'jump to error ↗';
      jumpBtn.title = `open ${errLoc.file}:${errLoc.line || 1}`;
      jumpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openFileHandler?.({ filePath: errLoc.file, line: errLoc.line });
      });
      actions.appendChild(jumpBtn);
      body.appendChild(actions);
    }
  }

  const out = item.output || '';
  if (out) {
    const outLines = out.split('\n');
    const visible = expanded ? outLines.slice(-40) : outLines.slice(-8);
    for (const line of visible) {
      const row = document.createElement('div');
      row.className = 'wc-line wc-out';
      row.textContent = line;
      body.appendChild(row);
    }
  } else {
    const row = document.createElement('div');
    row.className = 'wc-line wc-sep';
    row.textContent = typeof item.exitCode === 'number' ? '(no output)' : 'running…';
    body.appendChild(row);
  }
  return body;
}

function buildHeader(item: WorkItem, expanded = false): HTMLElement {
  const meta = formatHeaderMeta(item);
  const head = document.createElement('div');
  head.className = 'wc-head';

  const openable = canOpenItem(item);
  const displayLabel = streamSafeMode ? streamSafeActionLabel(item.kind) : meta.label;
  const label = document.createElement('span');
  label.className = 'wc-file';
  label.textContent = displayLabel;
  label.title = openable ? `open ${displayLabel} in editor` : displayLabel;
  head.appendChild(label);

  if (openable) {
    const cue = document.createElement('span');
    cue.className = 'wc-open-cue';
    cue.textContent = '↗';
    cue.setAttribute('aria-hidden', 'true');
    head.appendChild(cue);
  }

  const right = document.createElement('span');
  right.className = 'wc-meta';
  if (meta.added) {
    const a = document.createElement('span');
    a.className = 'wc-stat-add';
    a.textContent = meta.added;
    right.appendChild(a);
  }
  if (meta.removed) {
    const r = document.createElement('span');
    r.className = 'wc-stat-del';
    r.textContent = meta.removed;
    right.appendChild(r);
  }
  if (meta.badge) {
    const b = document.createElement('span');
    b.className = 'wc-badge';
    if (item.kind === 'command' && typeof item.exitCode === 'number') {
      b.dataset.exit = item.exitCode === 0 ? 'ok' : 'err';
    }
    b.textContent = streamSafeMode && item.kind === 'read' ? 'read' : meta.badge;
    right.appendChild(b);
  }
  if (!streamSafeMode && item.kind !== 'read') {
    const payload = formatWorkCardCopyPayload(item);
    if (payload) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'wc-head-btn wc-copy-btn';
      copyBtn.textContent = 'copy';
      copyBtn.title = `copy ${item.kind} snippet`;
      copyBtn.setAttribute('aria-label', copyBtn.title);
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        copyToClipboard(payload);
        copyBtn.textContent = 'copied';
        copyBtn.classList.add('is-copied');
        window.setTimeout(() => {
          copyBtn.textContent = 'copy';
          copyBtn.classList.remove('is-copied');
        }, 1400);
      });
      right.appendChild(copyBtn);
    }
  }
  if (openable && item.kind !== 'read') {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'wc-toggle';
    toggle.textContent = expanded ? '▴' : '▾';
    toggle.title = expanded ? 'collapse preview' : 'expand preview';
    toggle.setAttribute('aria-label', toggle.title);
    right.appendChild(toggle);
  }
  head.appendChild(right);
  return head;
}

export function renderWorkCard(item: WorkItem, expanded = false): HTMLElement {
  const card = document.createElement('div');
  card.className = 'work-card interactive';
  card.dataset.id = item.id;
  card.dataset.kind = item.kind;
  const openable = canOpenItem(item);
  if (openable) {
    card.classList.add('wc-openable');
    card.title = 'click to open in editor';
  }
  if (expanded && !streamSafeMode && item.kind !== 'read') card.classList.add('expanded');
  if (streamSafeMode || item.kind === 'read') {
    card.append(buildHeader(item, false));
  } else {
    card.append(buildHeader(item, expanded), buildBody(item, expanded, true));
  }
  return card;
}

function clearTimer(entry: CardEntry) {
  if (entry.timerId !== null) {
    window.clearTimeout(entry.timerId);
    entry.timerId = null;
  }
  if (entry.openedTimerId !== null) {
    window.clearTimeout(entry.openedTimerId);
    entry.openedTimerId = null;
  }
}

function removeCard(id: string) {
  const entry = entries.get(id);
  if (!entry) return;
  clearTimer(entry);
  entry.el.classList.add('fading');
  window.setTimeout(() => {
    entry.el.remove();
  }, 220);
  entries.delete(id);
  order = order.filter((k) => k !== id);
}

function scheduleFade(entry: CardEntry) {
  clearTimer(entry);
  if (entry.hovered || entry.expanded) return;
  entry.timerStartedAt = performance.now();
  entry.timerId = window.setTimeout(() => {
    removeCard(entry.item.id);
  }, Math.max(400, entry.remainingMs));
}

function repopulateCard(entry: CardEntry) {
  const openable = canOpenItem(entry.item);
  entry.el.classList.toggle('wc-openable', openable);
  entry.el.classList.toggle('expanded', entry.expanded && !streamSafeMode && entry.item.kind !== 'read');
  if (streamSafeMode || entry.item.kind === 'read') {
    entry.el.replaceChildren(buildHeader(entry.item, false));
  } else {
    entry.el.replaceChildren(buildHeader(entry.item, entry.expanded), buildBody(entry.item, entry.expanded, false));
  }
}

export function mountWorkStack(
  container: HTMLElement,
  opts?: { onOpenFile?: (target: OpenFileRequest) => void }
) {
  stackEl = container;
  openFileHandler = opts?.onOpenFile ?? null;
}

export function pushWorkCard(item: WorkItem) {
  if (!stackEl || !item || !item.id) return;

  const existing = entries.get(item.id);
  if (existing) {
    existing.item = { ...existing.item, ...item };
    existing.remainingMs = FADE_MS;
    repopulateCard(existing);
    scheduleFade(existing);
    return;
  }

  const isPendingCmd = item.kind === 'command' && typeof item.exitCode !== 'number';
  const el = renderWorkCard(item, false);
  const entry: CardEntry = {
    item,
    el,
    expanded: false,
    hovered: false,
    remainingMs: isPendingCmd ? RUNNING_CMD_FADE_MS : FADE_MS,
    timerStartedAt: performance.now(),
    timerId: null,
    openedTimerId: null,
  };

  el.addEventListener('mouseenter', () => {
    entry.hovered = true;
    const elapsed = performance.now() - entry.timerStartedAt;
    entry.remainingMs = Math.max(1500, entry.remainingMs - elapsed);
    clearTimer(entry);
  });

  el.addEventListener('mouseleave', () => {
    entry.hovered = false;
    scheduleFade(entry);
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    const targetEl = e.target instanceof Element ? e.target : null;
    if (targetEl?.closest('.wc-err-btn, .wc-copy-btn')) return;
    const isToggle = Boolean(targetEl?.closest('.wc-toggle'));
    if (!isToggle && canOpenItem(entry.item) && openFileHandler && entry.item.fullPath) {
      openFileHandler({
        filePath: entry.item.fullPath,
        line: entry.item.line,
        matchLine: entry.item.matchLine,
      });
      entry.el.classList.add('wc-opened');
      const cue = entry.el.querySelector('.wc-open-cue');
      if (cue) cue.textContent = 'opened';
      if (entry.openedTimerId !== null) window.clearTimeout(entry.openedTimerId);
      entry.openedTimerId = window.setTimeout(() => {
        entry.openedTimerId = null;
        entry.el.classList.remove('wc-opened');
        const c = entry.el.querySelector('.wc-open-cue');
        if (c) c.textContent = '↗';
      }, 900);
      return;
    }
    if (streamSafeMode || entry.item.kind === 'read') return;
    entry.expanded = !entry.expanded;
    repopulateCard(entry);
    if (!entry.expanded) {
      entry.remainingMs = FADE_MS;
      scheduleFade(entry);
    } else {
      clearTimer(entry);
    }
  });

  entries.set(item.id, entry);
  order = [item.id, ...order];
  stackEl.prepend(el);

  const { keep, evict } = trimCardIds(order, MAX_CARDS);
  order = keep;
  for (const id of evict) {
    removeCard(id);
  }

  scheduleFade(entry);
}

export function updateWorkCardOutput(
  id: string,
  info: {
    exitCode: number;
    output: string;
    item?: WorkItem;
    errorLocation?: ErrorLocation | null;
    errorLoc?: ErrorLocation | null;
    errorDigest?: string | null;
  }
) {
  const errLoc = info.errorLocation ?? info.errorLoc ?? null;
  const entry = entries.get(id);
  if (!entry) {
    if (info.item) {
      pushWorkCard({
        ...info.item,
        exitCode: info.exitCode,
        output: info.output,
        errorLocation: errLoc,
        errorDigest: info.errorDigest ?? null,
      });
    }
    return;
  }
  entry.item = {
    ...entry.item,
    exitCode: info.exitCode,
    output: info.output,
    errorLocation: errLoc,
    errorDigest: info.errorDigest ?? null,
  };
  entry.remainingMs = FADE_MS;
  repopulateCard(entry);
  scheduleFade(entry);
}

export function hasVisibleWorkCards(): boolean {
  return Boolean(stackEl && stackEl.childElementCount > 0);
}

export function settleWorkCards(delayMs = 1800) {
  for (const entry of entries.values()) {
    if (entry.item.kind === 'command' && typeof entry.item.exitCode !== 'number') {
      entry.item = { ...entry.item, exitCode: 0 };
      repopulateCard(entry);
    }
    if (entry.hovered || entry.expanded) continue;
    entry.remainingMs = Math.min(entry.remainingMs, delayMs);
    scheduleFade(entry);
  }
}

export function clearWorkCards(immediate = false) {
  for (const [id, entry] of Array.from(entries.entries())) {
    if (!immediate && (entry.hovered || entry.expanded)) continue;
    clearTimer(entry);
    if (immediate) {
      entry.el.remove();
    } else {
      entry.el.classList.add('fading');
      window.setTimeout(() => {
        entry.el.remove();
      }, 220);
    }
    entries.delete(id);
    order = order.filter((k) => k !== id);
  }
}


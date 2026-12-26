import { cardTitle } from '../server/work-items.mjs';
import { COPY } from '../ui-shared/copy.mjs';
import {
  formatFileLabel,
  type ErrorLocation,
  type FileTarget,
  type OpenFileRequest,
} from './work-card-helpers.ts';

export interface TimelineStep {
  ts: number;
  state: string;
  tool: string;
  reason: string;
  fileTarget?: FileTarget;
  work: {
    kind: string;
    file?: string;
    fullPath?: string;
    line?: number;
    matchLine?: string;
    added?: number;
    removed?: number;
    diff?: Array<{ op: string; text: string }>;
    preview?: string;
    command?: string;
    output?: string;
    exitCode?: number;
    errorLocation?: ErrorLocation | null;
    errorLoc?: ErrorLocation | null;
    errorDigest?: string | null;
  } | null;
  error?: string;
  errorLocation?: ErrorLocation | null;
  errorLoc?: ErrorLocation | null;
  errorDigest?: string | null;
}

function copyText(text: string): void {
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

export interface TimelineOptions {
  streamSafe?: boolean;
  onReplay?: (step: TimelineStep) => void;
  onOpenFile?: (target: OpenFileRequest) => void;
  onClose?: (restoreFocus?: boolean) => void;
}

export interface TimelinePanel {
  el: HTMLElement;
  isOpen(): boolean;
  open(steps: TimelineStep[], anchor: { x: number; y: number }, opts?: TimelineOptions): void;
  update(steps: TimelineStep[]): void;
  close(restoreFocus?: boolean): void;
  destroy(): void;
}

function formatClock(ts: number): string {
  if (!ts) return '--:--';
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function createTimelinePanel(container: HTMLElement): TimelinePanel {
  const el = document.createElement('aside');
  el.className = 'timeline-panel interactive';
  el.hidden = true;
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'This turn timeline');

  const header = document.createElement('div');
  header.className = 'timeline-header';

  const title = document.createElement('span');
  title.className = 'timeline-title';
  title.textContent = 'this turn';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'timeline-close';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close timeline');

  header.append(title, closeBtn);

  const list = document.createElement('div');
  list.className = 'timeline-list';

  el.append(header, list);
  container.appendChild(el);

  let openState = false;
  let currentSteps: TimelineStep[] = [];
  let expandedIndex = -1;
  let focusedIndex = -1;
  let replayingIndex = -1;
  let replayTimer: number | null = null;
  let lastAnchor: { x: number; y: number } = { x: 0, y: 0 };
  let options: TimelineOptions = {};
  let stepButtons: HTMLButtonElement[] = [];

  function clearReplayHighlight() {
    if (replayTimer !== null) {
      window.clearTimeout(replayTimer);
      replayTimer = null;
    }
    replayingIndex = -1;
  }

  function render(preserveScroll = false, restoreFocusIdx = -1): void {
    const prevScroll = preserveScroll ? list.scrollTop : 0;
    list.textContent = '';
    stepButtons = [];

    if (currentSteps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'timeline-empty';
      empty.textContent = COPY.turnEmpty;
      list.appendChild(empty);
      return;
    }

    const ordered = [...currentSteps].reverse();
    ordered.forEach((step, idx) => {
      const row = document.createElement('div');
      row.className = 'timeline-step';
      if (idx === expandedIndex) row.classList.add('is-expanded');
      if (idx === replayingIndex) row.classList.add('is-replaying');
      if (step.state === 'error' || step.error) row.classList.add('is-error');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'timeline-step-btn';

      const meta = document.createElement('div');
      meta.className = 'timeline-step-meta';

      const timeEl = document.createElement('span');
      timeEl.className = 'timeline-time';
      timeEl.textContent = formatClock(step.ts);

      const tagEl = document.createElement('span');
      tagEl.className = `timeline-state state-${step.state}`;
      tagEl.textContent = step.state;

      const toolEl = document.createElement('span');
      toolEl.className = 'timeline-tool';
      toolEl.textContent = step.tool;

      meta.append(timeEl, tagEl);
      if (idx === replayingIndex) {
        const repBadge = document.createElement('span');
        repBadge.className = 'timeline-replay-tag';
        repBadge.textContent = 'replaying';
        meta.appendChild(repBadge);
      }
      meta.appendChild(toolEl);

      const reasonEl = document.createElement('div');
      reasonEl.className = 'timeline-reason';
      reasonEl.textContent = options.streamSafe
        ? step.work
          ? cardTitle(step.work)
          : `${step.state} · ${step.tool}`
        : step.reason;

      btn.append(meta, reasonEl);
      btn.addEventListener('click', () => {
        focusedIndex = idx;
        expandedIndex = expandedIndex === idx ? -1 : idx;
        clearReplayHighlight();
        replayingIndex = idx;
        replayTimer = window.setTimeout(() => {
          replayTimer = null;
          replayingIndex = -1;
          if (openState) render(true);
        }, 3000);
        render(true, idx);
        options.onReplay?.(step);
      });
      stepButtons.push(btn);

      row.appendChild(btn);

      const stepTarget: FileTarget | null = !options.streamSafe
        ? step.fileTarget?.fullPath
          ? step.fileTarget
          : step.work?.fullPath
            ? {
                fullPath: step.work.fullPath,
                file: step.work.file || 'file',
                line: step.work.line || 1,
                matchLine: step.work.matchLine,
              }
            : null
        : null;

      if (stepTarget && options.onOpenFile) {
        const openRow = document.createElement('div');
        openRow.className = 'timeline-open-row';
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'timeline-open-btn';
        const lbl = formatFileLabel(stepTarget.file, stepTarget.line);
        openBtn.textContent = `open ${lbl} ↗`;
        openBtn.title = `open ${stepTarget.fullPath}:${stepTarget.line || 1}`;
        openBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          options.onOpenFile?.({
            filePath: stepTarget.fullPath,
            line: stepTarget.line,
            matchLine: stepTarget.matchLine,
          });
        });
        openRow.appendChild(openBtn);
        row.appendChild(openRow);
      }

      const isErrStep =
        Boolean(step.error) ||
        step.state === 'error' ||
        (step.work?.kind === 'command' && typeof step.work.exitCode === 'number' && step.work.exitCode !== 0);
      const errDigest = step.errorDigest ?? step.work?.errorDigest ?? null;
      const errLoc =
        step.errorLocation ??
        step.errorLoc ??
        step.work?.errorLocation ??
        step.work?.errorLoc ??
        null;

      if (isErrStep && !options.streamSafe) {
        if (errDigest) {
          const digestEl = document.createElement('div');
          digestEl.className = 'timeline-digest';
          digestEl.textContent = errDigest;
          row.appendChild(digestEl);
        }
        const errRow = document.createElement('div');
        errRow.className = 'timeline-err-row';
        if (errLoc && errLoc.file && options.onOpenFile) {
          const jumpBtn = document.createElement('button');
          jumpBtn.type = 'button';
          jumpBtn.className = 'timeline-err-btn';
          jumpBtn.textContent = 'jump to error ↗';
          jumpBtn.title = `open ${errLoc.file}:${errLoc.line || 1}`;
          jumpBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            options.onOpenFile?.({ filePath: errLoc.file, line: errLoc.line });
          });
          errRow.appendChild(jumpBtn);
        }
        const copyPayload = [
          step.work?.command ? `$ ${step.work.command}` : '',
          step.error || '',
          step.work?.output || '',
        ]
          .filter(Boolean)
          .join('\n');
        if (copyPayload) {
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'timeline-err-btn';
          copyBtn.textContent = 'copy';
          copyBtn.title = 'copy error output';
          copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            copyText(copyPayload);
            copyBtn.textContent = 'copied';
            window.setTimeout(() => {
              copyBtn.textContent = 'copy';
            }, 1400);
          });
          errRow.appendChild(copyBtn);
        }
        if (errRow.childElementCount > 0) {
          row.appendChild(errRow);
        }
      }

      if (idx === expandedIndex) {
        const detail = document.createElement('div');
        detail.className = 'timeline-detail';

        if (step.error && !options.streamSafe) {
          const errEl = document.createElement('div');
          errEl.className = 'timeline-error-box';
          errEl.textContent = step.error;
          detail.appendChild(errEl);
        }

        if (step.work) {
          const cardHeader = document.createElement('div');
          cardHeader.className = 'timeline-card-title';
          cardHeader.textContent = cardTitle(step.work);
          detail.appendChild(cardHeader);

          if (!options.streamSafe) {
            const pre = document.createElement('pre');
            pre.className = 'timeline-code';
            if (step.work.kind === 'edit' && Array.isArray(step.work.diff)) {
              pre.textContent = step.work.diff
                .slice(0, 12)
                .map((line) => `${line.op === '…' ? '…' : `${line.op} ${line.text}`}`)
                .join('\n');
            } else if (step.work.kind === 'write' && step.work.preview) {
              pre.textContent = step.work.preview.split('\n').slice(0, 10).join('\n');
            } else if (step.work.kind === 'command') {
              pre.textContent = [step.work.command || '', step.work.output || '']
                .filter(Boolean)
                .join('\n')
                .slice(0, 600);
            }
            if (pre.textContent) {
              detail.appendChild(pre);
            }
          }
        }

        if (!step.error && !step.work) {
          const note = document.createElement('div');
          note.className = 'timeline-no-card';
          note.textContent = 'replaying pose for 3s…';
          detail.appendChild(note);
        }

        row.appendChild(detail);
      }

      list.appendChild(row);
    });
    if (preserveScroll && prevScroll > 0) {
      list.scrollTop = prevScroll;
    }
    if (restoreFocusIdx >= 0 && stepButtons[restoreFocusIdx]) {
      stepButtons[restoreFocusIdx].focus();
    }
  }

  function positionNear(anchor: { x: number; y: number }): void {
    const panelWidth = 340;
    const panelMaxHeight = 380;
    const margin = 12;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    let left = Math.round(anchor.x - panelWidth / 2);
    let top = Math.round(anchor.y - panelMaxHeight - 24);
    if (top < margin) {
      top = Math.round(anchor.y + 16);
    }
    left = Math.max(margin, Math.min(vw - panelWidth - margin, left));
    top = Math.max(margin, Math.min(vh - Math.min(panelMaxHeight, vh - margin * 2) - margin, top));

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  function close(restoreFocus = true): void {
    if (!openState) return;
    openState = false;
    clearReplayHighlight();
    el.hidden = true;
    options.onClose?.(restoreFocus);
  }

  function onResize(): void {
    if (openState) positionNear(lastAnchor);
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (!openState) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (!stepButtons.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (e.key === 'Home') focusedIndex = 0;
      else if (e.key === 'End') focusedIndex = stepButtons.length - 1;
      else if (e.key === 'ArrowDown') focusedIndex = (focusedIndex + 1 + stepButtons.length) % stepButtons.length;
      else focusedIndex = (focusedIndex - 1 + stepButtons.length) % stepButtons.length;
      stepButtons[focusedIndex]?.focus();
    }
  }

  closeBtn.addEventListener('click', () => close(true));
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);

  return {
    el,
    isOpen: () => openState,
    open(steps, anchor, opts = {}) {
      options = opts;
      lastAnchor = { x: anchor.x, y: anchor.y };
      clearReplayHighlight();
      currentSteps = Array.isArray(steps) ? steps : [];
      expandedIndex = currentSteps.length > 0 ? 0 : -1;
      focusedIndex = expandedIndex;
      openState = true;
      el.hidden = false;
      render(false);
      positionNear(lastAnchor);
      if (stepButtons[0]) stepButtons[0].focus();
      else closeBtn.focus();
    },
    update(steps) {
      currentSteps = Array.isArray(steps) ? steps : [];
      if (expandedIndex >= currentSteps.length) {
        expandedIndex = currentSteps.length - 1;
      }
      if (focusedIndex >= currentSteps.length) {
        focusedIndex = currentSteps.length - 1;
      }
      if (replayingIndex >= currentSteps.length) {
        clearReplayHighlight();
      }
      if (openState) render(true);
    },
    close,
    destroy() {
      close(false);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      el.remove();
    },
  };
}


import type { Vec } from './actor/types.ts';

export type RecapKind = 'done' | 'error' | 'welcome';

export interface Recap {
  kind: RecapKind;
  text: string;
  ts: number;
}

export interface RecapPillHandle {
  show(r: Recap): void;
  hide(): void;
  position(anchor: Vec, bounds: { w: number; h: number }, above: boolean): void;
  visible(): boolean;
}

export const RECAP_AUTO_HIDE_MS = 600_000;
export const WELCOME_AUTO_HIDE_MS = 4000;

export function mountRecapPill(host: HTMLElement): RecapPillHandle {
  let el: HTMLElement;
  if (host.id === 'recap-pill' || host.classList.contains('recap-pill')) {
    el = host;
  } else {
    el = host.ownerDocument.createElement('div');
    host.appendChild(el);
  }

  el.classList.add('recap-pill', 'interactive');
  el.hidden = true;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('title', 'click or press enter to dismiss');
  }

  let isVisible = false;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  function clearHideTimer() {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function hide() {
    clearHideTimer();
    el.hidden = true;
    isVisible = false;
  }

  function show(r: Recap) {
    if (!r || typeof r !== 'object') return;
    clearHideTimer();
    el.dataset.kind = r.kind;
    el.textContent = String(r.text || '').toLowerCase();
    el.hidden = false;
    isVisible = true;

    const ms = r.kind === 'welcome' ? WELCOME_AUTO_HIDE_MS : RECAP_AUTO_HIDE_MS;
    hideTimer = setTimeout(() => {
      hide();
    }, ms);
    if (hideTimer && typeof (hideTimer as { unref?: () => void }).unref === 'function') {
      (hideTimer as { unref: () => void }).unref();
    }
  }

  function position(anchor: Vec, bounds: { w: number; h: number }, above: boolean) {
    const pw = el.offsetWidth || 220;
    const ph = el.offsetHeight || 28;
    const maxLeft = Math.max(10, bounds.w - pw - 10);
    const left = Math.max(10, Math.min(maxLeft, anchor.x - pw / 2));
    const rawTop = above ? anchor.y - ph - 8 : anchor.y + 8;
    const maxTop = Math.max(10, bounds.h - ph - 10);
    const top = Math.max(10, Math.min(maxTop, rawTop));
    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }

  function visible(): boolean {
    return isVisible && !el.hidden;
  }

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
  });

  el.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      hide();
    }
  });

  return {
    show,
    hide,
    position,
    visible,
  };
}

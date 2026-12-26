import type { Vec } from './actor/types.ts';

export type SprintChipPhase = 'focus' | 'break' | 'offer-break' | 'paused';

export interface SprintChipHandle {
  update(text: string | null, anchor: Vec, phase?: SprintChipPhase): void;
  getBox(): { x: number; y: number; w: number; h: number } | null;
}

export interface SprintChipOptions {
  onClick?: () => void;
}

const IDLE_OPACITY = '0.55';
const OFFER_OPACITY = '0.92';
const HOVER_OPACITY = '1';

export function mountSprintChip(host: HTMLElement, opts?: SprintChipOptions): SprintChipHandle {
  const doc = host.ownerDocument ?? document;
  const el = doc.createElement('button');
  el.type = 'button';
  el.className = 'sprint-chip interactive';
  el.hidden = true;
  el.setAttribute('aria-live', 'off');
  el.style.display = 'none';
  el.style.opacity = IDLE_OPACITY;

  let currentPhase: SprintChipPhase = 'focus';
  let hovered = false;
  let lastText: string | null = null;
  let lastPhase: SprintChipPhase | null = null;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let cachedW = 64;
  let cachedH = 20;

  if (typeof ResizeObserver === 'function' && typeof HTMLElement !== 'undefined' && el instanceof HTMLElement) {
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0];
      const w = box ? box.inlineSize : entries[0]?.contentRect.width;
      const h = box ? box.blockSize : entries[0]?.contentRect.height;
      if (w && w > 0) cachedW = w;
      if (h && h > 0) cachedH = h;
    });
    ro.observe(el);
  }

  function restingOpacity(phase: SprintChipPhase): string {
    return phase === 'offer-break' || phase === 'paused' ? OFFER_OPACITY : IDLE_OPACITY;
  }

  el.addEventListener('mouseenter', () => {
    hovered = true;
    el.style.opacity = HOVER_OPACITY;
  });
  el.addEventListener('mouseleave', () => {
    hovered = false;
    el.style.opacity = restingOpacity(currentPhase);
  });
  el.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    opts?.onClick?.();
  });

  host.appendChild(el);

  return {
    update(text: string | null, anchor: Vec, phase: SprintChipPhase = 'focus') {
      if (!text) {
        if (!el.hidden) {
          el.hidden = true;
          el.style.display = 'none';
        }
        lastText = null;
        lastPhase = null;
        lastX = Number.NaN;
        lastY = Number.NaN;
        return;
      }
      if (el.hidden) {
        el.hidden = false;
        el.style.display = '';
      }
      currentPhase = phase;
      if (phase !== lastPhase) {
        lastPhase = phase;
        el.setAttribute('data-phase', phase);
        el.title =
          phase === 'offer-break'
            ? 'click for 5m break'
            : phase === 'break'
              ? 'click to end break'
              : phase === 'paused'
                ? 'sprint paused · click to resume'
                : 'focus sprint · click to pause';
        if (!hovered) {
          el.style.opacity = restingOpacity(phase);
        }
      }
      if (text !== lastText) {
        lastText = text;
        el.textContent = text;
      }
      const x = Math.round(anchor.x);
      let y = Math.round(anchor.y + 4);
      const vh = doc.defaultView?.innerHeight;
      if (typeof vh === 'number' && Number.isFinite(vh) && vh > 24) {
        y = Math.min(y, vh - 20);
      }
      if (x !== lastX || y !== lastY) {
        lastX = x;
        lastY = y;
        el.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
      }
    },
    getBox() {
      if (el.hidden || Number.isNaN(lastX) || Number.isNaN(lastY)) return null;
      const w = cachedW || 64;
      const h = cachedH || 20;
      return { x: Math.round(lastX - w / 2), y: lastY, w, h };
    },
  };
}

import type { Vec } from './actor/types.ts';

export type SprintChipPhase = 'focus' | 'break' | 'offer-break';

export interface SprintChipHandle {
  update(text: string | null, anchor: Vec, phase?: SprintChipPhase): void;
}

export interface SprintChipOptions {
  onClick?: () => void;
}

const IDLE_OPACITY = '0.55';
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

  el.addEventListener('mouseenter', () => {
    el.style.opacity = HOVER_OPACITY;
  });
  el.addEventListener('mouseleave', () => {
    el.style.opacity = IDLE_OPACITY;
  });
  el.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    opts?.onClick?.();
  });

  host.appendChild(el);

  return {
    update(text: string | null, anchor: Vec, phase: SprintChipPhase = 'focus') {
      if (!text) {
        el.hidden = true;
        el.style.display = 'none';
        return;
      }
      el.hidden = false;
      el.style.display = '';
      el.setAttribute('data-phase', phase);
      el.title =
        phase === 'offer-break'
          ? 'click for 5m break'
          : phase === 'break'
            ? 'click to end break'
            : 'focus sprint';
      if (el.textContent !== text) {
        el.textContent = text;
      }
      const x = Math.round(anchor.x);
      let y = Math.round(anchor.y + 4);
      const vh = doc.defaultView?.innerHeight;
      if (typeof vh === 'number' && Number.isFinite(vh) && vh > 24) {
        y = Math.min(y, vh - 20);
      }
      el.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
    },
  };
}

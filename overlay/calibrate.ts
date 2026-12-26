import type { NamedRects, Rect } from './actor/layout.ts';

export type CalibRegion = 'chatInput' | 'terminal' | 'editorTabs' | 'sidePane';

export type FracRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type CalibratedLayout = Partial<Record<CalibRegion, FracRect>>;

const REGIONS: Array<{ id: CalibRegion; label: string; color: string }> = [
  { id: 'chatInput', label: 'chat input', color: 'var(--amber)' },
  { id: 'terminal', label: 'terminal', color: 'var(--sage)' },
  { id: 'editorTabs', label: 'editor tabs', color: 'var(--terra)' },
  { id: 'sidePane', label: 'side pane', color: 'var(--slate)' },
];

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function fracToRect(frac: FracRect | undefined, win: Rect): Rect | undefined {
  if (!frac || typeof frac !== 'object') return undefined;
  const x = clamp01(frac.x);
  const y = clamp01(frac.y);
  const w = clamp01(frac.w);
  const h = clamp01(frac.h);
  if (w <= 0.004 || h <= 0.004) return undefined;
  return {
    x: Math.round(x * win.width),
    y: Math.round(y * win.height),
    width: Math.round(w * win.width),
    height: Math.round(h * win.height),
  };
}

export function rectToFrac(rect: Rect, win: Rect): FracRect {
  const ww = Math.max(1, win.width);
  const wh = Math.max(1, win.height);
  return {
    x: clamp01(rect.x / ww),
    y: clamp01(rect.y / wh),
    w: clamp01(rect.width / ww),
    h: clamp01(rect.height / wh),
  };
}

export function layoutToNamed(layout: CalibratedLayout | null | undefined, win: Rect): NamedRects {
  const out: NamedRects = {
    chatInput: undefined,
    sidePane: undefined,
    terminal: undefined,
    editorTabs: [],
    approval: false,
  };
  if (!layout || typeof layout !== 'object') return out;

  out.chatInput = fracToRect(layout.chatInput, win);
  out.terminal = fracToRect(layout.terminal, win);
  out.sidePane = fracToRect(layout.sidePane, win);

  const tabRect = fracToRect(layout.editorTabs, win);
  if (tabRect) {
    out.editorTabs.push({ label: 'editor', rect: tabRect });
  }
  return out;
}

export interface CalibrationController {
  isActive(): boolean;
  start(initial: CalibratedLayout | null): void;
  cancel(): void;
}

export function createCalibrationUi(opts: {
  getBounds: () => { width: number; height: number };
  onCaptureChange: (capturing: boolean) => void;
  onSave: (layout: CalibratedLayout | null) => void;
}): CalibrationController {
  let active = false;
  let selected: CalibRegion = 'chatInput';
  let draft: CalibratedLayout = {};
  let dragStart: { x: number; y: number } | null = null;
  let dragCurrent: { x: number; y: number } | null = null;

  let veil: HTMLDivElement | null = null;
  let boxesLayer: HTMLDivElement | null = null;
  let dragPreviewEl: HTMLDivElement | null = null;
  const chipEls = new Map<CalibRegion, HTMLButtonElement>();

  function updateDragPreview() {
    if (!dragPreviewEl) return;
    if (!dragStart || !dragCurrent) {
      dragPreviewEl.hidden = true;
      return;
    }
    const rx = Math.min(dragStart.x, dragCurrent.x);
    const ry = Math.min(dragStart.y, dragCurrent.y);
    const rw = Math.abs(dragCurrent.x - dragStart.x);
    const rh = Math.abs(dragCurrent.y - dragStart.y);
    const meta = REGIONS.find((x) => x.id === selected)!;
    dragPreviewEl.hidden = false;
    dragPreviewEl.style.left = `${Math.round(rx)}px`;
    dragPreviewEl.style.top = `${Math.round(ry)}px`;
    dragPreviewEl.style.width = `${Math.round(rw)}px`;
    dragPreviewEl.style.height = `${Math.round(rh)}px`;
    dragPreviewEl.style.borderColor = meta.color;
  }

  function renderDraftBoxes() {
    if (!boxesLayer) return;
    const { width, height } = opts.getBounds();
    const frag = document.createDocumentFragment();

    for (const r of REGIONS) {
      const f = draft[r.id];
      if (!f) continue;
      const box = document.createElement('div');
      box.className = 'calib-box';
      box.style.left = `${Math.round(f.x * width)}px`;
      box.style.top = `${Math.round(f.y * height)}px`;
      box.style.width = `${Math.round(f.w * width)}px`;
      box.style.height = `${Math.round(f.h * height)}px`;
      box.style.borderColor = r.color;

      const tag = document.createElement('span');
      tag.className = 'calib-tag';
      tag.style.background = r.color;
      tag.textContent = r.label;
      box.appendChild(tag);
      frag.appendChild(box);
    }

    if (dragPreviewEl) {
      frag.appendChild(dragPreviewEl);
    }

    boxesLayer.replaceChildren(frag);
    updateDragPreview();
    for (const [id, btn] of chipEls.entries()) {
      btn.classList.toggle('active', id === selected);
      btn.classList.toggle('done', Boolean(draft[id]));
    }
  }

  function onWindowMouseMove(e: MouseEvent) {
    if (!active || !dragStart) return;
    dragCurrent = { x: e.clientX, y: e.clientY };
    updateDragPreview();
  }

  function onWindowResize() {
    if (!active) return;
    renderDraftBoxes();
  }

  function onWindowMouseUp(e: MouseEvent) {
    if (!active || !dragStart) return;
    const end = { x: e.clientX, y: e.clientY };
    const rx = Math.min(dragStart.x, end.x);
    const ry = Math.min(dragStart.y, end.y);
    const rw = Math.abs(end.x - dragStart.x);
    const rh = Math.abs(end.y - dragStart.y);
    dragStart = null;
    dragCurrent = null;

    if (rw >= 24 && rh >= 12) {
      const b = opts.getBounds();
      draft[selected] = rectToFrac(
        { x: rx, y: ry, width: rw, height: rh },
        { x: 0, y: 0, width: b.width, height: b.height }
      );
      const curIdx = REGIONS.findIndex((r) => r.id === selected);
      if (curIdx >= 0 && curIdx < REGIONS.length - 1) {
        selected = REGIONS[curIdx + 1].id;
      }
    }
    renderDraftBoxes();
  }

  function teardown() {
    if (!active) return;
    active = false;
    dragStart = null;
    dragCurrent = null;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('mousemove', onWindowMouseMove);
    window.removeEventListener('mouseup', onWindowMouseUp);
    window.removeEventListener('resize', onWindowResize);
    if (veil) {
      veil.remove();
      veil = null;
    }
    boxesLayer = null;
    dragPreviewEl = null;
    chipEls.clear();
    opts.onCaptureChange(false);
  }

  function finishSave() {
    const cleaned: CalibratedLayout = {};
    let count = 0;
    for (const r of REGIONS) {
      if (draft[r.id]) {
        cleaned[r.id] = draft[r.id];
        count++;
      }
    }
    teardown();
    opts.onSave(count > 0 ? cleaned : null);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!active) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      teardown();
    } else if (e.key === 'Enter') {
      const focused = document.activeElement as HTMLElement | null;
      if (focused?.tagName === 'BUTTON' && focused.closest('.calib-bar')) {
        return;
      }
      e.preventDefault();
      finishSave();
    }
  }

  function start(initial: CalibratedLayout | null) {
    if (active) return;
    active = true;
    selected = 'chatInput';
    draft = initial ? { ...initial } : {};
    opts.onCaptureChange(true);

    veil = document.createElement('div');
    veil.className = 'calib-veil interactive';

    const bar = document.createElement('div');
    bar.className = 'calib-bar interactive';

    const title = document.createElement('span');
    title.className = 'calib-title';
    title.textContent = 'drag a box for each region:';
    bar.appendChild(title);

    for (const r of REGIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'calib-chip';
      btn.textContent = r.label;
      btn.style.setProperty('--chip-color', r.color);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selected = r.id;
        renderDraftBoxes();
      });
      chipEls.set(r.id, btn);
      bar.appendChild(btn);
    }

    const actions = document.createElement('div');
    actions.className = 'calib-actions';

    const clearOneBtn = document.createElement('button');
    clearOneBtn.type = 'button';
    clearOneBtn.className = 'calib-btn';
    clearOneBtn.textContent = 'clear selected';
    clearOneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      delete draft[selected];
      renderDraftBoxes();
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'calib-btn';
    clearBtn.textContent = 'clear all';
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      draft = {};
      renderDraftBoxes();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'calib-btn';
    cancelBtn.textContent = 'cancel (esc)';
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      teardown();
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'calib-btn primary';
    saveBtn.textContent = 'save (enter)';
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finishSave();
    });

    actions.append(clearOneBtn, clearBtn, cancelBtn, saveBtn);
    bar.appendChild(actions);

    boxesLayer = document.createElement('div');
    boxesLayer.className = 'calib-boxes';

    dragPreviewEl = document.createElement('div');
    dragPreviewEl.className = 'calib-box dragging';
    dragPreviewEl.hidden = true;

    veil.append(boxesLayer, bar);
    document.body.appendChild(veil);

    veil.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement)?.closest('.calib-bar')) return;
      dragStart = { x: e.clientX, y: e.clientY };
      dragCurrent = { x: e.clientX, y: e.clientY };
      updateDragPreview();
    });

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('keydown', onKeyDown, true);
    renderDraftBoxes();
  }

  return {
    isActive: () => active,
    start,
    cancel: teardown,
  };
}

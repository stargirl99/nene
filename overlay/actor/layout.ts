import { createLayoutMemory as createMemoryImpl } from '../uia-classify.mjs';
import { layoutToNamed, type CalibratedLayout } from '../calibrate.ts';
import { addLedges } from './surfaces.ts';
import type { Surface, Vec } from './types.ts';

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type NamedRects = {
  chatInput?: Rect;
  sidePane?: Rect;
  terminal?: Rect;
  editorTabs: Array<{ label: string; rect: Rect }>;
  approval: boolean;
};

export function createLayoutMemory(): (n: NamedRects) => NamedRects {
  return createMemoryImpl() as (n: NamedRects) => NamedRects;
}

export function namedToSurfaces(n: NamedRects | null, base: Surface[]): Surface[] {
  if (!n) return base;
  const floor = base.find((s) => s.kind === 'floor');
  const ceil = base.find((s) => s.kind === 'ceiling');
  const minY = ceil ? ceil.a.y : 32;
  const maxY = floor ? floor.a.y : 776;
  const minX = floor ? floor.a.x : 61;
  const maxX = floor ? floor.b.x : 1219;

  const rects: Array<{ id: string; x: number; y: number; w: number; h: number; label?: string }> = [];

  // Keep chatInput clear as an avoid zone rather than a perchable ledge so Nene never blocks typing.
  if (n.terminal && n.terminal.y >= minY && n.terminal.y <= maxY) {
    rects.push({
      id: 'terminal',
      x: n.terminal.x,
      y: n.terminal.y,
      w: n.terminal.width,
      h: n.terminal.height,
      label: 'terminal',
    });
  }
  if (Array.isArray(n.editorTabs)) {
    const labelCounts = new Map<string, number>();
    for (const tab of n.editorTabs) {
      if (!tab?.rect) continue;
      if (tab.rect.y < minY || tab.rect.y > maxY) continue;
      const seen = (labelCounts.get(tab.label) || 0) + 1;
      labelCounts.set(tab.label, seen);
      const id = seen === 1 ? `tab:${tab.label}` : `tab:${tab.label}#${seen}`;
      rects.push({
        id,
        x: tab.rect.x,
        y: tab.rect.y,
        w: tab.rect.width,
        h: tab.rect.height,
        label: tab.label,
      });
    }
  }

  const out = addLedges(base, rects, 120);

  // Expose sidePane left border as a climbable interior wall appended after outer window walls.
  if (n.sidePane && n.sidePane.x > minX + 60 && n.sidePane.x < maxX - 60 && n.sidePane.height >= 120) {
    const topY = Math.max(minY, n.sidePane.y);
    const rawBotY = Math.min(maxY, n.sidePane.y + n.sidePane.height);
    // Snap near-floor sidePane borders down to the floor so Nene can attach cleanly without stalling.
    const botY = maxY - rawBotY <= 48 ? maxY : rawBotY;
    if (botY - topY >= 40) {
      out.push({
        id: 'wall:sidePane',
        kind: 'wall-right',
        a: { x: n.sidePane.x, y: topY },
        b: { x: n.sidePane.x, y: botY },
        label: 'sidePane',
      });
    }
  }

  return out;
}

function basenameOf(filePath: string): string {
  const parts = String(filePath || '').split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FILE_MATCH_RE_CACHE = new Map<string, RegExp>();
const FILE_MATCH_RE_CACHE_MAX = 64;

function getFileBoundaryRegExp(lowFile: string): RegExp {
  let re = FILE_MATCH_RE_CACHE.get(lowFile);
  if (!re) {
    re = new RegExp(`(^|[\\s(/\\\\:])${escapeRegExp(lowFile)}($|[\\s),:])`, 'i');
    if (FILE_MATCH_RE_CACHE.size >= FILE_MATCH_RE_CACHE_MAX) {
      const oldest = FILE_MATCH_RE_CACHE.keys().next().value;
      if (oldest !== undefined) FILE_MATCH_RE_CACHE.delete(oldest);
    }
    FILE_MATCH_RE_CACHE.set(lowFile, re);
  }
  return re;
}

function tabMatchesFile(label: string, fileBase: string): boolean {
  if (!label || !fileBase) return false;
  const lowLabel = label.trim().toLowerCase();
  const lowFile = fileBase.trim().toLowerCase();
  if (lowLabel === lowFile) return true;
  return getFileBoundaryRegExp(lowFile).test(lowLabel);
}

export function chooseAnchor(
  state: string,
  n: NamedRects | null,
  lastWork: { file?: string } | null,
  opts?: { sinceStopMs?: number }
): Vec | null {
  if (!n) return null;

  if (state === 'running' && n.terminal) {
    return {
      x: n.terminal.x + n.terminal.width * 0.7,
      y: n.terminal.y,
    };
  }

  if (state === 'coding' && Array.isArray(n.editorTabs) && n.editorTabs.length > 0) {
    if (lastWork?.file) {
      const base = basenameOf(lastWork.file);
      const match = n.editorTabs.find((t) => tabMatchesFile(t.label, base));
      if (match) {
        return {
          x: match.rect.x + match.rect.width / 2,
          y: match.rect.y,
        };
      }
    }
    // Calibrated layout stores a single generic 'editor' tab-strip region.
    const calibratedFallback = n.editorTabs.find((t) => t.label === 'editor');
    if (calibratedFallback) {
      return {
        x: calibratedFallback.rect.x + calibratedFallback.rect.width / 2,
        y: calibratedFallback.rect.y,
      };
    }
  }

  if (
    state === 'idle' &&
    typeof opts?.sinceStopMs === 'number' &&
    opts.sinceStopMs >= 0 &&
    opts.sinceStopMs <= 60_000 &&
    n.chatInput
  ) {
    // Stand politely beside the chat box instead of blocking the prompt input.
    const besideX =
      n.chatInput.x > 160
        ? Math.max(80, n.chatInput.x - 78)
        : n.chatInput.x + n.chatInput.width + 78;
    return {
      x: besideX,
      y: n.chatInput.y + n.chatInput.height + 24,
    };
  }

  if (state === 'thinking' && n.sidePane) {
    const thinkX = n.sidePane.x > 160 ? Math.max(80, n.sidePane.x - 78) : n.sidePane.x + 48;
    return {
      x: thinkX,
      y: n.sidePane.y + 40,
    };
  }

  return null;
}

export function hasAnyLayoutRegion(n: NamedRects | null): boolean {
  if (!n) return false;
  return Boolean(n.chatInput || n.sidePane || n.terminal || (n.editorTabs && n.editorTabs.length > 0));
}

export function resolveEffectiveLayout(opts: {
  uiaLayout: NamedRects | null;
  calibratedLayout: CalibratedLayout | null;
  win: Rect;
  now: number;
  lastUiaMatchAt: number;
  firstVisibleAt: number;
  fallbackMs?: number;
}): NamedRects | null {
  const fallbackMs = opts.fallbackMs ?? 10_000;
  const hasUia = hasAnyLayoutRegion(opts.uiaLayout);
  const visibleElapsed = opts.firstVisibleAt > 0 ? opts.now - opts.firstVisibleAt : 0;
  const uiaSilentMs =
    opts.lastUiaMatchAt > 0 ? opts.now - opts.lastUiaMatchAt : visibleElapsed;

  const canUseCalib = Boolean(opts.calibratedLayout && visibleElapsed >= fallbackMs);
  if (!hasUia) {
    if (canUseCalib && uiaSilentMs >= fallbackMs) {
      return layoutToNamed(opts.calibratedLayout, opts.win);
    }
    return null;
  }

  // When UIA matches partially after fallbackMs, fill missing regions from calibratedLayout.
  if (canUseCalib && opts.uiaLayout) {
    const fb = layoutToNamed(opts.calibratedLayout, opts.win);
    return {
      chatInput: opts.uiaLayout.chatInput ?? fb.chatInput,
      sidePane: opts.uiaLayout.sidePane ?? fb.sidePane,
      terminal: opts.uiaLayout.terminal ?? fb.terminal,
      editorTabs: opts.uiaLayout.editorTabs.length > 0 ? opts.uiaLayout.editorTabs : fb.editorTabs,
      approval: opts.uiaLayout.approval,
    };
  }

  return opts.uiaLayout;
}

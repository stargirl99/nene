import { createLayoutMemory as createMemoryImpl } from '../uia-classify.mjs';
import { layoutToNamed, type CalibratedLayout } from '../calibrate.ts';
import { addLedges } from './surfaces.ts';
import type { Box, CrawlZone, Obstacle, Surface, Vec } from './types.ts';

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type NamedRects = {
  chatInput?: Rect;
  sidePane?: Rect;
  sidebar?: Rect;
  editorPane?: Rect;
  terminal?: Rect;
  editorTabs: Array<{ label: string; rect: Rect }>;
  approval: boolean;
  runningControl?: boolean;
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

  // Keep chatInput itself clear of typing; expose only the solid top rim above the chat box for jumping/perching.
  if (n.chatInput && n.chatInput.width >= 140) {
    const rimY = n.chatInput.y - 18;
    if (rimY >= minY + 90 && rimY <= maxY - 40) {
      rects.push({
        id: 'chat-rim',
        x: Math.max(minX, n.chatInput.x + 12),
        y: rimY,
        w: Math.max(120, Math.min(n.chatInput.width - 24, maxX - Math.max(minX, n.chatInput.x + 12))),
        h: 12,
        label: 'chat rim',
      });
    }
  } else if (n.sidePane && n.sidePane.width >= 180 && n.sidePane.height >= 260) {
    // Fallback auto-detection: infer the chat box top rim at the bottom of the detected agent pane.
    const estX = Math.max(minX, n.sidePane.x + 16);
    const estW = Math.min(n.sidePane.width - 32, maxX - estX);
    const estRimY = Math.max(minY + 120, Math.min(maxY - 82, n.sidePane.y + n.sidePane.height - 96));
    if (estW >= 140 && estRimY >= minY + 120 && estRimY <= maxY - 40) {
      rects.push({
        id: 'chat-rim',
        x: estX,
        y: estRimY,
        w: estW,
        h: 12,
        label: 'chat rim',
      });
    }
  }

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

  // Keep sidePane left border as an interior climbable divider for contextual lock-in navigation.
  if (n.sidePane && n.sidePane.height >= 120) {
    const wx = n.sidePane.x;
    if (wx > minX + 60 && wx < maxX - 60) {
      const topY = Math.max(minY, n.sidePane.y);
      const clampedBotY = Math.min(maxY, n.sidePane.y + n.sidePane.height);
      const botY = maxY - clampedBotY <= 48 ? maxY : clampedBotY;
      if (botY - topY >= 40) {
        out.push({
          id: 'wall:sidePane',
          kind: 'wall-right',
          a: { x: wx, y: topY },
          b: { x: wx, y: botY },
          label: 'sidePane',
        });
      }
    }
  }

  return out;
}

export function computeCrawlZone(
  surfaces: Surface[],
  obstacles?: Obstacle[],
  bounds?: { w: number; h: number }
): CrawlZone {
  const floor = surfaces.find((s) => s.kind === 'floor');
  const ceil = surfaces.find((s) => s.kind === 'ceiling');
  const leftW = surfaces.find((s) => s.kind === 'wall-left');
  const rightW = surfaces.find((s) => s.kind === 'wall-right');

  const minX = leftW ? leftW.a.x : floor ? floor.a.x : 61;
  const maxX = rightW ? rightW.a.x : floor ? floor.b.x : (bounds?.w ?? 1280) - 61;
  const minY = ceil ? ceil.a.y : 32;
  const maxY = floor ? floor.a.y : (bounds?.h ?? 800) - 24;

  // Keep a comfortable inset inside the red perimeter so a rotated crawling body never clips the window edge.
  const insetX = Math.min(56, Math.max(16, (maxX - minX) * 0.08));
  const insetTop = Math.min(72, Math.max(24, (maxY - minY) * 0.1));
  const insetBot = Math.min(72, Math.max(24, (maxY - minY) * 0.1));

  const crawlX = minX + insetX;
  const crawlY = minY + insetTop;
  const crawlW = Math.max(40, maxX - minX - insetX * 2);
  const crawlH = Math.max(40, maxY - minY - insetTop - insetBot);

  const chatRim = surfaces.find((s) => s.id === 'ledge:chat-rim');
  const chatObs = Array.isArray(obstacles) ? obstacles.find((o) => o && o.kind === 'chat') : undefined;

  let jumpBox: CrawlZone['jumpBox'] = null;
  const cutouts: Box[] = [];

  if (chatRim) {
    const jx = chatRim.a.x;
    const jy = chatRim.a.y;
    const jw = Math.max(80, chatRim.b.x - chatRim.a.x);
    const jh = Math.max(44, maxY - jy);
    jumpBox = {
      x: jx,
      y: jy,
      width: jw,
      height: jh,
      topY: jy,
      surfaceId: chatRim.id,
    };
    cutouts.push({
      x: jx - 24,
      y: jy - 12,
      width: jw + 48,
      height: jh + 24,
    });
  } else if (chatObs) {
    const topY = Math.max(minY + 90, chatObs.y - 18);
    jumpBox = {
      x: chatObs.x + 12,
      y: topY,
      width: Math.max(80, chatObs.width - 24),
      height: Math.max(44, maxY - topY),
      topY,
      surfaceId: 'ledge:chat-rim',
    };
    cutouts.push({
      x: chatObs.x - 24,
      y: topY - 12,
      width: chatObs.width + 48,
      height: Math.max(44, maxY - topY) + 24,
    });
  }

  return {
    bounds: { x: crawlX, y: crawlY, width: crawlW, height: crawlH },
    jumpBox,
    cutouts,
  };
}

export function extractObstacles(n: NamedRects | null, extraBoxes?: Box[]): Obstacle[] {
  const out: Obstacle[] = [];
  if (n?.chatInput && n.chatInput.width >= 80 && n.chatInput.height >= 24) {
    out.push({
      id: 'chatInput',
      x: n.chatInput.x,
      y: n.chatInput.y,
      width: n.chatInput.width,
      height: n.chatInput.height,
      kind: 'chat',
    });
  }
  if (Array.isArray(extraBoxes)) {
    for (let i = 0; i < extraBoxes.length; i++) {
      const b = extraBoxes[i];
      if (!b || b.width < 48 || b.height < 24) continue;
      out.push({
        id: `box:${i}`,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        kind: 'card',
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
  return Boolean(
    n.chatInput || n.sidePane || n.sidebar || n.editorPane || n.terminal || (n.editorTabs && n.editorTabs.length > 0)
  );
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
      sidebar: opts.uiaLayout.sidebar,
      editorPane: opts.uiaLayout.editorPane,
      terminal: opts.uiaLayout.terminal ?? fb.terminal,
      editorTabs: opts.uiaLayout.editorTabs.length > 0 ? opts.uiaLayout.editorTabs : fb.editorTabs,
      approval: opts.uiaLayout.approval,
      runningControl: opts.uiaLayout.runningControl,
    };
  }

  return opts.uiaLayout;
}

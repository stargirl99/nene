import { createLayoutMemory as createMemoryImpl } from '../uia-classify.mjs';
import { layoutToNamed, type CalibratedLayout } from '../calibrate.ts';
import { addLedges } from './surfaces.ts';
import type { Box, Obstacle, Surface, Vec } from './types.ts';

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
  const shelfRects: Array<{ id: string; x: number; y: number; w: number; h: number; label?: string }> = [];

  // Keep chatInput itself clear of typing; expose only the upper border rim above the text box for perching/vaulting.
  if (n.chatInput && n.chatInput.width >= 140) {
    const rimY = n.chatInput.y - 18;
    if (rimY >= minY + 90 && rimY <= maxY - 40) {
      rects.push({
        id: 'chat-rim',
        x: n.chatInput.x + 12,
        y: rimY,
        w: Math.max(120, n.chatInput.width - 24),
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
  if (n.editorPane && n.editorPane.width >= 180 && n.editorPane.y >= minY && n.editorPane.y <= maxY - 120) {
    // Only synthesize editor-top when explicit editorTabs did not already cover that top strip.
    const hasTabsAtTop =
      Array.isArray(n.editorTabs) &&
      n.editorTabs.some((t) => t?.rect && Math.abs(t.rect.y - n.editorPane!.y) <= 20);
    if (!hasTabsAtTop) {
      rects.push({
        id: 'editor-top',
        x: n.editorPane.x + 12,
        y: n.editorPane.y,
        w: n.editorPane.width - 24,
        h: 24,
        label: 'editor',
      });
    }
  }
  if (n.sidePane && n.sidePane.width >= 160 && n.sidePane.y >= minY && n.sidePane.y <= maxY - 120) {
    rects.push({
      id: 'sidePane-top',
      x: n.sidePane.x + 12,
      y: n.sidePane.y,
      w: n.sidePane.width - 24,
      h: 24,
      label: 'chat panel',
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

  // Stepped side shelves along detected Explorer sidebar & right sidePane (stair-stepped ~115px apart for fun parkour).
  if (n.sidebar && n.sidebar.width >= 110 && n.sidebar.height >= 260) {
    const sx = Math.max(minX, n.sidebar.x + 12);
    const sw = Math.min(n.sidebar.width - 24, maxX - sx);
    if (sw >= 84) {
      const tiers = [0.28, 0.54, 0.78];
      for (let i = 0; i < tiers.length; i++) {
        const sy = Math.round(n.sidebar.y + n.sidebar.height * tiers[i]);
        if (sy < minY + 100 || sy > maxY - 75) continue;
        shelfRects.push({
          id: `shelf-L${i + 1}`,
          x: sx,
          y: sy,
          w: sw,
          h: 12,
          label: 'explorer',
        });
      }
    }
  }

  if (n.sidePane && n.sidePane.width >= 200 && n.sidePane.height >= 340) {
    const spX = Math.max(minX, n.sidePane.x + 18);
    const spW = Math.min(n.sidePane.width - 36, maxX - spX);
    const chatClearY = n.chatInput ? n.chatInput.y - 95 : maxY - 95;
    if (spW >= 120) {
      const tiers = [0.36, 0.62];
      for (let i = 0; i < tiers.length; i++) {
        const sy = Math.round(n.sidePane.y + n.sidePane.height * tiers[i]);
        if (sy < minY + 110 || sy > chatClearY) continue;
        shelfRects.push({
          id: `shelf-R${i + 1}`,
          x: spX,
          y: sy,
          w: spW,
          h: 12,
          label: 'activity',
        });
      }
    }
  }

  const withPrimary = addLedges(base, rects, 120);
  const out = addLedges(withPrimary, shelfRects, 84);

  const pushInteriorWall = (id: string, wx: number, rawTopY: number, rawBotY: number, kind: 'wall-left' | 'wall-right', label: string) => {
    if (wx <= minX + 60 || wx >= maxX - 60) return;
    // Skip duplicate interior walls within 24px of an existing one.
    if (out.some((s) => (s.kind === 'wall-left' || s.kind === 'wall-right') && Math.abs(s.a.x - wx) <= 24)) {
      return;
    }
    const topY = Math.max(minY, rawTopY);
    const clampedBotY = Math.min(maxY, rawBotY);
    const botY = maxY - clampedBotY <= 48 ? maxY : clampedBotY;
    if (botY - topY >= 40) {
      out.push({
        id,
        kind,
        a: { x: wx, y: topY },
        b: { x: wx, y: botY },
        label,
      });
    }
  };

  // Expose sidePane left border, sidebar right border, and editorPane right border as climbable interior walls.
  if (n.sidePane && n.sidePane.height >= 120) {
    pushInteriorWall(
      'wall:sidePane',
      n.sidePane.x,
      n.sidePane.y,
      n.sidePane.y + n.sidePane.height,
      'wall-right',
      'sidePane'
    );
  }
  if (n.sidebar && n.sidebar.height >= 120) {
    pushInteriorWall(
      'wall:sidebar',
      n.sidebar.x + n.sidebar.width,
      n.sidebar.y,
      n.sidebar.y + n.sidebar.height,
      'wall-left',
      'sidebar'
    );
  }
  if (n.editorPane && n.editorPane.height >= 120) {
    pushInteriorWall(
      'wall:editor-right',
      n.editorPane.x + n.editorPane.width,
      n.editorPane.y,
      n.editorPane.y + n.editorPane.height,
      'wall-right',
      'editor'
    );
  }

  return out;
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

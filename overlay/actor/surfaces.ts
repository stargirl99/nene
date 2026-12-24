import { ACTOR_BOX, type Surface, type SurfaceKind, type Vec } from './types.ts';

export function windowSurfaces(
  w: number,
  h: number,
  o: { statusBar?: number; titleBar?: number } = { statusBar: 24, titleBar: 32 }
): Surface[] {
  const statusBar = o.statusBar ?? 24;
  const titleBar = o.titleBar ?? 32;
  const padX = Math.min(ACTOR_BOX.halfW, Math.max(4, Math.floor((w - 4) / 2)));

  const leftX = padX;
  const rightX = Math.max(leftX + 1, w - padX);
  const topY = Math.max(0, Math.min(titleBar, Math.floor(h * 0.25)));
  const bottomY = Math.max(topY + 1, h - statusBar);

  return [
    { id: 'floor', kind: 'floor', a: { x: leftX, y: bottomY }, b: { x: rightX, y: bottomY } },
    { id: 'wall-left', kind: 'wall-left', a: { x: leftX, y: topY }, b: { x: leftX, y: bottomY } },
    { id: 'wall-right', kind: 'wall-right', a: { x: rightX, y: topY }, b: { x: rightX, y: bottomY } },
    { id: 'ceiling', kind: 'ceiling', a: { x: leftX, y: topY }, b: { x: rightX, y: topY } },
  ];
}

export function addLedges(
  s: Surface[],
  rects: Array<{ id: string; x: number; y: number; w: number; h: number; label?: string }>,
  minWidth = 120
): Surface[] {
  const out = [...s];
  for (const r of rects) {
    if (!r || r.w < minWidth) continue;
    out.push({
      id: `ledge:${r.id}`,
      kind: 'ledge',
      a: { x: r.x, y: r.y },
      b: { x: r.x + r.w, y: r.y },
      label: r.label,
    });
  }
  return out;
}

function closestPointOnSegment(p: Vec, a: Vec, b: Vec): Vec {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function nearestSurface(
  p: Vec,
  surfaces: Surface[],
  kinds?: SurfaceKind[]
): { surface: Surface; point: Vec; dist: number } {
  const pool = kinds && kinds.length ? surfaces.filter((s) => kinds.includes(s.kind)) : surfaces;
  const list = pool.length ? pool : surfaces;
  if (list.length === 0) {
    return {
      surface: { id: 'fallback', kind: 'floor', a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y } },
      point: { x: p.x, y: p.y },
      dist: 0,
    };
  }

  let bestSurface = list[0];
  let bestPoint = closestPointOnSegment(p, bestSurface.a, bestSurface.b);
  let bestDist = Math.hypot(p.x - bestPoint.x, p.y - bestPoint.y);

  for (let i = 1; i < list.length; i++) {
    const s = list[i];
    const pt = closestPointOnSegment(p, s.a, s.b);
    const d = Math.hypot(p.x - pt.x, p.y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      bestSurface = s;
      bestPoint = pt;
    }
  }
  return { surface: bestSurface, point: bestPoint, dist: bestDist };
}


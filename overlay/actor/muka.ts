import type { MascotState, MukaMode, PoseId, Vec } from './types.ts';

const SEGMENT_COUNT = 7;

export function createInitialMuka(origin: Vec, spacing = 11): Vec[] {
  return Array.from({ length: SEGMENT_COUNT }, (_, i) => ({
    x: origin.x + i * spacing,
    y: origin.y,
  }));
}

export function chainFollow(points: Vec[], head: Vec, spacing = 11): Vec[] {
  const src =
    Array.isArray(points) && points.length >= SEGMENT_COUNT
      ? points
      : createInitialMuka(head, spacing);

  const next: Vec[] = new Array(SEGMENT_COUNT);
  next[0] = { x: head.x, y: head.y };

  for (let i = 1; i < SEGMENT_COUNT; i++) {
    const prev = next[i - 1];
    const cur = src[i];
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) {
      next[i] = { x: prev.x + spacing, y: prev.y };
    } else {
      next[i] = {
        x: prev.x + (dx / dist) * spacing,
        y: prev.y + (dy / dist) * spacing,
      };
    }
  }
  return next;
}

export function mukaModeForState(state: MascotState, behaviorId: string): MukaMode {
  if (state === 'thinking') return 'head';
  if (
    state === 'reading' ||
    state === 'analyzing' ||
    state === 'coding' ||
    state === 'running' ||
    state === 'browsing' ||
    state === 'delegating'
  ) {
    return 'beside';
  }
  if (state === 'error' || state === 'sleeping') return 'curl';
  if (behaviorId === 'play-muka') return 'scurry';
  return 'follow';
}

function clampToBounds(p: Vec, bounds?: { w: number; h: number }): Vec {
  if (!bounds) return p;
  const pad = 14;
  return {
    x: Math.max(pad, Math.min(Math.max(pad, bounds.w - pad), p.x)),
    y: Math.max(pad, Math.min(Math.max(pad, bounds.h - pad), p.y)),
  };
}

export function mukaStep(
  prev: Vec[],
  nene: { pos: Vec; facing: 1 | -1; pose: PoseId; rotation: number },
  mode: MukaMode,
  t: number,
  dt: number,
  bounds?: { w: number; h: number }
): Vec[] {
  const cur = Array.isArray(prev) && prev.length === SEGMENT_COUNT ? prev : createInitialMuka(nene.pos);
  const lerp = Math.min(1, dt * 8);

  if (mode === 'curl') {
    const center = clampToBounds({ x: nene.pos.x + nene.facing * 44, y: nene.pos.y - 8 }, bounds);
    const out: Vec[] = new Array(SEGMENT_COUNT);
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const ang = (i / (SEGMENT_COUNT - 1)) * Math.PI * 1.6 + 0.4;
      const r = 9.5 - i * 0.55;
      const tx = center.x + Math.cos(ang) * r;
      const ty = center.y + Math.sin(ang) * r * 0.72;
      out[i] = {
        x: cur[i].x + (tx - cur[i].x) * lerp,
        y: cur[i].y + (ty - cur[i].y) * lerp,
      };
    }
    return out;
  }

  let targetHead: Vec;
  if (mode === 'head') {
    targetHead = { x: nene.pos.x, y: nene.pos.y - 106 };
  } else if (mode === 'beside') {
    targetHead = { x: nene.pos.x + nene.facing * 52, y: nene.pos.y - 4 };
  } else if (mode === 'scurry') {
    targetHead = {
      x: nene.pos.x + Math.sin(t * 3.4) * 48,
      y: nene.pos.y - 6 - Math.abs(Math.sin(t * 6.8)) * 10,
    };
  } else {
    // Follow mode: trail behind Nene along her current surface (wall or horizontal).
    if (nene.pose === 'climb') {
      targetHead = { x: nene.pos.x, y: nene.pos.y + 52 };
    } else if (nene.pose === 'hang') {
      targetHead = { x: nene.pos.x - nene.facing * 42, y: nene.pos.y + 4 };
    } else {
      targetHead = { x: nene.pos.x - nene.facing * 56, y: nene.pos.y - 4 };
    }
  }

  const clampedTarget = clampToBounds(targetHead, bounds);
  const headSpeed = mode === 'scurry' ? 14 : mode === 'head' ? 10 : 6.5;
  const hLerp = Math.min(1, dt * headSpeed);
  const nextHead = clampToBounds(
    {
      x: cur[0].x + (clampedTarget.x - cur[0].x) * hLerp,
      y: cur[0].y + (clampedTarget.y - cur[0].y) * hLerp,
    },
    bounds
  );

  return chainFollow(cur, nextHead, 11);
}


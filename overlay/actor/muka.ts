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

export function mukaModeForState(state: MascotState, behaviorId: string, pose?: PoseId): MukaMode {
  // While Nene is actively locomoting, Muka always uncurls and walks behind her.
  if (pose === 'walk' || pose === 'run' || pose === 'climb' || pose === 'hang') {
    return 'follow';
  }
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

function steerToward(cur: Vec, target: Vec, gain: number, maxSpeed: number, dt: number): Vec {
  const dx = target.x - cur.x;
  const dy = target.y - cur.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return { x: target.x, y: target.y };
  const step = Math.min(dist, dist * Math.min(1, dt * gain), maxSpeed * dt);
  const ratio = step / dist;
  return { x: cur.x + dx * ratio, y: cur.y + dy * ratio };
}

export function mukaStep(
  prev: Vec[],
  nene: { pos: Vec; facing: 1 | -1; pose: PoseId; rotation: number },
  mode: MukaMode,
  t: number,
  dt: number,
  bounds?: { w: number; h: number },
  target?: Vec | null
): Vec[] {
  const cur = Array.isArray(prev) && prev.length === SEGMENT_COUNT ? prev : createInitialMuka(nene.pos);
  const lerp = Math.min(1, dt * 8);

  if (mode === 'curl') {
    const center = clampToBounds(
      target ? { x: target.x, y: target.y } : { x: nene.pos.x + nene.facing * 44, y: nene.pos.y - 8 },
      bounds
    );
    const distToCenter = Math.hypot(center.x - cur[0].x, center.y - cur[0].y);
    // Crawl smoothly to the curl spot with body trailing behind before coiling up.
    if (distToCenter > 26) {
      const nextHead = clampToBounds(steerToward(cur[0], center, 6, 440, dt), bounds);
      return chainFollow(cur, nextHead, 11);
    }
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
  let headSpeed: number;
  let maxSpeed: number;
  if (mode === 'head') {
    targetHead = { x: nene.pos.x, y: nene.pos.y - 106 };
    headSpeed = 8;
    maxSpeed = 320;
  } else if (mode === 'beside') {
    targetHead = { x: nene.pos.x + nene.facing * 52, y: nene.pos.y - 4 };
    headSpeed = 6;
    maxSpeed = 280;
  } else if (mode === 'scurry') {
    targetHead = {
      x: nene.pos.x + Math.sin(t * 3.4) * 48,
      y: nene.pos.y - 6 - Math.abs(Math.sin(t * 6.8)) * 10,
    };
    headSpeed = 12;
    maxSpeed = 380;
  } else if (mode === 'target') {
    targetHead = target ? { x: target.x, y: target.y } : { x: cur[0].x, y: cur[0].y };
    headSpeed = 5;
    maxSpeed = 260;
  } else if (mode === 'spin') {
    const center = target ?? cur[0];
    targetHead = {
      x: center.x + Math.cos(t * 9) * 16,
      y: center.y + Math.sin(t * 9) * 16,
    };
    headSpeed = 20;
    maxSpeed = 480;
  } else if (mode === 'nudge') {
    targetHead = {
      x: nene.pos.x + nene.facing * 30,
      y: nene.pos.y - 22 + Math.sin(t * 9) * 6,
    };
    headSpeed = 10;
    maxSpeed = 320;
  } else {
    // Follow mode: trail behind Nene along her current surface (wall or horizontal).
    if (nene.pose === 'climb') {
      targetHead = { x: nene.pos.x, y: nene.pos.y + 52 };
    } else if (nene.pose === 'hang') {
      targetHead = { x: nene.pos.x - nene.facing * 42, y: nene.pos.y + 4 };
    } else {
      targetHead = { x: nene.pos.x - nene.facing * 56, y: nene.pos.y - 4 };
    }
    headSpeed = 6;
    maxSpeed = 300;
  }

  const clampedTarget = clampToBounds(targetHead, bounds);
  const nextHead = clampToBounds(steerToward(cur[0], clampedTarget, headSpeed, maxSpeed, dt), bounds);

  // Relax ground trailing segments onto the floor only once Muka's head is actually near floor level,
  // so descending from a work card or Nene's head trails smoothly through the air instead of snapping.
  const floorY = clampToBounds({ x: nextHead.x, y: nene.pos.y - 4 }, bounds).y;
  const nearFloor = Math.abs(nextHead.y - floorY) < 28;
  const isTargetFloorWalk = mode === 'target' && Math.abs(clampedTarget.y - (nene.pos.y - 4)) < 30;
  const isGroundWalk =
    nearFloor &&
    (isTargetFloorWalk ||
      ((mode === 'follow' || mode === 'beside') && nene.pose !== 'climb' && nene.pose !== 'hang'));
  if (isGroundWalk) {
    const headDx = nextHead.x - cur[0].x;
    const speedPx = dt > 1e-4 ? Math.abs(headDx) / dt : 0;
    const trailDir = Math.abs(headDx) > 0.08 ? (headDx > 0 ? -1 : 1) : -nene.facing;
    const wiggleAmp = Math.min(2.6, (speedPx / 60) * 2.6);
    const yLerp = Math.min(1, dt * 10);
    const xUnrollLerp = Math.min(1, dt * 6);

    const relaxed: Vec[] = new Array(SEGMENT_COUNT);
    relaxed[0] = cur[0];
    for (let i = 1; i < SEGMENT_COUNT; i++) {
      const idealX = nextHead.x + trailDir * i * 11;
      const idealY = floorY - Math.max(0, Math.sin(t * 9 - i * 0.85)) * wiggleAmp;
      // Gently pull folded/curled segments back behind the head without snapping normal trails.
      const alongTrail = (cur[i].x - nextHead.x) * trailDir;
      const isFolded = alongTrail < i * 7.5;
      const rx = isFolded ? cur[i].x + (idealX - cur[i].x) * xUnrollLerp : cur[i].x;
      const ry = cur[i].y + (idealY - cur[i].y) * yLerp;
      relaxed[i] = { x: rx, y: ry };
    }
    return chainFollow(relaxed, nextHead, 11);
  }

  return chainFollow(cur, nextHead, 11);
}


import type { MascotState, MukaMode, PoseId, Vec } from './types.ts';

const SEGMENT_COUNT = 7;

export function createInitialMuka(origin: Vec, spacing = 11): Vec[] {
  const out: Vec[] = new Array(SEGMENT_COUNT);
  for (let i = 0; i < SEGMENT_COUNT; i++) {
    out[i] = { x: origin.x + i * spacing, y: origin.y };
  }
  return out;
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
      const inv = spacing / dist;
      next[i] = {
        x: prev.x + dx * inv,
        y: prev.y + dy * inv,
      };
    }
  }
  return next;
}

export function mukaModeForState(state: MascotState, behaviorId: string, pose?: PoseId): MukaMode {
  // While Nene is actively locomoting, Muka always uncurls and walks behind her.
  if (
    pose === 'walk' ||
    pose === 'run' ||
    pose === 'climb' ||
    pose === 'crawl' ||
    pose === 'hang' ||
    pose === 'jump' ||
    pose === 'vault'
  ) {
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

function clampCoord(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clampToBounds(p: Vec, bounds?: { w: number; h: number }): Vec {
  if (!bounds) return p;
  const pad = 14;
  return {
    x: clampCoord(p.x, pad, Math.max(pad, bounds.w - pad)),
    y: clampCoord(p.y, pad, Math.max(pad, bounds.h - pad)),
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
  nene: { pos: Vec; facing: 1 | -1; pose: PoseId; rotation: number; scale?: number },
  mode: MukaMode,
  t: number,
  dt: number,
  bounds?: { w: number; h: number },
  target?: Vec | null
): Vec[] {
  const cur = Array.isArray(prev) && prev.length === SEGMENT_COUNT ? prev : createInitialMuka(nene.pos);
  const lerp = Math.min(1, dt * 8);
  const scale = typeof nene.scale === 'number' && Number.isFinite(nene.scale) ? nene.scale : 1;

  if (mode === 'curl') {
    const center = clampToBounds(
      target
        ? { x: target.x, y: target.y }
        : { x: nene.pos.x + 58 * scale, y: nene.pos.y - 8 },
      bounds
    );
    const distToCenter = Math.hypot(center.x - cur[0].x, center.y - cur[0].y);
    if (distToCenter > 26) {
      const nextHead = clampToBounds(steerToward(cur[0], center, 6, 440, dt), bounds);
      return chainFollow(cur, nextHead, 11);
    }
    const out: Vec[] = new Array(SEGMENT_COUNT);
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const ang = i * 0.85;
      const r = 12.5 - i * 1.25;
      const tx = center.x + Math.cos(ang) * r;
      const ty = center.y + Math.sin(ang) * r * 0.76;
      let nx = cur[i].x + (tx - cur[i].x) * lerp;
      let ny = cur[i].y + (ty - cur[i].y) * lerp;
      // Keep adjacent segments from overstretching while coiling into the spiral.
      if (i > 0) {
        const dx = nx - out[i - 1].x;
        const dy = ny - out[i - 1].y;
        const d = Math.hypot(dx, dy);
        if (d > 11.5) {
          const s = 11.5 / d;
          nx = out[i - 1].x + dx * s;
          ny = out[i - 1].y + dy * s;
        }
      }
      out[i] = { x: nx, y: ny };
    }
    return out;
  }

  let targetX: number;
  let targetY: number;
  let headSpeed: number;
  let maxSpeed: number;

  if (mode === 'head') {
    // Perched cleanly on Nene's hair crown (calibrated to 2D + 0.84x 3D height) instead of obscuring eyes.
    targetX = nene.pos.x;
    targetY = nene.pos.y - Math.round(120 * scale);
    headSpeed = 8;
    maxSpeed = 320;
  } else if (mode === 'beside') {
    // Stay clear of Nene's slippers and left-mounted desk props (desk-cat/desk-vinyl).
    targetX = nene.pos.x + Math.round(62 * scale);
    targetY = nene.pos.y - 4;
    headSpeed = 6;
    maxSpeed = 280;
  } else if (mode === 'scurry') {
    targetX = nene.pos.x + Math.sin(t * 3.4) * 52 * scale;
    targetY = nene.pos.y - 6 - Math.abs(Math.sin(t * 6.8)) * 10;
    headSpeed = 12;
    maxSpeed = 380;
  } else if (mode === 'target') {
    targetX = target ? target.x : cur[0].x;
    targetY = target ? target.y : cur[0].y;
    headSpeed = 5;
    maxSpeed = 260;
  } else if (mode === 'spin') {
    const cx = target ? target.x : cur[0].x;
    const cy = target ? target.y : cur[0].y;
    targetX = cx + Math.cos(t * 9) * 16;
    targetY = cy + Math.sin(t * 9) * 16;
    headSpeed = 20;
    maxSpeed = 480;
  } else if (mode === 'nudge') {
    targetX = nene.pos.x + nene.facing * 32 * scale;
    targetY = nene.pos.y - 22 * scale + Math.sin(t * 9) * 6;
    headSpeed = 10;
    maxSpeed = 320;
  } else {
    if (nene.pose === 'climb') {
      targetX = nene.pos.x;
      targetY = nene.pos.y + 52;
      headSpeed = 6;
      maxSpeed = 300;
    } else if (nene.pose === 'crawl') {
      // Trail organically behind Nene along her 2D crawl tangent with a subtle centipede S-wave.
      const rad = ((nene.rotation - 90) * Math.PI) / 180;
      const dirX = Math.cos(rad);
      const dirY = Math.sin(rad);
      const perpX = -dirY;
      const perpY = dirX;
      const sway = Math.sin(t * 7.2) * 9;
      targetX = nene.pos.x - dirX * 54 * scale + perpX * sway;
      targetY = nene.pos.y - dirY * 54 * scale + perpY * sway;
      headSpeed = 7.5;
      maxSpeed = 340;
    } else if (nene.pose === 'hang') {
      // Trail neatly beside her ceiling hands without overlapping them.
      targetX = nene.pos.x - nene.facing * 56 * scale;
      targetY = nene.pos.y + 6;
      headSpeed = 6;
      maxSpeed = 300;
    } else if (nene.pose === 'jump' || nene.pose === 'vault' || nene.pose === 'fall') {
      targetX = nene.pos.x - nene.facing * 56 * scale;
      targetY = nene.pos.y - 6;
      headSpeed = 9;
      maxSpeed = 480;
    } else {
      targetX = nene.pos.x - nene.facing * 62 * scale;
      targetY = nene.pos.y - 4;
      headSpeed = 6;
      maxSpeed = 300;
    }
  }

  const clampedTarget = clampToBounds({ x: targetX, y: targetY }, bounds);
  const nextHead = clampToBounds(steerToward(cur[0], clampedTarget, headSpeed, maxSpeed, dt), bounds);

  const floorY = bounds
    ? clampCoord(nene.pos.y - 4, 14, Math.max(14, bounds.h - 14))
    : nene.pos.y - 4;
  const nearFloor = Math.abs(nextHead.y - floorY) < 28;
  const isTargetFloorWalk = mode === 'target' && Math.abs(clampedTarget.y - (nene.pos.y - 4)) < 30;
  const isGroundWalk =
    nearFloor &&
    (isTargetFloorWalk ||
      ((mode === 'follow' || mode === 'beside') &&
        nene.pose !== 'climb' &&
        nene.pose !== 'crawl' &&
        nene.pose !== 'hang' &&
        nene.pose !== 'jump' &&
        nene.pose !== 'vault'));

  if (isGroundWalk) {
    const headDx = nextHead.x - cur[0].x;
    const speedPx = dt > 1e-4 ? Math.abs(headDx) / dt : 0;
    const trailDir = Math.abs(headDx) > 0.08 ? (headDx > 0 ? -1 : 1) : -nene.facing;
    const wiggleAmp = Math.min(2.6, (speedPx / 60) * 2.6);
    const yLerp = Math.min(1, dt * 10);
    const xUnrollLerp = Math.min(1, dt * 6);

    const out: Vec[] = new Array(SEGMENT_COUNT);
    out[0] = nextHead;
    for (let i = 1; i < SEGMENT_COUNT; i++) {
      const idealX = nextHead.x + trailDir * i * 11;
      const idealY = floorY - Math.max(0, Math.sin(t * 9 - i * 0.85)) * wiggleAmp;
      const alongTrail = (cur[i].x - nextHead.x) * trailDir;
      const rx = alongTrail < i * 7.5 ? cur[i].x + (idealX - cur[i].x) * xUnrollLerp : cur[i].x;
      const ry = cur[i].y + (idealY - cur[i].y) * yLerp;

      const prevSeg = out[i - 1];
      const dx = rx - prevSeg.x;
      const dy = ry - prevSeg.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-4) {
        out[i] = { x: prevSeg.x + 11, y: prevSeg.y };
      } else {
        const inv = 11 / dist;
        out[i] = { x: prevSeg.x + dx * inv, y: prevSeg.y + dy * inv };
      }
    }
    return out;
  }

  return chainFollow(cur, nextHead, 11);
}

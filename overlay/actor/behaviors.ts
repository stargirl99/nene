import { cozyActive, zoomActive } from './buffs.ts';
import { daypartEnergy } from './daypart.ts';
import { PHYS } from './physics.ts';
import { nearestSurface } from './surfaces.ts';
import {
  IDLE_PHYS_INPUT,
  type Behavior,
  type BrainCtx,
  type ContextPropHint,
  type MascotState,
  type Obstacle,
  type PhysInput,
  type PoseId,
  type PropId,
  type Surface,
  type Vec,
} from './types.ts';

export const FLEE_HOVER_MS = 3500;

export function poseForState(
  state: MascotState,
  propHint?: ContextPropHint | null
): { pose: PoseId; prop: PropId } {
  switch (state) {
    case 'thinking':
      return { pose: 'think', prop: null };
    case 'reading':
      return {
        pose: 'read',
        prop: propHint === 'research-books' ? 'research-books' : 'book',
      };
    case 'analyzing':
      return {
        pose: 'inspect',
        prop: propHint === 'research-books' ? 'research-books' : 'magnifier',
      };
    case 'browsing':
      return { pose: 'inspect', prop: 'research-books' };
    case 'delegating':
      return { pose: 'inspect', prop: 'clipboard' };
    case 'coding':
      return {
        pose: 'type',
        prop:
          propHint === 'notebook-pen'
            ? 'notebook-pen'
            : propHint === 'coffee-code'
              ? 'coffee-code'
              : 'keyboard',
      };
    case 'running':
      return { pose: 'terminal', prop: 'terminal' };
    case 'error':
      return { pose: 'flustered', prop: null };
    case 'celebrating':
      return { pose: 'cheer', prop: null };
    case 'sleeping':
      return { pose: 'sleep', prop: null };
    default:
      return { pose: 'sip', prop: 'mug' };
  }
}

function getFloor(surfaces: Surface[]): Surface {
  return surfaces.find((s) => s.kind === 'floor') || surfaces[0];
}

function clampToFloor(x: number, floor: Surface): number {
  return Math.max(floor.a.x, Math.min(floor.b.x, x));
}

function isNearMovingCursor(x: number, y: number, c: BrainCtx): boolean {
  if (!c.cursor || c.cursorMovedMs >= 800) return false;
  return Math.hypot(x - c.cursor.x, y - c.cursor.y) < 160;
}

function isInAvoidZone(x: number, y: number, c: BrainCtx): boolean {
  const rects = c.avoidRects;
  if (!Array.isArray(rects) || rects.length === 0) return false;
  const bodyLeft = x - 52;
  const bodyRight = x + 52;
  const bodyTop = y - 126;
  const bodyBottom = y;
  for (const r of rects) {
    if (!r || r.width <= 0 || r.height <= 0) continue;
    if (bodyRight > r.x && bodyLeft < r.x + r.width && bodyBottom > r.y && bodyTop < r.y + r.height) {
      return true;
    }
  }
  return false;
}

function findClearFloorX(c: BrainCtx, preferredX: number): number {
  const floor = getFloor(c.surfaces);
  const clamped = clampToFloor(preferredX, floor);
  if (!isInAvoidZone(clamped, floor.a.y, c)) return clamped;

  const rects = c.avoidRects || [];
  let best = clamped;
  let bestDist = Infinity;
  for (const r of rects) {
    if (!r || r.width <= 0 || r.height <= 0) continue;
    for (const cand of [clampToFloor(r.x - 90, floor), clampToFloor(r.x + r.width + 90, floor)]) {
      if (isInAvoidZone(cand, floor.a.y, c)) continue;
      const d = Math.abs(cand - clamped);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
  }
  if (bestDist < Infinity) return best;
  const leftEdge = clampToFloor(floor.a.x + 24, floor);
  const rightEdge = clampToFloor(floor.b.x - 24, floor);
  if (!isInAvoidZone(leftEdge, floor.a.y, c)) return leftEdge;
  if (!isInAvoidZone(rightEdge, floor.a.y, c)) return rightEdge;
  return clamped;
}

function pickClearSide(c: BrainCtx): -1 | 1 | 0 {
  const floor = getFloor(c.surfaces);
  const leftClear = !isInAvoidZone(floor.a.x, floor.a.y, c);
  const rightClear = !isInAvoidZone(floor.b.x, floor.a.y, c);
  if (!leftClear && !rightClear) return 0;
  if (leftClear && !rightClear) return -1;
  if (!leftClear && rightClear) return 1;
  if (c.cursor && c.cursorMovedMs < 800) {
    return c.body.pos.x <= c.cursor.x ? -1 : 1;
  }
  return c.rng() < 0.5 ? -1 : 1;
}

function pickPoliteTargetX(c: BrainCtx, minDist = 110): number {
  const floor = getFloor(c.surfaces);
  const ledges = c.surfaces.filter((s) => s.kind === 'ledge');
  if (ledges.length > 0 && c.rng() < 0.3) {
    const l = ledges[Math.floor(c.rng() * ledges.length)];
    const mid = clampToFloor((l.a.x + l.b.x) / 2, floor);
    if (!isNearMovingCursor(mid, l.a.y, c) && !isInAvoidZone(mid, l.a.y, c)) return mid;
  }
  const span = Math.max(1, floor.b.x - floor.a.x);
  // Prefer targets clear of chat input and on the same side of a moving cursor.
  for (let tries = 0; tries < 18; tries++) {
    const cand = floor.a.x + c.rng() * span;
    if (Math.abs(cand - c.body.pos.x) < minDist && span > minDist * 2) continue;
    if (isInAvoidZone(cand, floor.a.y, c)) continue;
    if (isNearMovingCursor(cand, floor.a.y, c)) continue;
    if (c.cursor && c.cursorMovedMs < 800 && Math.abs(floor.a.y - c.cursor.y) < 180) {
      const crossesCursor =
        (c.body.pos.x < c.cursor.x && cand > c.cursor.x - 160) ||
        (c.body.pos.x > c.cursor.x && cand < c.cursor.x + 160);
      if (crossesCursor && tries < 10) continue;
    }
    return cand;
  }
  if (c.cursor) {
    const away =
      c.cursor.x > (floor.a.x + floor.b.x) / 2
        ? clampToFloor(floor.a.x + 20, floor)
        : clampToFloor(floor.b.x - 20, floor);
    return findClearFloorX(c, away);
  }
  return findClearFloorX(c, floor.a.x + span * 0.5);
}

function computeBallisticJumpV(dy: number): number {
  const height = Math.max(24, dy + 34);
  return Math.max(400, Math.min(780, Math.sqrt(2 * PHYS.GRAVITY * height)));
}

function findObstacleAhead(
  x: number,
  y: number,
  moveDir: -1 | 0 | 1,
  obstacles?: Obstacle[]
): Obstacle | null {
  if (moveDir === 0 || !Array.isArray(obstacles) || obstacles.length === 0) return null;
  for (const ob of obstacles) {
    if (!ob || ob.width < 48 || ob.height < 24 || ob.height > 150) continue;
    // Only hurdle obstacles near Nene's current elevation (floor/card level).
    if (y < ob.y - 12 || y > ob.y + ob.height + 56) continue;
    const edgeDist = moveDir > 0 ? ob.x - x : x - (ob.x + ob.width);
    if (edgeDist >= 14 && edgeDist <= 68) {
      return ob;
    }
  }
  return null;
}

function pickClimbableWalls(c: BrainCtx): Surface[] {
  const floor = getFloor(c.surfaces);
  return c.surfaces.filter((s) => {
    if (s.kind !== 'wall-left' && s.kind !== 'wall-right') return false;
    if (s.b.y - s.a.y < 140) return false;
    if (Math.abs(s.b.y - floor.a.y) > 48) return false;
    return !isInAvoidZone(s.a.x, floor.a.y, c);
  });
}

function moveTowardX(curX: number, targetX: number, run: boolean, tol = 8): PhysInput {
  const dx = targetX - curX;
  if (Math.abs(dx) <= tol) return IDLE_PHYS_INPUT;
  return {
    moveX: dx > 0 ? 1 : -1,
    run,
    climb: 0,
    jump: false,
    release: false,
  };
}

function hasSupportAt(surfaces: Surface[], x: number, y: number): boolean {
  for (const s of surfaces) {
    if (s.kind !== 'floor' && s.kind !== 'ledge') continue;
    if (Math.abs(s.a.y - y) <= 18 && x >= s.a.x - 14 && x <= s.b.x + 14) {
      return true;
    }
  }
  return false;
}

function navigateToAnchor(c: BrainCtx, target: Vec, run: boolean): { input: PhysInput; pose: PoseId; arrived: boolean } {
  const floor = getFloor(c.surfaces);
  const tx = clampToFloor(target.x, floor);
  // If an elevated anchor has no supporting ledge (e.g. sidePane mid-air point), stay on the floor below it.
  const ty =
    target.y < floor.a.y - 16 && !hasSupportAt(c.surfaces, tx, target.y)
      ? floor.a.y
      : target.y;
  const dx = tx - c.body.pos.x;
  const dy = c.body.pos.y - ty; // positive means target is higher than Nene

  // Already at target elevation
  if (Math.abs(dy) <= 16) {
    if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
      const dir: -1 | 0 | 1 = Math.abs(dx) > 4 ? (dx > 0 ? 1 : -1) : 0;
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, release: true }, pose: 'fall', arrived: false };
    }
    if (c.body.mode === 'air') {
      const dir: -1 | 0 | 1 = Math.abs(dx) > 8 ? (dx > 0 ? 1 : -1) : 0;
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, run }, pose: 'fall', arrived: false };
    }
    if (Math.abs(dx) <= 14) {
      return { input: IDLE_PHYS_INPUT, pose: 'stand', arrived: true };
    }
    const fast = run && Math.abs(dx) > 120;
    return {
      input: moveTowardX(c.body.pos.x, tx, fast, 14),
      pose: fast ? 'run' : 'walk',
      arrived: false,
    };
  }

  // Target is lower than Nene -> drop down toward it
  if (dy < -16) {
    const dir: -1 | 0 | 1 = Math.abs(dx) > 10 ? (dx > 0 ? 1 : -1) : 0;
    if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, release: true }, pose: 'fall', arrived: false };
    }
    if (c.body.mode === 'ground' && c.body.surfaceId?.startsWith('ledge:')) {
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, release: true }, pose: 'fall', arrived: false };
    }
    if (c.body.mode === 'air') {
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, run }, pose: 'fall', arrived: false };
    }
    const fast = run && Math.abs(dx) > 44;
    return {
      input: moveTowardX(c.body.pos.x, tx, fast, 14),
      pose: fast ? 'run' : 'walk',
      arrived: Math.abs(dx) <= 14,
    };
  }

  // Target is higher than Nene (dy > 16)
  if (c.body.mode === 'air') {
    const dir: -1 | 0 | 1 = Math.abs(dx) > 8 ? (dx > 0 ? 1 : -1) : 0;
    return { input: { ...IDLE_PHYS_INPUT, moveX: dir, run: true }, pose: 'fall', arrived: false };
  }

  // Within single-jump height (<= 115px): approach closely enough for apex to clear the ledge
  if (dy <= 115 && c.body.mode === 'ground') {
    if (Math.abs(dx) > 64) {
      const fast = run && Math.abs(dx) > 44;
      return { input: moveTowardX(c.body.pos.x, tx, fast, 10), pose: fast ? 'run' : 'walk', arrived: false };
    }
    const dir: -1 | 0 | 1 = Math.abs(dx) > 10 ? (dx > 0 ? 1 : -1) : 0;
    return {
      input: { ...IDLE_PHYS_INPUT, moveX: dir, run: true, jump: true, jumpV: computeBallisticJumpV(dy) },
      pose: 'jump',
      arrived: false,
    };
  }

  // Higher than a single jump: only pick a wall reachable at Nene's current elevation so she never stalls at a wall gap.
  const reachableWalls = c.surfaces.filter(
    (s) =>
      (s.kind === 'wall-left' || s.kind === 'wall-right') &&
      s.a.y <= ty + 8 &&
      c.body.pos.y >= s.a.y - 2 &&
      c.body.pos.y <= s.b.y + 2
  );
  let bestWall = reachableWalls[0];
  for (const w of reachableWalls) {
    if (!bestWall || Math.abs(w.a.x - tx) < Math.abs(bestWall.a.x - tx)) {
      bestWall = w;
    }
  }

  if (c.body.mode === 'wall') {
    if (c.body.pos.y <= ty - 14) {
      const dir: -1 | 0 | 1 = dx >= 0 ? 1 : -1;
      return { input: { ...IDLE_PHYS_INPUT, moveX: dir, run: true, release: true }, pose: 'fall', arrived: false };
    }
    return { input: { ...IDLE_PHYS_INPUT, climb: 1 }, pose: 'climb', arrived: false };
  }

  if (c.body.mode === 'ceiling') {
    const dir: -1 | 0 | 1 = dx >= 0 ? 1 : -1;
    return { input: { ...IDLE_PHYS_INPUT, moveX: dir, release: true }, pose: 'fall', arrived: false };
  }

  if (bestWall) {
    const wdx = bestWall.a.x - c.body.pos.x;
    if (Math.abs(wdx) <= 4) {
      // Interior walls attach on climb > 0 with moveX: 0; outer walls push gently toward the edge.
      const pushDir: -1 | 0 | 1 =
        bestWall.id === 'wall-left' ? -1 : bestWall.id === 'wall-right' ? 1 : 0;
      return { input: { ...IDLE_PHYS_INPUT, moveX: pushDir, climb: 1 }, pose: 'climb', arrived: false };
    }
    const fast = run && Math.abs(wdx) > 44;
    return { input: moveTowardX(c.body.pos.x, bestWall.a.x, fast, 3), pose: fast ? 'run' : 'walk', arrived: false };
  }

  return { input: IDLE_PHYS_INPUT, pose: 'stand', arrived: true };
}

export function createBehaviors(): Behavior[] {
  // 1. tap-glass (approval alarm — preempts lock-in)
  let tapElapsed = 0;
  const tapGlass: Behavior = {
    id: 'tap-glass',
    cooldownMs: 0,
    score: (c) => (c.snap.awaitingApproval ? 1100 : 0),
    start() {
      tapElapsed = 0;
    },
    tick(c, dt) {
      tapElapsed += dt;
      if (!c.snap.awaitingApproval) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, expr: 'surprised', done: false };
      }
      if (c.body.mode === 'air') {
        return { input: IDLE_PHYS_INPUT, pose: 'fall', prop: null, expr: 'surprised', done: false };
      }
      const floor = getFloor(c.surfaces);
      const centerX = (floor.a.x + floor.b.x) / 2;
      const dx = centerX - c.body.pos.x;
      if (Math.abs(dx) > 14 && tapElapsed < 8) {
        const fast = Math.abs(dx) > 40;
        return {
          input: moveTowardX(c.body.pos.x, centerX, fast, 14),
          pose: fast ? 'run' : 'walk',
          prop: null,
          expr: 'surprised',
          done: false,
        };
      }
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'knock',
        prop: null,
        expr: 'surprised',
        done: false,
      };
    },
  };

  // 2. lock-in
  let lockElapsed = 0;
  const lockIn: Behavior = {
    id: 'lock-in',
    cooldownMs: 0,
    score: (c) => (c.snap.lockedIn ? 1000 : 0),
    start() {
      lockElapsed = 0;
    },
    tick(c, dt) {
      lockElapsed += dt;
      if (!c.snap.lockedIn) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      const floor = getFloor(c.surfaces);
      const defaultTarget: Vec = {
        x: findClearFloorX(c, clampToFloor(c.bounds.w - 145, floor)),
        y: floor.a.y,
      };
      const target: Vec = c.anchor
        ? {
            x:
              c.anchor.y >= floor.a.y - 16
                ? findClearFloorX(c, c.anchor.x)
                : clampToFloor(c.anchor.x, floor),
            y: c.anchor.y,
          }
        : defaultTarget;
      const maxTravel = Math.max(10, (floor.b.x - floor.a.x) / PHYS.RUN + (floor.a.y / PHYS.CLIMB) + 4);

      if (lockElapsed < maxTravel) {
        const nav = navigateToAnchor(c, target, true);
        if (!nav.arrived) {
          return { input: nav.input, pose: nav.pose, prop: null, done: false };
        }
      } else if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      } else if (c.body.mode === 'air') {
        return { input: IDLE_PHYS_INPUT, pose: 'fall', prop: null, done: false };
      }

      const hint = c.propHint ?? c.snap.context?.project?.propHint ?? null;
      const mapped = poseForState(c.snap.state, hint);
      const expr =
        c.snap.state === 'error'
          ? 'error'
          : c.snap.state === 'analyzing' || c.snap.state === 'browsing'
            ? 'curious'
            : c.snap.state === 'delegating'
              ? 'smug'
              : 'focused';
      return {
        input: IDLE_PHYS_INPUT,
        pose: mapped.pose,
        prop: mapped.prop,
        expr,
        done: false,
      };
    },
  };

  // 3. flustered (error reaction)
  let flustT = 0;
  const flustered: Behavior = {
    id: 'flustered',
    cooldownMs: 3000,
    score: (c) => (c.snap.state === 'error' ? 950 : 0),
    start() {
      flustT = 0;
    },
    tick(c, dt) {
      flustT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, expr: 'error', done: false };
      }
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'flustered',
        prop: null,
        expr: 'error',
        done: flustT >= 2.5 && c.snap.state !== 'error',
      };
    },
  };

  // 4. celebrate (2.5 s cheer + 2 hops)
  let celT = 0;
  let celHops = 0;
  const celebrate: Behavior = {
    id: 'celebrate',
    cooldownMs: 3000,
    score: (c) => (c.snap.state === 'celebrating' ? 900 : 0),
    start() {
      celT = 0;
      celHops = 0;
    },
    tick(c, dt) {
      celT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, expr: 'happy', done: false };
      }
      let jump = false;
      if (c.body.mode === 'ground' && ((celHops === 0 && celT > 0.25) || (celHops === 1 && celT > 1.25))) {
        jump = true;
        celHops++;
      }
      return {
        input: { ...IDLE_PHYS_INPUT, jump },
        pose: 'cheer',
        prop: null,
        expr: 'happy',
        done: celT >= 2.5,
      };
    },
  };

  // 5. flee-cursor (run 220px away after hover threshold, staying clear of chat input and never waking from sleep)
  let fleeTargetX = 0;
  let fleeT = 0;
  const fleeCursor: Behavior = {
    id: 'flee-cursor',
    cooldownMs: 5000,
    score: (c) => (!c.parked && c.hoverMs > FLEE_HOVER_MS && c.cursor && c.snap.state !== 'sleeping' ? 800 : 0),
    start(c) {
      fleeT = 0;
      const floor = getFloor(c.surfaces);
      const cx = c.cursor ? c.cursor.x : c.body.pos.x;
      const dir = c.body.pos.x >= cx ? 1 : -1;
      let target = c.body.pos.x + dir * 220;
      if (target < floor.a.x + 20 || target > floor.b.x - 20) {
        target = c.body.pos.x - dir * 220;
      }
      fleeTargetX = findClearFloorX(c, Math.max(floor.a.x, Math.min(floor.b.x, target)));
    },
    tick(c, dt) {
      fleeT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      const dx = fleeTargetX - c.body.pos.x;
      if (Math.abs(dx) <= 12 || fleeT >= 3.5) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      return {
        input: moveTowardX(c.body.pos.x, fleeTargetX, true, 12),
        pose: 'run',
        prop: null,
        expr: 'surprised',
        done: false,
      };
    },
  };

  // 6. nap (scores above avoid-input and steps clear of chatInput once before curling up)
  let napTargetX = 0;
  let stretchUntil = 0;
  const nap: Behavior = {
    id: 'nap',
    cooldownMs: 2000,
    score: (c) => (c.snap.state === 'sleeping' ? 770 : 0),
    start(c) {
      const near = nearestSurface(c.body.pos, c.surfaces, ['floor', 'ledge']);
      napTargetX = findClearFloorX(c, near.point.x);
      stretchUntil = c.now + 1600;
    },
    tick(c) {
      if (c.snap.state !== 'sleeping') {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      if (c.body.mode === 'air') {
        return { input: IDLE_PHYS_INPUT, pose: 'fall', prop: null, done: false };
      }
      if (c.now < stretchUntil) {
        return { input: IDLE_PHYS_INPUT, pose: 'stretch', prop: null, expr: 'yawn', done: false };
      }
      if (Math.abs(napTargetX - c.body.pos.x) > 12) {
        return {
          input: moveTowardX(c.body.pos.x, napTargetX, false, 12),
          pose: 'walk',
          prop: null,
          done: false,
        };
      }
      return { input: IDLE_PHYS_INPUT, pose: 'sleep', prop: null, expr: 'sleep', done: false };
    },
  };

  // 7. wander
  let wanderTargetX = 0;
  let wanderT = 0;
  let wanderMaxT = 12;
  let wanderRepickAt = 0;
  const wander: Behavior = {
    id: 'wander',
    cooldownMs: 3500,
    score: (c) => {
      const base = (30 + (c.snap.stats?.energy ?? 80) * 0.12) * daypartEnergy(c.daypart ?? 'day');
      if (zoomActive(c.buffs, c.now)) return base + 40;
      if (cozyActive(c.buffs, c.now)) return base * 0.4;
      return base;
    },
    start(c) {
      wanderT = 0;
      wanderRepickAt = 0;
      const minDist = zoomActive(c.buffs, c.now) ? 200 : 130;
      wanderTargetX = pickPoliteTargetX(c, minDist);
      const dist = Math.abs(wanderTargetX - c.body.pos.x);
      wanderMaxT = Math.min(40, Math.max(12, dist / PHYS.WALK + 4));
    },
    tick(c, dt) {
      wanderT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      const floor = getFloor(c.surfaces);
      if (wanderT >= wanderRepickAt && isNearMovingCursor(wanderTargetX, floor.a.y, c)) {
        const minDist = zoomActive(c.buffs, c.now) ? 200 : 130;
        wanderTargetX = pickPoliteTargetX(c, minDist);
        wanderRepickAt = wanderT + 1.4;
      }
      if (Math.abs(wanderTargetX - c.body.pos.x) <= 8 || wanderT >= wanderMaxT) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      const stepIn = moveTowardX(c.body.pos.x, wanderTargetX, false, 8);
      if (c.body.mode === 'ground' && !cozyActive(c.buffs, c.now)) {
        const ob = findObstacleAhead(c.body.pos.x, c.body.pos.y, stepIn.moveX, c.obstacles);
        if (ob) {
          return {
            input: { ...stepIn, run: true, jump: true, jumpV: Math.min(620, 440 + ob.height * 1.6) },
            pose: 'vault',
            prop: null,
            expr: 'happy',
            done: false,
          };
        }
      }
      return {
        input: stepIn,
        pose: c.body.mode === 'air' ? 'vault' : 'walk',
        prop: null,
        done: false,
      };
    },
  };

  // 8. sip
  let sipDur = 7;
  let sipT = 0;
  const sip: Behavior = {
    id: 'sip',
    cooldownMs: 3000,
    score: (c) =>
      cozyActive(c.buffs, c.now)
        ? 160
        : 38 + ((c.snap.stats?.energy ?? 80) < 50 ? 20 : 0) + (c.daypart === 'late' ? 10 : 0),
    start(c) {
      sipT = 0;
      sipDur = cozyActive(c.buffs, c.now) ? 12 + c.rng() * 4 : 6 + c.rng() * 5;
    },
    tick(c, dt) {
      sipT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'sip',
        prop: 'mug',
        done: sipT >= sipDur,
      };
    },
  };

  // 9. play-muka (Nene leans down with sparkle eyes to pet/boop Muka while Muka spins/scurries happily)
  let playDur = 5;
  let playT = 0;
  const playMuka: Behavior = {
    id: 'play-muka',
    cooldownMs: 4000,
    score: (c) => 22 + (c.snap.stats?.affection ?? 70) * 0.12,
    start(c) {
      playT = 0;
      playDur = 4 + c.rng() * 2;
    },
    tick(c, dt) {
      playT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      const inBoop = playT >= 0.45 && playT < playDur - 0.55;
      return {
        input: IDLE_PHYS_INPUT,
        pose: inBoop ? 'lean' : 'stand',
        prop: null,
        expr: inBoop ? 'sparkle' : 'happy',
        done: playT >= playDur,
      };
    },
  };

  // 9b. late-stretch (evening / late-night cozy overhead stretch & quiet sit)
  let stretchT = 0;
  const lateStretch: Behavior = {
    id: 'late-stretch',
    cooldownMs: 32000,
    score: (c) => {
      if (c.snap.lockedIn || c.snap.state !== 'idle' || c.body.mode !== 'ground') return 0;
      const dp = c.daypart ?? 'day';
      return dp === 'late' ? 30 : dp === 'evening' ? 14 : 0;
    },
    start() {
      stretchT = 0;
    },
    tick(c, dt) {
      stretchT += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      if (stretchT < 2.2) {
        return {
          input: IDLE_PHYS_INPUT,
          pose: 'stretch',
          prop: null,
          expr: 'yawn',
          done: false,
        };
      }
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'sit',
        prop: null,
        expr: 'drowsy',
        done: stretchT >= 6.5,
      };
    },
  };

  // 10. sit-ledge (now climbs or hops onto elevated chat-rim, sidebar shelves, tabs, or floor edges)
  let sitTarget: Vec = { x: 0, y: 0 };
  let sitDur = 8;
  let sitT = 0;
  let sitElapsed = 0;
  let sitMaxWalk = 14;
  const sitLedge: Behavior = {
    id: 'sit-ledge',
    cooldownMs: 4000,
    score: () => 26,
    start(c) {
      sitT = 0;
      sitElapsed = 0;
      sitDur = 6 + c.rng() * 6;
      const floor = getFloor(c.surfaces);
      const ledges = c.surfaces.filter(
        (s) =>
          s.kind === 'ledge' &&
          !isNearMovingCursor((s.a.x + s.b.x) / 2, s.a.y, c) &&
          !isInAvoidZone((s.a.x + s.b.x) / 2, s.a.y, c)
      );
      if (ledges.length > 0 && c.rng() < 0.7) {
        const l = ledges[Math.floor(c.rng() * ledges.length)];
        sitTarget = { x: clampToFloor((l.a.x + l.b.x) / 2, floor), y: l.a.y };
      } else {
        const leftCand = findClearFloorX(c, clampToFloor(floor.a.x + 28, floor));
        const rightCand = findClearFloorX(c, clampToFloor(floor.b.x - 28, floor));
        const pickX = isNearMovingCursor(rightCand, floor.a.y, c)
          ? leftCand
          : isNearMovingCursor(leftCand, floor.a.y, c)
            ? rightCand
            : c.rng() < 0.5
              ? leftCand
              : rightCand;
        sitTarget = { x: pickX, y: floor.a.y };
      }
      sitMaxWalk = Math.min(45, Math.max(16, (floor.b.x - floor.a.x) / PHYS.WALK + 8));
    },
    tick(c, dt) {
      sitElapsed += dt;
      const nav = navigateToAnchor(c, sitTarget, false);
      if (!nav.arrived) {
        if (sitElapsed >= sitMaxWalk) {
          return {
            input: { ...IDLE_PHYS_INPUT, release: c.body.mode === 'wall' || c.body.mode === 'ceiling' },
            pose: 'stand',
            prop: null,
            done: true,
          };
        }
        return {
          input: nav.input,
          pose: nav.pose,
          prop: null,
          done: false,
        };
      }
      sitT += dt;
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'sit-ledge',
        prop: null,
        done: sitT >= sitDur,
      };
    },
  };

  // 11. climb-wall (climbs interior pane dividers AND outer window edges, exits via wall-slide or wall-jump!)
  let climbWallId = 'wall-right';
  let climbWallX = 300;
  let climbWallSide: -1 | 1 = 1;
  let climbTargetY = 300;
  let climbHoldDur = 3.5;
  let climbPhase: 'approach' | 'up' | 'hold' | 'slide' | 'down' = 'approach';
  let climbHoldT = 0;
  let climbTotalT = 0;
  let climbMaxT = 26;
  let climbExitMode: 'slide' | 'wall-jump' | 'down' = 'slide';
  const climbWall: Behavior = {
    id: 'climb-wall',
    cooldownMs: 12000,
    score: (c) => {
      if (cozyActive(c.buffs, c.now)) return 0;
      const energy = c.snap.stats?.energy ?? 80;
      if (energy <= 38) return 0;
      const walls = pickClimbableWalls(c);
      if (walls.length === 0) return 0;
      const hasInterior = walls.some((w) => w.id.startsWith('wall:'));
      return ((hasInterior ? 20 : 14) + energy * 0.08) * daypartEnergy(c.daypart ?? 'day');
    },
    start(c) {
      const floor = getFloor(c.surfaces);
      const walls = pickClimbableWalls(c);
      const interiorWalls = walls.filter((w) => w.id.startsWith('wall:'));
      const pool = interiorWalls.length > 0 && c.rng() < 0.65 ? interiorWalls : walls;
      const chosen = pool.length > 0 ? pool[Math.floor(c.rng() * pool.length)] : null;
      if (chosen) {
        climbWallId = chosen.id;
        climbWallX = chosen.a.x;
        climbWallSide = chosen.kind === 'wall-left' ? -1 : 1;
      } else {
        const side = pickClearSide(c);
        climbWallSide = side === 0 ? -1 : side;
        climbWallId = climbWallSide === 1 ? 'wall-right' : 'wall-left';
        climbWallX = climbWallSide === 1 ? floor.b.x : floor.a.x;
      }
      const topY = chosen ? chosen.a.y : 32;
      const spanY = Math.max(60, floor.a.y - topY);
      climbTargetY = floor.a.y - spanY * (0.28 + c.rng() * 0.45);
      climbHoldDur = 2.4 + c.rng() * 2.6;
      climbHoldT = 0;
      climbTotalT = 0;
      climbPhase = 'approach';
      const roll = c.rng();
      climbExitMode = roll < 0.48 ? 'slide' : roll < 0.8 ? 'wall-jump' : 'down';
      const walkTime = (floor.b.x - floor.a.x) / PHYS.WALK;
      const climbTime = (spanY * 2) / PHYS.CLIMB;
      climbMaxT = Math.min(80, Math.max(26, walkTime + climbTime + climbHoldDur + 8));
    },
    tick(c, dt) {
      climbTotalT += dt;
      if (climbTotalT > climbMaxT) {
        return {
          input: { ...IDLE_PHYS_INPUT, release: c.body.mode === 'wall' || c.body.mode === 'ceiling' },
          pose: 'fall',
          prop: null,
          done: true,
        };
      }
      const activeWall = c.surfaces.find((s) => s.id === climbWallId);
      const targetX = activeWall ? activeWall.a.x : climbWallX;

      if (climbPhase === 'approach') {
        if (c.body.mode === 'wall') {
          climbPhase = 'up';
        } else if (c.body.mode === 'ceiling') {
          return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
        } else if (Math.abs(targetX - c.body.pos.x) > 3) {
          return {
            input: moveTowardX(c.body.pos.x, targetX, false, 3),
            pose: 'walk',
            prop: null,
            done: false,
          };
        } else {
          const pushDir: -1 | 0 | 1 =
            climbWallId === 'wall-left' ? -1 : climbWallId === 'wall-right' ? 1 : 0;
          return {
            input: { ...IDLE_PHYS_INPUT, moveX: pushDir, climb: 1 },
            pose: 'climb',
            prop: null,
            done: false,
          };
        }
      }

      if (climbPhase === 'up') {
        if (c.body.mode !== 'wall') {
          return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: true };
        }
        if (c.body.pos.y <= climbTargetY) {
          climbPhase = 'hold';
          return { input: IDLE_PHYS_INPUT, pose: 'climb', prop: null, expr: 'curious', done: false };
        }
        return { input: { ...IDLE_PHYS_INPUT, climb: 1 }, pose: 'climb', prop: null, done: false };
      }

      if (climbPhase === 'hold') {
        climbHoldT += dt;
        if (climbHoldT >= climbHoldDur) {
          if (climbExitMode === 'wall-jump') {
            const away: -1 | 1 = climbWallSide === 1 ? -1 : 1;
            return {
              input: { ...IDLE_PHYS_INPUT, moveX: away, jump: true, jumpV: 500 },
              pose: 'jump',
              prop: null,
              expr: 'happy',
              done: true,
            };
          }
          climbPhase = climbExitMode === 'slide' ? 'slide' : 'down';
        }
        return { input: IDLE_PHYS_INPUT, pose: 'climb', prop: null, expr: 'curious', done: false };
      }

      if (climbPhase === 'slide') {
        if (c.body.mode === 'ground' || c.body.mode === 'air') {
          return { input: IDLE_PHYS_INPUT, pose: 'land', prop: null, expr: 'smug', done: true };
        }
        return {
          input: { ...IDLE_PHYS_INPUT, wallSlide: true },
          pose: 'wall-slide',
          prop: null,
          expr: 'focused',
          done: false,
        };
      }

      // down
      if (c.body.mode === 'ground') {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      return { input: { ...IDLE_PHYS_INPUT, climb: -1 }, pose: 'climb', prop: null, done: false };
    },
  };

  // 12. peek-edge
  let peekSide: -1 | 1 = 1;
  let peekT = 0;
  let peekTotal = 0;
  let peekMaxWalk = 16;
  const peekEdge: Behavior = {
    id: 'peek-edge',
    cooldownMs: 14000,
    score: (c) => (cozyActive(c.buffs, c.now) || pickClearSide(c) === 0 ? 0 : 10),
    start(c) {
      const floor = getFloor(c.surfaces);
      const side = pickClearSide(c);
      peekSide = side === 0 ? -1 : side;
      peekT = 0;
      peekTotal = 0;
      peekMaxWalk = Math.min(50, Math.max(16, (floor.b.x - floor.a.x) / PHYS.WALK + 4));
    },
    tick(c, dt) {
      peekTotal += dt;
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      const floor = getFloor(c.surfaces);
      const edgeX = peekSide === 1 ? floor.b.x : floor.a.x;
      if (Math.abs(edgeX - c.body.pos.x) > 6) {
        if (peekTotal >= peekMaxWalk) {
          return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
        }
        return {
          input: moveTowardX(c.body.pos.x, edgeX, false, 6),
          pose: 'walk',
          prop: null,
          done: false,
        };
      }
      peekT += dt;
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'peek',
        prop: null,
        done: peekT >= 4,
      };
    },
  };

  // 13. hang-ceiling
  let hangSide: -1 | 1 = 1;
  let hangDur = 4;
  let hangT = 0;
  let hangTotal = 0;
  let hangMaxT = 28;
  const hangCeiling: Behavior = {
    id: 'hang-ceiling',
    cooldownMs: 18000,
    score: (c) =>
      !cozyActive(c.buffs, c.now) && (c.snap.stats?.energy ?? 80) > 55 && pickClearSide(c) !== 0
        ? 8 * daypartEnergy(c.daypart ?? 'day')
        : 0,
    start(c) {
      const floor = getFloor(c.surfaces);
      const ceil = c.surfaces.find((s) => s.kind === 'ceiling');
      const topY = ceil ? ceil.a.y : 32;
      const spanY = Math.max(40, floor.a.y - topY);
      const side = pickClearSide(c);
      hangSide = side === 0 ? -1 : side;
      hangDur = 3 + c.rng() * 4;
      hangT = 0;
      hangTotal = 0;
      const walkTime = (floor.b.x - floor.a.x) / PHYS.WALK;
      const climbTime = spanY / PHYS.CLIMB;
      hangMaxT = Math.min(80, Math.max(28, walkTime + climbTime + hangDur + 10));
    },
    tick(c, dt) {
      hangTotal += dt;
      if (hangTotal > hangMaxT) {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: true };
      }
      const floor = getFloor(c.surfaces);
      const wallX = hangSide === 1 ? floor.b.x : floor.a.x;

      if (c.body.mode === 'ground') {
        if (Math.abs(wallX - c.body.pos.x) > 3) {
          return {
            input: moveTowardX(c.body.pos.x, wallX, false, 3),
            pose: 'walk',
            prop: null,
            done: false,
          };
        }
        return { input: { ...IDLE_PHYS_INPUT, moveX: hangSide, climb: 1 }, pose: 'climb', prop: null, done: false };
      }

      if (c.body.mode === 'wall') {
        return { input: { ...IDLE_PHYS_INPUT, climb: 1 }, pose: 'climb', prop: null, done: false };
      }

      if (c.body.mode === 'ceiling') {
        hangT += dt;
        const shimmy: -1 | 0 | 1 = hangT < 1.5 ? (hangSide === 1 ? -1 : 1) : 0;
        if (hangT >= hangDur) {
          return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: true };
        }
        return {
          input: { ...IDLE_PHYS_INPUT, moveX: shimmy },
          pose: 'hang',
          prop: null,
          done: false,
        };
      }

      return { input: IDLE_PHYS_INPUT, pose: 'fall', prop: null, done: false };
    },
  };

  // 14. perch-chat (idle post-stop anchor on chatInput ledge)
  let perchElapsed = 0;
  let perchSitT = 0;
  const perchChat: Behavior = {
    id: 'perch-chat',
    cooldownMs: 8000,
    score: (c) => {
      if (c.snap.lockedIn || c.snap.state !== 'idle' || !c.anchor) return 0;
      const floor = getFloor(c.surfaces);
      return c.anchor.y < floor.a.y - 8 ? 720 : 0;
    },
    start() {
      perchElapsed = 0;
      perchSitT = 0;
    },
    tick(c, dt) {
      perchElapsed += dt;
      if (!c.anchor || c.snap.lockedIn) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      const nav = navigateToAnchor(c, c.anchor, false);
      if (!nav.arrived && perchElapsed < 14) {
        return { input: nav.input, pose: nav.pose, prop: null, done: false };
      }
      perchSitT += dt;
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'sit-ledge',
        prop: null,
        done: perchSitT >= 8 || perchElapsed >= 22,
      };
    },
  };

  // 15. avoid-input (politely sidestep out of the chat input box when idle so typing is never blocked)
  let avoidTargetX = 0;
  let avoidT = 0;
  const avoidInput: Behavior = {
    id: 'avoid-input',
    cooldownMs: 3500,
    score: (c) => {
      if (c.snap.lockedIn || c.snap.state === 'sleeping' || c.body.mode !== 'ground') return 0;
      if (!isInAvoidZone(c.body.pos.x, c.body.pos.y, c)) return 0;
      const clearX = findClearFloorX(c, c.body.pos.x);
      return Math.abs(clearX - c.body.pos.x) > 20 ? 760 : 0;
    },
    start(c) {
      avoidT = 0;
      avoidTargetX = findClearFloorX(c, c.body.pos.x);
    },
    tick(c, dt) {
      avoidT += dt;
      if (c.body.mode !== 'ground' || Math.abs(avoidTargetX - c.body.pos.x) <= 10 || avoidT >= 6) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      return {
        input: moveTowardX(c.body.pos.x, avoidTargetX, false, 10),
        pose: 'walk',
        prop: null,
        done: false,
      };
    },
  };

  // 16. peek-input (walks beside chat input and leans in curiously while user types)
  let peekInputTargetX = 0;
  let peekInputBoxCenterX = 0;
  let peekInputT = 0;
  let peekInputLeanT = 0;
  let peekInputHintFalseMs = 0;

  function resolvePeekInputTarget(c: BrainCtx): { x: number; boxCenterX: number } | null {
    const rect = c.avoidRects?.[0];
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const floor = getFloor(c.surfaces);
    const left = findClearFloorX(c, rect.x - 1);
    if (left < rect.x && !isInAvoidZone(left, floor.a.y, c)) {
      return { x: left, boxCenterX: rect.x + rect.width / 2 };
    }
    const right = findClearFloorX(c, rect.x + rect.width + 1);
    if (!isInAvoidZone(right, floor.a.y, c)) {
      return { x: right, boxCenterX: rect.x + rect.width / 2 };
    }
    return null;
  }

  const peekInput: Behavior = {
    id: 'peek-input',
    cooldownMs: 40000,
    score: (c) => {
      if (
        c.parked ||
        !c.typingHint ||
        !c.avoidRects?.[0] ||
        c.body.mode !== 'ground' ||
        c.snap.lockedIn ||
        c.snap.state !== 'idle'
      ) {
        return 0;
      }
      return resolvePeekInputTarget(c) ? 320 : 0;
    },
    start(c) {
      peekInputT = 0;
      peekInputLeanT = 0;
      peekInputHintFalseMs = 0;
      const target = resolvePeekInputTarget(c);
      peekInputTargetX = target ? target.x : c.body.pos.x;
      peekInputBoxCenterX = target ? target.boxCenterX : c.body.pos.x;
    },
    tick(c, dt) {
      peekInputT += dt;
      if (c.snap.lockedIn || c.snap.state !== 'idle') {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (!c.typingHint) {
        peekInputHintFalseMs += dt * 1000;
      } else {
        peekInputHintFalseMs = 0;
      }
      if (peekInputHintFalseMs >= 1500 || peekInputT >= 14) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      if (Math.abs(peekInputTargetX - c.body.pos.x) > 10) {
        return {
          input: moveTowardX(c.body.pos.x, peekInputTargetX, false, 10),
          pose: 'walk',
          prop: null,
          done: false,
        };
      }
      peekInputLeanT += dt;
      const facing: 1 | -1 = peekInputBoxCenterX >= c.body.pos.x ? 1 : -1;
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'lean',
        prop: null,
        expr: peekInputLeanT < 3 ? 'focused' : 'happy',
        facing,
        done: false,
      };
    },
  };

  // 17. park (focus sprint mode: walk to left spot clear of avoidRects and alternate sit/sip)
  let parkTargetX = 0;
  let parkSitT = 0;
  const park: Behavior = {
    id: 'park',
    cooldownMs: 0,
    score: (c) =>
      c.parked && !c.snap.lockedIn && c.snap.state !== 'sleeping' && c.body.mode === 'ground' ? 740 : 0,
    start(c) {
      const floor = getFloor(c.surfaces);
      parkTargetX = findClearFloorX(c, floor.a.x + (floor.b.x - floor.a.x) * 0.12);
      parkSitT = 0;
    },
    tick(c, dt) {
      if (!c.parked || c.snap.lockedIn || c.snap.state === 'sleeping') {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }
      if (c.body.mode === 'air') {
        return { input: IDLE_PHYS_INPUT, pose: 'fall', prop: null, done: false };
      }
      if (Math.abs(parkTargetX - c.body.pos.x) > 10) {
        return {
          input: moveTowardX(c.body.pos.x, parkTargetX, false, 10),
          pose: 'walk',
          prop: null,
          done: false,
        };
      }
      parkSitT += dt;
      const inSip = parkSitT % 28 >= 20;
      return {
        input: IDLE_PHYS_INPUT,
        pose: inSip ? 'sip' : 'sit',
        prop: inSip ? 'mug' : null,
        done: false,
      };
    },
  };

  // 18. parkour-hop (chains 2-3 elevated UI ledges/shelves/chat-rim with energetic hops and curious perches)
  let parkourStops: Vec[] = [];
  let parkourIdx = 0;
  let parkourPauseT = 0;
  let parkourStopElapsed = 0;
  let parkourTotalT = 0;
  const parkourHop: Behavior = {
    id: 'parkour-hop',
    cooldownMs: 14000,
    score: (c) => {
      if (c.parked || cozyActive(c.buffs, c.now) || c.snap.lockedIn || c.snap.state !== 'idle') return 0;
      const energy = c.snap.stats?.energy ?? 80;
      if (energy <= 36) return 0;
      const ledges = c.surfaces.filter((s) => s.kind === 'ledge' && !isInAvoidZone((s.a.x + s.b.x) / 2, s.a.y, c));
      if (ledges.length === 0) return 0;
      return (24 + Math.min(18, ledges.length * 4) + (zoomActive(c.buffs, c.now) ? 20 : 0)) * daypartEnergy(c.daypart ?? 'day');
    },
    start(c) {
      parkourStops = [];
      parkourIdx = 0;
      parkourPauseT = 0;
      parkourStopElapsed = 0;
      parkourTotalT = 0;
      const floor = getFloor(c.surfaces);
      const ledges = c.surfaces
        .filter((s) => s.kind === 'ledge' && !isInAvoidZone((s.a.x + s.b.x) / 2, s.a.y, c))
        .sort((a, b) => b.a.y - a.a.y); // lowest elevated ledges first so Nene climbs step-by-step
      if (ledges.length === 0) return;

      const maxStops = Math.min(3, ledges.length);
      const picked: Surface[] = [];
      let curX = c.body.pos.x;
      let curY = c.body.pos.y;
      for (let k = 0; k < maxStops; k++) {
        let best: Surface | null = null;
        let bestDist = Infinity;
        for (const l of ledges) {
          if (picked.includes(l)) continue;
          const midX = clampToFloor((l.a.x + l.b.x) / 2, floor);
          const d = Math.hypot(midX - curX, (l.a.y - curY) * 1.4);
          if (d < bestDist) {
            bestDist = d;
            best = l;
          }
        }
        if (!best) break;
        picked.push(best);
        const span = Math.max(10, best.b.x - best.a.x);
        const x = clampToFloor(best.a.x + span * (0.25 + c.rng() * 0.5), floor);
        parkourStops.push({ x, y: best.a.y });
        curX = x;
        curY = best.a.y;
      }
      // Always finish with a crisp landing back on a clear floor spot.
      parkourStops.push({ x: findClearFloorX(c, curX + (c.rng() < 0.5 ? -90 : 90)), y: floor.a.y });
    },
    tick(c, dt) {
      parkourTotalT += dt;
      parkourStopElapsed += dt;
      if (parkourStops.length === 0 || parkourIdx >= parkourStops.length || parkourTotalT >= 28) {
        return {
          input: { ...IDLE_PHYS_INPUT, release: c.body.mode === 'wall' || c.body.mode === 'ceiling' },
          pose: 'stand',
          prop: null,
          done: true,
        };
      }
      const target = parkourStops[parkourIdx];
      const nav = navigateToAnchor(c, target, true);
      if (!nav.arrived) {
        if (parkourStopElapsed >= 9) {
          // Skip unreachable stop cleanly instead of stalling.
          parkourIdx++;
          parkourStopElapsed = 0;
          parkourPauseT = 0;
          return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: false };
        }
        return {
          input: nav.input,
          pose: nav.pose,
          prop: null,
          expr: nav.pose === 'jump' ? 'happy' : 'focused',
          done: false,
        };
      }
      parkourPauseT += dt;
      const isLastFloor = parkourIdx === parkourStops.length - 1;
      const holdSec = isLastFloor ? 0.8 : 1.5;
      if (parkourPauseT >= holdSec) {
        parkourIdx++;
        parkourStopElapsed = 0;
        parkourPauseT = 0;
        if (parkourIdx >= parkourStops.length) {
          return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, expr: 'smug', done: true };
        }
      }
      return {
        input: IDLE_PHYS_INPUT,
        pose: isLastFloor ? 'stand' : 'sit-ledge',
        prop: null,
        expr: isLastFloor ? 'smug' : 'curious',
        done: false,
      };
    },
  };

  // 19. vault-play (energetic running hurdle vault over the chat box or UI card obstacles)
  let vaultRunupX = 0;
  let vaultLandX = 0;
  let vaultDir: -1 | 1 = 1;
  let vaultJumpV = 540;
  let vaultPhase: 'runup' | 'approach' | 'air' | 'proud' = 'runup';
  let vaultT = 0;
  let vaultProudT = 0;
  const vaultPlay: Behavior = {
    id: 'vault-play',
    cooldownMs: 16000,
    score: (c) => {
      if (
        c.parked ||
        cozyActive(c.buffs, c.now) ||
        c.snap.lockedIn ||
        c.snap.state !== 'idle' ||
        c.body.mode !== 'ground'
      ) {
        return 0;
      }
      const energy = c.snap.stats?.energy ?? 80;
      if (energy <= 42) return 0;
      const obs = Array.isArray(c.obstacles)
        ? c.obstacles.filter((o) => o && o.width >= 48 && o.width <= 760 && o.height >= 24 && o.height <= 140)
        : [];
      if (obs.length === 0) return 0;
      return (22 + energy * 0.08) * daypartEnergy(c.daypart ?? 'day');
    },
    start(c) {
      vaultT = 0;
      vaultProudT = 0;
      vaultPhase = 'runup';
      const floor = getFloor(c.surfaces);
      const obs = (c.obstacles || []).filter(
        (o) => o && o.width >= 48 && o.width <= 760 && o.height >= 24 && o.height <= 140
      );
      const target = obs.length > 0 ? obs[Math.floor(c.rng() * obs.length)] : null;
      if (!target) {
        vaultPhase = 'proud';
        return;
      }
      const leftRoom = target.x - floor.a.x;
      const rightRoom = floor.b.x - (target.x + target.width);
      vaultDir = c.body.pos.x <= target.x + target.width / 2
        ? (rightRoom >= 70 ? 1 : -1)
        : (leftRoom >= 70 ? -1 : 1);
      vaultRunupX =
        vaultDir === 1
          ? clampToFloor(target.x - 95, floor)
          : clampToFloor(target.x + target.width + 95, floor);
      vaultLandX =
        vaultDir === 1
          ? clampToFloor(target.x + Math.min(target.width + 65, 220), floor)
          : clampToFloor(target.x + target.width - Math.min(target.width + 65, 220), floor);
      vaultJumpV = Math.min(680, Math.max(480, 440 + target.height * 1.8));
    },
    tick(c, dt) {
      vaultT += dt;
      if (vaultT >= 11) {
        return { input: IDLE_PHYS_INPUT, pose: 'stand', prop: null, done: true };
      }
      if (c.body.mode === 'wall' || c.body.mode === 'ceiling') {
        return { input: { ...IDLE_PHYS_INPUT, release: true }, pose: 'fall', prop: null, done: false };
      }

      if (vaultPhase === 'runup') {
        if (Math.abs(vaultRunupX - c.body.pos.x) <= 14) {
          vaultPhase = 'approach';
        } else {
          return {
            input: moveTowardX(c.body.pos.x, vaultRunupX, true, 14),
            pose: 'run',
            prop: null,
            expr: 'focused',
            done: false,
          };
        }
      }

      if (vaultPhase === 'approach') {
        vaultPhase = 'air';
        return {
          input: { ...IDLE_PHYS_INPUT, moveX: vaultDir, run: true, jump: true, jumpV: vaultJumpV },
          pose: 'vault',
          prop: null,
          expr: 'sparkle',
          done: false,
        };
      }

      if (vaultPhase === 'air') {
        if (c.body.mode === 'air') {
          return {
            input: { ...IDLE_PHYS_INPUT, moveX: vaultDir, run: true },
            pose: 'vault',
            prop: null,
            expr: 'sparkle',
            done: false,
          };
        }
        vaultPhase = 'proud';
        return { input: IDLE_PHYS_INPUT, pose: 'land', prop: null, expr: 'smug', done: false };
      }

      vaultProudT += dt;
      const lookBack: -1 | 1 = vaultDir === 1 ? -1 : 1;
      return {
        input: IDLE_PHYS_INPUT,
        pose: 'stand',
        prop: null,
        expr: 'smug',
        facing: lookBack,
        done: vaultProudT >= 1.2 || Math.abs(vaultLandX - vaultRunupX) < 1,
      };
    },
  };

  return [
    tapGlass,
    lockIn,
    flustered,
    celebrate,
    fleeCursor,
    avoidInput,
    nap,
    park,
    peekInput,
    parkourHop,
    vaultPlay,
    wander,
    sip,
    playMuka,
    lateStretch,
    sitLedge,
    climbWall,
    peekEdge,
    hangCeiling,
    perchChat,
  ];
}

import {
  ACTOR_BOX,
  type ActorEvent,
  type Body,
  type BrainCtx,
  type ExprId,
  type MukaMode,
  type PoseId,
  type Surface,
  type TransferDirection,
  type TransferSpec,
  type Vec,
} from './types.ts';

export interface TransferStepResult {
  phase: 'depart' | 'arrive';
  subphase: 'squat' | 'leap' | 'flight' | 'land';
  body: Body;
  framePos: Vec;
  pose: PoseId;
  expr: ExprId;
  mukaMode: MukaMode;
  resetMukaAt?: Vec;
  rotation: number;
  event?: ActorEvent;
  done: boolean;
}

export interface TransferHandle {
  readonly phase: 'depart' | 'arrive';
  step(c: BrainCtx, dt: number): TransferStepResult;
}

const DEFAULT_DEPART_MS = 180;
const DEFAULT_ARRIVE_MS = 380;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInLaunch(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (1.8 - 0.8 * c);
}

function getFloor(surfaces: Surface[], bounds: { w: number; h: number }): Surface {
  return (
    surfaces.find((s) => s.kind === 'floor') || {
      id: 'floor',
      kind: 'floor',
      a: { x: ACTOR_BOX.halfW, y: Math.max(60, bounds.h - 24) },
      b: {
        x: Math.max(ACTOR_BOX.halfW + 40, bounds.w - ACTOR_BOX.halfW),
        y: Math.max(60, bounds.h - 24),
      },
    }
  );
}

function isInAvoidZone(x: number, y: number, c: BrainCtx): boolean {
  const rects = c.avoidRects;
  if (!Array.isArray(rects) || rects.length === 0) return false;
  const bodyLeft = x - 52;
  const bodyRight = x + 52;
  const bodyTop = y - 126;
  const bodyBottom = y;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r || r.width <= 0 || r.height <= 0) continue;
    if (bodyRight > r.x && bodyLeft < r.x + r.width && bodyBottom > r.y && bodyTop < r.y + r.height) {
      return true;
    }
  }
  return false;
}

export function resolveEntryEdge(
  spec: TransferSpec
): 'left' | 'right' | 'top' | 'bottom' {
  if (spec.entryEdge) return spec.entryEdge;
  if (spec.direction === 'right') return 'left';
  if (spec.direction === 'left') return 'right';
  if (spec.direction === 'up') return 'bottom';
  return 'top';
}

function pickTransferLandingX(
  c: BrainCtx,
  floor: Surface,
  entryEdge: 'left' | 'right' | 'top' | 'bottom'
): number {
  const span = Math.max(1, floor.b.x - floor.a.x);
  const preferred =
    entryEdge === 'left'
      ? Math.min(floor.b.x - 40, Math.max(floor.a.x + 80, floor.a.x + span * 0.22))
      : entryEdge === 'right'
        ? Math.max(floor.a.x + 40, Math.min(floor.b.x - 80, floor.b.x - span * 0.22))
        : floor.a.x + span * 0.5;
  const clamped = Math.max(floor.a.x, Math.min(floor.b.x, preferred));
  if (!isInAvoidZone(clamped, floor.a.y, c)) return clamped;

  const rects = c.avoidRects || [];
  let best = clamped;
  let bestDist = Infinity;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (!r || r.width <= 0 || r.height <= 0) continue;
    for (const cand of [
      Math.max(floor.a.x, Math.min(floor.b.x, r.x - 90)),
      Math.max(floor.a.x, Math.min(floor.b.x, r.x + r.width + 90)),
    ]) {
      if (isInAvoidZone(cand, floor.a.y, c)) continue;
      const d = Math.abs(cand - clamped);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
  }
  return best;
}

export function createTransferDepart(spec: TransferSpec): TransferHandle {
  const direction: TransferDirection = spec.direction || 'right';
  const reduced = Boolean(spec.reducedMotion);
  const totalSec = reduced
    ? 0
    : Math.max(0.12, Math.min(0.28, (spec.durationMs ?? DEFAULT_DEPART_MS) / 1000));
  const squatSec = totalSec * 0.3;
  const leapSec = Math.max(0.01, totalSec - squatSec);

  let initialized = false;
  let elapsed = 0;
  let startPos: Vec = { x: 200, y: 500 };
  let exitPos: Vec = { x: 200, y: 500 };
  let facing: 1 | -1 = direction === 'left' ? -1 : 1;

  return {
    phase: 'depart',
    step(c: BrainCtx, dt: number): TransferStepResult {
      const safeDt = Math.max(0, Math.min(0.05, dt));
      if (!initialized) {
        initialized = true;
        startPos = { x: c.body.pos.x, y: c.body.pos.y };
        facing = direction === 'left' ? -1 : direction === 'right' ? 1 : c.body.facing;
        if (direction === 'right') {
          exitPos = { x: c.bounds.w + ACTOR_BOX.halfW + 18, y: Math.max(110, startPos.y - 64) };
        } else if (direction === 'left') {
          exitPos = { x: -ACTOR_BOX.halfW - 18, y: Math.max(110, startPos.y - 64) };
        } else if (direction === 'up') {
          exitPos = { x: startPos.x, y: -36 };
        } else {
          exitPos = { x: startPos.x, y: c.bounds.h + ACTOR_BOX.height + 24 };
        }
      }

      if (reduced) {
        return {
          phase: 'depart',
          subphase: 'leap',
          body: {
            pos: { ...startPos },
            vel: { x: 0, y: 0 },
            mode: 'ground',
            surfaceId: c.body.surfaceId,
            facing,
          },
          framePos: { ...startPos },
          pose: 'stand',
          expr: 'default',
          mukaMode: 'follow',
          rotation: 0,
          event: { kind: 'transfer-depart-done', direction },
          done: true,
        };
      }

      elapsed += safeDt;

      if (elapsed < squatSec) {
        return {
          phase: 'depart',
          subphase: 'squat',
          body: {
            pos: { ...startPos },
            vel: { x: 0, y: 0 },
            mode: 'ground',
            surfaceId: c.body.surfaceId,
            facing,
          },
          framePos: { ...startPos },
          pose: 'land',
          expr: 'focused',
          mukaMode: 'curl',
          rotation: 0,
          done: false,
        };
      }

      const u = Math.min(1, (elapsed - squatSec) / leapSec);
      const prevU = Math.max(0, (elapsed - safeDt - squatSec) / leapSec);
      const ease = easeInLaunch(u);
      const prevEase = easeInLaunch(prevU);

      const isHoriz = direction === 'left' || direction === 'right';
      const lift = isHoriz ? Math.sin(u * Math.PI) * 34 : 0;
      const prevLift = isHoriz ? Math.sin(prevU * Math.PI) * 34 : 0;

      const x = startPos.x + (exitPos.x - startPos.x) * ease;
      const y = startPos.y + (exitPos.y - startPos.y) * ease - lift;
      const prevX = startPos.x + (exitPos.x - startPos.x) * prevEase;
      const prevY = startPos.y + (exitPos.y - startPos.y) * prevEase - prevLift;
      const vx = safeDt > 1e-4 ? (x - prevX) / safeDt : facing * 640;
      const vy = safeDt > 1e-4 ? (y - prevY) / safeDt : -240;
      const rotation = direction === 'right' ? 14 * u : direction === 'left' ? -14 * u : 0;
      const done = u >= 1;

      return {
        phase: 'depart',
        subphase: 'leap',
        body: {
          pos: { x, y },
          vel: { x: vx, y: vy },
          mode: 'air',
          surfaceId: null,
          facing,
        },
        framePos: { x, y },
        pose: 'fall',
        expr: 'focused',
        mukaMode: 'scurry',
        rotation,
        event: done ? { kind: 'transfer-depart-done', direction } : undefined,
        done,
      };
    },
  };
}

export function createTransferArrive(spec: TransferSpec): TransferHandle {
  const direction: TransferDirection = spec.direction || 'right';
  const entryEdge = resolveEntryEdge(spec);
  const reduced = Boolean(spec.reducedMotion);
  const totalSec = reduced
    ? 0
    : Math.max(0.24, Math.min(0.55, (spec.durationMs ?? DEFAULT_ARRIVE_MS) / 1000));
  const flightSec = totalSec * 0.68;
  const landSec = Math.max(0.01, totalSec - flightSec);

  let initialized = false;
  let landedEmitted = false;
  let elapsed = 0;
  let entryPos: Vec = { x: 0, y: 260 };
  let landingX = 240;
  let facing: 1 | -1 = entryEdge === 'right' ? -1 : 1;

  return {
    phase: 'arrive',
    step(c: BrainCtx, dt: number): TransferStepResult {
      const safeDt = Math.max(0, Math.min(0.05, dt));
      const floor = getFloor(c.surfaces, c.bounds);
      const floorY = floor.a.y;

      let resetMukaAt: Vec | undefined;
      if (!initialized) {
        initialized = true;
        landingX = pickTransferLandingX(c, floor, entryEdge);
        facing = entryEdge === 'right' ? -1 : 1;
        const fracY = Math.max(0.25, Math.min(0.88, spec.entryFracY ?? 0.62));
        const clampedEntryY = Math.max(120, Math.min(floorY - 32, Math.round(c.bounds.h * fracY)));

        if (entryEdge === 'left') {
          entryPos = { x: -ACTOR_BOX.halfW - 10, y: clampedEntryY };
        } else if (entryEdge === 'right') {
          entryPos = { x: c.bounds.w + ACTOR_BOX.halfW + 10, y: clampedEntryY };
        } else if (entryEdge === 'top') {
          entryPos = { x: landingX, y: -28 };
        } else {
          entryPos = { x: landingX, y: c.bounds.h + 44 };
        }
        resetMukaAt = reduced
          ? { x: landingX - facing * 46, y: floorY - 4 }
          : { x: entryPos.x - facing * 22, y: entryPos.y - 12 };
      } else {
        landingX = pickTransferLandingX(c, floor, entryEdge);
      }

      if (reduced) {
        return {
          phase: 'arrive',
          subphase: 'land',
          body: {
            pos: { x: landingX, y: floorY },
            vel: { x: 0, y: 0 },
            mode: 'ground',
            surfaceId: floor.id,
            facing,
          },
          framePos: { x: landingX, y: floorY },
          pose: 'stand',
          expr: 'default',
          mukaMode: 'beside',
          resetMukaAt,
          rotation: 0,
          event: { kind: 'transfer-land', x: landingX, y: floorY, direction },
          done: true,
        };
      }

      elapsed += safeDt;

      if (elapsed < flightSec) {
        const u = Math.min(1, elapsed / flightSec);
        const prevU = Math.max(0, (elapsed - safeDt) / flightSec);
        const ex = easeOutCubic(u);
        const prevEx = easeOutCubic(prevU);

        const hopHeight =
          entryEdge === 'bottom'
            ? 110
            : Math.min(92, Math.max(40, Math.abs(floorY - entryPos.y) * 0.34 + 30));

        const x = entryPos.x + (landingX - entryPos.x) * ex;
        const linearY = entryPos.y + (floorY - entryPos.y) * (u * u);
        const rawY = linearY - 4 * hopHeight * u * (1 - u);
        const y = u > 0.6 ? Math.min(floorY, rawY) : rawY;

        const prevX = entryPos.x + (landingX - entryPos.x) * prevEx;
        const prevLinearY = entryPos.y + (floorY - entryPos.y) * (prevU * prevU);
        const prevRawY = prevLinearY - 4 * hopHeight * prevU * (1 - prevU);
        const prevY = prevU > 0.6 ? Math.min(floorY, prevRawY) : prevRawY;

        const vx = safeDt > 1e-4 ? (x - prevX) / safeDt : facing * 340;
        const vy = safeDt > 1e-4 ? (y - prevY) / safeDt : 140;
        const bank = entryEdge === 'left' ? 12 : entryEdge === 'right' ? -12 : 0;
        const rotation = bank * (1 - u);

        return {
          phase: 'arrive',
          subphase: 'flight',
          body: {
            pos: { x, y },
            vel: { x: vx, y: vy },
            mode: 'air',
            surfaceId: null,
            facing,
          },
          framePos: { x, y },
          pose: 'fall',
          expr: u < 0.65 ? 'surprised' : 'happy',
          mukaMode: 'scurry',
          resetMukaAt,
          rotation,
          done: false,
        };
      }

      const event: ActorEvent | undefined = !landedEmitted
        ? { kind: 'transfer-land', x: landingX, y: floorY, direction }
        : undefined;
      landedEmitted = true;

      const landElapsed = elapsed - flightSec;
      const done = landElapsed >= landSec;

      return {
        phase: 'arrive',
        subphase: 'land',
        body: {
          pos: { x: landingX, y: floorY },
          vel: { x: 0, y: 0 },
          mode: 'ground',
          surfaceId: floor.id,
          facing,
        },
        framePos: { x: landingX, y: floorY },
        pose: 'land',
        expr: 'happy',
        mukaMode: 'beside',
        resetMukaAt,
        rotation: 0,
        event,
        done,
      };
    },
  };
}

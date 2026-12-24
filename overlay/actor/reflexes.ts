import {
  IDLE_PHYS_INPUT,
  type ActorEvent,
  type BrainCtx,
  type ExprId,
  type Impact,
  type PhysInput,
  type PoseId,
  type Surface,
  type Vec,
} from './types.ts';

export type DropResult =
  | { kind: 'perch'; surfaceId: string; x: number; y: number }
  | { kind: 'cling'; surfaceId: string; x: number; y: number }
  | { kind: 'fall' };

export const REFLEX = {
  GENTLE_SPEED: 700,
  PERCH_ABOVE: 56,
  PERCH_BELOW: 24,
  PERCH_X_SLACK: 8,
  CLING_DIST: 36,
  CLING_MIN_ABOVE_FLOOR: 80,
  WALL_DAZE: 900,
  FLOOR_DAZE: 1300,
  FLING_WINDOW_MS: 2500,
  DAZE_MS: 1600,
  LOCKED_BAIL_MS: 1500,
};

export type ReflexStep = {
  input: PhysInput;
  pose: PoseId;
  expr: ExprId;
  done: boolean;
};

export interface ReflexHandle {
  onDrop(r: DropResult, now: number): ActorEvent[];
  onImpact(i: Impact, now: number): ActorEvent[];
  step(c: BrainCtx, dt: number): ReflexStep | null;
  cancel(): void;
  active(): boolean;
}

export function resolveDrop(pos: Vec, vel: Vec, surfaces: Surface[]): DropResult {
  if (Math.hypot(vel.x, vel.y) >= REFLEX.GENTLE_SPEED) {
    return { kind: 'fall' };
  }

  let bestLedge: Surface | null = null;
  let bestLedgeDy = Infinity;
  for (const s of surfaces) {
    if (s.kind !== 'ledge') continue;
    if (pos.x < s.a.x - REFLEX.PERCH_X_SLACK || pos.x > s.b.x + REFLEX.PERCH_X_SLACK) continue;
    const dy = s.a.y - pos.y;
    if (dy < -REFLEX.PERCH_BELOW || dy > REFLEX.PERCH_ABOVE) continue;
    const absDy = Math.abs(dy);
    if (absDy < bestLedgeDy) {
      bestLedgeDy = absDy;
      bestLedge = s;
    }
  }
  if (bestLedge) {
    const x = Math.max(bestLedge.a.x, Math.min(bestLedge.b.x, pos.x));
    return { kind: 'perch', surfaceId: bestLedge.id, x, y: bestLedge.a.y };
  }

  const floor = surfaces.find((s) => s.kind === 'floor');
  const floorY = floor ? floor.a.y : Infinity;
  if (floorY - pos.y >= REFLEX.CLING_MIN_ABOVE_FLOOR) {
    let bestWall: Surface | null = null;
    let bestWallDx = Infinity;
    for (const s of surfaces) {
      if (s.kind !== 'wall-left' && s.kind !== 'wall-right') continue;
      if (pos.y < s.a.y || pos.y > s.b.y) continue;
      const dx = Math.abs(pos.x - s.a.x);
      if (dx > REFLEX.CLING_DIST) continue;
      if (dx < bestWallDx) {
        bestWallDx = dx;
        bestWall = s;
      }
    }
    if (bestWall) {
      const y = Math.max(bestWall.a.y, Math.min(bestWall.b.y, pos.y));
      return { kind: 'cling', surfaceId: bestWall.id, x: bestWall.a.x, y };
    }
  }

  return { kind: 'fall' };
}

type ReflexState =
  | { kind: 'perch'; surfaceId: string; elapsedMs: number; durMs: number; lockedMs: number; releasing: boolean }
  | { kind: 'cling'; surfaceId: string; elapsedMs: number; holdMs: number; lockedMs: number; climbingDown: boolean }
  | { kind: 'daze'; elapsedMs: number };

export function createReflexes(rng: () => number): ReflexHandle {
  let state: ReflexState | null = null;
  let lastDropAt = -Infinity;

  return {
    onDrop(r: DropResult, now: number): ActorEvent[] {
      lastDropAt = now;
      if (r.kind === 'perch') {
        state = {
          kind: 'perch',
          surfaceId: r.surfaceId,
          elapsedMs: 0,
          durMs: 9000 + rng() * 7000,
          lockedMs: 0,
          releasing: false,
        };
        return [{ kind: 'perch', gentle: true }];
      }
      if (r.kind === 'cling') {
        state = {
          kind: 'cling',
          surfaceId: r.surfaceId,
          elapsedMs: 0,
          holdMs: 2500 + rng() * 1500,
          lockedMs: 0,
          climbingDown: false,
        };
        return [{ kind: 'cling' }];
      }
      state = null;
      return [];
    },

    onImpact(i: Impact, now: number): ActorEvent[] {
      if (state?.kind === 'daze') return [];
      if (now - lastDropAt > REFLEX.FLING_WINDOW_MS) return [];
      const hardWall = i.surface !== 'floor' && i.speed >= REFLEX.WALL_DAZE;
      const hardFloor = i.surface === 'floor' && i.speed >= REFLEX.FLOOR_DAZE;
      if (!hardWall && !hardFloor) return [];
      state = { kind: 'daze', elapsedMs: 0 };
      return [{ kind: 'dazed' }];
    },

    step(c: BrainCtx, dt: number): ReflexStep | null {
      if (!state) return null;
      const dtMs = Math.max(0, dt) * 1000;
      state.elapsedMs += dtMs;

      if (state.kind === 'daze') {
        const done = state.elapsedMs >= REFLEX.DAZE_MS;
        if (done) state = null;
        return {
          input: IDLE_PHYS_INPUT,
          pose: 'flustered',
          expr: 'error',
          done,
        };
      }

      if (state.kind === 'perch') {
        const ledgeExists = c.surfaces.some((s) => s.id === state!.surfaceId);
        if (!ledgeExists) {
          state = null;
          return {
            input: { ...IDLE_PHYS_INPUT, release: true },
            pose: 'fall',
            expr: 'surprised',
            done: true,
          };
        }

        if (c.snap.lockedIn) {
          state.lockedMs += dtMs;
        } else {
          state.lockedMs = 0;
        }

        const shouldRelease =
          state.releasing || state.elapsedMs >= state.durMs || state.lockedMs >= REFLEX.LOCKED_BAIL_MS;
        if (shouldRelease) {
          state.releasing = true;
          if (c.body.mode !== 'ground' || c.body.surfaceId !== state.surfaceId) {
            state = null;
            return { input: IDLE_PHYS_INPUT, pose: 'fall', expr: 'default', done: true };
          }
          return {
            input: { ...IDLE_PHYS_INPUT, release: true },
            pose: 'sit-ledge',
            expr: 'default',
            done: false,
          };
        }

        if (c.body.mode !== 'ground' || c.body.surfaceId !== state.surfaceId) {
          state = null;
          return { input: IDLE_PHYS_INPUT, pose: 'fall', expr: 'default', done: true };
        }

        return {
          input: IDLE_PHYS_INPUT,
          pose: 'sit-ledge',
          expr: state.elapsedMs < 2000 ? 'happy' : 'default',
          done: false,
        };
      }

      // cling
      const wallExists = c.surfaces.some((s) => s.id === state!.surfaceId);
      if (!wallExists) {
        state = null;
        return {
          input: { ...IDLE_PHYS_INPUT, release: true },
          pose: 'fall',
          expr: 'surprised',
          done: true,
        };
      }

      if (c.body.mode === 'ground') {
        state = null;
        return { input: IDLE_PHYS_INPUT, pose: 'stand', expr: 'default', done: true };
      }

      if (c.body.mode !== 'wall') {
        state = null;
        return { input: IDLE_PHYS_INPUT, pose: 'fall', expr: 'default', done: true };
      }

      if (c.snap.lockedIn) {
        state.lockedMs += dtMs;
      } else {
        state.lockedMs = 0;
      }

      if (state.elapsedMs >= state.holdMs || state.lockedMs >= REFLEX.LOCKED_BAIL_MS) {
        state.climbingDown = true;
      }

      return {
        input: { ...IDLE_PHYS_INPUT, climb: state.climbingDown ? -1 : 0 },
        pose: 'climb',
        expr: 'default',
        done: false,
      };
    },

    cancel() {
      state = null;
    },

    active() {
      return state !== null;
    },
  };
}

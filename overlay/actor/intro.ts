import {
  ACTOR_BOX,
  type Body,
  type BrainCtx,
  type ExprId,
  type IntroPhase,
  type MukaMode,
  type PoseId,
  type Surface,
  type Vec,
} from './types.ts';

export interface IntroOptions {
  fast?: boolean;
  side?: -1 | 1;
}

export interface IntroStepResult {
  phase: IntroPhase;
  body: Body;
  framePos: Vec;
  pose: PoseId;
  expr: ExprId;
  mukaMode: MukaMode;
  resetMukaAt?: Vec;
  done: boolean;
}

export interface IntroHandle {
  step(c: BrainCtx, dt: number): IntroStepResult;
}

export const INTRO_PEEK_LINES = [
  'coast is clear...',
  'slipping in...',
  "window's unlocked...",
  'checking in...',
] as const;

export const INTRO_GREET_LINES = [
  "alright, i'm in~",
  'hey, settled in',
  "muka's here too",
  'ready when you are',
] as const;

const PEEK_DURATION = 1.05;
const FAST_PEEK_DURATION = 0.24;
const PEEK_SLIDE_IN = 0.34;
const VAULT_DURATION = 0.78;
const LAND_DURATION = 0.36;
const GREET_DURATION = 1.15;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function getFloor(surfaces: Surface[], bounds: { w: number; h: number }): Surface {
  return (
    surfaces.find((s) => s.kind === 'floor') || {
      id: 'floor',
      kind: 'floor',
      a: { x: ACTOR_BOX.halfW, y: bounds.h - 2 },
      b: { x: Math.max(ACTOR_BOX.halfW + 40, bounds.w - ACTOR_BOX.halfW), y: bounds.h - 2 },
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
  for (const r of rects) {
    if (!r || r.width <= 0 || r.height <= 0) continue;
    if (bodyRight > r.x && bodyLeft < r.x + r.width && bodyBottom > r.y && bodyTop < r.y + r.height) {
      return true;
    }
  }
  return false;
}

function pickLandingX(c: BrainCtx, floor: Surface, side: -1 | 1): number {
  const span = Math.max(1, floor.b.x - floor.a.x);
  const preferred =
    side === -1
      ? Math.min(floor.b.x - 40, Math.max(floor.a.x + 80, floor.a.x + span * 0.22))
      : Math.max(floor.a.x + 40, Math.min(floor.b.x - 80, floor.b.x - span * 0.22));
  const clamped = Math.max(floor.a.x, Math.min(floor.b.x, preferred));
  if (!isInAvoidZone(clamped, floor.a.y, c)) return clamped;

  const rects = c.avoidRects || [];
  let best = clamped;
  let bestDist = Infinity;
  for (const r of rects) {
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

function chooseEntrySide(c: BrainCtx, floor: Surface, requested?: -1 | 1): -1 | 1 {
  if (requested === -1 || requested === 1) return requested;
  const leftBlocked = isInAvoidZone(floor.a.x + 80, floor.a.y, c);
  const rightBlocked = isInAvoidZone(floor.b.x - 80, floor.a.y, c);
  if (leftBlocked && !rightBlocked) return 1;
  return -1;
}

export function createIntroSequence(opts: IntroOptions = {}): IntroHandle {
  let initialized = false;
  let side: -1 | 1 = opts.side ?? -1;
  let fast = Boolean(opts.fast);
  let phase: IntroPhase = 'peek';
  let phaseT = 0;

  let startY = 260;
  let vaultStartX = 0;
  let vaultStartY = 260;
  let targetX = 240;

  function peekPosition(bounds: { w: number; h: number }, progress: number): Vec {
    const slide = easeOutCubic(Math.min(1, progress / PEEK_SLIDE_IN));
    // Slide smoothly from fully tucked off-edge to peeking ~50% into the workspace.
    const hiddenOffset = Math.round(ACTOR_BOX.width * 0.96);
    const peekOffset = Math.round(ACTOR_BOX.width * 0.44);
    const offset = hiddenOffset + (peekOffset - hiddenOffset) * slide;
    const x = side === -1 ? ACTOR_BOX.halfW - offset : bounds.w - ACTOR_BOX.halfW + offset;
    return { x, y: startY };
  }

  return {
    step(c: BrainCtx, dt: number): IntroStepResult {
      const floor = getFloor(c.surfaces, c.bounds);
      const floorY = floor.a.y;
      const safeDt = Math.max(0, Math.min(0.05, dt));
      if (c.snap.lockedIn) fast = true;

      let resetMukaAt: Vec | undefined;
      if (!initialized) {
        initialized = true;
        side = chooseEntrySide(c, floor, opts.side);
        const minY = Math.min(floorY - 120, 170);
        const maxY = Math.max(minY, floorY - 210);
        startY = Math.max(120, Math.min(maxY, Math.round(c.bounds.h * 0.34)));
        targetX = pickLandingX(c, floor, side);
        const initialPos = peekPosition(c.bounds, 0);
        resetMukaAt = { x: initialPos.x + side * 24, y: initialPos.y - 18 };
      } else {
        targetX = pickLandingX(c, floor, side);
      }

      phaseT += safeDt;

      if (phase === 'peek') {
        const dur = fast ? FAST_PEEK_DURATION : PEEK_DURATION;
        const pos = peekPosition(c.bounds, phaseT);
        const bodyX = side === -1 ? floor.a.x : floor.b.x;
        if (phaseT >= dur) {
          phase = 'vault';
          phaseT = 0;
          vaultStartX = Math.max(floor.a.x, Math.min(floor.b.x, pos.x - side * 22));
          vaultStartY = pos.y;
        }
        return {
          phase: 'peek',
          body: {
            pos: { x: bodyX, y: startY },
            vel: { x: 0, y: 0 },
            mode: 'wall',
            surfaceId: side === -1 ? 'wall-left' : 'wall-right',
            // Peek mirrors outward away from the gripped edge: facing=side looks inward.
            facing: side,
          },
          framePos: pos,
          pose: 'peek',
          expr: 'focused',
          mukaMode: 'follow',
          resetMukaAt,
          done: false,
        };
      }

      if (phase === 'vault') {
        const u = Math.min(1, phaseT / VAULT_DURATION);
        const easeX = easeOutCubic(u);
        const x = vaultStartX + (targetX - vaultStartX) * easeX;
        // Parabolic arc: small upward hop off the edge followed by smooth gravity drop to floorY.
        const hopHeight = Math.min(95, Math.max(40, (floorY - vaultStartY) * 0.22));
        const linearY = vaultStartY + (floorY - vaultStartY) * (u * u);
        const arcLift = 4 * hopHeight * u * (1 - u);
        const y = Math.min(floorY, linearY - arcLift);

        const prevU = Math.max(0, (phaseT - safeDt) / VAULT_DURATION);
        const prevX = vaultStartX + (targetX - vaultStartX) * easeOutCubic(prevU);
        const prevY = Math.min(
          floorY,
          vaultStartY + (floorY - vaultStartY) * (prevU * prevU) - 4 * hopHeight * prevU * (1 - prevU)
        );
        const vx = safeDt > 1e-4 ? (x - prevX) / safeDt : -side * 220;
        const vy = safeDt > 1e-4 ? (y - prevY) / safeDt : 120;
        const facing: 1 | -1 = -side as 1 | -1;

        if (u >= 1) {
          phase = 'land';
          phaseT = 0;
        }

        return {
          phase: 'vault',
          body: {
            pos: { x, y },
            vel: { x: vx, y: vy },
            mode: 'air',
            surfaceId: null,
            facing,
          },
          framePos: { x, y },
          pose: 'fall',
          expr: u < 0.65 ? 'surprised' : 'default',
          mukaMode: 'scurry',
          done: false,
        };
      }

      if (phase === 'land') {
        const facing: 1 | -1 = -side as 1 | -1;
        const finishedLand = phaseT >= LAND_DURATION;
        if (finishedLand) {
          if (fast || c.snap.lockedIn) {
            return {
              phase: 'land',
              body: {
                pos: { x: targetX, y: floorY },
                vel: { x: 0, y: 0 },
                mode: 'ground',
                surfaceId: floor.id,
                facing,
              },
              framePos: { x: targetX, y: floorY },
              pose: 'land',
              expr: 'happy',
              mukaMode: 'scurry',
              done: true,
            };
          }
          phase = 'greet';
          phaseT = 0;
        }
        return {
          phase: 'land',
          body: {
            pos: { x: targetX, y: floorY },
            vel: { x: 0, y: 0 },
            mode: 'ground',
            surfaceId: floor.id,
            facing,
          },
          framePos: { x: targetX, y: floorY },
          pose: 'land',
          expr: 'happy',
          mukaMode: 'scurry',
          done: false,
        };
      }

      // phase === 'greet'
      const facing: 1 | -1 = -side as 1 | -1;
      const done = fast || c.snap.lockedIn || phaseT >= GREET_DURATION;
      return {
        phase: 'greet',
        body: {
          pos: { x: targetX, y: floorY },
          vel: { x: 0, y: 0 },
          mode: 'ground',
          surfaceId: floor.id,
          facing,
        },
        framePos: { x: targetX, y: floorY },
        pose: 'cheer',
        expr: 'happy',
        mukaMode: 'beside',
        done,
      };
    },
  };
}


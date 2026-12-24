import { chainFollow, createInitialMuka } from './muka.ts';
import type { ActorFrame, Vec } from './types.ts';

export type BabyPhase = 'hatch' | 'out' | 'away' | 'returning' | 'home';

export interface BabyActor {
  id: string;
  label: string;
  phase: BabyPhase;
  state: string;
  phaseT: number;
  exitSide: -1 | 1;
  pos: Vec;
  facing: 1 | -1;
  points: Vec[];
  carryingScroll: boolean;
}

export const MAX_VISIBLE_BABIES = 6;
const HATCH_SEC = 0.4;
const BABY_SPEED = 240;
const BABY_SPACING = 6;

export function truncateBabyLabel(role: string, max = 18): string {
  const s = String(role || 'Helper').trim();
  if (s.length <= max) return s || 'Helper';
  return `${s.slice(0, Math.max(1, max - 1))}…`;
}

export function createBabyActor(
  id: string,
  role: string,
  origin: Vec,
  state = 'thinking'
): BabyActor {
  const start = { x: origin.x, y: origin.y - 8 };
  return {
    id,
    label: truncateBabyLabel(role, 18),
    phase: 'hatch',
    state,
    phaseT: 0,
    exitSide: 1,
    pos: start,
    facing: 1,
    points: createInitialMuka(start, BABY_SPACING),
    carryingScroll: false,
  };
}

export function stepBaby(
  b: BabyActor,
  nene: ActorFrame,
  bounds: { w: number; h: number },
  dt: number
): BabyActor {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const next: BabyActor = {
    ...b,
    pos: { ...b.pos },
    phaseT: b.phaseT + safeDt,
  };

  if (next.phase === 'hatch') {
    next.pos.x = nene.pos.x + (next.id.charCodeAt(0) % 2 === 0 ? 28 : -28);
    next.pos.y = nene.pos.y - 6;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    if (next.phaseT >= HATCH_SEC) {
      next.phase = 'out';
      next.phaseT = 0;
      next.exitSide = next.pos.x < bounds.w / 2 ? -1 : 1;
      next.facing = next.exitSide;
    }
    return next;
  }

  if (next.phase === 'out') {
    const edgeX = next.exitSide === 1 ? bounds.w + 20 : -20;
    const dx = edgeX - next.pos.x;
    const step = Math.sign(dx) * Math.min(Math.abs(dx), BABY_SPEED * safeDt);
    next.pos.x += step;
    next.facing = dx >= 0 ? 1 : -1;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    if (Math.abs(edgeX - next.pos.x) <= 4) {
      next.phase = 'away';
      next.phaseT = 0;
    }
    return next;
  }

  if (next.phase === 'returning') {
    if (!next.carryingScroll) {
      // Re-enter from the side edge it exited from
      next.pos.x = next.exitSide === 1 ? bounds.w + 16 : -16;
      next.pos.y = nene.pos.y - 6;
      next.carryingScroll = true;
      next.points = createInitialMuka(next.pos, BABY_SPACING);
    }
    const dx = nene.pos.x - next.pos.x;
    const dy = nene.pos.y - 6 - next.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 32) {
      next.phase = 'home';
      next.phaseT = 0;
      return next;
    }
    const move = Math.min(dist, BABY_SPEED * safeDt);
    next.pos.x += (dx / dist) * move;
    next.pos.y += (dy / dist) * move;
    next.facing = dx >= 0 ? 1 : -1;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    return next;
  }

  return next;
}

export function visibleBabies(
  babies: BabyActor[],
  max = MAX_VISIBLE_BABIES
): { visible: BabyActor[]; overflow: number } {
  const active = babies.filter((b) => b.phase !== 'home');
  // Prioritize on-screen babies over off-screen 'away' ones so returning/hatching babies are never hidden.
  const onScreen = active.filter((b) => b.phase !== 'away');
  const away = active.filter((b) => b.phase === 'away');
  const prioritized = [...onScreen, ...away];
  return {
    visible: prioritized.slice(0, max),
    overflow: Math.max(0, active.length - max),
  };
}


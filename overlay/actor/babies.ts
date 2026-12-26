import { chainFollow, createInitialMuka } from './muka.ts';
import { pickBabyAccentColor } from '../render/types.ts';
import type { ActorFrame, Box, Vec } from './types.ts';

export type BabyPhase =
  | 'hatch'
  | 'working'
  | 'out'
  | 'away'
  | 'returning'
  | 'handoff'
  | 'home'
  | 'done';

export interface BabyActor {
  id: string;
  label: string;
  roleBadge: string;
  kind: 'swarm' | 'subagent';
  accentColor: string;
  phase: BabyPhase;
  state: string;
  workerStatus: 'working' | 'waiting' | 'done' | 'killed';
  detail?: string;
  resultStatus?: 'ok' | 'error';
  recalled?: boolean;
  phaseT: number;
  exitSide: -1 | 1;
  pos: Vec;
  facing: 1 | -1;
  points: Vec[];
  carryingScroll: boolean;
  slotIndex: number;
  stationX?: number;
}

export interface CreateBabyOptions {
  kind?: 'swarm' | 'subagent';
  role?: string;
  accentColor?: string;
  workerStatus?: 'working' | 'waiting' | 'done' | 'killed';
  detail?: string;
  resultStatus?: 'ok' | 'error';
  recalled?: boolean;
  slotIndex?: number;
  stationX?: number;
}

export const MAX_VISIBLE_BABIES = 6;
const HATCH_SEC = 0.4;
const HANDOFF_SEC = 0.45;
const BABY_SPEED = 240;
const BABY_PATROL_SPEED = 155;
const BABY_SPACING = 6;
const BABY_HIT_RADIUS = 28;
const BABY_SEG_HIT_RADIUS = 24;

export function truncateBabyLabel(role: string, max = 18): string {
  const s = String(role || 'Helper').trim();
  if (s.length <= max) return s || 'Helper';
  return `${s.slice(0, Math.max(1, max - 1))}…`;
}

const GENERIC_ROLES = new Set([
  'worker',
  'subagent',
  'helper',
  'agent',
  'coordinator',
  'swarm',
  'swarm-worker',
  'child',
]);

export function roleBadgeFor(label: string, role?: string): string {
  const roleNorm = String(role || '').trim().toLowerCase();
  const labelNorm = String(label || '').trim().toLowerCase();
  const raw =
    (roleNorm && !GENERIC_ROLES.has(roleNorm) ? roleNorm : labelNorm) || roleNorm || 'wk';
  if (!raw) return 'wk';
  if (/research|search|web|read/.test(raw)) return 'res';
  if (/\barch|core|server|back/.test(raw)) return 'arch';
  if (/visual|rig|3d|svg|anim|art/.test(raw)) return 'rig';
  if (/overlay|sys|win|ipc|track/.test(raw)) return 'sys';
  if (/ui|ux|css|pane|menu|front/.test(raw)) return 'ui';
  if (/verif|test|qa|check|lint/.test(raw)) return 'qa';
  if (/monit|watch|guard/.test(raw)) return 'mon';
  if (/doc|write|novel|copy/.test(raw)) return 'doc';
  const clean = raw.replace(/[^a-z0-9]/g, '');
  return (clean.slice(0, 4) || 'wk');
}

function hashSlot(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function createBabyActor(
  id: string,
  role: string,
  origin: Vec,
  state = 'thinking',
  opts?: CreateBabyOptions
): BabyActor {
  const slotIndex = typeof opts?.slotIndex === 'number' ? opts.slotIndex : hashSlot(id) % 6;
  const start = { x: origin.x, y: origin.y - 8 };
  const label = truncateBabyLabel(role, 18);
  return {
    id,
    label,
    roleBadge: roleBadgeFor(label, opts?.role),
    kind: opts?.kind ?? 'subagent',
    accentColor: opts?.accentColor || pickBabyAccentColor(id || label),
    phase: 'hatch',
    state,
    workerStatus: opts?.workerStatus ?? 'working',
    detail: opts?.detail,
    resultStatus: opts?.resultStatus,
    recalled: Boolean(opts?.recalled),
    phaseT: 0,
    exitSide: slotIndex % 2 === 0 ? 1 : -1,
    pos: start,
    facing: slotIndex % 2 === 0 ? 1 : -1,
    points: createInitialMuka(start, BABY_SPACING),
    carryingScroll: false,
    slotIndex,
    stationX: opts?.stationX,
  };
}

export function isBabyFinished(b: BabyActor): boolean {
  return b.phase === 'home' || b.phase === 'done';
}

export function rehatchBaby(
  b: BabyActor,
  origin: Vec,
  opts?: Partial<CreateBabyOptions>
): BabyActor {
  const start = { x: origin.x, y: origin.y - 8 };
  return {
    ...b,
    phase: 'hatch',
    phaseT: 0,
    carryingScroll: false,
    recalled: opts?.recalled ?? true,
    workerStatus: opts?.workerStatus ?? 'working',
    detail: opts?.detail !== undefined ? opts.detail : b.detail,
    resultStatus: opts?.resultStatus,
    pos: start,
    points: createInitialMuka(start, BABY_SPACING),
  };
}

export function hitTestBabyList(
  babies: readonly BabyActor[],
  x: number,
  y: number
): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;

  for (let i = babies.length - 1; i >= 0; i--) {
    const b = babies[i];
    if (b.phase === 'away' || b.phase === 'home' || b.phase === 'done') continue;
    const hasPts = Array.isArray(b.points) && b.points.length > 0;
    const hx = hasPts ? b.points[0].x : b.pos.x;
    const hy = hasPts ? b.points[0].y : b.pos.y;

    let hitDist = Math.hypot(x - hx, y - hy);
    let isHit = hitDist <= BABY_HIT_RADIUS;

    if (hasPts) {
      for (let j = 1; j < b.points.length; j++) {
        const d = Math.hypot(x - b.points[j].x, y - b.points[j].y);
        if (d <= BABY_SEG_HIT_RADIUS) {
          isHit = true;
          if (d < hitDist) hitDist = d;
        }
      }
    }

    const labelLen = b.label.length + (b.roleBadge ? b.roleBadge.length + 3 : 0);
    const pillHalfW = Math.max(44, Math.min(82, labelLen * 3.6 + 14));
    if (Math.abs(x - hx) <= pillHalfW && y >= hy - 44 && y <= hy - 8) {
      const pillDist = Math.hypot(x - hx, y - (hy - 24));
      isHit = true;
      if (pillDist < hitDist) hitDist = pillDist;
    }

    if (isHit && hitDist < bestDist) {
      bestDist = hitDist;
      bestId = b.id;
    }
  }
  return bestId;
}

/**
 * Computes evenly spread floor workstation X positions for active on-screen swarm babies,
 * staying clear of Nene's immediate body and any avoidRects (e.g. chatInput).
 */
export function assignBabyStations(
  babies: BabyActor[],
  nenePos: Vec,
  bounds: { w: number; h: number },
  avoidRects?: Box[]
): void {
  const swarmBabies = babies.filter(
    (b) =>
      (b.kind === 'swarm' || b.recalled) &&
      b.phase !== 'home' &&
      b.phase !== 'done' &&
      b.phase !== 'returning' &&
      b.phase !== 'handoff'
  );
  if (swarmBabies.length === 0) return;

  const pad = 42;
  const minX = pad;
  const maxX = Math.max(minX + 40, bounds.w - pad);
  const floorY = bounds.h - 28;

  const isBlocked = (x: number): boolean => {
    if (Math.abs(x - nenePos.x) < 76) return true;
    if (!avoidRects) return false;
    for (const r of avoidRects) {
      if (!r || r.width <= 0 || r.height <= 0) continue;
      if (x >= r.x - 16 && x <= r.x + r.width + 16 && floorY >= r.y - 24 && floorY <= r.y + r.height + 24) {
        return true;
      }
    }
    return false;
  };

  // Sample candidate slots across the floor and keep unobstructed ones.
  const candidates: number[] = [];
  const step = Math.max(58, Math.floor((maxX - minX) / Math.max(8, swarmBabies.length * 2)));
  for (let x = minX; x <= maxX; x += step) {
    if (!isBlocked(x)) candidates.push(x);
  }
  if (candidates.length === 0) {
    for (let i = 0; i < swarmBabies.length; i++) {
      const frac = (i + 1) / (swarmBabies.length + 1);
      candidates.push(minX + (maxX - minX) * frac);
    }
  }

  // Sort candidates by proximity to Nene so helpers camp nearby on the desk without crowding her.
  candidates.sort((a, b) => Math.abs(a - nenePos.x) - Math.abs(b - nenePos.x));
  for (let i = 0; i < swarmBabies.length; i++) {
    const b = swarmBabies[i];
    const target = candidates[i % candidates.length];
    b.stationX = Math.max(minX, Math.min(maxX, target));
  }
}

function hatchOffsetX(slotIndex: number): number {
  const ring = Math.floor(slotIndex / 2);
  const sign = slotIndex % 2 === 0 ? 1 : -1;
  return sign * (30 + ring * 26);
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

  const floorY = Math.max(40, Math.min(bounds.h - 24, nene.pos.y - 6));

  if (next.phase === 'hatch') {
    const offX = hatchOffsetX(next.slotIndex);
    next.pos.x = Math.max(24, Math.min(bounds.w - 24, nene.pos.x + offX));
    next.pos.y = floorY - Math.sin(Math.min(1, next.phaseT / HATCH_SEC) * Math.PI) * 10;
    next.facing = offX >= 0 ? 1 : -1;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    if (next.phaseT >= HATCH_SEC) {
      next.phaseT = 0;
      if (next.kind === 'swarm' || next.recalled) {
        next.phase = 'working';
      } else {
        next.phase = 'out';
        next.exitSide = next.pos.x < bounds.w / 2 ? -1 : 1;
        next.facing = next.exitSide;
      }
    }
    return next;
  }

  if (next.phase === 'working') {
    const fallbackStation = Math.max(
      42,
      Math.min(bounds.w - 42, nene.pos.x + hatchOffsetX(next.slotIndex) * 2.2)
    );
    const stationX = typeof next.stationX === 'number' ? next.stationX : fallbackStation;
    const isSleeping = next.workerStatus === 'waiting' || next.state === 'sleeping';
    const patrolSpan = isSleeping ? 0 : next.state === 'coding' || next.state === 'running' ? 14 : 24;
    const patrolTargetX =
      stationX + Math.sin(next.phaseT * (next.state === 'coding' ? 2.4 : 1.1) + next.slotIndex * 1.7) * patrolSpan;
    const clampedTargetX = Math.max(28, Math.min(bounds.w - 28, patrolTargetX));

    const dx = clampedTargetX - next.pos.x;
    const dy = floorY - next.pos.y;
    const maxStepX = BABY_PATROL_SPEED * safeDt;
    if (Math.abs(dx) > 1.5) {
      next.pos.x += Math.sign(dx) * Math.min(Math.abs(dx), maxStepX);
      next.facing = dx >= 0 ? 1 : -1;
    }
    const workBounce =
      next.state === 'coding' || next.state === 'running'
        ? -Math.abs(Math.sin(next.phaseT * 9 + next.slotIndex)) * 3.5
        : next.state === 'error'
          ? Math.sin(next.phaseT * 24) * 1.5
          : 0;
    next.pos.y += (floorY + workBounce - next.pos.y) * Math.min(1, safeDt * 10) + dy * 0;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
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
      // Off-screen babies re-enter from their exit edge; on-screen swarm/recalled babies run straight from their station.
      if (next.pos.x < 0 || next.pos.x > bounds.w || (next.kind !== 'swarm' && !next.recalled)) {
        next.pos.x = next.exitSide === 1 ? bounds.w + 16 : -16;
        next.pos.y = floorY;
        next.points = createInitialMuka(next.pos, BABY_SPACING);
      }
      next.carryingScroll = true;
    }
    const targetX = nene.pos.x + (next.pos.x >= nene.pos.x ? 26 : -26);
    const dx = targetX - next.pos.x;
    const dy = floorY - next.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 18) {
      next.phaseT = 0;
      if (next.kind === 'swarm' || next.recalled) {
        next.phase = 'handoff';
      } else {
        next.phase = 'home';
      }
      return next;
    }
    const move = Math.min(dist, BABY_SPEED * safeDt);
    next.pos.x += (dx / dist) * move;
    next.pos.y += (dy / dist) * move;
    next.facing = dx >= 0 ? 1 : -1;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    return next;
  }

  if (next.phase === 'handoff') {
    const hop = Math.sin(Math.min(1, next.phaseT / HANDOFF_SEC) * Math.PI * 2) * -10;
    next.pos.y = floorY + Math.min(0, hop);
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    if (next.phaseT >= HANDOFF_SEC) {
      next.phase = 'home';
      next.phaseT = 0;
    }
    return next;
  }

  return next;
}

export function visibleBabies(
  babies: BabyActor[],
  max = MAX_VISIBLE_BABIES
): { visible: BabyActor[]; overflow: number } {
  const active = babies.filter((b) => b.phase !== 'home' && b.phase !== 'done');
  // Prioritize on-screen babies over off-screen 'away' ones so working/returning/hatching babies are never hidden.
  const onScreen = active.filter((b) => b.phase !== 'away');
  const away = active.filter((b) => b.phase === 'away');
  const prioritized = [...onScreen, ...away];
  return {
    visible: prioritized.slice(0, max),
    overflow: Math.max(0, active.length - max),
  };
}

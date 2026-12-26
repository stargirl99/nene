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

export type BabyMicroMode = 'patrol' | 'pause' | 'inspect' | 'scurry' | 'nod';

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
  hatchOriginX?: number;
  microMode?: BabyMicroMode;
  microT?: number;
  microDur?: number;
  wanderTargetX?: number;
  seed?: number;
  staggerDelay?: number;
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
  // Stream-sanitized copies stay clean ("copy 2") without a misleading role prefix.
  if ((roleNorm === 'copy' || !roleNorm) && /^copy(?:\s+\d+)?$/.test(labelNorm)) {
    return '';
  }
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
  if (/doc|write|novel|copywrite/.test(raw)) return 'doc';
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
  const hash = hashSlot(id);
  const slotIndex = typeof opts?.slotIndex === 'number' ? opts.slotIndex : hash % 6;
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
    hatchOriginX: origin.x,
    microMode: 'patrol',
    microT: 0,
    microDur: 1.4 + (hash % 10) * 0.14,
    wanderTargetX: opts?.stationX,
    seed: (hash ^ 0x9e3779b9) >>> 0,
    staggerDelay: 0,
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
    hatchOriginX: origin.x,
    staggerDelay: 0,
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

function resolveDeskFloorY(bounds: { w: number; h: number }, floorYOverride?: number): number {
  if (typeof floorYOverride === 'number' && Number.isFinite(floorYOverride)) {
    return Math.max(40, Math.min(bounds.h - 6, floorYOverride - 6));
  }
  return Math.max(40, bounds.h - 24);
}

function isRectBlockingX(x: number, floorY: number, avoidRects?: Box[]): boolean {
  if (!avoidRects || avoidRects.length === 0) return false;
  for (let i = 0; i < avoidRects.length; i++) {
    const r = avoidRects[i];
    if (!r || r.width <= 0 || r.height <= 0) continue;
    if (
      x >= r.x - 16 &&
      x <= r.x + r.width + 16 &&
      floorY >= r.y - 24 &&
      floorY <= r.y + r.height + 24
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Sticky world-space station assignment: preserves existing valid, unobstructed stations so
 * sibling joins/leaves or Nene drags never yank settled Baby Mukas across the desk.
 */
export function assignBabyStations(
  babies: BabyActor[],
  nenePos: Vec,
  bounds: { w: number; h: number },
  avoidRects?: Box[],
  floorYOverride?: number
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
  const floorY = resolveDeskFloorY(bounds, floorYOverride);

  const occupied: number[] = [];
  const needsStation: BabyActor[] = [];

  for (let i = 0; i < swarmBabies.length; i++) {
    const b = swarmBabies[i];
    const hasValid =
      typeof b.stationX === 'number' &&
      Number.isFinite(b.stationX) &&
      b.stationX >= minX &&
      b.stationX <= maxX &&
      !isRectBlockingX(b.stationX, floorY, avoidRects);
    if (hasValid) {
      occupied.push(b.stationX as number);
    } else {
      needsStation.push(b);
    }
  }

  if (needsStation.length === 0) return;

  const candidates: number[] = [];
  const step = Math.max(52, Math.floor((maxX - minX) / Math.max(10, swarmBabies.length * 3)));
  for (let x = minX; x <= maxX; x += step) {
    if (!isRectBlockingX(x, floorY, avoidRects)) candidates.push(x);
  }
  if (candidates.length === 0) {
    for (let i = 0; i < needsStation.length; i++) {
      const frac = (i + 1) / (needsStation.length + 1);
      candidates.push(minX + (maxX - minX) * frac);
    }
  }

  // Spread newly assigned babies evenly across the full desk, maximizing clearance from occupied slots.
  for (let i = 0; i < needsStation.length; i++) {
    const b = needsStation[i];
    let bestX = candidates[0];
    let bestScore = -Infinity;
    for (let j = 0; j < candidates.length; j++) {
      const x = candidates[j];
      let minPeerDist = Infinity;
      for (let k = 0; k < occupied.length; k++) {
        const d = Math.abs(x - occupied[k]);
        if (d < minPeerDist) minPeerDist = d;
      }
      if (!Number.isFinite(minPeerDist)) {
        // First baby picks an unobstructed spot comfortably offset from edges & Nene.
        const edgeDist = Math.min(x - minX, maxX - x);
        const neneClear = Math.min(140, Math.abs(x - nenePos.x));
        minPeerDist = neneClear + edgeDist * 0.25;
      }
      const nenePenalty = Math.abs(x - nenePos.x) < 68 ? -80 : 0;
      // Deterministic tiny tie-break per baby slot so multiple spawns fan cleanly left & right.
      const tieBreak = (((b.slotIndex * 37 + j * 13) % 17) - 8) * 0.5;
      const score = minPeerDist + nenePenalty + tieBreak;
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
      }
    }
    const clamped = Math.max(minX, Math.min(maxX, bestX));
    b.stationX = clamped;
    b.wanderTargetX = clamped;
    occupied.push(clamped);
  }
}

export function transferBabiesToWindow(
  babies: BabyActor[],
  bounds: { w: number; h: number },
  entrySide: -1 | 1,
  avoidRects?: Box[],
  floorYOverride?: number
): BabyActor[] {
  const floorY = resolveDeskFloorY(bounds, floorYOverride);
  const entryX = entrySide === -1 ? 26 : Math.max(26, bounds.w - 26);
  const inwardFacing: 1 | -1 = entrySide === -1 ? 1 : -1;
  let staggerIdx = 0;

  const nextList = babies.map((b) => {
    if (b.phase === 'away' || b.phase === 'home' || b.phase === 'done') {
      return { ...b };
    }
    const delay = Math.min(0.18, staggerIdx * 0.045);
    staggerIdx++;
    const startPos = { x: entryX, y: floorY };
    return {
      ...b,
      phase: (b.phase === 'returning' ? 'returning' : 'hatch') as BabyPhase,
      phaseT: 0,
      pos: startPos,
      facing: inwardFacing,
      points: createInitialMuka(startPos, BABY_SPACING),
      hatchOriginX: entryX,
      stationX: undefined,
      wanderTargetX: undefined,
      staggerDelay: delay,
    };
  });

  assignBabyStations(
    nextList,
    { x: bounds.w * 0.5, y: floorY },
    bounds,
    avoidRects,
    floorYOverride
  );
  return nextList;
}

function hatchOffsetX(slotIndex: number): number {
  const ring = Math.floor(slotIndex / 2);
  const sign = slotIndex % 2 === 0 ? 1 : -1;
  return sign * (30 + ring * 26);
}

function nextSeedRand(seed: number): { value: number; seed: number } {
  const next = (Math.imul(seed || 1, 1664525) + 1013904223) >>> 0;
  return { value: next / 4294967296, seed: next };
}

function pickAutonomousMicroMode(
  state: string,
  roll: number
): { mode: BabyMicroMode; dur: number } {
  if (state === 'coding' || state === 'running') {
    if (roll < 0.35) return { mode: 'scurry', dur: 1.0 + roll * 2.0 };
    if (roll < 0.65) return { mode: 'nod', dur: 1.4 + roll * 1.4 };
    if (roll < 0.85) return { mode: 'patrol', dur: 1.6 + roll * 1.6 };
    return { mode: 'pause', dur: 1.2 + roll * 1.2 };
  }
  if (state === 'reading' || state === 'analyzing' || state === 'browsing') {
    if (roll < 0.35) return { mode: 'inspect', dur: 1.5 + roll * 1.8 };
    if (roll < 0.6) return { mode: 'nod', dur: 1.4 + roll * 1.3 };
    if (roll < 0.85) return { mode: 'patrol', dur: 1.6 + roll * 1.8 };
    return { mode: 'pause', dur: 1.3 + roll * 1.5 };
  }
  if (roll < 0.4) return { mode: 'patrol', dur: 1.6 + roll * 2.0 };
  if (roll < 0.65) return { mode: 'pause', dur: 1.3 + roll * 1.8 };
  if (roll < 0.85) return { mode: 'inspect', dur: 1.2 + roll * 1.6 };
  return { mode: 'scurry', dur: 0.9 + roll * 1.2 };
}

const STATIONARY_NENE_POSES = new Set([
  'stand',
  'sit',
  'sit-ledge',
  'type',
  'read',
  'sip',
  'think',
  'terminal',
  'inspect',
  'sleep',
]);

export function stepBaby(
  b: BabyActor,
  nene: ActorFrame,
  bounds: { w: number; h: number },
  dt: number,
  floorYOverride?: number
): BabyActor {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const deskFloorY = resolveDeskFloorY(bounds, floorYOverride);

  // Respect optional staggered entrance delay during window-to-window transfers.
  if (b.phase === 'hatch' && typeof b.staggerDelay === 'number' && b.staggerDelay > 0) {
    return {
      ...b,
      pos: { x: b.pos.x, y: deskFloorY },
      staggerDelay: Math.max(0, b.staggerDelay - safeDt),
    };
  }

  const next: BabyActor = {
    ...b,
    pos: { ...b.pos },
    phaseT: b.phaseT + safeDt,
  };

  if (next.phase === 'hatch') {
    const offX = hatchOffsetX(next.slotIndex);
    const originX = typeof next.hatchOriginX === 'number' ? next.hatchOriginX : next.pos.x;
    const rawTarget =
      typeof next.stationX === 'number' && Math.abs(originX - next.stationX) < 110
        ? next.stationX
        : originX + offX;
    const targetX = Math.max(24, Math.min(bounds.w - 24, rawTarget));
    const u = Math.min(1, next.phaseT / HATCH_SEC);
    next.pos.x = originX + (targetX - originX) * u;
    next.pos.y = deskFloorY - Math.sin(u * Math.PI) * 10;
    next.facing = targetX >= originX ? 1 : -1;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    if (next.phaseT >= HATCH_SEC) {
      next.phaseT = 0;
      if (next.kind === 'swarm' || next.recalled) {
        next.phase = 'working';
        if (typeof next.stationX !== 'number') {
          next.stationX = Math.max(42, Math.min(bounds.w - 42, next.pos.x));
        }
        next.wanderTargetX = next.stationX;
      } else {
        next.phase = 'out';
        next.exitSide = next.pos.x < bounds.w / 2 ? -1 : 1;
        next.facing = next.exitSide;
      }
    }
    return next;
  }

  if (next.phase === 'working') {
    if (typeof next.stationX !== 'number' || !Number.isFinite(next.stationX)) {
      next.stationX = Math.max(42, Math.min(bounds.w - 42, next.pos.x));
    }
    const stationX = Math.max(32, Math.min(bounds.w - 32, next.stationX));
    const isSleeping = next.workerStatus === 'waiting' || next.state === 'sleeping';

    let seed = typeof next.seed === 'number' ? next.seed : (hashSlot(next.id) ^ 0x9e3779b9) >>> 0;
    let mode: BabyMicroMode = next.microMode || 'patrol';
    let microT = (next.microT ?? 0) + safeDt;
    let microDur = next.microDur ?? 1.8;
    let targetX =
      typeof next.wanderTargetX === 'number' && Number.isFinite(next.wanderTargetX)
        ? next.wanderTargetX
        : stationX;

    if (!isSleeping && microT >= microDur) {
      const r1 = nextSeedRand(seed);
      seed = r1.seed;
      const picked = pickAutonomousMicroMode(next.state, r1.value);
      mode = picked.mode;
      microDur = picked.dur;
      microT = 0;

      if (mode === 'patrol' || mode === 'scurry') {
        const r2 = nextSeedRand(seed);
        seed = r2.seed;
        const span = mode === 'scurry' ? 72 : 56;
        targetX = Math.max(32, Math.min(bounds.w - 32, stationX + (r2.value * 2 - 1) * span));
      } else if (mode === 'inspect') {
        const r2 = nextSeedRand(seed);
        seed = r2.seed;
        if (r2.value < 0.5) {
          next.facing = next.facing === 1 ? -1 : 1;
        }
      }
    }

    // Completely ignore Nene while dragged/airborne/climbing/moving; only gently step aside if she stands right on top.
    const neneGroundedAndStatic =
      STATIONARY_NENE_POSES.has(nene.pose) &&
      Math.abs(nene.speedX ?? 0) < 10 &&
      Math.abs(nene.pos.y - deskFloorY) <= 44;
    if (!isSleeping && neneGroundedAndStatic && Math.abs(next.pos.x - nene.pos.x) < 46) {
      const dir = next.pos.x >= nene.pos.x ? 1 : -1;
      targetX = Math.max(32, Math.min(bounds.w - 32, nene.pos.x + dir * 64));
      mode = 'patrol';
    }

    if (!isSleeping && (mode === 'patrol' || mode === 'scurry')) {
      const dx = targetX - next.pos.x;
      const speed = mode === 'scurry' ? BABY_PATROL_SPEED * 1.45 : BABY_PATROL_SPEED * 0.72;
      if (Math.abs(dx) > 1.5) {
        next.pos.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * safeDt);
        next.facing = dx >= 0 ? 1 : -1;
      }
    }

    let workBounce = 0;
    if (!isSleeping) {
      if (next.state === 'error') {
        workBounce = Math.sin(next.phaseT * 24) * 1.5;
      } else if (mode === 'scurry') {
        workBounce = -Math.abs(Math.sin(next.phaseT * 11 + next.slotIndex)) * 3.8;
      } else if (mode === 'nod' || next.state === 'coding' || next.state === 'running') {
        workBounce = -Math.abs(Math.sin(next.phaseT * 8 + next.slotIndex)) * 2.6;
      } else if (mode === 'inspect') {
        workBounce = -Math.abs(Math.sin(next.phaseT * 3.4 + next.slotIndex)) * 0.9;
      }
    }

    next.pos.y += (deskFloorY + workBounce - next.pos.y) * Math.min(1, safeDt * 10);
    next.microMode = mode;
    next.microT = microT;
    next.microDur = microDur;
    next.wanderTargetX = targetX;
    next.seed = seed;
    next.points = chainFollow(b.points, next.pos, BABY_SPACING);
    return next;
  }

  if (next.phase === 'out') {
    const edgeX = next.exitSide === 1 ? bounds.w + 20 : -20;
    const dx = edgeX - next.pos.x;
    const step = Math.sign(dx) * Math.min(Math.abs(dx), BABY_SPEED * safeDt);
    next.pos.x += step;
    next.pos.y += (deskFloorY - next.pos.y) * Math.min(1, safeDt * 10);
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
      if (next.pos.x < 0 || next.pos.x > bounds.w || (next.kind !== 'swarm' && !next.recalled)) {
        next.pos.x = next.exitSide === 1 ? bounds.w + 16 : -16;
        next.pos.y = deskFloorY;
        next.points = createInitialMuka(next.pos, BABY_SPACING);
      }
      next.carryingScroll = true;
    }
    const targetX = Math.max(24, Math.min(bounds.w - 24, nene.pos.x + (next.pos.x >= nene.pos.x ? 26 : -26)));
    const dx = targetX - next.pos.x;
    const dy = deskFloorY - next.pos.y;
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
    next.pos.y = deskFloorY + Math.min(0, hop);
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

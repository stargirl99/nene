import type { ActorFrame, PoseId, Vec } from '../actor/types.ts';

export const LOOK_POSES: ReadonlySet<PoseId> = new Set([
  'stand',
  'sip',
  'sit',
  'sit-ledge',
  'type',
  'read',
  'think',
  'inspect',
  'terminal',
  'lean',
  'wall-slide',
]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function headLook(
  frame: Pick<ActorFrame, 'pos' | 'pose'>,
  target: Vec | null,
  opts?: { scale?: number; gentleHover?: boolean }
): { yaw: number; tilt: number; pitch: number } {
  if (!target || !LOOK_POSES.has(frame.pose)) {
    return { yaw: 0, tilt: 0, pitch: 0 };
  }
  const s = opts?.scale && Number.isFinite(opts.scale) ? opts.scale : 1;
  const dx = target.x - frame.pos.x;
  const dy = target.y - (frame.pos.y - 100 * s);
  const dist = Math.hypot(dx, dy);
  const maxDist = 520;
  if (dist > maxDist) {
    return { yaw: 0, tilt: 0, pitch: 0 };
  }
  // Smooth falloff from 240..520px prevents abrupt gaze snap when cursor drifts away.
  const falloff = dist <= 240 ? 1 : Math.max(0, 1 - (dist - 240) / (maxDist - 240));
  const smooth = falloff * falloff * (3 - 2 * falloff);
  const nearCuriosity = dist < 140 ? (opts?.gentleHover ? 1.35 : 1.12) : dist < 160 ? 0.55 : 0.4;
  const yaw = clamp(dx / 8, -22, 22) * smooth;
  const tilt = clamp(-dx / 17, -12, 12) * nearCuriosity * smooth;
  const pitch = clamp(dy / 11, -16, 16) * (dist < 180 ? 1 : 0.72) * smooth;
  return { yaw, tilt, pitch };
}

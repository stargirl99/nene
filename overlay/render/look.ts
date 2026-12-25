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
]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function headLook(
  frame: Pick<ActorFrame, 'pos' | 'pose'>,
  target: Vec | null
): { yaw: number; tilt: number; pitch: number } {
  if (!target || !LOOK_POSES.has(frame.pose)) {
    return { yaw: 0, tilt: 0, pitch: 0 };
  }
  const dx = target.x - frame.pos.x;
  const dy = target.y - (frame.pos.y - 100);
  const dist = Math.hypot(dx, dy);
  if (dist > 320) {
    return { yaw: 0, tilt: 0, pitch: 0 };
  }
  const yaw = clamp(dx / 8, -22, 22);
  const tilt = clamp(-dx / 18, -10, 10) * (dist < 160 ? 1 : 0.5);
  const pitch = clamp(dy / 11, -16, 16) * (dist < 160 ? 1 : 0.7);
  return { yaw, tilt, pitch };
}

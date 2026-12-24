import type { Vec } from './types.ts';

export type DragSample = { t: number; x: number; y: number };

export function flingVelocity(
  samples: DragSample[],
  windowMs = 100,
  cap = 2400,
  now?: number
): Vec {
  if (!Array.isArray(samples) || samples.length < 2) {
    return { x: 0, y: 0 };
  }

  const last = samples[samples.length - 1];
  if (typeof now === 'number' && now - last.t > windowMs) {
    return { x: 0, y: 0 };
  }

  const refT = typeof now === 'number' ? Math.max(last.t, now) : last.t;
  const cutoff = refT - windowMs;
  let firstIdx = samples.length - 1;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (samples[i].t < cutoff) break;
    firstIdx = i;
  }
  if (firstIdx === samples.length - 1) {
    // Only one sample sits inside the window; allow previous if within 2x window.
    const prev = samples[samples.length - 2];
    if (last.t - prev.t > windowMs * 2) return { x: 0, y: 0 };
    firstIdx = samples.length - 2;
  }

  const first = samples[firstIdx];
  const dtSec = (last.t - first.t) / 1000;
  if (dtSec <= 1e-4) {
    return { x: 0, y: 0 };
  }

  let vx = (last.x - first.x) / dtSec;
  let vy = (last.y - first.y) / dtSec;
  const speed = Math.hypot(vx, vy);
  if (speed > cap) {
    const scale = cap / speed;
    vx *= scale;
    vy *= scale;
  }
  return { x: vx, y: vy };
}

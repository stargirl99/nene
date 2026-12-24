import type { Vec } from './types.ts';

export interface ShakeDetector {
  push(p: Vec, t: number): boolean;
  reset(): void;
}

export function createShakeDetector(opts?: {
  windowMs?: number;
  minReversals?: number;
  minSpan?: number;
}): ShakeDetector {
  const windowMs = opts?.windowMs ?? 600;
  const minReversals = opts?.minReversals ?? 4;
  const minSpan = opts?.minSpan ?? 60;
  const samples: Array<{ x: number; t: number }> = [];

  return {
    push(p: Vec, t: number): boolean {
      samples.push({ x: p.x, t });
      const cutoff = t - windowMs;
      while (samples.length > 0 && samples[0].t < cutoff) {
        samples.shift();
      }
      if (samples.length < 3) return false;

      let minX = samples[0].x;
      let maxX = samples[0].x;
      let lastDir = 0;
      let reversals = 0;

      for (let i = 1; i < samples.length; i++) {
        const curX = samples[i].x;
        if (curX < minX) minX = curX;
        if (curX > maxX) maxX = curX;
        const dx = curX - samples[i - 1].x;
        if (Math.abs(dx) < 3) continue;
        const dir = dx > 0 ? 1 : -1;
        if (lastDir !== 0 && dir !== lastDir) {
          reversals++;
        }
        lastDir = dir;
      }

      return reversals >= minReversals && maxX - minX >= minSpan;
    },

    reset(): void {
      samples.length = 0;
    },
  };
}

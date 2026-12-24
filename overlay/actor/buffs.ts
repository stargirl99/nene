export type BuffState = {
  zoomUntil: number;
  cozyUntil: number;
};

export const EMPTY_BUFFS: BuffState = {
  zoomUntil: 0,
  cozyUntil: 0,
};

export const ZOOM_SPEED_MUL = 1.8;

const ZOOM_ADD_MS = 30_000;
const ZOOM_CAP_MS = 45_000;
const COZY_ADD_MS = 60_000;
const COZY_CAP_MS = 90_000;

export function applySnackBuff(b: BuffState, snack: string, now: number): BuffState {
  if (snack === 'espresso') {
    return {
      zoomUntil: Math.min(now + ZOOM_CAP_MS, Math.max(b.zoomUntil, now) + ZOOM_ADD_MS),
      cozyUntil: 0,
    };
  }
  if (snack === 'matcha' || snack === 'ramen' || snack === 'boba') {
    return {
      zoomUntil: 0,
      cozyUntil: Math.min(now + COZY_CAP_MS, Math.max(b.cozyUntil, now) + COZY_ADD_MS),
    };
  }
  return { zoomUntil: b.zoomUntil, cozyUntil: b.cozyUntil };
}

export function zoomActive(b: BuffState | undefined | null, now: number): boolean {
  return Boolean(b && b.zoomUntil > now);
}

export function cozyActive(b: BuffState | undefined | null, now: number): boolean {
  return Boolean(b && b.cozyUntil > now);
}

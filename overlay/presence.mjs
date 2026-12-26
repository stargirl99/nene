export function nextPresence(input) {
  const {
    agFound = false,
    agMinimized = false,
    agFocused = false,
    overlayFocused = false,
    userHidden = false,
    dockEnabled = true,
    onlyInAntigravity = true,
  } = input || {};

  if (userHidden || !agFound) return 'hidden';
  if (!agMinimized && (agFocused || overlayFocused || !onlyInAntigravity)) return 'stage';
  if (dockEnabled) return 'dock';
  return 'hidden';
}

export function createPresenceDebouncer(ms = 250) {
  let committed = null;
  let pending = null;
  let pendingSince = 0;

  function evaluate(next, now = Date.now()) {
    if (committed === null) {
      committed = next;
      pending = null;
      return committed;
    }

    if (next === committed) {
      pending = null;
      return null;
    }

    if (pending !== next) {
      pending = next;
      pendingSince = now;
      return null;
    }

    if (now - pendingSince >= ms) {
      committed = next;
      pending = null;
      return committed;
    }

    return null;
  }

  evaluate.reset = (value) => {
    committed = value;
    pending = null;
    pendingSince = 0;
  };

  return evaluate;
}

export const MISSING_AG_GRACE_MS = 2_500;
export const COLD_BOOT_GRACE_MS = 20_000;

export const TOAST_HARD_GRACE_MS = 1_200;
export const TOAST_SHELL_GRACE_MS = 7_500;

export function isUserViewingAntigravity({
  agFound = false,
  agMinimized = false,
  agFocused = false,
  presence = 'hidden',
  selfFocused = false,
  menuOpen = false,
  isCalibrating = false,
  inMenuGrace = false,
  fgKind = 'other-app',
} = {}) {
  if (!agFound || agMinimized) return false;
  if (agFocused) return true;
  if (presence === 'stage') return true;
  if (selfFocused || menuOpen || isCalibrating || inMenuGrace) return true;
  if (fgKind === 'shell-toast') return true;
  return false;
}

export function isToastGraceActive({
  now = Date.now(),
  toastShownAt = 0,
  toastGraceUntil = 0,
  presence = 'hidden',
  minimized = false,
  fgKind = 'other-app',
} = {}) {
  if (presence !== 'stage' || minimized) return false;
  if (toastShownAt > 0 && now >= toastShownAt && now - toastShownAt < TOAST_HARD_GRACE_MS) {
    return true;
  }
  if (toastGraceUntil > 0 && now < toastGraceUntil && fgKind !== 'other-app') {
    return true;
  }
  return false;
}

export function shouldQuitForMissingAg({
  startedAt,
  agFound = false,
  missingSince = null,
  now,
}) {
  if (agFound) return false;
  if (typeof missingSince === 'number' && Number.isFinite(missingSince)) {
    return now - missingSince >= MISSING_AG_GRACE_MS;
  }
  return now - startedAt >= COLD_BOOT_GRACE_MS;
}

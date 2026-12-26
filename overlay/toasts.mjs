const THROTTLE_MS = 5000;
export const LOOP_TOAST_COOLDOWN_MS = 120_000;
export const LONG_CMD_THRESHOLD_MS = 120_000;
const MAX_BODY = 120;

function trimBody(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > MAX_BODY ? `${clean.slice(0, MAX_BODY - 1).trimEnd()}…` : clean;
}

function shortBase(file) {
  if (typeof file !== 'string') return '';
  const clean = file.replace(/\\/g, '/').trim();
  if (!clean) return '';
  return clean.split('/').filter(Boolean).pop() || '';
}

export function formatLongDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

const STANDING_HELPER_RE = /^(monitor|narrator)$/i;

export function countActiveWorkers(snap) {
  if (typeof snap?.activeWorkersCount === 'number' && Number.isFinite(snap.activeWorkersCount)) {
    return Math.max(0, Math.floor(snap.activeWorkersCount));
  }
  const babies = snap?.babies;
  if (!babies || typeof babies !== 'object') return 0;
  let count = 0;
  for (const b of Object.values(babies)) {
    if (!b || typeof b !== 'object') continue;
    if (b.recalled) continue;
    if (b.phase === 'returning' || b.phase === 'home' || b.phase === 'done') continue;
    if (b.workerStatus === 'done' || b.workerStatus === 'killed') continue;
    const tag = String(b.label || b.role || '').trim();
    if (b.workerStatus === 'waiting' && STANDING_HELPER_RE.test(tag)) continue;
    count++;
  }
  return count;
}

export function toastFor(ev, snap, ctx = {}) {
  if (!ev || ev.kind !== 'stop') return null;

  const {
    agFocused = false,
    focusMode = false,
    sprintActive = false,
    isChild = false,
    activeWorkers,
    lastToastAt = 0,
    now = Date.now(),
  } = ctx;
  if (agFocused || focusMode || sprintActive || isChild) return null;
  if (lastToastAt > 0 && now - lastToastAt < THROTTLE_MS) return null;

  const activeConv = snap?.activeConv || '';
  if (activeConv && ev.conv && ev.conv !== activeConv) return null;

  const reason = String(ev.reason || '');
  if (reason === 'USER_CANCELED') return null;

  const isError = reason === 'ERROR' || Boolean(ev.error);
  const workingCount =
    typeof activeWorkers === 'number' && Number.isFinite(activeWorkers)
      ? Math.max(0, Math.floor(activeWorkers))
      : countActiveWorkers(snap);

  if (!isError) {
    if (ev.fullyIdle === false || (reason === 'TERMINAL_CUSTOM_HOOK' && ev.fullyIdle !== true)) return null;
    if (workingCount > 0 || snap?.turnCompletion === 'waiting_for_team') return null;
  }

  const body =
    trimBody(snap?.reasoning) ||
    trimBody(snap?.detail) ||
    (isError ? 'turn ended with an error.' : 'task wrapped up cleanly!');

  if (isError) {
    return { title: 'Something broke', body, kind: 'error' };
  }
  return { title: 'Nene finished', body, kind: 'done' };
}

export function allDoneToastFor(snap, ctx = {}) {
  const {
    agFocused = false,
    focusMode = false,
    sprintActive = false,
    lastToastAt = 0,
    now = Date.now(),
  } = ctx;
  if (agFocused || focusMode || sprintActive) return null;
  if (lastToastAt > 0 && now - lastToastAt < THROTTLE_MS) return null;
  if (countActiveWorkers(snap) > 0) return null;

  const body =
    trimBody(snap?.reasoning) ||
    trimBody(snap?.detail) ||
    'all copies wrapped up cleanly!';

  return { title: 'Nene finished', body, kind: 'done' };
}

export function approvalToastFor(snap, ctx = {}) {
  if (!snap?.awaitingApproval) return null;
  const { agFocused = false, focusMode = false, alreadyNotified = false } = ctx;
  if (agFocused || focusMode || alreadyNotified) return null;
  const body = trimBody(snap.detail) || 'command is waiting for your approval.';
  return {
    title: 'Antigravity needs your ok',
    body,
    kind: 'approval',
  };
}

export function loopToastFor(file, streamSafe = false, ctx = {}) {
  const {
    agFocused = false,
    focusMode = false,
    sprintActive = false,
    isChild = false,
    lastLoopToastAt = 0,
    now = Date.now(),
  } = ctx;

  if (agFocused || focusMode || sprintActive || isChild) return null;
  if (lastLoopToastAt > 0 && now - lastLoopToastAt < LOOP_TOAST_COOLDOWN_MS) return null;

  const base = streamSafe ? '' : shortBase(file);
  const raw = base
    ? `nene's stuck on ${base} - might need a hint`
    : "nene's stuck in a loop - might need a hint";

  return {
    title: 'nene hit a loop',
    body: trimBody(raw),
    kind: 'loop',
  };
}

export function longCmdToastFor(durationMs, ok = true, ctx = {}) {
  const {
    agFocused = false,
    focusMode = false,
    sprintActive = false,
    awaitingApproval = false,
    isChild = false,
    streamSafe = false,
    command = '',
    lastToastAt = 0,
    now = Date.now(),
  } = ctx;

  if (agFocused || focusMode || sprintActive || awaitingApproval || isChild) return null;
  if (!Number.isFinite(durationMs) || durationMs < LONG_CMD_THRESHOLD_MS) return null;
  if (lastToastAt > 0 && now - lastToastAt < THROTTLE_MS) return null;

  const dur = formatLongDuration(durationMs);
  const safeCmd = streamSafe ? '' : String(command || '').replace(/\r?\n[\s\S]*/, '').trim();
  const verb = ok ? 'finished' : 'failed';
  const raw = safeCmd
    ? `${safeCmd} ${verb} after ${dur}.`
    : `long command ${verb} after ${dur}.`;

  return {
    title: ok ? 'long command done' : 'long command failed',
    body: trimBody(raw),
    kind: ok ? 'long-cmd-done' : 'long-cmd-error',
  };
}

const THROTTLE_MS = 5000;
const MAX_BODY = 120;

function trimBody(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > MAX_BODY ? `${clean.slice(0, MAX_BODY - 1).trimEnd()}…` : clean;
}

export function toastFor(ev, snap, ctx = {}) {
  if (!ev || ev.kind !== 'stop') return null;

  const { agFocused = false, focusMode = false, lastToastAt = 0, now = Date.now() } = ctx;
  if (agFocused || focusMode) return null;
  if (lastToastAt > 0 && now - lastToastAt < THROTTLE_MS) return null;

  const activeConv = snap?.activeConv || '';
  if (activeConv && ev.conv && ev.conv !== activeConv) return null;

  const reason = String(ev.reason || '');
  if (reason === 'USER_CANCELED') return null;

  const isError = reason === 'ERROR' || Boolean(ev.error);
  const body =
    trimBody(snap?.reasoning) ||
    trimBody(snap?.detail) ||
    (isError ? 'turn ended with an error.' : 'task wrapped up cleanly!');

  if (isError) {
    return { title: 'Something broke', body, kind: 'error' };
  }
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


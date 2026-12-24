export const APPROVAL_PRE_EVENT = true;
export const APPROVAL_WAIT_MS = 4000;
export const APPROVAL_MAX_MS = 95000;

export function isAwaitingApproval(pendingRunCmdAt, now = Date.now(), preEventEnabled = APPROVAL_PRE_EVENT) {
  if (!preEventEnabled) return false;
  if (typeof pendingRunCmdAt !== 'number' || !Number.isFinite(pendingRunCmdAt) || pendingRunCmdAt <= 0) {
    return false;
  }
  const elapsed = now - pendingRunCmdAt;
  return elapsed >= APPROVAL_WAIT_MS && elapsed <= APPROVAL_MAX_MS;
}

export function approvalSignal(events, activeConv, now = Date.now(), preEventEnabled = APPROVAL_PRE_EVENT) {
  if (!preEventEnabled) return 'none';
  if (!Array.isArray(events) || events.length === 0) return 'none';

  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    if (ev.kind === 'care') continue;
    if (activeConv && ev.conv && ev.conv !== activeConv) continue;

    if (ev.kind === 'tool_pre') {
      const tool = String(ev.tool || '').toLowerCase();
      if (tool.includes('run_command') && isAwaitingApproval(ev.ts, now, preEventEnabled)) {
        return 'maybe';
      }
      return 'none';
    }
    return 'none';
  }
  return 'none';
}

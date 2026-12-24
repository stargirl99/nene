import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APPROVAL_PRE_EVENT = true;
export const APPROVAL_WAIT_MS = 4000;
export const APPROVAL_MAX_MS = 95000;

const modeCache = new Map();

export function defaultAgConfigPath() {
  return path.join(os.homedir(), '.gemini', 'config', 'config.json');
}

export function classifyAutoExecutionPolicy(policy) {
  const s = String(policy || '').trim();
  if (!s) return 'unknown';
  if (/EAGER|ALWAYS|TURBO|DRIVEN/i.test(s)) return 'eager';
  if (/OFF|NEVER|MANUAL|REVIEW/i.test(s)) return 'off';
  if (/AUTO/i.test(s)) return 'auto';
  return 'unknown';
}

export function readAutoExecutionMode(configPath = defaultAgConfigPath()) {
  if (!configPath || typeof configPath !== 'string') return 'unknown';
  try {
    const st = fs.statSync(configPath);
    const cached = modeCache.get(configPath);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      return cached.mode;
    }
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    const policy = parsed?.userSettings?.autoExecutionPolicy;
    const mode = classifyAutoExecutionPolicy(policy);
    modeCache.set(configPath, { mtimeMs: st.mtimeMs, size: st.size, mode });
    return mode;
  } catch {
    return 'unknown';
  }
}

export function isAgentDrivenMode(configPath = defaultAgConfigPath()) {
  return readAutoExecutionMode(configPath) === 'eager';
}

export function isAwaitingApproval(pendingRunCmdAt, now = Date.now(), preEventEnabled = APPROVAL_PRE_EVENT) {
  if (!preEventEnabled) return false;
  if (typeof pendingRunCmdAt !== 'number' || !Number.isFinite(pendingRunCmdAt) || pendingRunCmdAt <= 0) {
    return false;
  }
  const elapsed = now - pendingRunCmdAt;
  return elapsed >= APPROVAL_WAIT_MS && elapsed <= APPROVAL_MAX_MS;
}

export function resolveAwaitingApproval({
  pendingRunCmdAt = 0,
  uiaApproval = false,
  lockedIn = false,
  isPreview = false,
  autoExecMode = 'unknown',
  now = Date.now(),
  preEventEnabled = APPROVAL_PRE_EVENT,
} = {}) {
  if (isPreview) return false;
  if (autoExecMode === 'eager') return false;
  const scopedUia = Boolean(lockedIn && uiaApproval);
  if (autoExecMode === 'auto') return scopedUia;
  return scopedUia || isAwaitingApproval(pendingRunCmdAt, now, preEventEnabled);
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

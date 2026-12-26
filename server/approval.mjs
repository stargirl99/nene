import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const APPROVAL_PRE_EVENT = true;
export const APPROVAL_WAIT_MS = 4000;
export const APPROVAL_MAX_MS = 95000;

const modeCache = new Map();
const projectsDirCache = new Map();
const MAX_APPROVAL_CACHE = 16;
const PROJECTS_RECHECK_MS = 10_000;

function setBounded(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_APPROVAL_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function defaultAgConfigPath() {
  return path.join(os.homedir(), '.gemini', 'config', 'config.json');
}

function normalizeWsKey(p) {
  if (typeof p !== 'string' || !p.trim()) return '';
  let s = p.trim();
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\//i, '');
    if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
    try {
      s = decodeURIComponent(s);
    } catch {
      // keep raw
    }
  }
  s = s.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s;
}

export function classifyAutoExecutionPolicy(policy) {
  const s = String(policy || '').trim();
  if (!s) return 'unknown';
  if (/EAGER|ALWAYS|TURBO|DRIVEN|PROCEED/i.test(s)) return 'eager';
  if (/OFF|NEVER|MANUAL|REVIEW|STRICT/i.test(s)) return 'off';
  if (/AUTO/i.test(s)) return 'auto';
  return 'unknown';
}

function readProjectAutoExecutionMode(projectsDir, workspacePath) {
  const wsKey = normalizeWsKey(workspacePath);
  if (!projectsDir || !wsKey) return 'unknown';

  const now = Date.now();
  let dirEntry = projectsDirCache.get(projectsDir);
  if (!dirEntry || now - dirEntry.checkedAt >= PROJECTS_RECHECK_MS) {
    let dirMtime = 0;
    try {
      dirMtime = fs.statSync(projectsDir).mtimeMs;
    } catch {
      setBounded(projectsDirCache, projectsDir, { checkedAt: now, dirMtime: -1, map: new Map() });
      return 'unknown';
    }
    if (dirEntry && dirEntry.dirMtime === dirMtime) {
      dirEntry.checkedAt = now;
    } else {
      const map = new Map();
      try {
        for (const name of fs.readdirSync(projectsDir)) {
          if (!name.endsWith('.json')) continue;
          const full = path.join(projectsDir, name);
          try {
            const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
            const policy =
              parsed?.autoExecutionPolicy ||
              parsed?.userSettings?.autoExecutionPolicy ||
              parsed?.settings?.autoExecutionPolicy ||
              '';
            const mode = classifyAutoExecutionPolicy(policy);
            if (mode === 'unknown') continue;
            const candidates = [
              parsed?.workspacePath,
              parsed?.workspaceUri,
              parsed?.rootPath,
              parsed?.path,
              ...(Array.isArray(parsed?.workspacePaths) ? parsed.workspacePaths : []),
              ...(Array.isArray(parsed?.workspaceUris) ? parsed.workspaceUris : []),
            ];
            for (const c of candidates) {
              const key = normalizeWsKey(c);
              if (key) map.set(key, mode);
            }
          } catch {
            // skip malformed project json
          }
        }
      } catch {
        // projects dir unreadable
      }
      dirEntry = { checkedAt: now, dirMtime, map };
      setBounded(projectsDirCache, projectsDir, dirEntry);
    }
  }

  return dirEntry.map.get(wsKey) || 'unknown';
}

export function readAutoExecutionMode(configPath = defaultAgConfigPath(), workspacePath = '') {
  if (!configPath || typeof configPath !== 'string') return 'unknown';
  if (workspacePath) {
    const projMode = readProjectAutoExecutionMode(path.join(path.dirname(configPath), 'projects'), workspacePath);
    if (projMode !== 'unknown') return projMode;
  }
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
    setBounded(modeCache, configPath, { mtimeMs: st.mtimeMs, size: st.size, mode });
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

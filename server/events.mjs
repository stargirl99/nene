import fs from 'node:fs';
import path from 'node:path';
import { isSensitiveFile, redactText } from './redact.mjs';

export const EVENTS_FILE = 'events.jsonl';
export const EVENTS_PREV_FILE = 'events.1.jsonl';
export const ROTATE_BYTES = 2 * 1024 * 1024;
export const MAX_STR = 8192;

const ROTATE_LOCK_FILE = 'events.rotate.lock';
const ROTATE_LOCK_STALE_MS = 10_000;

const KIND_MAP = {
  SessionStart: 'session',
  PreInvocation: 'invoke',
  PreToolUse: 'tool_pre',
  PostToolUse: 'tool_post',
  Stop: 'stop',
};

const SENSITIVE_CONTENT_KEYS = new Set([
  'Content',
  'Target',
  'Replacement',
  'CodeContent',
  'TargetContent',
  'ReplacementContent',
]);

const REDACTED_ARG_KEYS = new Set([
  'CommandLine',
  'command',
  'Content',
  'Target',
  'Replacement',
  'CodeContent',
  'TargetContent',
  'ReplacementContent',
]);

function extractArgFilePath(args) {
  if (!args || typeof args !== 'object') return '';
  const raw =
    args.Path ||
    args.path ||
    args.TargetFile ||
    args.AbsolutePath ||
    args.File ||
    args.DirectoryPath ||
    args.SearchPath ||
    '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function sanitizeArgs(val, sensitiveTarget, depth = 0) {
  if (depth > 8) return val;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeArgs(item, sensitiveTarget, depth + 1));
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (sensitiveTarget && SENSITIVE_CONTENT_KEYS.has(k)) {
        continue;
      }
      if (typeof v === 'string') {
        const cleaned = REDACTED_ARG_KEYS.has(k) ? redactText(v) : v;
        out[k] = truncateValue(cleaned, depth + 1);
      } else {
        out[k] = sanitizeArgs(v, sensitiveTarget, depth + 1);
      }
    }
    return out;
  }
  return truncateValue(val, depth);
}

function truncateValue(val, depth = 0) {
  if (depth > 8) return val;
  if (typeof val === 'string') {
    return val.length > MAX_STR ? `${val.slice(0, MAX_STR)}\n…[truncated]` : val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => truncateValue(item, depth + 1));
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = truncateValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function toEvent(payload, now = Date.now()) {
  if (!payload || typeof payload !== 'object') return null;
  const kind = KIND_MAP[payload.hookEventName];
  if (!kind) return null;

  const ev = {
    v: 1,
    ts: now,
    kind,
    conv: typeof payload.conversationId === 'string' ? payload.conversationId : '',
  };

  if (Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0]) {
    ev.ws = payload.workspacePaths[0];
  }
  if (typeof payload.transcriptPath === 'string' && payload.transcriptPath.trim()) {
    ev.transcript = payload.transcriptPath.trim();
  }
  if (typeof payload.lastUserInput === 'string' && payload.lastUserInput.trim()) {
    ev.prompt = redactText(payload.lastUserInput.trim()).slice(0, 160);
  }
  if (typeof payload.modelName === 'string') {
    const m = payload.modelName.trim();
    if (m && m.toLowerCase() !== 'auto') {
      ev.model = m;
    }
  }
  if (typeof payload.cwd === 'string' && payload.cwd.trim()) {
    ev.cwd = payload.cwd.trim();
  }
  if (typeof payload.stepIdx === 'number' && Number.isFinite(payload.stepIdx)) {
    ev.stepIdx = Math.floor(payload.stepIdx);
  }
  if (payload.remote === true) {
    ev.remote = true;
  }
  if (typeof payload.remoteHost === 'string' && payload.remoteHost.trim()) {
    ev.remoteHost = redactText(payload.remoteHost.trim()).slice(0, 64);
  }
  if (typeof payload.remoteSource === 'string' && payload.remoteSource.trim()) {
    ev.remoteSource = payload.remoteSource.trim().slice(0, 24);
  }

  if (kind === 'invoke') {
    ev.inv = Number(payload.invocationNum || 0);
  } else if (kind === 'tool_pre' || kind === 'tool_post') {
    if (typeof payload.toolCall?.name === 'string' && payload.toolCall.name) {
      ev.tool = payload.toolCall.name;
    }
    if (typeof payload.toolCall?.id === 'string' && payload.toolCall.id.trim()) {
      ev.callId = payload.toolCall.id.trim();
    }
    if (payload.toolCall?.args && typeof payload.toolCall.args === 'object') {
      const targetPath = extractArgFilePath(payload.toolCall.args);
      const sensitive = isSensitiveFile(targetPath);
      ev.args = sanitizeArgs(payload.toolCall.args, sensitive);
    }
    if (kind === 'tool_post' && typeof payload.error === 'string' && payload.error.trim()) {
      ev.error = truncateValue(redactText(payload.error.trim()));
    }
  } else if (kind === 'stop') {
    if (typeof payload.terminationReason === 'string' && payload.terminationReason) {
      ev.reason = payload.terminationReason;
    }
    if (typeof payload.error === 'string' && payload.error.trim()) {
      ev.error = truncateValue(redactText(payload.error.trim()));
    }
    if (typeof payload.fullyIdle === 'boolean') {
      ev.fullyIdle = payload.fullyIdle;
    }
  }

  return ev;
}

function tryRotateEventsFile(dataDir, filePath, prevPath) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    return;
  }
  if (st.size < ROTATE_BYTES) return;

  const lockPath = path.join(dataDir, ROTATE_LOCK_FILE);
  let lockFd = null;
  try {
    lockFd = fs.openSync(lockPath, 'wx');
  } catch (err) {
    if (err?.code === 'EEXIST') {
      // Clear abandoned lock left by a crashed hook process, then skip this turn.
      try {
        const lst = fs.statSync(lockPath);
        if (Date.now() - lst.mtimeMs > ROTATE_LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
        }
      } catch {
        // lock already cleared
      }
    }
    return;
  }

  try {
    // Re-check size under lock so concurrent hooks cannot clobber events.1.jsonl with a freshly created file.
    const st2 = fs.statSync(filePath);
    if (st2.size >= ROTATE_BYTES) {
      try {
        fs.renameSync(filePath, prevPath);
      } catch (err) {
        // Windows renameSync can hit EPERM/EBUSY if a reader briefly holds prevPath.
        if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES') {
          try {
            fs.copyFileSync(filePath, prevPath);
            fs.truncateSync(filePath, 0);
          } catch {
            // defer rotation to next append
          }
        }
      }
    }
  } catch {
    // file rotated away or transiently busy
  } finally {
    try {
      fs.closeSync(lockFd);
    } catch {
      // ignore close failure
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore unlink failure
    }
  }
}

export function appendEvent(dataDir, ev) {
  if (!dataDir || !ev) return;
  const filePath = path.join(dataDir, EVENTS_FILE);
  const prevPath = path.join(dataDir, EVENTS_PREV_FILE);

  tryRotateEventsFile(dataDir, filePath, prevPath);

  const line = `${JSON.stringify(ev)}\n`;
  try {
    fs.appendFileSync(filePath, line, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.appendFileSync(filePath, line, 'utf8');
    } else {
      throw err;
    }
  }
}


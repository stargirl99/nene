import fs from 'node:fs';
import path from 'node:path';

export const EVENTS_FILE = 'events.jsonl';
export const EVENTS_PREV_FILE = 'events.1.jsonl';
export const ROTATE_BYTES = 2 * 1024 * 1024;
export const MAX_STR = 8192;

const KIND_MAP = {
  SessionStart: 'session',
  PreInvocation: 'invoke',
  PreToolUse: 'tool_pre',
  PostToolUse: 'tool_post',
  Stop: 'stop',
};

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
    ev.prompt = payload.lastUserInput.trim().slice(0, 160);
  }

  if (kind === 'invoke') {
    ev.inv = Number(payload.invocationNum || 0);
  } else if (kind === 'tool_pre' || kind === 'tool_post') {
    if (typeof payload.toolCall?.name === 'string' && payload.toolCall.name) {
      ev.tool = payload.toolCall.name;
    }
    if (payload.toolCall?.args && typeof payload.toolCall.args === 'object') {
      ev.args = truncateValue(payload.toolCall.args);
    }
    if (kind === 'tool_post' && typeof payload.error === 'string' && payload.error.trim()) {
      ev.error = truncateValue(payload.error.trim());
    }
  } else if (kind === 'stop') {
    if (typeof payload.terminationReason === 'string' && payload.terminationReason) {
      ev.reason = payload.terminationReason;
    }
    if (typeof payload.error === 'string' && payload.error.trim()) {
      ev.error = truncateValue(payload.error.trim());
    }
  }

  return ev;
}

export function appendEvent(dataDir, ev) {
  if (!dataDir || !ev) return;
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, EVENTS_FILE);
  const prevPath = path.join(dataDir, EVENTS_PREV_FILE);

  try {
    const st = fs.statSync(filePath);
    if (st.size >= ROTATE_BYTES) {
      try {
        fs.renameSync(filePath, prevPath);
      } catch {
        // another concurrent hook may have just rotated it
      }
    }
  } catch {
    // file does not exist yet
  }

  fs.appendFileSync(filePath, `${JSON.stringify(ev)}\n`, 'utf8');
}


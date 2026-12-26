import fs from 'node:fs';
import path from 'node:path';
import { EVENTS_FILE, EVENTS_PREV_FILE } from './events.mjs';
import { findEditLineInFile } from './open-file.mjs';
import { classifyTool } from './reducer.mjs';
import { redact } from './redact.mjs';
import { extractEditPairs, extractFileTarget, toWorkItem } from './work-items.mjs';

export function turnSteps(events, conv) {
  if (!Array.isArray(events) || events.length === 0) return [];

  let targetConv = typeof conv === 'string' ? conv : '';
  if (!targetConv) {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]?.conv) {
        targetConv = events[i].conv;
        break;
      }
    }
  }
  if (!targetConv) return [];

  const convEvents = events.filter((ev) => ev && ev.conv === targetConv && ev.kind !== 'care');
  if (convEvents.length === 0) return [];

  let startIdx = 0;
  for (let i = convEvents.length - 1; i >= 0; i--) {
    const ev = convEvents[i];
    if (ev.kind === 'invoke' && Number(ev.inv || 0) === 0) {
      startIdx = i;
      break;
    }
  }

  const slice = convEvents.slice(startIdx);
  const steps = [];

  for (const ev of slice) {
    const ts = typeof ev.ts === 'number' ? ev.ts : 0;

    if (ev.kind === 'invoke') {
      const invNum = Number(ev.inv || 0);
      if (invNum === 0) {
        const promptText = ev.prompt ? redact(String(ev.prompt)).text : '';
        steps.push({
          ts,
          state: 'thinking',
          tool: 'invoke',
          reason: promptText ? `starting turn: "${promptText}"` : 'starting a new turn.',
          work: null,
        });
      }
      continue;
    }

    if (ev.kind === 'tool_pre') {
      const info = classifyTool(ev.tool || '', ev.args || {});
      let work = toWorkItem(ev);
      let fileTarget = extractFileTarget(ev);
      const hintLine =
        typeof ev.editLine === 'number' && Number.isFinite(ev.editLine) && ev.editLine > 1
          ? Math.floor(ev.editLine)
          : 0;
      let resolvedLine = hintLine;
      if (!resolvedLine && work?.kind === 'edit' && (work.line || 1) <= 1 && work.fullPath) {
        const pairs = extractEditPairs(ev.args);
        if (pairs.length) {
          const [before, after] = pairs[0];
          resolvedLine = findEditLineInFile(work.fullPath, String(before ?? ''), String(after ?? ''));
        }
      }
      if (resolvedLine > 1) {
        if (work && work.kind === 'edit' && (work.line || 1) <= 1) {
          work = { ...work, line: resolvedLine };
        }
        if (fileTarget && (fileTarget.line || 1) <= 1) {
          fileTarget = { ...fileTarget, line: resolvedLine };
        }
      }
      steps.push({
        ts,
        state: info.state,
        tool: ev.tool || '',
        reason: info.reason || info.detail || 'working on a step.',
        work,
        ...(fileTarget ? { fileTarget } : {}),
      });
      continue;
    }

    if (ev.kind === 'tool_post' && ev.error) {
      const safeErr = redact(String(ev.error)).text;
      let attached = false;
      for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].tool === (ev.tool || '') && !steps[i].error) {
          steps[i].state = 'error';
          steps[i].error = safeErr;
          attached = true;
          break;
        }
      }
      if (!attached) {
        steps.push({
          ts,
          state: 'error',
          tool: ev.tool || 'tool',
          reason: safeErr,
          work: null,
          error: safeErr,
        });
      }
      continue;
    }

    if (ev.kind === 'stop') {
      const reason = String(ev.reason || '');
      const safeErr = ev.error ? redact(String(ev.error)).text : '';
      const isErr = Boolean(safeErr || reason === 'ERROR');
      const isCanceled = reason === 'USER_CANCELED';
      const isWaitingTeam =
        !isErr &&
        !isCanceled &&
        (ev.fullyIdle === false || (reason === 'TERMINAL_CUSTOM_HOOK' && ev.fullyIdle !== true));

      let state = 'celebrating';
      let label = 'finished the turn.';
      if (isErr) {
        state = 'error';
        label = safeErr || 'turn ended with an error.';
      } else if (isCanceled) {
        state = 'idle';
        label = 'paused the turn.';
      } else if (isWaitingTeam) {
        state = 'delegating';
        label = 'paused while copies keep working.';
      }

      const step = {
        ts,
        state,
        tool: 'stop',
        reason: label,
        work: null,
      };
      if (safeErr) {
        step.error = safeErr;
      }
      steps.push(step);
    }
  }

  return steps;
}

const TAIL_BYTES = 256 * 1024;
const turnStepsCache = new Map();

function statKey(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  } catch {
    return '-';
  }
}

export function clearTurnCache() {
  turnStepsCache.clear();
}

function readJsonlTail(filePath, maxLines) {
  let fd;
  try {
    const st = fs.statSync(filePath);
    if (!st.size) return [];
    const start = Math.max(0, st.size - TAIL_BYTES);
    const len = st.size - start;
    const buf = Buffer.allocUnsafe(len);
    fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buf, 0, len, start);
    let raw = buf.toString('utf8');
    if (start > 0) {
      const nl = raw.indexOf('\n');
      raw = nl >= 0 ? raw.slice(nl + 1) : '';
    }
    const lines = raw.split(/\r?\n/).filter((l) => l.trim());
    const sliced = lines.length > maxLines ? lines.slice(-maxLines) : lines;
    const out = [];
    for (const line of sliced) {
      try {
        out.push(JSON.parse(line));
      } catch {
        // ignore truncated line
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export function readRecentEvents(dataDir, maxLines = 600) {
  if (!dataDir) return [];
  const curr = readJsonlTail(path.join(dataDir, EVENTS_FILE), maxLines);
  if (curr.length >= maxLines) return curr;
  const prev = readJsonlTail(path.join(dataDir, EVENTS_PREV_FILE), maxLines - curr.length);
  return [...prev, ...curr];
}

export function readTurnSteps(dataDir, activeConv = '', maxLines = 600) {
  if (!dataDir) return [];
  const sig = `${statKey(path.join(dataDir, EVENTS_FILE))}|${statKey(path.join(dataDir, EVENTS_PREV_FILE))}|${activeConv}|${maxLines}`;
  const hit = turnStepsCache.get(dataDir);
  if (hit && hit.sig === sig) {
    return hit.steps;
  }
  const steps = turnSteps(readRecentEvents(dataDir, maxLines), activeConv);
  turnStepsCache.set(dataDir, { sig, steps });
  if (turnStepsCache.size > 16) {
    const oldest = turnStepsCache.keys().next().value;
    if (oldest !== undefined) turnStepsCache.delete(oldest);
  }
  return steps;
}


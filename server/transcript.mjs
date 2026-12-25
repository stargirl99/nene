import fs from 'node:fs';
import { redact } from './redact.mjs';

const TAIL_BYTES = 64 * 1024;
const COMMANDS_TAIL_BYTES = 128 * 1024;
const MAX_CACHED_TRANSCRIPTS = 16;
const MAX_RESOLVED_PER_TRANSCRIPT = 64;
const EXIT_RE = /Command exited with code (\d+)/;

const transcriptCommandCache = new Map();

function floorSecMs(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) * 1000 : 0;
}

function parseExitRecord(rec) {
  if (rec?.type !== 'GENERIC' || typeof rec.content !== 'string' || typeof rec.created_at !== 'string') {
    return null;
  }
  const recMs = Date.parse(rec.created_at);
  if (Number.isNaN(recMs)) return null;
  const match = rec.content.match(EXIT_RE);
  if (!match) return null;

  const exitCode = Number(match[1]);
  const marker = 'Command output:';
  const idx = rec.content.indexOf(marker);
  let rawOut = idx >= 0 ? rec.content.slice(idx + marker.length) : '';
  rawOut = rawOut.replace(/^\r?\n/, '').replace(/\r\n/g, '\n');

  const redacted = redact(rawOut).text;
  const outLines = redacted ? redacted.split('\n') : [];
  while (outLines.length && outLines[outLines.length - 1] === '') {
    outLines.pop();
  }
  const output = outLines.slice(-15).join('\n');
  const summaryOutput = outLines.slice(-400).join('\n');
  return { recMs, exitCode, output, summaryOutput };
}

export function clearTranscriptCache() {
  transcriptCommandCache.clear();
}

export function hydrateCommandsFromTranscript(transcriptPath, commands) {
  if (!transcriptPath || typeof transcriptPath !== 'string' || !Array.isArray(commands) || commands.length === 0) {
    return Array.isArray(commands) ? commands : [];
  }

  const needsHydration = commands.some((cmd) => cmd && typeof cmd.output !== 'string');
  if (!needsHydration) return commands;

  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return commands;
  }
  if (!stat.isFile() || stat.size === 0) return commands;

  let entry = transcriptCommandCache.get(transcriptPath);
  if (!entry || entry.size !== stat.size || entry.mtimeMs !== stat.mtimeMs) {
    const lines = readTailLines(transcriptPath, COMMANDS_TAIL_BYTES);
    const records = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      try {
        const parsed = parseExitRecord(JSON.parse(line));
        if (parsed) records.push(parsed);
      } catch {
        // skip corrupt line
      }
    }
    const prevResolved = entry ? entry.resolvedById : new Map();
    entry = {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      records,
      resolvedById: prevResolved,
    };
    transcriptCommandCache.delete(transcriptPath);
    transcriptCommandCache.set(transcriptPath, entry);
    if (transcriptCommandCache.size > MAX_CACHED_TRANSCRIPTS) {
      const oldestKey = transcriptCommandCache.keys().next().value;
      if (oldestKey !== undefined) transcriptCommandCache.delete(oldestKey);
    }
  }

  const { records, resolvedById } = entry;
  const usedRecordIndices = new Set();
  const hydratedByIndex = new Array(commands.length);

  const reserveCachedRecord = (cached) => {
    if (!cached) return;
    for (let r = 0; r < records.length; r++) {
      if (usedRecordIndices.has(r)) continue;
      const rec = records[r];
      if (rec.recMs === cached.recMs && rec.exitCode === cached.exitCode && rec.output === cached.output) {
        usedRecordIndices.add(r);
        break;
      }
    }
  };

  // Scan chronologically (oldest -> newest) so each command claims only its own exit record.
  for (let i = commands.length - 1; i >= 0; i--) {
    const cmd = commands[i];
    if (!cmd || typeof cmd !== 'object') {
      hydratedByIndex[i] = cmd;
      continue;
    }

    const cached = cmd.id ? resolvedById.get(cmd.id) : null;
    if (typeof cmd.output === 'string') {
      reserveCachedRecord(cached);
      hydratedByIndex[i] = cmd;
      continue;
    }

    if (cached) {
      reserveCachedRecord(cached);
      hydratedByIndex[i] = {
        ...cmd,
        exitCode: cached.exitCode,
        output: cached.output,
        status: cached.exitCode === 0 ? 'ok' : 'error',
      };
      continue;
    }

    const minMs = floorSecMs(cmd.ts);
    const nextNewer = i > 0 ? commands[i - 1] : null;
    const finishCap = typeof cmd.finishedAt === 'number' && cmd.finishedAt > 0 ? cmd.finishedAt + 2500 : Infinity;
    const nextCap = nextNewer && typeof nextNewer.ts === 'number' && nextNewer.ts > 0 ? nextNewer.ts : Infinity;
    const maxMs = Math.max(minMs, Math.min(finishCap, nextCap));

    let matchedIdx = -1;
    for (let r = 0; r < records.length; r++) {
      if (usedRecordIndices.has(r)) continue;
      const rec = records[r];
      if (rec.recMs < minMs) continue;
      if (rec.recMs > maxMs) break;
      matchedIdx = r;
      break;
    }

    if (matchedIdx >= 0) {
      usedRecordIndices.add(matchedIdx);
      const rec = records[matchedIdx];
      if (cmd.id) {
        resolvedById.set(cmd.id, { recMs: rec.recMs, exitCode: rec.exitCode, output: rec.output });
        if (resolvedById.size > MAX_RESOLVED_PER_TRANSCRIPT) {
          const oldestId = resolvedById.keys().next().value;
          if (oldestId !== undefined) resolvedById.delete(oldestId);
        }
      }
      hydratedByIndex[i] = {
        ...cmd,
        exitCode: rec.exitCode,
        output: rec.output,
        status: rec.exitCode === 0 ? 'ok' : 'error',
      };
    } else {
      hydratedByIndex[i] = cmd;
    }
  }

  return hydratedByIndex;
}

export function hydrateSnapshot(snap) {
  if (!snap || typeof snap !== 'object' || !snap.transcriptPath) return snap;
  if (snap.lockedIn && !snap.isPreview) {
    const thought = extractLatestReasoningFromTranscript(snap.transcriptPath, snap.turnStartedAt);
    if (thought) snap.reasoning = thought;
  }
  if (Array.isArray(snap.commands) && snap.commands.length) {
    snap.commands = hydrateCommandsFromTranscript(snap.transcriptPath, snap.commands);
  }
  return snap;
}

function readTailLines(transcriptPath, maxBytes = TAIL_BYTES) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return [];
  try {
    const stat = fs.statSync(transcriptPath);
    if (!stat.isFile() || stat.size === 0) return [];
    const readBytes = Math.min(stat.size, maxBytes);
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(readBytes);
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, buf, 0, readBytes, stat.size - readBytes);
    } finally {
      fs.closeSync(fd);
    }

    const lines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
    const startIdx = readBytes < stat.size ? 1 : 0;
    return lines.slice(startIdx);
  } catch {
    return [];
  }
}

export function distillReasoning(rawText, maxLen = 220) {
  if (!rawText || typeof rawText !== 'string') return '';
  let text = rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  text = text
    .replace(
      /^(?:The user (?:is asking|wants|asked|requested)[^.!?]*[.!?]\s*|Let me\s+|I(?:'ll| will| should| need to)\s+)/i,
      (m) => (/^The user/i.test(m) ? '' : m)
    )
    .trim();

  if (!text) return '';

  const sentences = text.match(/[^.!?]+[.!?]?/g) || [text];
  let out = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if (!out) {
      out = piece;
    } else if (out.length + 1 + piece.length <= maxLen) {
      out = `${out} ${piece}`;
    } else {
      break;
    }
  }

  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen - 1).trimEnd()}…`;
  }
  return out;
}

export function extractLatestReasoningFromTranscript(transcriptPath, sinceMs = 0) {
  const lines = readTailLines(transcriptPath, 32 * 1024);
  if (!lines.length) return '';

  // Transcript created_at has whole-second precision; floor sinceMs so same-second responses pass.
  const floorMs = typeof sinceMs === 'number' && sinceMs > 0 ? Math.floor(sinceMs / 1000) * 1000 : 0;

  let fallbackSummary = '';
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }

    // Never cross a USER_INPUT boundary into a previous turn's reasoning.
    if (rec.type === 'USER_INPUT') {
      break;
    }

    if (rec.type === 'PLANNER_RESPONSE') {
      if (floorMs > 0) {
        if (typeof rec.created_at !== 'string') continue;
        const recMs = Date.parse(rec.created_at);
        if (Number.isNaN(recMs) || recMs < floorMs) break;
      }
      if (typeof rec.thinking === 'string' && rec.thinking.trim()) {
        return distillReasoning(redact(rec.thinking).text, 220);
      }
      if (!fallbackSummary && Array.isArray(rec.tool_calls)) {
        for (const tc of rec.tool_calls) {
          const focus = tc?.args?.focus || tc?.args?.toolSummary || tc?.args?.Description;
          if (typeof focus === 'string' && focus.trim()) {
            fallbackSummary = distillReasoning(redact(focus).text, 180);
            break;
          }
        }
      }
      if (!fallbackSummary && typeof rec.content === 'string' && rec.content.trim()) {
        fallbackSummary = distillReasoning(redact(rec.content).text, 190);
      }
    }
  }
  return fallbackSummary;
}

export function findToolOutput(transcriptPath, sinceIso) {
  const lines = readTailLines(transcriptPath, TAIL_BYTES);
  if (!lines.length) return null;

  // Transcript created_at has 1s precision; floor sinceMs so same-second command outputs match.
  const rawSinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? Math.floor(rawSinceMs / 1000) * 1000 : rawSinceMs;

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }

    if (rec.type !== 'GENERIC' || typeof rec.content !== 'string') continue;

    if (sinceIso) {
      if (typeof rec.created_at !== 'string') continue;
      const recMs = Date.parse(rec.created_at);
      if (!Number.isNaN(sinceMs) && !Number.isNaN(recMs)) {
        if (recMs < sinceMs) continue;
      } else if (rec.created_at < sinceIso) {
        continue;
      }
    }

    const match = rec.content.match(EXIT_RE);
    if (!match) continue;

    const exitCode = Number(match[1]);
    const marker = 'Command output:';
    const idx = rec.content.indexOf(marker);
    let rawOut = idx >= 0 ? rec.content.slice(idx + marker.length) : '';
    rawOut = rawOut.replace(/^\r?\n/, '').replace(/\r\n/g, '\n');

    const redacted = redact(rawOut).text;
    const outLines = redacted ? redacted.split('\n') : [];
    while (outLines.length && outLines[outLines.length - 1] === '') {
      outLines.pop();
    }
    const output = outLines.slice(-15).join('\n');
    const summaryOutput = outLines.slice(-400).join('\n');

    return { exitCode, output, summaryOutput };
  }

  return null;
}

const UUID_RE = /"conversation(?:Id|_id)"\s*:\s*"([0-9a-f-]{8,64})"/i;
const SWARM_ADDED_RE = /"status"\s*:\s*"added"/i;
const INLINE_NAME_RE = /"name"\s*:\s*"([^"\\]{1,40})"/;
const SPAWN_TAIL_BYTES = 256 * 1024;

function recAfterSince(rec, sinceIso, sinceMs) {
  if (!sinceIso) return true;
  if (typeof rec.created_at !== 'string') return false;
  const recMs = Date.parse(rec.created_at);
  if (!Number.isNaN(sinceMs) && !Number.isNaN(recMs)) {
    return recMs >= sinceMs;
  }
  return rec.created_at >= sinceIso;
}

export function findSpawnedConversation(transcriptPath, sinceIso, excludeIds = null) {
  const lines = readTailLines(transcriptPath, SPAWN_TAIL_BYTES);
  if (!lines.length) return null;

  const rawSinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? floorSecMs(rawSinceMs) : rawSinceMs;
  const parsed = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    try {
      parsed.push(JSON.parse(line));
    } catch {
      // skip corrupt line
    }
  }

  for (let i = parsed.length - 1; i >= 0; i--) {
    const rec = parsed[i];
    if (rec?.type !== 'GENERIC') continue;
    if (!recAfterSince(rec, sinceIso, sinceMs)) continue;
    if (typeof rec.content !== 'string') continue;
    const match = rec.content.match(UUID_RE);
    if (!match) continue;
    const conversationId = match[1];
    if (excludeIds && typeof excludeIds.has === 'function' && excludeIds.has(conversationId)) {
      continue;
    }

    // Require a nearby spawn tool call or subagent/swarm creation response so arbitrary JSON in read_file is ignored.
    const isSwarmAdded = SWARM_ADDED_RE.test(rec.content);
    let role = isSwarmAdded ? (rec.content.match(INLINE_NAME_RE)?.[1] || '').trim() : '';
    let hasSpawnCall = isSwarmAdded || /created the following subagent|subagent/i.test(rec.content);
    if (!role || !hasSpawnCall) {
      for (let j = i - 1; j >= Math.max(0, i - 24); j--) {
        const prev = parsed[j];
        if (prev?.type === 'PLANNER_RESPONSE' && Array.isArray(prev.tool_calls)) {
          const call = prev.tool_calls.find((tc) => /invoke_subagent|swarm|run_workflow/i.test(String(tc?.name || '')));
          if (call) {
            hasSpawnCall = true;
            if (!role && call.args) {
              role = String(call.args.Role || call.args.TypeName || call.args.name || '').trim();
            }
            break;
          }
        }
      }
    }
    if (!hasSpawnCall) continue;
    return { conversationId, role: redact(role || 'Helper').text.slice(0, 40) || 'Helper' };
  }

  return null;
}

const REPORT_TAIL_BYTES = 256 * 1024;

export function findChildReport(transcriptPath, childId, sinceIso) {
  if (!childId || typeof childId !== 'string') return false;
  const lines = readTailLines(transcriptPath, REPORT_TAIL_BYTES);
  if (!lines.length) return false;

  const rawSinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? floorSecMs(rawSinceMs) : rawSinceMs;
  const needle = `sender=${childId}`;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!recAfterSince(rec, sinceIso, sinceMs)) continue;
    if (typeof rec.content === 'string' && rec.content.includes(needle)) {
      return true;
    }
  }
  return false;
}

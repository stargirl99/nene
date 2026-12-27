import fs from 'node:fs';
import { redact } from './redact.mjs';

const MAX_CACHED_TRANSCRIPTS = 32;
const MAX_RESOLVED_PER_TRANSCRIPT = 64;
const MAX_EXIT_RECORDS = 64;
const MAX_SPAWN_RECORDS = 64;
const MAX_REASONING_RECORDS = 24;
const MAX_PLANNER_HISTORY = 16;
const MAX_USAGE_RECORDS = 512;
const MAX_CHILD_REPORTS = 64;
const MAX_SPAWN_SEEN_IDS = 128;
const MAX_CONTEXT_DELTAS = 8;
const FULL_SCAN_MAX_BYTES = 2 * 1024 * 1024;
const LARGE_TAIL_BYTES = 512 * 1024;
const WORKER_PEEK_BYTES = 32 * 1024;

const EXIT_RE = /Command exited with code (\d+)/;
const UUID_RE_G = /"conversation(?:Id|_id)"\s*:\s*"([0-9a-f-]{8,64})"/gi;
const SWARM_ADDED_RE = /"status"\s*:\s*"added"/i;
const INLINE_NAME_RE = /"name"\s*:\s*"([^"\\]{1,40})"/;
const SENDER_RE = /sender=([0-9a-f-]{8,64})/gi;
const SPAWN_CALL_RE = /invoke_subagent|browser_subagent|run_workflow|(?:^|:)swarm$/i;

const EXIT_RECORD_TYPES = new Set(['GENERIC', 'RUN_COMMAND']);
const SPAWN_RECORD_TYPES = new Set(['GENERIC', 'BROWSER_SUBAGENT', 'SUBAGENT', 'INVOKE_SUBAGENT']);

const transcriptCache = new Map();
const workerPeekCache = new Map();

function floorSecMs(ms) {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) * 1000 : 0;
}

function recAfterSince(recMs, rawCreatedAt, sinceIso, sinceMs) {
  if (!sinceIso) return true;
  if (!rawCreatedAt) return false;
  if (!Number.isNaN(sinceMs) && !Number.isNaN(recMs)) {
    return recMs >= sinceMs;
  }
  return rawCreatedAt >= sinceIso;
}

function parseExitRecord(rec, recMs) {
  if (!EXIT_RECORD_TYPES.has(rec?.type) || typeof rec.content !== 'string' || typeof rec.created_at !== 'string') {
    return null;
  }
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
  return { recMs, rawCreatedAt: rec.created_at, exitCode, output, summaryOutput };
}

function extractInlineNameNear(content, matchIndex) {
  const winStart = Math.max(0, matchIndex - 220);
  const winEnd = Math.min(content.length, matchIndex + 160);
  const slice = content.slice(winStart, winEnd);
  return (slice.match(INLINE_NAME_RE)?.[1] || '').trim();
}

function createTranscriptEntry(stat) {
  return {
    ino: stat.ino,
    size: 0,
    mtimeMs: 0,
    readOffset: 0,
    remainder: '',
    exitRecords: [],
    resolvedById: new Map(),
    spawnRecords: [],
    spawnSeenIds: new Set(),
    childReports: new Map(),
    reasoningRecords: [],
    recentPlannerCalls: [],
    usageRecords: [],
    usageSeq: 0,
    recentContextDeltas: [],
    compactions: 0,
    lastModel: '',
    lastContextUsed: 0,
    hasExactTokens: false,
    estimatedCharsSinceCheckpoint: 0,
    lastStepIndex: -1,
  };
}

function ingestRecord(entry, rec) {
  if (!rec || typeof rec !== 'object') return;
  const type = rec.type;
  const rawCreatedAt = typeof rec.created_at === 'string' ? rec.created_at : '';
  const recMs = rawCreatedAt ? Date.parse(rawCreatedAt) : NaN;
  const stepIdx = typeof rec.step_index === 'number' && Number.isFinite(rec.step_index) ? rec.step_index : -1;
  if (stepIdx > entry.lastStepIndex) {
    entry.lastStepIndex = stepIdx;
  }

  if (typeof rec.content === 'string') {
    entry.estimatedCharsSinceCheckpoint += rec.content.length;
    if (rec.content.includes('sender=')) {
      SENDER_RE.lastIndex = 0;
      let sm;
      while ((sm = SENDER_RE.exec(rec.content)) !== null) {
        const senderId = sm[1];
        const prev = entry.childReports.get(senderId);
        const tsVal = Number.isNaN(recMs) ? Date.now() : recMs;
        if (!prev || tsVal >= prev.recMs) {
          entry.childReports.delete(senderId);
          entry.childReports.set(senderId, { recMs: tsVal, rawCreatedAt });
          if (entry.childReports.size > MAX_CHILD_REPORTS) {
            const oldest = entry.childReports.keys().next().value;
            if (oldest !== undefined) entry.childReports.delete(oldest);
          }
        }
      }
    }
  }

  if (type === 'CHECKPOINT') {
    entry.compactions += 1;
    entry.recentContextDeltas = [];
    entry.estimatedCharsSinceCheckpoint = typeof rec.content === 'string' ? rec.content.length : 0;
    return;
  }

  if (type === 'USER_INPUT') {
    entry.reasoningRecords.push({ kind: 'user', recMs, rawCreatedAt, text: '' });
    if (entry.reasoningRecords.length > MAX_REASONING_RECORDS) entry.reasoningRecords.shift();
    return;
  }

  if (type === 'PLANNER_RESPONSE') {
    if (typeof rec.thinking === 'string') {
      entry.estimatedCharsSinceCheckpoint += rec.thinking.length;
    }
    if (Array.isArray(rec.tool_calls) && rec.tool_calls.length) {
      entry.recentPlannerCalls.push(rec.tool_calls);
      if (entry.recentPlannerCalls.length > MAX_PLANNER_HISTORY) {
        entry.recentPlannerCalls.shift();
      }
    }

    let thinkingText = '';
    let fallbackText = '';
    if (typeof rec.thinking === 'string' && rec.thinking.trim()) {
      thinkingText = distillReasoning(redact(rec.thinking).text, 220);
    } else {
      if (Array.isArray(rec.tool_calls)) {
        for (const tc of rec.tool_calls) {
          const focus = tc?.args?.focus || tc?.args?.toolSummary || tc?.args?.Description;
          if (typeof focus === 'string' && focus.trim()) {
            fallbackText = distillReasoning(redact(focus).text, 180);
            break;
          }
        }
      }
      if (!fallbackText && typeof rec.content === 'string' && rec.content.trim()) {
        fallbackText = distillReasoning(redact(rec.content).text, 190);
      }
    }
    entry.reasoningRecords.push({
      kind: 'planner',
      recMs,
      rawCreatedAt,
      thinkingText,
      fallbackText,
    });
    if (entry.reasoningRecords.length > MAX_REASONING_RECORDS) entry.reasoningRecords.shift();

    const model = typeof rec.model === 'string' ? rec.model.trim() : '';
    const hasTokens =
      typeof rec.input_tokens === 'number' ||
      typeof rec.output_tokens === 'number' ||
      typeof rec.cache_read_tokens === 'number';
    if (model) entry.lastModel = model;
    if (hasTokens) {
      const inputTokens = Math.max(0, Number(rec.input_tokens) || 0);
      const cacheReadTokens = Math.max(0, Number(rec.cache_read_tokens) || 0);
      const outputTokens = Math.max(0, Number(rec.output_tokens) || 0);
      const ctxTotal = inputTokens + cacheReadTokens + outputTokens;
      if (entry.lastContextUsed > 40_000 && ctxTotal > 0 && ctxTotal < entry.lastContextUsed * 0.55) {
        // Detect compaction drops even if a CHECKPOINT line wasn't recorded.
        entry.compactions += 1;
        entry.recentContextDeltas = [];
      } else if (entry.lastContextUsed > 0 && ctxTotal > entry.lastContextUsed) {
        entry.recentContextDeltas.push(ctxTotal - entry.lastContextUsed);
        if (entry.recentContextDeltas.length > MAX_CONTEXT_DELTAS) {
          entry.recentContextDeltas.shift();
        }
      }
      if (ctxTotal > 0) entry.lastContextUsed = ctxTotal;
      entry.hasExactTokens = true;
      const seq = ++entry.usageSeq;
      const fallbackStep =
        !Number.isNaN(recMs) && recMs > 0
          ? Math.floor(recMs) * 1000 + (seq % 1000)
          : entry.readOffset + seq;
      entry.usageRecords.push({
        seq,
        stepIndex: stepIdx >= 0 ? stepIdx : fallbackStep,
        createdAt: rawCreatedAt,
        recMs: Number.isNaN(recMs) ? Date.now() : recMs,
        model: model || entry.lastModel,
        inputTokens,
        cacheReadTokens,
        outputTokens,
      });
      if (entry.usageRecords.length > MAX_USAGE_RECORDS) {
        entry.usageRecords.shift();
      }
    } else if (model) {
      const seq = ++entry.usageSeq;
      const fallbackStep =
        !Number.isNaN(recMs) && recMs > 0
          ? Math.floor(recMs) * 1000 + (seq % 1000)
          : entry.readOffset + seq;
      entry.usageRecords.push({
        seq,
        stepIndex: stepIdx >= 0 ? stepIdx : fallbackStep,
        createdAt: rawCreatedAt,
        recMs: Number.isNaN(recMs) ? Date.now() : recMs,
        model,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        estimated: true,
      });
      if (entry.usageRecords.length > MAX_USAGE_RECORDS) {
        entry.usageRecords.shift();
      }
    }
    return;
  }

  if (EXIT_RECORD_TYPES.has(type) && typeof rec.content === 'string') {
    const exitRec = parseExitRecord(rec, recMs);
    if (exitRec) {
      entry.exitRecords.push(exitRec);
      if (entry.exitRecords.length > MAX_EXIT_RECORDS) entry.exitRecords.shift();
    }
  }

  if (SPAWN_RECORD_TYPES.has(type) && typeof rec.content === 'string') {
    UUID_RE_G.lastIndex = 0;
    const matches = [];
    let m;
    while ((m = UUID_RE_G.exec(rec.content)) !== null) {
      matches.push({ id: m[1], index: m.index });
    }
    if (matches.length) {
      const isSwarmAdded = SWARM_ADDED_RE.test(rec.content);
      const contentSpawnHint =
        isSwarmAdded ||
        type === 'BROWSER_SUBAGENT' ||
        /created the following subagent|subagent/i.test(rec.content);

      let plannerCall = null;
      for (let i = entry.recentPlannerCalls.length - 1; i >= 0; i--) {
        const calls = entry.recentPlannerCalls[i];
        const found = calls.find((tc) => SPAWN_CALL_RE.test(String(tc?.name || '')));
        if (found) {
          plannerCall = found;
          break;
        }
      }

      if (contentSpawnHint || plannerCall) {
        for (const item of matches) {
          let role = isSwarmAdded ? extractInlineNameNear(rec.content, item.index) : '';
          if (!role && plannerCall?.args) {
            role = String(
              plannerCall.args.Role ||
                plannerCall.args.TypeName ||
                plannerCall.args.name ||
                ''
            ).trim();
          }
          if (!role && type === 'BROWSER_SUBAGENT') role = 'Browser';
          const cleanRole = redact(role || 'Helper').text.slice(0, 40) || 'Helper';
          entry.spawnRecords.push({
            recMs,
            rawCreatedAt,
            conversationId: item.id,
            role: cleanRole,
          });
          entry.spawnSeenIds.delete(item.id);
          entry.spawnSeenIds.add(item.id);
          if (entry.spawnSeenIds.size > MAX_SPAWN_SEEN_IDS) {
            const oldestId = entry.spawnSeenIds.values().next().value;
            if (oldestId !== undefined) entry.spawnSeenIds.delete(oldestId);
          }
          if (entry.spawnRecords.length > MAX_SPAWN_RECORDS) entry.spawnRecords.shift();
        }
      }
    }
  }
}

function readChunkIntoEntry(transcriptPath, stat, entry, startPos, skipFirstPartial) {
  const bytesToRead = stat.size - startPos;
  if (bytesToRead <= 0) {
    entry.size = stat.size;
    entry.mtimeMs = stat.mtimeMs;
    return;
  }

  let fd;
  let bytesRead = 0;
  const buf = Buffer.allocUnsafe(bytesToRead);
  try {
    fd = fs.openSync(transcriptPath, 'r');
    bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startPos);
  } catch {
    return;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
  }

  const slice = buf.subarray(0, bytesRead);
  const lastNl = slice.lastIndexOf(0x0a);

  let text;
  if (lastNl >= 0) {
    text = entry.remainder + slice.subarray(0, lastNl + 1).toString('utf8');
    entry.remainder = slice.subarray(lastNl + 1).toString('utf8');
    entry.readOffset = startPos + lastNl + 1;
  } else {
    entry.remainder += slice.toString('utf8');
    entry.readOffset = startPos;
    entry.size = stat.size;
    entry.mtimeMs = stat.mtimeMs;
    return;
  }

  const lines = text.split(/\r?\n/);
  const firstIdx = skipFirstPartial ? 1 : 0;
  for (let i = firstIdx; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      ingestRecord(entry, JSON.parse(line));
    } catch {
      // skip corrupt or torn line
    }
  }

  entry.size = stat.size;
  entry.mtimeMs = stat.mtimeMs;
}

export function readTranscriptIncremental(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return null;

  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    transcriptCache.delete(transcriptPath);
    return null;
  }
  if (!stat.isFile() || stat.size === 0) return null;

  const prev = transcriptCache.get(transcriptPath);
  if (prev && prev.ino === stat.ino && prev.size === stat.size && prev.mtimeMs === stat.mtimeMs) {
    // Refresh LRU order on cache hit with zero disk reads.
    transcriptCache.delete(transcriptPath);
    transcriptCache.set(transcriptPath, prev);
    return prev;
  }

  let entry;
  if (prev && prev.ino === stat.ino && stat.size >= prev.size && prev.readOffset <= stat.size) {
    entry = prev;
    readChunkIntoEntry(transcriptPath, stat, entry, entry.readOffset, false);
  } else {
    entry = createTranscriptEntry(stat);
    if (prev?.resolvedById) {
      entry.resolvedById = prev.resolvedById;
    }
    const useTail = stat.size > FULL_SCAN_MAX_BYTES;
    const startPos = useTail ? Math.max(0, stat.size - LARGE_TAIL_BYTES) : 0;
    readChunkIntoEntry(transcriptPath, stat, entry, startPos, useTail && startPos > 0);
  }

  transcriptCache.delete(transcriptPath);
  transcriptCache.set(transcriptPath, entry);
  if (transcriptCache.size > MAX_CACHED_TRANSCRIPTS) {
    const oldestKey = transcriptCache.keys().next().value;
    if (oldestKey !== undefined) transcriptCache.delete(oldestKey);
  }
  return entry;
}

export function clearTranscriptCache() {
  transcriptCache.clear();
  workerPeekCache.clear();
}

export function hydrateCommandsFromTranscript(transcriptPath, commands) {
  if (!transcriptPath || typeof transcriptPath !== 'string' || !Array.isArray(commands) || commands.length === 0) {
    return Array.isArray(commands) ? commands : [];
  }

  const needsHydration = commands.some((cmd) => cmd && typeof cmd.output !== 'string');
  if (!needsHydration) return commands;

  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry) return commands;

  const { exitRecords: records, resolvedById } = entry;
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
  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry || !entry.reasoningRecords.length) return '';

  // Transcript created_at has whole-second precision; floor sinceMs so same-second responses pass.
  const floorMs = typeof sinceMs === 'number' && sinceMs > 0 ? Math.floor(sinceMs / 1000) * 1000 : 0;

  let fallbackSummary = '';
  const list = entry.reasoningRecords;
  for (let i = list.length - 1; i >= 0; i--) {
    const rec = list[i];
    if (rec.kind === 'user') break;
    if (floorMs > 0) {
      if (!rec.rawCreatedAt || Number.isNaN(rec.recMs)) continue;
      if (rec.recMs < floorMs) break;
    }
    if (rec.thinkingText) return rec.thinkingText;
    if (!fallbackSummary && rec.fallbackText) {
      fallbackSummary = rec.fallbackText;
    }
  }
  return fallbackSummary;
}

export function findToolOutput(transcriptPath, sinceIso) {
  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry || !entry.exitRecords.length) return null;

  const rawSinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? floorSecMs(rawSinceMs) : rawSinceMs;

  const list = entry.exitRecords;
  for (let i = list.length - 1; i >= 0; i--) {
    const rec = list[i];
    if (!recAfterSince(rec.recMs, rec.rawCreatedAt, sinceIso, sinceMs)) continue;
    return { exitCode: rec.exitCode, output: rec.output, summaryOutput: rec.summaryOutput };
  }
  return null;
}

export function findAllSpawnedConversations(transcriptPath, sinceIso, excludeIds = null) {
  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry || !entry.spawnRecords.length) return [];

  const rawSinceMs = sinceIso ? Date.parse(sinceIso) : 0;
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? floorSecMs(rawSinceMs) : rawSinceMs;

  const seen = new Set();
  const out = [];
  const list = entry.spawnRecords;
  for (let i = list.length - 1; i >= 0; i--) {
    const rec = list[i];
    if (!recAfterSince(rec.recMs, rec.rawCreatedAt, sinceIso, sinceMs)) continue;
    if (excludeIds && typeof excludeIds.has === 'function' && excludeIds.has(rec.conversationId)) {
      continue;
    }
    if (seen.has(rec.conversationId)) continue;
    seen.add(rec.conversationId);
    out.push({ conversationId: rec.conversationId, role: rec.role });
  }
  return out;
}

export function findSpawnedConversation(transcriptPath, sinceIso, excludeIds = null) {
  const matches = findAllSpawnedConversations(transcriptPath, sinceIso, excludeIds);
  return matches.length ? matches[0] : null;
}

export function findChildReport(transcriptPath, childId, sinceIso) {
  if (!childId || typeof childId !== 'string') return false;
  const entry = readTranscriptIncremental(transcriptPath);
  if (!entry) return false;
  const hit = entry.childReports.get(childId);
  if (!hit) return false;
  if (!sinceIso) return true;
  const rawSinceMs = Date.parse(sinceIso);
  const sinceMs = !Number.isNaN(rawSinceMs) && rawSinceMs > 0 ? floorSecMs(rawSinceMs) : rawSinceMs;
  return recAfterSince(hit.recMs, hit.rawCreatedAt, sinceIso, sinceMs);
}

function stripQuotedArg(val) {
  if (typeof val !== 'string') return '';
  let s = val.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'string') s = parsed.trim();
    } catch {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

function classifyWorkerToolName(toolName, args) {
  const name = String(toolName || '').replace(/^[^:]+:/, '').toLowerCase();
  if (!name) return { state: 'thinking', detail: 'thinking' };
  if (name === 'swarm_wait') return { state: 'waiting', detail: 'waiting on board' };
  if (name === 'post_message' || name === 'read_board' || name === 'swarm') {
    return { state: 'delegating', detail: name === 'post_message' ? 'posting update' : 'checking board' };
  }
  if (/write_file|edit_file|replace_file|multi_replace|write_to_file/.test(name)) {
    const raw = stripQuotedArg(args?.Path || args?.path || args?.TargetFile || '');
    const short = raw ? raw.replace(/\\/g, '/').split('/').filter(Boolean).slice(-1)[0] || '' : '';
    return { state: 'coding', detail: short ? `editing ${short}` : 'editing files' };
  }
  if (/read_file|view_file|view_code/.test(name)) {
    const raw = stripQuotedArg(args?.Path || args?.path || '');
    const short = raw ? raw.replace(/\\/g, '/').split('/').filter(Boolean).slice(-1)[0] || '' : '';
    return { state: 'reading', detail: short ? `reading ${short}` : 'reading files' };
  }
  if (/run_command|command_status|manage_task/.test(name)) {
    const sum = stripQuotedArg(args?.toolSummary || '');
    return { state: 'running', detail: sum ? sum.slice(0, 42) : 'running command' };
  }
  if (/grep|find_by_name|list_dir|search_web|analyze/.test(name)) {
    return { state: 'analyzing', detail: 'scanning codebase' };
  }
  if (/browser|read_url|open_url/.test(name)) {
    return { state: 'browsing', detail: 'browsing' };
  }
  return { state: 'thinking', detail: `using ${name}`.slice(0, 42) };
}

export function peekWorkerTranscriptState(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return null;
  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    workerPeekCache.delete(transcriptPath);
    return null;
  }
  if (!stat.isFile() || stat.size === 0) return null;

  const cached = workerPeekCache.get(transcriptPath);
  if (cached && cached.ino === stat.ino && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached.result;
  }

  const readBytes = Math.min(stat.size, WORKER_PEEK_BYTES);
  const startPos = stat.size - readBytes;
  const buf = Buffer.allocUnsafe(readBytes);
  let fd;
  let bytesRead = 0;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    bytesRead = fs.readSync(fd, buf, 0, readBytes, startPos);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }

  const rawLines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
  const firstIdx = startPos > 0 ? 1 : 0;
  const fallbackUpdatedAt = Math.round(stat.mtimeMs);
  let lastRec = null;
  let lastRecMs = 0;
  let turnStartedAt = 0;
  let state = 'thinking';
  let detail = 'working';
  let turnEnded = false;
  let resolvedActivity = false;

  for (let i = rawLines.length - 1; i >= firstIdx; i--) {
    const line = rawLines[i].trim();
    if (!line) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!rec || typeof rec !== 'object') continue;

    const parsedMs =
      typeof rec.created_at === 'string' && rec.created_at ? Date.parse(rec.created_at) : NaN;
    const recMs = Number.isNaN(parsedMs) ? 0 : parsedMs;

    if (!lastRec) {
      lastRec = rec;
      lastRecMs = recMs;
    }

    if (!turnStartedAt && (rec.type === 'USER_INPUT' || rec.type === 'SYSTEM_MESSAGE')) {
      turnStartedAt = recMs || fallbackUpdatedAt;
    }

    if (resolvedActivity) {
      if (turnStartedAt) break;
      continue;
    }

    if (rec.type === 'USER_INPUT' || rec.type === 'SYSTEM_MESSAGE') {
      state = 'thinking';
      detail = 'starting turn';
      turnEnded = false;
      resolvedActivity = true;
      if (turnStartedAt) break;
      continue;
    }

    if (rec.type === 'ERROR_MESSAGE') {
      state = 'error';
      detail = 'hit an error';
      turnEnded = false;
      resolvedActivity = true;
      continue;
    }

    if (rec.type === 'PLANNER_RESPONSE') {
      if (Array.isArray(rec.tool_calls) && rec.tool_calls.length) {
        const lastCall = rec.tool_calls[rec.tool_calls.length - 1];
        const info = classifyWorkerToolName(lastCall?.name, lastCall?.args);
        state = info.state;
        detail = redact(info.detail).text.slice(0, 48);
        turnEnded = false;
      } else if (rec === lastRec) {
        // A terminal PLANNER_RESPONSE without tool_calls means the subagent finished its turn.
        state = 'idle';
        detail = 'finished';
        turnEnded = true;
      } else {
        state = 'thinking';
        detail = 'working';
        turnEnded = false;
      }
      resolvedActivity = true;
    }
  }

  const result = {
    state,
    detail,
    updatedAt: fallbackUpdatedAt,
    lastRecordAt: lastRecMs || fallbackUpdatedAt,
    turnStartedAt,
    turnEnded,
  };

  workerPeekCache.set(transcriptPath, { ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, result });
  if (workerPeekCache.size > 48) {
    const oldest = workerPeekCache.keys().next().value;
    if (oldest !== undefined) workerPeekCache.delete(oldest);
  }
  return result;
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSensitiveFile, redact } from './redact.mjs';
import {
  distillReasoning,
  findChildReport,
  peekWorkerTranscriptState,
  readTranscriptIncremental,
} from './transcript.mjs';
import { estimateCallCostUsd, resolveModelSpec } from './usage-metrics.mjs';

export const DEPART_GRACE_MS = 9000;
export const WORKER_EVENT_HOLD_MS = 8000;
export const SUBAGENT_STALE_MS = 20 * 60 * 1000;
export const SWARM_STALE_MS = 30 * 60 * 1000;

const MEMBERS_CACHE = new Map();
const BOARD_CACHE = new Map();
const SUBAGENTS_CACHE = new Map();
const SUBAGENTS_FILE_CACHE = new Map();
const LIFECYCLE_CACHE = new Map();
const AGENT_STEPS_CACHE = new Map();
const HOMED_BABIES = new Map();
const LAST_WORKER_EVENT_CACHE = new Map();
const MAX_LIFECYCLE_ENTRIES = 256;
const MAX_HOMED_ENTRIES = 128;
const MAX_WORKER_EVENT_SCOPES = 32;
const MAX_KNOWN_AGENTS = 16;
const MAX_DETAIL_STEPS = 30;
const DETAIL_TAIL_BYTES = 64 * 1024;
const HATCH_MS = 1200;
const MIN_PLAUSIBLE_EPOCH_MS = 1_000_000_000_000;
const MAX_FUTURE_SKEW_MS = 60 * 1000;
const DONE_TAG_RE = /^\s*(?:@[a-z0-9][a-z0-9_-]{0,24}\s+)*\[done\](?:\s|$|[:.,!-])/i;
const ERROR_TAG_RE = /^\s*(?:@[a-z0-9][a-z0-9_-]{0,24}\s+)*\[(?:error|blocked|failed)\](?:\s|$|[:.,!-])/i;
const MENTION_RE = /@([a-z0-9][a-z0-9_-]{0,24})/gi;
const ROLE_WORKER_RE = /^(monitor|narrator)(?:-\d+)?$/i;
const ALIVE_SUBAGENT_STATES = new Set(['', 'SUBAGENT_STATE_ALIVE', 'ALIVE', 'RUNNING', 'SUBAGENT_STATE_RUNNING']);

function statSafe(filePath) {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

export function clearSwarmWatcherCache() {
  MEMBERS_CACHE.clear();
  BOARD_CACHE.clear();
  SUBAGENTS_CACHE.clear();
  SUBAGENTS_FILE_CACHE.clear();
  LIFECYCLE_CACHE.clear();
  AGENT_STEPS_CACHE.clear();
  HOMED_BABIES.clear();
  LAST_WORKER_EVENT_CACHE.clear();
}

export function countActiveWorkers(babies) {
  if (!babies || typeof babies !== 'object') return 0;
  const list = Array.isArray(babies) ? babies : Object.values(babies);
  let count = 0;
  for (const b of list) {
    if (!b || typeof b !== 'object') continue;
    if (b.recalled) continue;
    if (b.phase === 'returning' || b.phase === 'home' || b.phase === 'done') continue;
    if (b.workerStatus === 'done' || b.workerStatus === 'killed') continue;
    if ((b.role === 'monitor' || b.role === 'narrator') && b.workerStatus === 'waiting') continue;
    count += 1;
  }
  return count;
}

export function markBabyHome(convDirOrScope, childId, ts = Date.now()) {
  let scope = '';
  let targetId = '';
  if (typeof childId === 'string' && childId.trim()) {
    scope = typeof convDirOrScope === 'string' ? convDirOrScope.trim() : '';
    targetId = childId.trim();
  } else if (typeof convDirOrScope === 'string' && convDirOrScope.trim()) {
    targetId = convDirOrScope.trim();
  }
  if (!targetId) return false;

  const at = typeof ts === 'number' && Number.isFinite(ts) ? ts : Date.now();
  const prev = HOMED_BABIES.get(targetId);
  if (!prev || at >= prev.ts) {
    HOMED_BABIES.delete(targetId);
    HOMED_BABIES.set(targetId, { scope, ts: at });
    if (HOMED_BABIES.size > MAX_HOMED_ENTRIES) {
      const oldest = HOMED_BABIES.keys().next().value;
      if (oldest !== undefined) HOMED_BABIES.delete(oldest);
    }
  }

  for (const [key, rec] of LIFECYCLE_CACHE.entries()) {
    if (!key.endsWith(`:${targetId}`)) continue;
    if (scope && !key.startsWith(`${scope}:`) && !key.includes(`${path.sep}${scope}:`) && !key.includes(`/${scope}:`)) {
      continue;
    }
    if (at >= (rec.returningAt || rec.firstSeenAt || 0)) {
      rec.wasDeparted = true;
      rec.homedAt = Math.max(rec.homedAt || 0, at);
    }
  }
  return true;
}

function isMarkedHome(resolvedConvDir, convId, life, homedMap, returningAt) {
  const minTs = returningAt || life?.firstSeenAt || 0;
  if (life?.homedAt && life.homedAt >= minTs) return true;
  if (homedMap && homedMap.has(convId)) {
    const hts = homedMap.get(convId);
    if (hts >= minTs) return true;
  }
  const rec = HOMED_BABIES.get(convId);
  if (!rec || rec.ts < minTs) return false;
  if (!rec.scope) return true;
  return (
    rec.scope === resolvedConvDir ||
    path.basename(resolvedConvDir) === rec.scope ||
    resolvedConvDir.endsWith(rec.scope) ||
    rec.scope.startsWith(`${resolvedConvDir}${path.sep}`) ||
    rec.scope.startsWith(`${resolvedConvDir}/`)
  );
}

function isExistingActive(existing) {
  return Boolean(
    existing &&
      existing.phase !== 'returning' &&
      existing.phase !== 'home' &&
      existing.phase !== 'done' &&
      existing.workerStatus !== 'done' &&
      existing.workerStatus !== 'killed'
  );
}

function getLifecycle(scopeKey, { existing, createdAtCandidate = 0, now }) {
  let rec = LIFECYCLE_CACHE.get(scopeKey);
  if (!rec) {
    let spawnedAt = existing?.spawnedAt || 0;
    if (
      !spawnedAt &&
      createdAtCandidate >= MIN_PLAUSIBLE_EPOCH_MS &&
      createdAtCandidate <= now + MAX_FUTURE_SKEW_MS
    ) {
      spawnedAt = Math.floor(createdAtCandidate);
    }
    if (!spawnedAt) spawnedAt = now;
    rec = {
      spawnedAt,
      firstSeenAt: existing?.spawnedAt || now,
      lastActiveAt: now,
      returningAt: existing?.returningAt || 0,
      homedAt: 0,
      completionAnnouncedAt: 0,
      wasDeparted: false,
      wasSeenActive: isExistingActive(existing),
    };
    LIFECYCLE_CACHE.set(scopeKey, rec);
    if (LIFECYCLE_CACHE.size > MAX_LIFECYCLE_ENTRIES) {
      const oldest = LIFECYCLE_CACHE.keys().next().value;
      if (oldest !== undefined) LIFECYCLE_CACHE.delete(oldest);
    }
  } else {
    LIFECYCLE_CACHE.delete(scopeKey);
    LIFECYCLE_CACHE.set(scopeKey, rec);
    if (existing?.returningAt && !rec.returningAt) {
      rec.returningAt = existing.returningAt;
    }
    if (isExistingActive(existing)) {
      rec.wasSeenActive = true;
    }
  }
  return rec;
}

function defaultBrainRoots() {
  const home = os.homedir();
  return [
    path.join(home, '.gemini', 'antigravity', 'brain'),
    path.join(home, '.gemini', 'antigravity-ide', 'brain'),
  ];
}

export function resolveBrainPaths({ convDir = '', transcriptPath = '', activeConv = '', brainRoots = null } = {}) {
  if (convDir && typeof convDir === 'string') {
    const cleanConvDir = path.resolve(convDir);
    const sysGenDir =
      path.basename(cleanConvDir) === '.system_generated'
        ? cleanConvDir
        : path.join(cleanConvDir, '.system_generated');
    const actualConvDir = path.dirname(sysGenDir);
    const brainRoot = path.dirname(actualConvDir);
    return {
      brainRoot,
      convDir: actualConvDir,
      sysGenDir,
      convId: activeConv || path.basename(actualConvDir),
    };
  }

  if (transcriptPath && typeof transcriptPath === 'string') {
    const logsDir = path.dirname(transcriptPath);
    const sysGenDir = path.dirname(logsDir);
    if (path.basename(sysGenDir) === '.system_generated') {
      const resolvedConvDir = path.dirname(sysGenDir);
      const brainRoot = path.dirname(resolvedConvDir);
      return {
        brainRoot,
        convDir: resolvedConvDir,
        sysGenDir,
        convId: activeConv || path.basename(resolvedConvDir),
      };
    }
  }

  if (activeConv && typeof activeConv === 'string') {
    const roots = Array.isArray(brainRoots) && brainRoots.length ? brainRoots : defaultBrainRoots();
    for (const root of roots) {
      const resolvedConvDir = path.join(root, activeConv);
      const sysGenDir = path.join(resolvedConvDir, '.system_generated');
      if (statSafe(sysGenDir)?.isDirectory()) {
        return { brainRoot: root, convDir: resolvedConvDir, sysGenDir, convId: activeConv };
      }
    }
  }

  return null;
}

function readJsonCachedEntry(cache, filePath) {
  const st = statSafe(filePath);
  if (!st || !st.isFile() || st.size === 0) {
    cache.delete(filePath);
    return null;
  }
  const hit = cache.get(filePath);
  if (hit && hit.ino === st.ino && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
    return hit;
  }
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const entry = { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, data };
    cache.set(filePath, entry);
    if (cache.size > 32) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return entry;
  } catch {
    return hit || null;
  }
}

function readJsonCached(cache, filePath) {
  return readJsonCachedEntry(cache, filePath)?.data ?? null;
}

function parseBoardTimeMs(timeStr, fallbackMs) {
  if (typeof timeStr !== 'string' || !timeStr.trim()) return fallbackMs;
  const iso = timeStr.includes('T') ? timeStr : timeStr.replace(' ', 'T');
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? fallbackMs : parsed;
}

function readBoardIncremental(boardPath) {
  const st = statSafe(boardPath);
  if (!st || !st.isFile() || st.size === 0) {
    BOARD_CACHE.delete(boardPath);
    return {
      boardSeq: 0,
      coordDoneSeq: 0,
      doneByAgent: new Map(),
      errorByAgent: new Map(),
      lastAssignByAgent: new Map(),
      lastAllAssignSeq: 0,
      lastPostByAgent: new Map(),
      postsByAgent: new Map(),
    };
  }

  const prev = BOARD_CACHE.get(boardPath);
  if (prev && prev.ino === st.ino && prev.size === st.size && prev.mtimeMs === st.mtimeMs) {
    return prev;
  }

  let entry;
  let startOffset = 0;
  if (prev && prev.ino === st.ino && st.size >= prev.size && prev.readOffset <= st.size) {
    entry = prev;
    startOffset = prev.readOffset;
  } else {
    entry = {
      ino: st.ino,
      size: 0,
      mtimeMs: 0,
      readOffset: 0,
      remainder: '',
      boardSeq: 0,
      coordDoneSeq: 0,
      doneByAgent: new Map(),
      errorByAgent: new Map(),
      lastAssignByAgent: new Map(),
      lastAllAssignSeq: 0,
      lastPostByAgent: new Map(),
      postsByAgent: new Map(),
    };
  }

  const bytesToRead = st.size - startOffset;
  if (bytesToRead > 0) {
    let fd;
    const buf = Buffer.allocUnsafe(bytesToRead);
    try {
      fd = fs.openSync(boardPath, 'r');
      const n = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
      const slice = buf.subarray(0, n);
      const lastNl = slice.lastIndexOf(0x0a);
      if (lastNl >= 0) {
        const text = entry.remainder + slice.subarray(0, lastNl + 1).toString('utf8');
        entry.remainder = slice.subarray(lastNl + 1).toString('utf8');
        entry.readOffset = startOffset + lastNl + 1;
        for (const raw of text.split(/\r?\n/)) {
          const line = raw.trim();
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            const seq = Number(msg.seq) || 0;
            if (seq > entry.boardSeq) entry.boardSeq = seq;
            const agent = typeof msg.agent === 'string' ? msg.agent.trim() : '';
            const body = typeof msg.text === 'string' ? msg.text : '';
            if (!agent || msg.kind === 'channel') continue;

            const ts = parseBoardTimeMs(msg.time, Math.round(st.mtimeMs));
            entry.lastPostByAgent.set(agent, { seq, ts, text: body.slice(0, 140), time: msg.time || '' });
            let list = entry.postsByAgent.get(agent);
            if (!list) {
              list = [];
              entry.postsByAgent.set(agent, list);
            }
            list.push({ seq, ts, text: body.slice(0, 200), time: msg.time || '' });
            if (list.length > 12) list.shift();

            const isDonePost = DONE_TAG_RE.test(body);
            if (isDonePost) {
              entry.doneByAgent.set(agent, seq);
              if (agent === 'coordinator' && seq > entry.coordDoneSeq) {
                entry.coordDoneSeq = seq;
              }
            } else if (ERROR_TAG_RE.test(body)) {
              entry.errorByAgent.set(agent, seq);
            }

            // Track assignment mentions (e.g. coordinator briefing @worker or @all) so re-assigned
            // workers are not falsely treated as done based on an earlier phase's [done] post.
            if (!isDonePost) {
              MENTION_RE.lastIndex = 0;
              let m;
              while ((m = MENTION_RE.exec(body)) !== null) {
                const target = m[1].toLowerCase();
                if (target === 'all') {
                  if (seq > entry.lastAllAssignSeq) entry.lastAllAssignSeq = seq;
                } else if (target !== agent.toLowerCase()) {
                  entry.lastAssignByAgent.set(target, seq);
                }
              }
            }
          } catch {
            // ignore torn line
          }
        }
      } else {
        entry.remainder += slice.toString('utf8');
      }
    } catch {
      // keep previous board state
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

  entry.size = st.size;
  entry.mtimeMs = st.mtimeMs;
  BOARD_CACHE.set(boardPath, entry);
  if (BOARD_CACHE.size > 16) {
    const oldest = BOARD_CACHE.keys().next().value;
    if (oldest !== undefined) BOARD_CACHE.delete(oldest);
  }
  return entry;
}

function readSubagentsDir(subagentsDir) {
  const st = statSafe(subagentsDir);
  if (!st || !st.isDirectory()) {
    SUBAGENTS_CACHE.delete(subagentsDir);
    return [];
  }

  // Directory mtime changes on file add/remove, NOT on in-place edits of existing JSON files.
  // Cache directory entry names by dir mtime, then stat-cache each file individually.
  let hit = SUBAGENTS_CACHE.get(subagentsDir);
  let names;
  if (hit && hit.mtimeMs === st.mtimeMs) {
    names = hit.names;
  } else {
    names = [];
    try {
      for (const name of fs.readdirSync(subagentsDir)) {
        if (name.endsWith('.json')) names.push(name);
      }
    } catch {
      // ignore readdir failure
    }
    SUBAGENTS_CACHE.set(subagentsDir, { mtimeMs: st.mtimeMs, names });
    if (SUBAGENTS_CACHE.size > 16) {
      const oldest = SUBAGENTS_CACHE.keys().next().value;
      if (oldest !== undefined) SUBAGENTS_CACHE.delete(oldest);
    }
  }

  const items = [];
  for (const name of names) {
    const entry = readJsonCachedEntry(SUBAGENTS_FILE_CACHE, path.join(subagentsDir, name));
    const parsed = entry?.data;
    if (parsed && typeof parsed.conversationId === 'string' && parsed.conversationId) {
      items.push({ sub: parsed, fileMtimeMs: entry.mtimeMs || 0 });
    }
  }
  return items;
}

function inferRoleKind(name, rawRole) {
  const r = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : '';
  if (r && r !== 'worker') return r;
  const m = ROLE_WORKER_RE.exec(String(name || '').trim());
  return m ? m[1].toLowerCase() : r || 'worker';
}

export function readSwarmSnapshot({
  convDir = '',
  transcriptPath = '',
  activeConv = '',
  existingBabies = null,
  homedIds = null,
  now = Date.now(),
  brainRoots = null,
} = {}) {
  const emptySwarm = {
    active: false,
    title: '',
    total: 0,
    working: 0,
    waiting: 0,
    done: 0,
    boardSeq: 0,
  };

  const babies = {};
  const knownById = new Map();
  const homedMap = new Map();
  if (homedIds) {
    if (homedIds instanceof Map) {
      for (const [id, hts] of homedIds.entries()) {
        if (id) homedMap.set(id, typeof hts === 'number' ? hts : now);
      }
    } else if (Array.isArray(homedIds) || homedIds instanceof Set) {
      for (const id of homedIds) {
        if (id) homedMap.set(id, now);
      }
    } else if (typeof homedIds === 'object') {
      for (const [id, hts] of Object.entries(homedIds)) {
        if (id) homedMap.set(id, typeof hts === 'number' ? hts : now);
      }
    }
  }

  if (existingBabies && typeof existingBabies === 'object') {
    for (const [id, b] of Object.entries(existingBabies)) {
      if (!b || typeof b !== 'object' || b.phase === 'home') continue;
      if (b.phase === 'returning' && homedMap.has(id) && homedMap.get(id) >= (b.returningAt || 0)) continue;
      const entry = {
        id,
        kind: b.kind || 'subagent',
        role: b.role || 'helper',
        workerStatus: b.workerStatus || (b.phase === 'returning' ? 'done' : 'working'),
        ...b,
      };
      babies[id] = entry;
      knownById.set(id, {
        id,
        label: entry.label || 'Helper',
        role: entry.role || 'helper',
        kind: entry.kind || 'subagent',
        model: entry.model || '',
        workerStatus: entry.workerStatus,
        state: entry.state || 'thinking',
        detail: entry.detail || '',
        resultStatus: entry.resultStatus,
        spawnedAt: entry.spawnedAt || now,
        lastActiveAt: entry.returningAt || entry.spawnedAt || now,
        active: true,
      });
    }
  }

  const resolved = resolveBrainPaths({ convDir, transcriptPath, activeConv, brainRoots });
  if (!resolved) {
    return {
      babies,
      swarm: emptySwarm,
      knownAgents: Array.from(knownById.values()).slice(0, MAX_KNOWN_AGENTS),
      activeWorkersCount: countActiveWorkers(babies),
      lastWorkerEvent: null,
      childIds: [],
      workerTranscripts: [],
    };
  }

  const { brainRoot, convDir: resolvedConvDir, sysGenDir } = resolved;
  const effectiveParentTranscript =
    transcriptPath || path.join(sysGenDir, 'logs', 'transcript.jsonl');
  const swarmDir = path.join(sysGenDir, 'swarm');
  const membersEntry = readJsonCachedEntry(MEMBERS_CACHE, path.join(swarmDir, 'members.json'));
  const membersData = membersEntry?.data ?? null;
  const planData = readJsonCached(MEMBERS_CACHE, path.join(swarmDir, 'plan.json'));
  const board = readBoardIncremental(path.join(swarmDir, 'board.jsonl'));
  const subagents = readSubagentsDir(path.join(sysGenDir, 'subagents'));

  const childIds = new Set();
  const workerTranscripts = [];
  const swarmMemberIds = new Set();
  const newlyCompleted = [];

  let working = 0;
  let waiting = 0;
  let done = 0;
  let total = 0;

  if (membersData && membersData.members && typeof membersData.members === 'object') {
    const planTasks = planData?.tasks && typeof planData.tasks === 'object' ? planData.tasks : {};
    const memberEntries = [];
    let latestSwarmMtime = Math.max(membersEntry?.mtimeMs || 0, board.mtimeMs || 0);

    for (const [name, member] of Object.entries(membersData.members)) {
      if (!member || typeof member !== 'object') continue;
      const role = inferRoleKind(name, member.role);
      if (role === 'coordinator') continue;

      const convId = typeof member.conversation_id === 'string' ? member.conversation_id.trim() : '';
      if (!convId) continue;

      const workerTranscript = path.join(brainRoot, convId, '.system_generated', 'logs', 'transcript.jsonl');
      const wtStat = statSafe(workerTranscript);
      const isKilled = Boolean(member.killed) || String(member.phase || '').toUpperCase() === 'KILLED';
      if (!isKilled && wtStat?.isFile() && wtStat.mtimeMs > latestSwarmMtime) {
        latestSwarmMtime = wtStat.mtimeMs;
      }
      memberEntries.push({ name, member, role, convId, workerTranscript, wtStat, isKilled });
    }

    const isSwarmStale =
      latestSwarmMtime >= MIN_PLAUSIBLE_EPOCH_MS &&
      latestSwarmMtime <= now &&
      now - latestSwarmMtime > SWARM_STALE_MS;

    for (const { name, member, role, convId, workerTranscript, wtStat, isKilled } of memberEntries) {
      swarmMemberIds.add(convId);
      childIds.add(convId);

      if (wtStat?.isFile()) {
        workerTranscripts.push({ convId, path: workerTranscript, name });
      }

      const existing = babies[convId];
      const memberCreatedMs =
        typeof member.created_at === 'string' && !Number.isNaN(Date.parse(member.created_at))
          ? Date.parse(member.created_at)
          : wtStat?.birthtimeMs || 0;
      const life = getLifecycle(`${resolvedConvDir}:${convId}`, {
        existing,
        createdAtCandidate: memberCreatedMs,
        now,
      });

      const wakeMode = String(member.wake_mode || '').toLowerCase();
      const doneSeq = board.doneByAgent.get(name) || 0;
      const errorSeq = board.errorByAgent.get(name) || 0;
      const assignSeq = Math.max(board.lastAssignByAgent.get(name.toLowerCase()) || 0, board.lastAllAssignSeq || 0);
      const coordDoneSeq = board.coordDoneSeq || 0;
      const isWorkerDone =
        !isKilled &&
        (isSwarmStale ||
          (wakeMode !== 'working' &&
            ((doneSeq > 0 && doneSeq >= assignSeq) || (coordDoneSeq > 0 && coordDoneSeq >= assignSeq))));

      let workerStatus = 'working';
      if (isKilled) workerStatus = 'killed';
      else if (isWorkerDone) workerStatus = 'done';
      else if (wakeMode !== 'working') workerStatus = 'waiting';

      if (!isKilled) {
        total += 1;
        if (workerStatus === 'working') working += 1;
        else if (workerStatus === 'done') done += 1;
        else waiting += 1;
      }

      const isTaskFinished = isKilled || isWorkerDone;
      const spawnedAt = life.spawnedAt;
      let returningAt = life.returningAt || 0;
      let isHistoricalFinish = false;

      if (!isTaskFinished) {
        life.wasSeenActive = true;
        // Re-hatch cleanly when a previously departed worker wakes for a new assignment.
        if (wakeMode === 'working' && (life.wasDeparted || life.returningAt || life.homedAt)) {
          life.returningAt = 0;
          life.firstSeenAt = now;
          life.wasDeparted = false;
          life.homedAt = 0;
          life.completionAnnouncedAt = 0;
          HOMED_BABIES.delete(convId);
        } else if (life.returningAt) {
          life.returningAt = 0;
          life.homedAt = 0;
          life.completionAnnouncedAt = 0;
          HOMED_BABIES.delete(convId);
        }
        returningAt = 0;
      } else {
        let finishedAtCandidate = 0;
        if (doneSeq > 0 && doneSeq >= assignSeq) {
          finishedAtCandidate = board.lastPostByAgent.get(name)?.ts || 0;
        } else if (coordDoneSeq > 0 && coordDoneSeq >= assignSeq) {
          finishedAtCandidate = board.lastPostByAgent.get('coordinator')?.ts || 0;
        }
        if (!finishedAtCandidate && isSwarmStale) {
          finishedAtCandidate = latestSwarmMtime;
        }
        if (!finishedAtCandidate && wtStat?.mtimeMs) {
          finishedAtCandidate = wtStat.mtimeMs;
        }

        if (
          !returningAt &&
          !existing &&
          !life.wasSeenActive &&
          finishedAtCandidate >= MIN_PLAUSIBLE_EPOCH_MS &&
          finishedAtCandidate <= now &&
          now - finishedAtCandidate > DEPART_GRACE_MS
        ) {
          returningAt = Math.floor(finishedAtCandidate);
          life.returningAt = returningAt;
          life.wasDeparted = true;
          life.completionAnnouncedAt = returningAt;
          isHistoricalFinish = true;
        } else if (!returningAt) {
          returningAt = now;
          life.returningAt = now;
        }
      }

      let liveState = existing?.state || 'thinking';
      let detail = typeof planTasks[name] === 'string' ? redact(planTasks[name]).text.slice(0, 64) : '';
      let resultStatus = existing?.resultStatus;
      let lastActiveAt = life.lastActiveAt || spawnedAt;

      if (isTaskFinished) {
        resultStatus = errorSeq > doneSeq ? 'error' : 'ok';
        liveState = resultStatus === 'error' ? 'error' : 'celebrating';
        if (workerStatus === 'done' && !detail) detail = isSwarmStale ? 'inactive' : 'posted [done]';
        lastActiveAt = returningAt || now;
      } else if (workerStatus === 'waiting') {
        liveState = 'idle';
        detail = detail || 'waiting on board';
      } else {
        const peek = peekWorkerTranscriptState(workerTranscript);
        if (peek) {
          liveState = peek.state === 'waiting' ? 'idle' : peek.state;
          if (peek.detail) detail = peek.detail;
          if (peek.updatedAt) lastActiveAt = Math.max(lastActiveAt, peek.updatedAt);
        }
        life.lastActiveAt = Math.max(life.lastActiveAt || 0, now);
      }

      const cleanLabel = redact(name).text.slice(0, 32) || 'worker';
      const model = String(member.applied_model || member.model || '');

      const homed = isTaskFinished && isMarkedHome(resolvedConvDir, convId, life, homedMap, returningAt);
      const departed = isTaskFinished && (isHistoricalFinish || homed || now - returningAt > DEPART_GRACE_MS);

      if (isTaskFinished && !isHistoricalFinish && !isSwarmStale && !life.completionAnnouncedAt && !life.wasDeparted) {
        life.completionAnnouncedAt = now;
        newlyCompleted.push({
          id: convId,
          label: cleanLabel,
          role,
          kind: 'swarm',
          status: resultStatus === 'error' ? 'error' : 'done',
          ts: now,
        });
      }

      if (departed) {
        life.wasDeparted = true;
        delete babies[convId];
      } else {
        let phase;
        if (isTaskFinished) {
          phase = 'returning';
        } else {
          phase = now - life.firstSeenAt < HATCH_MS ? 'hatching' : 'working';
        }

        babies[convId] = {
          id: convId,
          label: cleanLabel,
          role,
          kind: 'swarm',
          model,
          phase,
          state: liveState,
          workerStatus,
          ...(detail ? { detail } : {}),
          ...(resultStatus ? { resultStatus } : {}),
          parent: resolved.convId,
          parentTranscript: effectiveParentTranscript,
          spawnedAt,
          ...(returningAt ? { returningAt } : {}),
        };
      }

      knownById.set(convId, {
        id: convId,
        label: cleanLabel,
        role,
        kind: 'swarm',
        model,
        workerStatus,
        state: liveState,
        detail,
        ...(resultStatus ? { resultStatus } : {}),
        spawnedAt,
        lastActiveAt,
        active: !departed,
      });
    }
  }

  for (const { sub, fileMtimeMs } of subagents) {
    const convId = sub.conversationId;
    if (!convId || swarmMemberIds.has(convId)) continue;
    childIds.add(convId);

    const subTranscript = path.join(brainRoot, convId, '.system_generated', 'logs', 'transcript.jsonl');
    const stSub = statSafe(subTranscript);
    if (stSub?.isFile()) {
      workerTranscripts.push({ convId, path: subTranscript, name: sub.subagentDescriptor?.role || 'subagent' });
    }

    const subState = String(sub.state || '').trim().toUpperCase();
    const stateAlive = ALIVE_SUBAGENT_STATES.has(subState);
    const existing = babies[convId];
    const life = getLifecycle(`${resolvedConvDir}:${convId}`, {
      existing,
      createdAtCandidate: stSub?.birthtimeMs || 0,
      now,
    });

    const peek = peekWorkerTranscriptState(subTranscript);
    const activityMtime = stSub?.isFile() ? stSub.mtimeMs || 0 : fileMtimeMs || 0;
    const isSubStale =
      activityMtime >= MIN_PLAUSIBLE_EPOCH_MS &&
      activityMtime <= now &&
      now - activityMtime > SUBAGENT_STALE_MS;

    const baseSinceMs = life.spawnedAt > 0 ? life.spawnedAt - 5000 : 0;
    const turnSinceMs =
      peek?.turnStartedAt && peek.turnStartedAt <= now + MAX_FUTURE_SKEW_MS
        ? peek.turnStartedAt - 2000
        : 0;
    const reportSinceIso = new Date(Math.max(0, baseSinceMs, turnSinceMs)).toISOString();
    const reportedBack = Boolean(
      effectiveParentTranscript && findChildReport(effectiveParentTranscript, convId, reportSinceIso)
    );
    const turnEnded = Boolean(peek?.turnEnded);
    const revivedSinceReturn = Boolean(
      stateAlive &&
        !turnEnded &&
        !isSubStale &&
        !reportedBack &&
        peek?.turnStartedAt &&
        life.returningAt &&
        peek.turnStartedAt >= life.returningAt
    );
    const isSubDone =
      !revivedSinceReturn &&
      (!stateAlive || reportedBack || turnEnded || isSubStale || existing?.phase === 'returning');

    const rawRole = sub.subagentDescriptor?.role || sub.subagentDescriptor?.typeName || 'Helper';
    const cleanLabel =
      existing?.label ||
      redact(String(rawRole).replace(/^Swarm Worker \(([^)]+)\)$/i, '$1')).text.slice(0, 32) ||
      'Helper';
    const subRole = String(sub.subagentDescriptor?.typeName || 'subagent');
    const lastActiveAt = Math.max(
      life.lastActiveAt || 0,
      peek?.lastRecordAt || 0,
      peek?.updatedAt || 0,
      life.spawnedAt
    );

    if (isSubDone) {
      const finishedAtCandidate =
        peek?.lastRecordAt ||
        peek?.updatedAt ||
        (stSub?.isFile() ? stSub.mtimeMs : 0) ||
        (isSubStale ? fileMtimeMs : 0);
      let isHistoricalFinish = false;

      if (
        !life.returningAt &&
        !existing &&
        !life.wasSeenActive &&
        finishedAtCandidate >= MIN_PLAUSIBLE_EPOCH_MS &&
        finishedAtCandidate <= now &&
        now - finishedAtCandidate > DEPART_GRACE_MS
      ) {
        life.returningAt = Math.floor(finishedAtCandidate);
        life.wasDeparted = true;
        life.completionAnnouncedAt = life.returningAt;
        isHistoricalFinish = true;
      } else if (!life.returningAt) {
        life.returningAt = existing?.returningAt || now;
      }

      const returningAt = life.returningAt;
      const resultStatus =
        existing?.resultStatus || (existing?.state === 'error' || peek?.state === 'error' ? 'error' : 'ok');
      const homed = isMarkedHome(resolvedConvDir, convId, life, homedMap, returningAt);
      const departed = isHistoricalFinish || homed || now - returningAt > DEPART_GRACE_MS;

      if (!isHistoricalFinish && !isSubStale && !life.completionAnnouncedAt && !life.wasDeparted) {
        life.completionAnnouncedAt = now;
        newlyCompleted.push({
          id: convId,
          label: cleanLabel,
          role: subRole,
          kind: 'subagent',
          status: resultStatus === 'error' ? 'error' : 'done',
          ts: now,
        });
      }

      if (departed) {
        life.wasDeparted = true;
        delete babies[convId];
      } else {
        babies[convId] = {
          ...(existing || {}),
          id: convId,
          label: cleanLabel,
          role: subRole,
          kind: 'subagent',
          phase: 'returning',
          workerStatus: 'done',
          state: resultStatus === 'error' ? 'error' : 'celebrating',
          resultStatus,
          ...(peek?.detail ? { detail: peek.detail } : existing?.detail ? { detail: existing.detail } : {}),
          parent: resolved.convId,
          parentTranscript: effectiveParentTranscript,
          spawnedAt: life.spawnedAt,
          returningAt,
        };
      }

      knownById.set(convId, {
        id: convId,
        label: cleanLabel,
        role: subRole,
        kind: 'subagent',
        model: existing?.model || '',
        workerStatus: 'done',
        state: resultStatus === 'error' ? 'error' : 'celebrating',
        detail: peek?.detail || existing?.detail || '',
        resultStatus,
        spawnedAt: life.spawnedAt,
        lastActiveAt: returningAt,
        active: !departed,
      });
      continue;
    }

    if (life.wasDeparted || life.returningAt || life.homedAt) {
      life.returningAt = 0;
      life.firstSeenAt = now;
      life.wasDeparted = false;
      life.homedAt = 0;
      life.completionAnnouncedAt = 0;
      HOMED_BABIES.delete(convId);
    }
    life.wasSeenActive = true;
    life.lastActiveAt = Math.max(life.lastActiveAt || 0, now);
    const phase =
      existing?.phase && existing.phase !== 'hatch' && existing.phase !== 'hatching'
        ? existing.phase
        : now - life.firstSeenAt < HATCH_MS
          ? 'hatching'
          : 'working';
    const subLiveState = peek?.state || existing?.state || 'thinking';
    const subDetail = peek?.detail || existing?.detail || '';

    babies[convId] = {
      id: convId,
      label: cleanLabel,
      role: subRole,
      kind: 'subagent',
      phase,
      state: subLiveState,
      workerStatus: 'working',
      ...(subDetail ? { detail: subDetail } : {}),
      parent: resolved.convId,
      parentTranscript: effectiveParentTranscript,
      spawnedAt: life.spawnedAt,
    };

    knownById.set(convId, {
      id: convId,
      label: cleanLabel,
      role: subRole,
      kind: 'subagent',
      model: existing?.model || '',
      workerStatus: 'working',
      state: subLiveState,
      detail: subDetail,
      spawnedAt: life.spawnedAt,
      lastActiveAt,
      active: true,
    });
  }

  const activeWorkersCount = countActiveWorkers(babies);

  if (newlyCompleted.length > 0) {
    const latest = newlyCompleted[newlyCompleted.length - 1];
    LAST_WORKER_EVENT_CACHE.delete(resolvedConvDir);
    LAST_WORKER_EVENT_CACHE.set(resolvedConvDir, {
      ...latest,
      remainingWorkers: activeWorkersCount,
    });
    if (LAST_WORKER_EVENT_CACHE.size > MAX_WORKER_EVENT_SCOPES) {
      const oldest = LAST_WORKER_EVENT_CACHE.keys().next().value;
      if (oldest !== undefined) LAST_WORKER_EVENT_CACHE.delete(oldest);
    }
  }

  let lastWorkerEvent = null;
  const cachedWorkerEv = LAST_WORKER_EVENT_CACHE.get(resolvedConvDir);
  if (cachedWorkerEv) {
    if (now - cachedWorkerEv.ts <= WORKER_EVENT_HOLD_MS) {
      lastWorkerEvent = cachedWorkerEv;
    } else {
      LAST_WORKER_EVENT_CACHE.delete(resolvedConvDir);
    }
  }

  const hasActiveSwarmBabies = Object.values(babies).some((b) => b?.kind === 'swarm');
  const swarm = {
    active: working > 0 || waiting > 0 || hasActiveSwarmBabies,
    title: typeof membersData?.title === 'string' ? redact(membersData.title).text.slice(0, 80) : '',
    total,
    working,
    waiting,
    done,
    boardSeq: board.boardSeq,
  };

  const knownAgents = Array.from(knownById.values())
    .sort((a, b) => Number(b.active) - Number(a.active) || (b.lastActiveAt || 0) - (a.lastActiveAt || 0))
    .slice(0, MAX_KNOWN_AGENTS);

  return {
    babies,
    swarm,
    knownAgents,
    activeWorkersCount,
    lastWorkerEvent,
    childIds: Array.from(childIds),
    workerTranscripts,
  };
}

function unquoteArg(val) {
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

function summarizeToolCallStep(tc, ts, streamSafe) {
  const rawName = String(tc?.name || '').replace(/^[^:]+:/, '').trim() || 'tool';
  const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};
  const rawPath = unquoteArg(args.Path || args.path || args.TargetFile || args.AbsolutePath || args.File || '');
  const rawCmd = unquoteArg(args.CommandLine || args.command || '');
  const rawSummary = unquoteArg(args.toolSummary || args.focus || args.Description || args.query || args.Query || '');
  const sensitive = isSensitiveFile(rawPath);

  let detail = '';
  let filePath = '';
  if (rawPath) {
    const shortName = rawPath.replace(/\\/g, '/').split('/').filter(Boolean).slice(-2).join('/') || rawPath;
    detail = sensitive ? '[hidden: sensitive file]' : redact(shortName).text;
    if (!sensitive && !streamSafe) filePath = rawPath;
  } else if (rawSummary) {
    detail = redact(rawSummary).text.slice(0, 120);
  } else if (rawCmd) {
    detail = redact(rawCmd.split(/\r?\n/)[0]).text.slice(0, 120);
  }

  if (streamSafe) {
    detail = rawName;
  }

  return {
    ts,
    kind: 'tool',
    title: rawName,
    detail: detail || rawName,
    ...(filePath ? { filePath } : {}),
  };
}

function readTranscriptDetailSteps(transcriptPath, streamSafe) {
  const st = statSafe(transcriptPath);
  if (!st || !st.isFile() || st.size === 0) return [];

  const cacheKey = `${transcriptPath}\0${streamSafe ? '1' : '0'}`;
  const hit = AGENT_STEPS_CACHE.get(cacheKey);
  if (hit && hit.ino === st.ino && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
    return hit.steps;
  }

  const readBytes = Math.min(st.size, DETAIL_TAIL_BYTES);
  const startPos = st.size - readBytes;
  const buf = Buffer.allocUnsafe(readBytes);
  let fd;
  let bytesRead = 0;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    bytesRead = fs.readSync(fd, buf, 0, readBytes, startPos);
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

  const lines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
  const firstIdx = startPos > 0 ? 1 : 0;
  const steps = [];

  for (let i = firstIdx; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let rec;
    try {
      rec = JSON.parse(raw);
    } catch {
      continue;
    }
    const ts =
      typeof rec.created_at === 'string' && !Number.isNaN(Date.parse(rec.created_at))
        ? Date.parse(rec.created_at)
        : Math.round(st.mtimeMs);

    if (rec.type === 'ERROR_MESSAGE') {
      const errText = redact(String(rec.error || rec.content || 'error')).text.slice(0, 160);
      steps.push({
        ts,
        kind: 'error',
        title: 'error',
        detail: streamSafe ? 'hit an error' : errText,
      });
      continue;
    }

    if (rec.type === 'PLANNER_RESPONSE') {
      if (typeof rec.thinking === 'string' && rec.thinking.trim()) {
        const thought = distillReasoning(redact(rec.thinking).text, 160);
        if (thought) {
          steps.push({
            ts,
            kind: 'thought',
            title: 'thinking',
            detail: streamSafe ? 'thinking through next step' : thought,
          });
        }
      }
      if (Array.isArray(rec.tool_calls)) {
        for (const tc of rec.tool_calls) {
          steps.push(summarizeToolCallStep(tc, ts, streamSafe));
        }
      }
      continue;
    }

    if ((rec.type === 'GENERIC' || rec.type === 'RUN_COMMAND') && typeof rec.content === 'string') {
      const m = rec.content.match(/Command exited with code (\d+)/);
      if (m && Number(m[1]) !== 0) {
        steps.push({
          ts,
          kind: 'error',
          title: `exit ${m[1]}`,
          detail: streamSafe ? 'command failed' : `command exited with code ${m[1]}`,
        });
      }
    }
  }

  const trimmed = steps.slice(-MAX_DETAIL_STEPS);
  AGENT_STEPS_CACHE.set(cacheKey, { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, steps: trimmed });
  if (AGENT_STEPS_CACHE.size > 48) {
    const oldest = AGENT_STEPS_CACHE.keys().next().value;
    if (oldest !== undefined) AGENT_STEPS_CACHE.delete(oldest);
  }
  return trimmed;
}

export function readAgentDetail({
  convDir = '',
  transcriptPath = '',
  activeConv = '',
  childId = '',
  id = '',
  streamSafe = false,
  dismissed = false,
  active,
  brainRoots = null,
  now = Date.now(),
} = {}) {
  const targetId = String(childId || id || '').trim();
  if (!targetId) return null;

  const resolved = resolveBrainPaths({ convDir, transcriptPath, activeConv, brainRoots });
  const snap = resolved
    ? readSwarmSnapshot({
        convDir: resolved.convDir,
        transcriptPath,
        activeConv: resolved.convId,
        now,
        brainRoots,
      })
    : { babies: {}, knownAgents: [] };

  const known = snap.knownAgents.find((a) => a.id === targetId) || null;
  const activeBaby = snap.babies[targetId] || null;
  const board = resolved ? readBoardIncremental(path.join(resolved.sysGenDir, 'swarm', 'board.jsonl')) : null;

  let workerTranscript = '';
  if (resolved) {
    workerTranscript = path.join(resolved.brainRoot, targetId, '.system_generated', 'logs', 'transcript.jsonl');
  }

  const trEntry = workerTranscript ? readTranscriptIncremental(workerTranscript) : null;
  let totalInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let totalCostUsd = 0;
  let lastModel = activeBaby?.model || known?.model || '';

  if (trEntry) {
    if (trEntry.lastModel) lastModel = trEntry.lastModel;
    for (const rec of trEntry.usageRecords) {
      totalInput += rec.inputTokens || 0;
      totalCacheRead += rec.cacheReadTokens || 0;
      totalOutput += rec.outputTokens || 0;
      if (!rec.estimated) {
        totalCostUsd += estimateCallCostUsd(
          rec.model || lastModel,
          rec.inputTokens,
          rec.cacheReadTokens,
          rec.outputTokens
        );
      }
    }
  }

  const modelSpec = resolveModelSpec(lastModel);
  const contextUsed = trEntry?.lastContextUsed || 0;
  const transcriptSteps = workerTranscript ? readTranscriptDetailSteps(workerTranscript, Boolean(streamSafe)) : [];

  const label = activeBaby?.label || known?.label || targetId.slice(0, 12);
  const boardSteps = [];
  if (board && label) {
    const posts = board.postsByAgent.get(label) || [];
    for (const post of posts) {
      boardSteps.push({
        ts: post.ts,
        kind: 'board',
        title: `board #${post.seq}`,
        detail: streamSafe ? 'posted update' : redact(post.text).text.slice(0, 160),
      });
    }
  }

  const recentSteps = [...transcriptSteps, ...boardSteps]
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .slice(-MAX_DETAIL_STEPS);

  const isActive = typeof active === 'boolean' ? active : Boolean(activeBaby);

  return {
    id: targetId,
    label,
    role: activeBaby?.role || known?.role || 'worker',
    kind: activeBaby?.kind || known?.kind || 'swarm',
    model: lastModel,
    modelLabel: modelSpec.label,
    workerStatus: activeBaby?.workerStatus || known?.workerStatus || 'waiting',
    state: activeBaby?.state || known?.state || 'idle',
    spawnedAt: activeBaby?.spawnedAt || known?.spawnedAt || now,
    lastActiveAt: known?.lastActiveAt || activeBaby?.returningAt || activeBaby?.spawnedAt || now,
    detail: streamSafe ? '' : redact(activeBaby?.detail || known?.detail || '').text,
    resultStatus: activeBaby?.resultStatus || known?.resultStatus || null,
    dismissed: Boolean(dismissed),
    active: isActive,
    tokens: {
      input: totalInput,
      cacheRead: totalCacheRead,
      output: totalOutput,
      contextUsed,
      contextWindow: modelSpec.contextWindow,
      costUsd: Math.round(totalCostUsd * 10000) / 10000,
    },
    recentSteps,
  };
}

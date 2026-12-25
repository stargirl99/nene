import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAutoExecutionMode, resolveAwaitingApproval } from './approval.mjs';
import { getItem, isItemUnlocked, itemForPaperTheme, OUTFIT_SLOTS } from '../overlay/wardrobe.mjs';
import { digestError, extractErrorLocation } from './error-digest.mjs';
import { EVENTS_FILE, EVENTS_PREV_FILE } from './events.mjs';
import { normalizeNoteDailyStars, normalizeNotes } from './notes.mjs';
import { extractFileTarget, toWorkItem } from './work-items.mjs';
import {
  ACTIVE_TASK_STATES,
  MAX_COMMANDS_PER_CONV,
  MAX_LOG_ENTRIES,
  MAX_RECENT_FILES,
  PET_STATES,
  SNACKS,
  TOOL_DAILY_CAP,
  clamp,
  classifyTool,
  reduce,
  reduceBatch,
  xpForLevel,
} from './reducer.mjs';

import {
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
  hydrateCommandsFromTranscript,
  hydrateSnapshot as hydrateTranscriptSnapshot,
} from './transcript.mjs';

export function enrichCommandErrors(commands, workspacePath = '') {
  if (!Array.isArray(commands) || commands.length === 0) return Array.isArray(commands) ? commands : [];
  return commands.map((cmd) => {
    if (!cmd || typeof cmd !== 'object') return cmd;
    const isErr =
      cmd.status === 'error' ||
      (typeof cmd.exitCode === 'number' && cmd.exitCode !== 0) ||
      Boolean(cmd.error);
    if (!isErr) return cmd;
    const text = [cmd.output, cmd.error].filter((s) => typeof s === 'string' && s.trim()).join('\n');
    if (!text) return cmd;
    const errorLoc = cmd.errorLoc || extractErrorLocation(text, workspacePath);
    const errorDigest = cmd.errorDigest || digestError(text);
    if (!errorLoc && !errorDigest) return cmd;
    return {
      ...cmd,
      ...(errorLoc ? { errorLoc } : {}),
      ...(errorDigest ? { errorDigest } : {}),
    };
  });
}

export function enrichTurnSteps(steps, workspacePath = '') {
  if (!Array.isArray(steps) || steps.length === 0) return Array.isArray(steps) ? steps : [];
  return steps.map((step) => {
    if (!step || typeof step !== 'object' || !step.error) return step;
    const errorLoc = step.errorLoc || extractErrorLocation(step.error, workspacePath);
    const errorDigest = step.errorDigest || digestError(step.error);
    if (!errorLoc && !errorDigest) return step;
    return {
      ...step,
      ...(errorLoc ? { errorLoc } : {}),
      ...(errorDigest ? { errorDigest } : {}),
    };
  });
}

export function hydrateSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  const hydrated = hydrateTranscriptSnapshot(snap);
  if (Array.isArray(hydrated.commands) && hydrated.commands.length) {
    hydrated.commands = enrichCommandErrors(hydrated.commands, hydrated.workspacePath || '');
  }
  return hydrated;
}

export function pickSafePrefs(prefs) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  const rawOutfit = p.outfit && typeof p.outfit === 'object' ? p.outfit : {};
  return {
    focusMode: Boolean(p.focusMode),
    sprintEndsAt:
      typeof p.sprintEndsAt === 'number' && Number.isFinite(p.sprintEndsAt) && p.sprintEndsAt >= 0
        ? p.sprintEndsAt
        : 0,
    sprintPreset: p.sprintPreset === 15 || p.sprintPreset === 25 || p.sprintPreset === 50 ? p.sprintPreset : 25,
    sprintPhase: p.sprintPhase === 'break' ? 'break' : 'focus',
    paperTheme: typeof p.paperTheme === 'string' && p.paperTheme.trim() ? p.paperTheme.trim() : 'default',
    narration: p.narration === 'cozy' ? 'cozy' : 'dev',
    outfit: {
      head: typeof rawOutfit.head === 'string' && rawOutfit.head.trim() ? rawOutfit.head.trim() : null,
      neck: typeof rawOutfit.neck === 'string' && rawOutfit.neck.trim() ? rawOutfit.neck.trim() : null,
      muka: typeof rawOutfit.muka === 'string' && rawOutfit.muka.trim() ? rawOutfit.muka.trim() : null,
      hoodie: typeof rawOutfit.hoodie === 'string' && rawOutfit.hoodie.trim() ? rawOutfit.hoodie.trim() : null,
      desk: typeof rawOutfit.desk === 'string' && rawOutfit.desk.trim() ? rawOutfit.desk.trim() : null,
      mukaSkin:
        typeof rawOutfit.mukaSkin === 'string' && rawOutfit.mukaSkin.trim() ? rawOutfit.mukaSkin.trim() : null,
    },
  };
}

export function sanitizePrefsPatch(patch, state) {
  if (!patch || typeof patch !== 'object') return {};
  const level = Number(state?.stats?.level || 1);
  const owned = Array.isArray(state?.stats?.ownedItems) ? state.stats.ownedItems : [];
  const clean = {};

  if (typeof patch.focusMode === 'boolean') clean.focusMode = patch.focusMode;
  if (typeof patch.sprintEndsAt === 'number' && Number.isFinite(patch.sprintEndsAt) && patch.sprintEndsAt >= 0) {
    clean.sprintEndsAt = Math.floor(patch.sprintEndsAt);
  }
  if (patch.sprintPreset === 15 || patch.sprintPreset === 25 || patch.sprintPreset === 50) {
    clean.sprintPreset = patch.sprintPreset;
  }
  if (patch.sprintPhase === 'focus' || patch.sprintPhase === 'break') {
    clean.sprintPhase = patch.sprintPhase;
  }
  if (patch.narration === 'dev' || patch.narration === 'cozy') {
    clean.narration = patch.narration;
  }
  if (typeof patch.paperTheme === 'string') {
    const theme = patch.paperTheme.trim();
    if (theme === 'default') {
      clean.paperTheme = 'default';
    } else {
      const themeItem = itemForPaperTheme(theme);
      if (themeItem && isItemUnlocked(themeItem, level, owned)) {
        clean.paperTheme = theme;
      }
    }
  }
  if (patch.outfit && typeof patch.outfit === 'object') {
    const cleanOutfit = {};
    for (const slot of OUTFIT_SLOTS) {
      if (!(slot in patch.outfit)) continue;
      const val = patch.outfit[slot];
      if (val === null || val === '') {
        cleanOutfit[slot] = null;
      } else if (typeof val === 'string') {
        const item = getItem(val.trim());
        if (item && item.slot === slot && isItemUnlocked(item, level, owned)) {
          cleanOutfit[slot] = item.id;
        }
      }
    }
    if (Object.keys(cleanOutfit).length > 0) {
      clean.outfit = cleanOutfit;
    }
  }

  return clean;
}

export {
  ACTIVE_TASK_STATES,
  MAX_COMMANDS_PER_CONV,
  MAX_LOG_ENTRIES,
  PET_STATES,
  SNACKS,
  TOOL_DAILY_CAP,
  clamp,
  classifyTool,
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
  hydrateCommandsFromTranscript,
  reduce,
  reduceBatch,
  xpForLevel,
};

export const BABY_TIMEOUT_MS = 20 * 60 * 1000;

export const SLEEP_IDLE_MS = 3 * 60 * 1000;
export const CELEBRATE_HOLD_MS = 14 * 1000;
export const ERROR_HOLD_MS = 22 * 1000;
export const REACTION_HOLD_MS = 4500;

export function resolveDataDir(explicitDir) {
  if (explicitDir && explicitDir.trim() && !explicitDir.includes('${PLUGIN_DATA}')) {
    return explicitDir.trim();
  }
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  const antigravityDataDir = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'muka-pet');
  if (fs.existsSync(antigravityDataDir)) {
    return antigravityDataDir;
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', 'muka-pet', '.data');
}

export function getStateFilePath(dataDir) {
  return path.join(dataDir, 'pet-state.json');
}

export function createDefaultState(now = Date.now()) {
  return {
    version: 3,
    names: { girl: 'Nene', pet: 'Muka' },
    activeConv: '',
    activeConvUpdatedAt: 0,
    children: {},
    babies: {},
    lastSpawnAt: {},
    work: {},
    commands: {},
    notes: [],
    noteDailyStars: { date: '', earned: 0 },
    recentFiles: [],
    recentFilesBackfilled: false,
    turnDots: [],
    turnStartedAt: 0,
    pendingRunCmdAt: 0,
    workspacePath: '',
    liveState: 'idle',
    liveDetail: 'settled in with warm tea, waiting for a task',
    liveReasoning: '',
    liveTool: '',
    liveFile: null,
    transcriptPath: '',
    lastUserInput: '',
    liveUpdatedAt: now,
    lastActivityAt: now,
    previewState: null,
    reaction: null,
    stats: {
      affection: 74,
      energy: 86,
      xp: 0,
      level: 1,
      stars: 50,
      ownedItems: [],
      badges: [],
      snacksTried: [],
      lastCheckinDate: '',
      checkinStreak: 0,
      toolStarsDay: '',
      toolStarsToday: 0,
      petStarsDay: '',
      petStarsToday: 0,
      playStarsDay: '',
      playStarsToday: 0,
      pats: 0,
      snacks: 0,
      reads: 0,
      subagentsSpawned: 0,
      sprintsCompleted: 0,
      comebacks: 0,
      notesCompleted: 0,
      tasksCompleted: 0,
      toolsObserved: 0,
      errorsSurvived: 0,
      errorsRecovered: 0,
      streak: 0,
      lastDecayAt: now,
    },
    log: [
      {
        id: `boot-${now}`,
        ts: now,
        state: 'idle',
        event: 'Boot',
        tool: '',
        detail: 'nene & muka logged on for the late-night session',
      },
    ],
  };
}

function hydrateState(parsed) {
  const base = createDefaultState();
  if (!parsed || typeof parsed !== 'object') return base;

  const work = {};
  const commands = {};

  if (parsed.commands && typeof parsed.commands === 'object') {
    for (const [conv, list] of Object.entries(parsed.commands)) {
      if (!Array.isArray(list)) continue;
      commands[conv] = list
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          ...c,
          kind: 'command',
          status:
            c.status === 'running' || c.status === 'ok' || c.status === 'error'
              ? c.status
              : typeof c.exitCode === 'number'
                ? c.exitCode === 0
                  ? 'ok'
                  : 'error'
                : 'ok',
        }))
        .slice(0, MAX_COMMANDS_PER_CONV);
    }
  }

  if (parsed.work && typeof parsed.work === 'object') {
    for (const [conv, list] of Object.entries(parsed.work)) {
      if (!Array.isArray(list)) continue;
      const filesOnly = [];
      const legacyCmds = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        if (item.kind === 'command') {
          legacyCmds.push({
            ...item,
            kind: 'command',
            status:
              item.status === 'running' || item.status === 'ok' || item.status === 'error'
                ? item.status
                : typeof item.exitCode === 'number'
                  ? item.exitCode === 0
                    ? 'ok'
                    : 'error'
                  : 'ok',
          });
        } else {
          filesOnly.push(item);
        }
      }
      if (filesOnly.length) work[conv] = filesOnly;
      if (legacyCmds.length) {
        const existing = Array.isArray(commands[conv]) ? commands[conv] : [];
        const seen = new Set(existing.map((c) => c.id));
        const merged = [...existing, ...legacyCmds.filter((c) => !seen.has(c.id))]
          .sort((a, b) => (b.ts || 0) - (a.ts || 0))
          .slice(0, MAX_COMMANDS_PER_CONV);
        commands[conv] = merged;
      }
    }
  }

  return {
    ...base,
    ...parsed,
    names: { ...base.names, ...(parsed.names || {}) },
    children: { ...(parsed.children || {}) },
    babies: parsed.babies && typeof parsed.babies === 'object' ? structuredClone(parsed.babies) : {},
    lastSpawnAt: { ...(parsed.lastSpawnAt || {}) },
    work,
    commands,
    notes: normalizeNotes(parsed.notes),
    noteDailyStars: normalizeNoteDailyStars(parsed.noteDailyStars),
    recentFiles: Array.isArray(parsed.recentFiles)
      ? parsed.recentFiles.filter((f) => f && typeof f === 'object' && f.fullPath).slice(0, MAX_RECENT_FILES)
      : [],
    recentFilesBackfilled: Boolean(parsed.recentFilesBackfilled),
    turnDots: Array.isArray(parsed.turnDots)
      ? parsed.turnDots
          .filter((d) => d && typeof d === 'object')
          .map((d) => ({ error: Boolean(d.error) }))
          .slice(-48)
      : [],
    turnStartedAt:
      typeof parsed.turnStartedAt === 'number' && Number.isFinite(parsed.turnStartedAt)
        ? parsed.turnStartedAt
        : 0,
    pendingRunCmdAt:
      typeof parsed.pendingRunCmdAt === 'number' && Number.isFinite(parsed.pendingRunCmdAt)
        ? parsed.pendingRunCmdAt
        : 0,
    stats: (() => {
      const merged = { ...base.stats, ...(parsed.stats || {}) };
      if (typeof parsed.stats?.stars !== 'number' || !Number.isFinite(parsed.stats.stars)) {
        const tasks = Number(merged.tasksCompleted) || 0;
        const lv = Math.max(1, Number(merged.level) || 1);
        merged.stars = 50 + Math.min(200, tasks * 8 + (lv - 1) * 15);
      } else {
        merged.stars = Math.max(0, Math.floor(merged.stars));
      }
      merged.ownedItems = Array.isArray(parsed.stats?.ownedItems)
        ? Array.from(new Set(parsed.stats.ownedItems.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.badges = Array.isArray(parsed.stats?.badges)
        ? Array.from(new Set(parsed.stats.badges.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.snacksTried = Array.isArray(parsed.stats?.snacksTried)
        ? Array.from(new Set(parsed.stats.snacksTried.filter((x) => typeof x === 'string' && x.trim())))
        : [];
      merged.lastCheckinDate = typeof merged.lastCheckinDate === 'string' ? merged.lastCheckinDate : '';
      merged.checkinStreak = Number.isFinite(merged.checkinStreak) ? Math.max(0, Math.floor(merged.checkinStreak)) : 0;
      merged.toolStarsDay = typeof merged.toolStarsDay === 'string' ? merged.toolStarsDay : '';
      merged.toolStarsToday = Number.isFinite(merged.toolStarsToday) ? Math.max(0, Math.floor(merged.toolStarsToday)) : 0;
      merged.petStarsDay = typeof merged.petStarsDay === 'string' ? merged.petStarsDay : '';
      merged.petStarsToday = Number.isFinite(merged.petStarsToday) ? Math.max(0, Math.floor(merged.petStarsToday)) : 0;
      merged.playStarsDay = typeof merged.playStarsDay === 'string' ? merged.playStarsDay : '';
      merged.playStarsToday = Number.isFinite(merged.playStarsToday) ? Math.max(0, Math.floor(merged.playStarsToday)) : 0;
      merged.reads = Number.isFinite(merged.reads) ? Math.max(0, Math.floor(merged.reads)) : 0;
      merged.subagentsSpawned = Number.isFinite(merged.subagentsSpawned)
        ? Math.max(0, Math.floor(merged.subagentsSpawned))
        : 0;
      merged.sprintsCompleted = Number.isFinite(merged.sprintsCompleted)
        ? Math.max(0, Math.floor(merged.sprintsCompleted))
        : 0;
      merged.comebacks = Number.isFinite(merged.comebacks) ? Math.max(0, Math.floor(merged.comebacks)) : 0;
      merged.notesCompleted = Number.isFinite(merged.notesCompleted)
        ? Math.max(0, Math.floor(merged.notesCompleted))
        : 0;
      merged.errorsRecovered = Number.isFinite(merged.errorsRecovered)
        ? Math.max(0, Math.floor(merged.errorsRecovered))
        : Math.max(0, Math.floor(Number(merged.errorsSurvived) || 0));
      return merged;
    })(),
    log: Array.isArray(parsed.log) ? parsed.log.slice(0, MAX_LOG_ENTRIES) : base.log,
  };
}

function replayFileFrom(filePath, startOffset, state) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    return { state, offset: startOffset };
  }
  if (st.size <= startOffset) {
    return { state, offset: startOffset };
  }

  const bytesToRead = st.size - startOffset;
  const buf = Buffer.alloc(bytesToRead);
  let bytesRead = 0;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { state, offset: startOffset };
  }

  const slice = buf.subarray(0, bytesRead);
  // Only consume up to the last newline so partial in-flight appends stay unread.
  const lastNl = slice.lastIndexOf(0x0a);
  if (lastNl === -1) {
    return { state, offset: startOffset };
  }

  const chunk = slice.subarray(0, lastNl + 1).toString('utf8');
  const events = [];
  for (const rawLine of chunk.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // skip corrupt line
    }
  }
  const nextState = events.length ? reduceBatch(state, events) : state;
  return { state: nextState, offset: startOffset + lastNl + 1 };
}

function saveSnapshotFile(dataDir, payload) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = getStateFilePath(dataDir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Avoid partial non-atomic overwrites if another reader holds a handle; next read replays cleanly.
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
}

function backfillRecentFilesFromTail(curPath, state) {
  if (state.recentFilesBackfilled) return false;
  if (Array.isArray(state.recentFiles) && state.recentFiles.length > 0) {
    state.recentFilesBackfilled = true;
    return true;
  }
  let raw = '';
  try {
    const st = fs.statSync(curPath);
    if (!st.size) {
      state.recentFilesBackfilled = true;
      return true;
    }
    const len = Math.min(st.size, 256 * 1024);
    const start = st.size - len;
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(curPath, 'r');
    try {
      fs.readSync(fd, buf, 0, len, start);
    } finally {
      fs.closeSync(fd);
    }
    raw = buf.toString('utf8');
    if (start > 0) {
      const nl = raw.indexOf('\n');
      raw = nl >= 0 ? raw.slice(nl + 1) : '';
    }
  } catch {
    return false;
  }

  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  const collected = [];
  const seen = new Set();
  for (let i = lines.length - 1; i >= 0 && collected.length < MAX_RECENT_FILES; i--) {
    let ev;
    try {
      ev = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!ev || ev.kind !== 'tool_pre') continue;
    if (state.activeConv && ev.conv && ev.conv !== state.activeConv) continue;
    const target = extractFileTarget(ev);
    if (!target || !target.fullPath) continue;
    const work = toWorkItem(ev);
    const info = classifyTool(ev.tool || '', ev.args || {});
    const kind =
      work?.kind === 'edit' || work?.kind === 'write'
        ? work.kind
        : info.state === 'analyzing'
          ? 'analyze'
          : 'read';
    const key = `${kind}:${target.fullPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const line =
      typeof ev.editLine === 'number' && Number.isFinite(ev.editLine) && ev.editLine > 1 && (target.line || 1) <= 1
        ? Math.floor(ev.editLine)
        : target.line || 1;
    collected.push({
      id: `${ev.ts || i}-${kind}-${target.file}`,
      ts: typeof ev.ts === 'number' ? ev.ts : 0,
      kind,
      file: target.file,
      fullPath: target.fullPath,
      line,
      ...(target.endLine ? { endLine: target.endLine } : {}),
      ...(target.matchLine ? { matchLine: target.matchLine } : {}),
      ...(typeof work?.added === 'number' ? { added: work.added } : {}),
      ...(typeof work?.removed === 'number' ? { removed: work.removed } : {}),
    });
  }

  state.recentFilesBackfilled = true;
  if (collected.length) {
    state.recentFiles = collected;
  }
  return true;
}

export function loadSnapshot(dataDir) {
  const filePath = getStateFilePath(dataDir);
  let state = createDefaultState();
  let cursor = 0;
  let savedBirth = 0;
  let savedIno = '';

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.state && typeof parsed.cursor === 'number') {
      state = hydrateState(parsed.state);
      cursor = Math.max(0, parsed.cursor);
      savedBirth = typeof parsed.birthtimeMs === 'number' ? parsed.birthtimeMs : 0;
      savedIno = typeof parsed.ino === 'string' ? parsed.ino : '';
    } else if (parsed && typeof parsed === 'object') {
      state = hydrateState(parsed);
      cursor = 0;
    }
  } catch {
    // missing or corrupt snapshot falls back to default state
  }

  const curPath = path.join(dataDir, EVENTS_FILE);
  const prevPath = path.join(dataDir, EVENTS_PREV_FILE);

  let curStat = null;
  try {
    curStat = fs.statSync(curPath, { bigint: true });
  } catch {
    return { state, cursor };
  }

  const curSize = Number(curStat.size);
  const curBirth = Number(curStat.birthtimeMs);
  const curIno = String(curStat.ino);

  let newCursor = cursor;
  let rotated = false;
  const inoChanged = Boolean(savedIno && savedIno !== curIno);
  const birthChanged = savedBirth > 0 && Math.abs(curBirth - savedBirth) > 2;

  if (cursor > curSize || ((inoChanged || birthChanged) && fs.existsSync(prevPath))) {
    rotated = true;
    let prevStart = cursor;
    if (savedIno) {
      try {
        const prevStat = fs.statSync(prevPath, { bigint: true });
        if (String(prevStat.ino) !== savedIno) {
          prevStart = 0;
        }
      } catch {
        prevStart = 0;
      }
    }
    const prevRes = replayFileFrom(prevPath, prevStart, state);
    state = prevRes.state;
    const curRes = replayFileFrom(curPath, 0, state);
    state = curRes.state;
    newCursor = curRes.offset;
  } else if (curSize > cursor) {
    const curRes = replayFileFrom(curPath, cursor, state);
    state = curRes.state;
    newCursor = curRes.offset;
  }

  const backfilled = backfillRecentFilesFromTail(curPath, state);

  if (rotated || newCursor > cursor || backfilled) {
    try {
      saveSnapshotFile(dataDir, {
        cursor: newCursor,
        ino: curIno,
        birthtimeMs: curBirth,
        state,
      });
    } catch {
      // snapshot cache write failure is non-fatal
    }
  }

  return { state, cursor: newCursor };
}

export function loadState(dataDir) {
  return loadSnapshot(dataDir).state;
}

export function applyPassiveDecay(state, now = Date.now()) {
  const next = structuredClone(state);
  const last = next.stats.lastDecayAt || now;
  const elapsedMin = (now - last) / 60000;
  if (elapsedMin >= 2) {
    const energyDrop = Math.min(28, Math.floor(elapsedMin * 0.45));
    const affectionDrop = Math.min(18, Math.floor(elapsedMin * 0.2));
    if (energyDrop > 0 || affectionDrop > 0) {
      next.stats.energy = clamp(next.stats.energy - energyDrop, 15, 100);
      next.stats.affection = clamp(next.stats.affection - affectionDrop, 20, 100);
      next.stats.lastDecayAt = now;
    }
  }
  return next;
}

export function deriveSnapshot(rawState, now = Date.now(), opts = {}) {
  const state = applyPassiveDecay(rawState, now);

  let effectiveState = state.liveState || 'idle';
  let effectiveDetail = state.liveDetail || 'cozy at the desk';
  let effectiveReasoning = state.liveReasoning || '';
  let isPreview = false;

  const sinceUpdate = now - (state.liveUpdatedAt || now);
  const sinceActivity = now - (state.lastActivityAt || now);

  if (state.previewState && PET_STATES.includes(state.previewState)) {
    effectiveState = state.previewState;
    effectiveDetail = `previewing ${state.previewState} pose`;
    effectiveReasoning = `testing the ${state.previewState} animation & posture.`;
    isPreview = true;
  } else {
    if (effectiveState === 'celebrating' && sinceUpdate > CELEBRATE_HOLD_MS) {
      effectiveState = 'idle';
      effectiveDetail = 'resting after finishing that task';
      effectiveReasoning = '';
    } else if (effectiveState === 'error' && sinceUpdate > ERROR_HOLD_MS) {
      effectiveState = 'idle';
      effectiveDetail = 'taking a breath after that error';
      effectiveReasoning = '';
    } else if (
      effectiveState !== 'idle' &&
      effectiveState !== 'sleeping' &&
      sinceUpdate > 95 * 1000
    ) {
      // Recover if a Stop hook was skipped (e.g. abrupt cancel).
      effectiveState = 'idle';
      effectiveDetail = 'standing by at the desk';
      effectiveReasoning = '';
    }

    if (
      effectiveState === 'idle' &&
      (sinceActivity > SLEEP_IDLE_MS || (state.stats.energy <= 20 && sinceActivity > 45 * 1000))
    ) {
      effectiveState = 'sleeping';
      effectiveDetail =
        state.stats.energy <= 20
          ? 'too sleepy... toss a warm drink to wake her up'
          : 'dozed off while waiting for the next prompt';
      effectiveReasoning = '';
    }
  }

  let activeReaction = null;
  if (state.reaction && now - state.reaction.ts < REACTION_HOLD_MS) {
    activeReaction = state.reaction;
  }

  const level = state.stats.level || 1;
  const nextLevelXp = xpForLevel(level);
  const lockedIn = ACTIVE_TASK_STATES.has(effectiveState);
  const autoExecMode = typeof opts?.autoExecMode === 'string' ? opts.autoExecMode : readAutoExecutionMode();
  const awaitingApproval = resolveAwaitingApproval({
    pendingRunCmdAt: state.pendingRunCmdAt,
    uiaApproval: Boolean(opts?.uiaApproval),
    lockedIn,
    isPreview,
    autoExecMode,
    now,
  });

  const activeBabies = {};
  for (const [id, b] of Object.entries(state.babies || {})) {
    if (!b || typeof b !== 'object') continue;
    const expired = now - (b.spawnedAt || 0) > BABY_TIMEOUT_MS;
    const phase = expired ? 'home' : b.phase || 'hatch';
    if (phase === 'home') continue;
    activeBabies[id] = { ...b, phase };
  }

  return {
    now,
    names: state.names,
    activeConv: state.activeConv || '',
    workspacePath: state.workspacePath || '',
    state: effectiveState,
    lockedIn,
    awaitingApproval,
    detail: effectiveDetail,
    reasoning: effectiveReasoning,
    tool: state.liveTool || '',
    activeFile:
      !isPreview && effectiveState !== 'sleeping' && state.liveFile && state.liveFile.fullPath
        ? state.liveFile
        : null,
    transcriptPath: state.transcriptPath || '',
    isPreview,
    reaction: activeReaction,
    idleSeconds: Math.max(0, Math.floor(sinceActivity / 1000)),
    stats: {
      ...state.stats,
      nextLevelXp,
    },
    snacks: Object.values(SNACKS),
    work: (Array.isArray(state.work?.[state.activeConv || '']) ? state.work[state.activeConv || ''] : []).filter(
      (w) => w && w.kind !== 'command'
    ),
    commands: (Array.isArray(state.commands?.[state.activeConv || ''])
      ? [...state.commands[state.activeConv || '']]
      : []
    ).sort((a, b) => (b.ts || 0) - (a.ts || 0)),
    notes: normalizeNotes(state.notes),
    recentFiles: Array.isArray(state.recentFiles) ? state.recentFiles : [],
    turnDots: Array.isArray(state.turnDots) ? state.turnDots : [],
    turnStartedAt: state.turnStartedAt || 0,
    babies: activeBabies,
    log: (state.log || []).slice(0, MAX_LOG_ENTRIES),
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { shortFileName } from './work-items.mjs';

const DIARY_DIR = 'diary';
const TODAY_FILE = 'today.json';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACTIVE_GAP_MS = 600_000;

const EDIT_TOOL_RE = /edit|write|replace|patch|create_file|save/i;
const CMD_TOOL_RE = /run_command|command|terminal|bash|exec|shell/i;
const READ_TOOL_RE = /read_file|view_file|find_by_name|grep/i;
const GIT_COMMIT_RE = /\bgit\s+commit\b/i;
const TEST_CMD_RE =
  /\b(?:npm\s+(?:run\s+)?test|pnpm\s+test|yarn\s+test|node\s+--test|npx\s+(?:vitest|jest|mocha|playwright)|pytest|cargo\s+test|go\s+test|vitest|jest|mocha)\b/i;

export function defaultLocalDate(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createEmptyDiaryDay(date = defaultLocalDate()) {
  return {
    date,
    files: {},
    edits: 0,
    commands: 0,
    errors: 0,
    tasks: 0,
    commits: 0,
    sprints: 0,
    testsPassed: 0,
    testsFailed: 0,
    activeMinutes: 0,
    activeMs: 0,
    longestStreak: 0,
    currentStreak: 0,
    firstTs: 0,
    lastTs: 0,
  };
}

export function isDiaryTestCommand(cmd) {
  return typeof cmd === 'string' && TEST_CMD_RE.test(cmd);
}

export function isDiaryGitCommitCommand(cmd) {
  return typeof cmd === 'string' && GIT_COMMIT_RE.test(cmd);
}

function classifyDiaryCommand(args, fallbackCmd = '') {
  const raw =
    (args && typeof args === 'object' ? args.CommandLine || args.command || '' : '') || fallbackCmd || '';
  const cmd = String(raw);
  if (!cmd) return '';
  if (GIT_COMMIT_RE.test(cmd)) return 'commit';
  if (TEST_CMD_RE.test(cmd)) return 'test';
  return '';
}

function isSprintRewardEvent(ev) {
  return (
    ev?.kind === 'sprint' ||
    (ev?.kind === 'care' && ev?.care?.action === 'reward' && ev?.care?.kind === 'sprint')
  );
}

function extractFileArg(args) {
  if (!args || typeof args !== 'object') return '';
  const raw = args.Path || args.path || args.TargetFile || args.AbsolutePath || args.File;
  if (typeof raw !== 'string' || !raw.trim()) return '';
  return shortFileName(raw.trim());
}

export function foldDiary(day, ev, localDate = defaultLocalDate) {
  if (!ev || typeof ev !== 'object') {
    return day || createEmptyDiaryDay(localDate(Date.now()));
  }
  const ts = typeof ev.ts === 'number' && Number.isFinite(ev.ts) ? ev.ts : Date.now();
  const evDate = localDate(ts);

  const base =
    day && day.date === evDate
      ? {
          ...createEmptyDiaryDay(evDate),
          ...day,
          files: { ...(day.files || {}) },
          pendingCmdKinds: Array.isArray(day.pendingCmdKinds)
            ? day.pendingCmdKinds.slice(-16)
            : day.pendingCmdKind
              ? [{ id: '', kind: day.pendingCmdKind }]
              : [],
          currentStreak: Number.isFinite(day.currentStreak) ? day.currentStreak : 0,
          activeMs: Number.isFinite(day.activeMs)
            ? Math.max(0, day.activeMs)
            : Math.max(0, Number(day.activeMinutes || 0)) * 60_000,
        }
      : { ...createEmptyDiaryDay(evDate), pendingCmdKinds: [] };
  delete base.pendingCmdKind;

  if (ev.kind === 'care' && !isSprintRewardEvent(ev)) {
    return base;
  }

  if (base.lastTs > 0 && ts > base.lastTs) {
    const gap = ts - base.lastTs;
    if (gap <= ACTIVE_GAP_MS) {
      base.activeMs += gap;
      base.activeMinutes = Math.round(base.activeMs / 60_000);
    }
  }

  base.firstTs = base.firstTs ? Math.min(base.firstTs, ts) : ts;
  base.lastTs = Math.max(base.lastTs || 0, ts);

  if (isSprintRewardEvent(ev)) {
    base.sprints += 1;
    return base;
  }

  if (ev.kind === 'git') {
    const gKind = String(ev.gitKind || ev.action || ev.event || '').toLowerCase();
    if (gKind === 'commit' || gKind === 'initial') {
      base.commits += 1;
    }
    return base;
  }

  if (ev.kind === 'test_summary') {
    const failed = Number(ev.failed || 0);
    const passed = Number(ev.passed || 0);
    if (failed > 0) base.testsFailed += 1;
    else if (passed > 0) base.testsPassed += 1;
    return base;
  }

  if (ev.kind === 'tool_pre') {
    const tool = String(ev.tool || '');
    if (EDIT_TOOL_RE.test(tool)) {
      base.edits += 1;
      const file = extractFileArg(ev.args);
      if (file) {
        base.files[file] = (base.files[file] || 0) + 1;
      }
    } else if (CMD_TOOL_RE.test(tool)) {
      base.commands += 1;
      const kind = classifyDiaryCommand(ev.args, ev.command);
      const callId = typeof ev.callId === 'string' ? ev.callId : '';
      base.pendingCmdKinds.push({ id: callId, kind });
      if (base.pendingCmdKinds.length > 16) base.pendingCmdKinds.shift();
    } else if (READ_TOOL_RE.test(tool)) {
      const file = extractFileArg(ev.args);
      if (file) {
        base.files[file] = (base.files[file] || 0) + 1;
      }
    }
  } else if (ev.kind === 'tool_post') {
    const tool = String(ev.tool || '');
    if (CMD_TOOL_RE.test(tool)) {
      let queuedKind = '';
      const callId = typeof ev.callId === 'string' ? ev.callId : '';
      if (callId) {
        const idx = base.pendingCmdKinds.findIndex((entry) => entry && entry.id === callId);
        if (idx >= 0) {
          queuedKind = base.pendingCmdKinds[idx].kind || '';
          base.pendingCmdKinds.splice(idx, 1);
        }
      }
      if (!queuedKind && base.pendingCmdKinds.length > 0) {
        queuedKind = base.pendingCmdKinds.shift()?.kind || '';
      }
      const cmdKind = classifyDiaryCommand(ev.args, ev.command) || queuedKind || '';
      if (cmdKind === 'commit' && !ev.error) {
        base.commits += 1;
      } else if (cmdKind === 'test') {
        if (ev.error) base.testsFailed += 1;
        else base.testsPassed += 1;
      }
    }
    if (ev.error) {
      base.errors += 1;
      base.currentStreak = 0;
    } else {
      base.currentStreak += 1;
      if (base.currentStreak > base.longestStreak) {
        base.longestStreak = base.currentStreak;
      }
    }
  } else if (ev.kind === 'stop') {
    const reason = String(ev.reason || '');
    if (ev.error || reason === 'ERROR') {
      base.errors += 1;
      base.currentStreak = 0;
    } else if (reason !== 'USER_CANCELED') {
      base.tasks += 1;
    }
  }

  return base;
}

export function topFiles(day, limit = 5) {
  if (!day || !day.files || typeof day.files !== 'object') return [];
  return Object.entries(day.files)
    .filter(([, count]) => typeof count === 'number' && count > 0)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

function seededRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function formatFileList(entries) {
  const names = entries.map(([name]) => `\`${name}\``);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

export function renderDiary(day) {
  const date = day?.date || defaultLocalDate();
  const rng = seededRng(date);
  const edits = Number(day?.edits || 0);
  const commands = Number(day?.commands || 0);
  const errors = Number(day?.errors || 0);
  const tasks = Number(day?.tasks || 0);
  const streak = Number(day?.longestStreak || 0);
  const top = topFiles(day, 5);

  const isEmpty = edits === 0 && commands === 0 && errors === 0 && tasks === 0 && top.length === 0;
  if (isEmpty) {
    const quietLine = pick(rng, [
      'quiet day at the desk, nothing stirred in the editor while nene sipped cold tea.',
      'a quiet day overall, with muka curled up by the warm corner of the monitor.',
      'quiet day today, so nene just kept the workspace tidy and waited for the next session.',
    ]);
    return `# ${date}\n\n${quietLine}\n`;
  }

  const sentences = [];

  const opening = pick(rng, [
    `today brought ${edits} ${edits === 1 ? 'edit' : 'edits'} and ${commands} ${commands === 1 ? 'command' : 'commands'} across the workspace.`,
    `settled in for ${edits} ${edits === 1 ? 'edit' : 'edits'} and ${commands} terminal ${commands === 1 ? 'run' : 'runs'} today.`,
    `logged ${edits} ${edits === 1 ? 'file change' : 'file changes'} alongside ${commands} ${commands === 1 ? 'command' : 'commands'} before wrapping up.`,
  ]);
  sentences.push(opening);

  if (top.length > 0) {
    const fileList = formatFileList(top);
    sentences.push(
      pick(rng, [
        `most of our attention went into ${fileList}.`,
        `spent the bulk of the session orbiting ${fileList}.`,
        `muka left the most tiny footprints across ${fileList}.`,
      ]),
    );
  }

  if (errors > 0) {
    sentences.push(
      pick(rng, [
        `we bumped into ${errors} ${errors === 1 ? 'snag' : 'snags'} along the way, though our best clean run hit ${streak} steps.`,
        `hit ${errors} ${errors === 1 ? 'error' : 'errors'} during the push, with a longest clean streak of ${streak}.`,
      ]),
    );
  } else {
    sentences.push(
      pick(rng, [
        `not a single error tripped us up, peaking at a clean ${streak}-step streak.`,
        `everything stayed green without errors, stretching a tidy ${streak}-step run.`,
      ]),
    );
  }

  const taskLine =
    tasks > 0
      ? pick(rng, [
          `wrapped up ${tasks} ${tasks === 1 ? 'task' : 'tasks'} and left the desk ready for tomorrow.`,
          `closed out ${tasks} ${tasks === 1 ? 'completed turn' : 'completed turns'} before muka finally yawned.`,
        ])
      : pick(rng, [
          'left a few threads warm on the bench for the next sitting.',
          'nene tucked the notes away so we can pick right back up next time.',
        ]);
  sentences.push(taskLine);

  return `# ${date}\n\n${sentences.join(' ')}\n`;
}

export function renderStandupRecap(day) {
  const date = day?.date || defaultLocalDate();
  const edits = Number(day?.edits || 0);
  const commands = Number(day?.commands || 0);
  const tasks = Number(day?.tasks || 0);
  const commits = Number(day?.commits || 0);
  const sprints = Number(day?.sprints || 0);
  const testsPassed = Number(day?.testsPassed || 0);
  const testsFailed = Number(day?.testsFailed || 0);
  const activeMinutes = Number(day?.activeMinutes || 0);
  const top = topFiles(day, 5);

  const hasActivity =
    edits > 0 ||
    commands > 0 ||
    tasks > 0 ||
    commits > 0 ||
    sprints > 0 ||
    testsPassed > 0 ||
    testsFailed > 0 ||
    activeMinutes > 0 ||
    top.length > 0;

  if (!hasActivity) {
    return `standup recap (${date})\n- quiet day at the desk, no recorded activity yet.`;
  }

  const lines = [`standup recap (${date})`];
  const summaryParts = [];
  if (activeMinutes > 0) summaryParts.push(`${activeMinutes}m active`);
  summaryParts.push(`${tasks} ${tasks === 1 ? 'task' : 'tasks'}`);
  summaryParts.push(`${edits} ${edits === 1 ? 'edit' : 'edits'}`);
  summaryParts.push(`${commands} ${commands === 1 ? 'command' : 'commands'}`);
  lines.push(`- ${summaryParts.join(' · ')}`);

  if (top.length > 0) {
    lines.push(`- files: ${top.map(([name]) => name).join(', ')}`);
  }

  const extraParts = [];
  if (commits > 0) extraParts.push(`${commits} ${commits === 1 ? 'commit' : 'commits'}`);
  if (sprints > 0) extraParts.push(`${sprints} ${sprints === 1 ? 'sprint' : 'sprints'}`);
  if (testsPassed > 0 || testsFailed > 0) {
    extraParts.push(`tests ${testsPassed} passed / ${testsFailed} failed`);
  }
  if (extraParts.length > 0) {
    lines.push(`- ${extraParts.join(' · ')}`);
  }

  return lines.join('\n');
}

export const formatDiaryRecap = renderStandupRecap;

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function readDiaryDayFile(filePath, expectedDate) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.date === 'string' &&
      DATE_RE.test(parsed.date) &&
      (!expectedDate || parsed.date === expectedDate)
    ) {
      return {
        ...createEmptyDiaryDay(parsed.date),
        ...parsed,
        files: parsed.files && typeof parsed.files === 'object' ? parsed.files : {},
      };
    }
  } catch {
    // missing or invalid diary json
  }
  return null;
}

export function loadDiaryDay(dataDir, date, _localDate = defaultLocalDate, _now = Date.now()) {
  if (!dataDir || typeof date !== 'string') return null;
  const target = date.trim();
  if (!DATE_RE.test(target)) return null;

  const mem = diaryMemCache.get(dataDir);
  if (mem?.dirty && mem.day?.date === target) {
    return stripTransientDiaryFields(mem.day);
  }

  const diaryDir = path.join(dataDir, DIARY_DIR);
  const fromToday = readDiaryDayFile(path.join(diaryDir, TODAY_FILE), target);
  if (fromToday) return fromToday;

  return readDiaryDayFile(path.join(diaryDir, `${target}.json`), target);
}

export function loadTodayDiary(dataDir, localDate = defaultLocalDate, now = Date.now()) {
  const today = localDate(now);
  if (!dataDir) return createEmptyDiaryDay(today);
  const mem = diaryMemCache.get(dataDir);
  if (mem?.dirty && mem.day) {
    return stripTransientDiaryFields(mem.day);
  }
  const todayPath = path.join(dataDir, DIARY_DIR, TODAY_FILE);
  return readDiaryDayFile(todayPath) || createEmptyDiaryDay(today);
}

const diaryMemCache = new Map();
const DIARY_FLUSH_MS = 1500;

function stripTransientDiaryFields(day) {
  if (!day || typeof day !== 'object') return day;
  const out = { ...day };
  delete out.pendingCmdKind;
  delete out.pendingCmdKinds;
  return out;
}

function writeDiaryTodayNow(dataDir, entry) {
  const todayPath = path.join(dataDir, DIARY_DIR, TODAY_FILE);
  try {
    writeFileAtomic(todayPath, JSON.stringify(stripTransientDiaryFields(entry.day)));
    const st = fs.statSync(todayPath);
    entry.mtimeMs = st.mtimeMs;
    entry.size = st.size;
    entry.dirty = false;
  } catch {
    // fail open
  }
}

export function flushDiary(dataDir) {
  if (dataDir) {
    const entry = diaryMemCache.get(dataDir);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.dirty) writeDiaryTodayNow(dataDir, entry);
    return;
  }
  for (const [dir, entry] of diaryMemCache.entries()) {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.dirty) writeDiaryTodayNow(dir, entry);
  }
}

export function clearDiaryCache() {
  for (const entry of diaryMemCache.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  diaryMemCache.clear();
}

function getCachedToday(dataDir) {
  const todayPath = path.join(dataDir, DIARY_DIR, TODAY_FILE);
  let st = null;
  try {
    st = fs.statSync(todayPath);
  } catch {
    st = null;
  }
  const hit = diaryMemCache.get(dataDir);
  if (hit) {
    if (hit.dirty) return hit;
    if (st && st.mtimeMs === hit.mtimeMs && st.size === hit.size) return hit;
    if (!st && hit.mtimeMs === -1) return hit;
  }
  if (!st) return null;
  const loaded = readDiaryDayFile(todayPath);
  if (!loaded) return null;
  const entry = { day: loaded, mtimeMs: st.mtimeMs, size: st.size, dirty: false, timer: null };
  diaryMemCache.set(dataDir, entry);
  return entry;
}

export function recordDiaryEvent(dataDir, ev, localDate = defaultLocalDate, opts = {}) {
  if (!dataDir || !ev || (ev.kind === 'care' && !isSprintRewardEvent(ev))) return null;
  const ts = typeof ev.ts === 'number' && Number.isFinite(ev.ts) ? ev.ts : Date.now();
  const evDate = localDate(ts);
  const diaryDir = path.join(dataDir, DIARY_DIR);

  const cached = getCachedToday(dataDir);
  let current = cached ? cached.day : null;

  // Only roll forward on a newer local date; ignore stale/out-of-order older events so today.json is never wiped backwards.
  if (current && evDate < current.date) {
    return current;
  }
  let rolled = false;
  if (current && evDate > current.date) {
    rolled = true;
    const archivePath = path.join(diaryDir, `${current.date}.md`);
    const archiveJsonPath = path.join(diaryDir, `${current.date}.json`);
    const cleanPrev = stripTransientDiaryFields(current);
    try {
      writeFileAtomic(archivePath, renderDiary(cleanPrev));
    } catch {
      // fail open if disk is busy
    }
    try {
      writeFileAtomic(archiveJsonPath, JSON.stringify(cleanPrev));
    } catch {
      // fail open if disk is busy
    }
    current = createEmptyDiaryDay(evDate);
  }

  const next = foldDiary(current || createEmptyDiaryDay(evDate), ev, localDate);
  const entry = cached || { day: next, mtimeMs: -1, size: -1, dirty: true, timer: null };
  entry.day = next;
  entry.dirty = true;
  diaryMemCache.set(dataDir, entry);

  const defer = Boolean(opts?.deferFlush) && !rolled && ev.kind !== 'stop';
  if (defer) {
    if (!entry.timer) {
      entry.timer = setTimeout(() => {
        entry.timer = null;
        if (entry.dirty) writeDiaryTodayNow(dataDir, entry);
      }, DIARY_FLUSH_MS);
      entry.timer.unref();
    }
  } else {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    writeDiaryTodayNow(dataDir, entry);
  }
  return next;
}

export function foldDiaryBatch(dataDir, events, localDate = defaultLocalDate) {
  if (!dataDir || !Array.isArray(events) || events.length === 0) return null;
  const existing = getCachedToday(dataDir)?.day || null;
  const existingDate = existing?.date || '';
  const existingLastTs = existing?.lastTs || 0;

  let last = null;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || (ev.kind === 'care' && !isSprintRewardEvent(ev))) continue;
    const evTs = typeof ev.ts === 'number' && Number.isFinite(ev.ts) ? ev.ts : 0;
    // Skip events already folded by another process (e.g. Electron overlay) to avoid double-counting.
    if (existingLastTs > 0 && evTs > 0 && evTs <= existingLastTs && localDate(evTs) === existingDate) {
      continue;
    }
    const isLast = i === events.length - 1;
    last = recordDiaryEvent(dataDir, ev, localDate, { deferFlush: !isLast });
  }
  flushDiary(dataDir);
  return last;
}

export function listDiaryDates(dataDir, localDate = defaultLocalDate, now = Date.now()) {
  const dates = new Set();
  const today = localDate(now);
  dates.add(today);

  if (dataDir) {
    const diaryDir = path.join(dataDir, DIARY_DIR);
    try {
      for (const entry of fs.readdirSync(diaryDir)) {
        const m = /^(\d{4}-\d{2}-\d{2})\.(?:md|json)$/.exec(entry);
        if (m) dates.add(m[1]);
      }
    } catch {
      // diary dir may not exist yet
    }
    const todayData = loadTodayDiary(dataDir, localDate, now);
    if (todayData?.date && DATE_RE.test(todayData.date)) {
      dates.add(todayData.date);
    }
  }

  return Array.from(dates).sort((a, b) => b.localeCompare(a));
}

function shiftLocalDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const shifted = new Date(y, m - 1, d + deltaDays);
  return defaultLocalDate(shifted.getTime());
}

function diaryActivityScore(day) {
  if (!day || typeof day !== 'object') return 0;
  return (
    Number(day.edits || 0) +
    Number(day.commands || 0) +
    Number(day.tasks || 0) +
    Number(day.commits || 0) +
    Number(day.sprints || 0)
  );
}

export function listDiaryRange(dataDir, days = 7, localDate = defaultLocalDate, now = Date.now()) {
  const count = Math.max(1, Math.min(31, Math.floor(Number(days) || 7)));
  const today = localDate(now);
  const items = [];
  let maxActivity = 0;

  for (let offset = count - 1; offset >= 0; offset--) {
    const date = shiftLocalDate(today, -offset);
    const loaded = dataDir ? loadDiaryDay(dataDir, date, localDate, now) : null;
    const day = loaded || createEmptyDiaryDay(date);
    const activity = diaryActivityScore(day);
    if (activity > maxActivity) maxActivity = activity;
    items.push({
      date,
      edits: Number(day.edits || 0),
      commands: Number(day.commands || 0),
      tasks: Number(day.tasks || 0),
      errors: Number(day.errors || 0),
      commits: Number(day.commits || 0),
      sprints: Number(day.sprints || 0),
      testsPassed: Number(day.testsPassed || 0),
      testsFailed: Number(day.testsFailed || 0),
      activeMinutes: Number(day.activeMinutes || 0),
      activity,
    });
  }

  let streak = 0;
  let startIdx = items.length - 1;
  if (startIdx > 0 && items[startIdx].activity === 0 && items[startIdx - 1].activity > 0) {
    startIdx -= 1;
  }
  for (let i = startIdx; i >= 0; i--) {
    if (items[i].activity > 0) streak += 1;
    else break;
  }

  return { days: items, streak, maxActivity };
}

export function getDiaryEntry(dataDir, requestedDate, localDate = defaultLocalDate, now = Date.now()) {
  const today = localDate(now);
  const availableDates = listDiaryDates(dataDir, localDate, now);
  const range = listDiaryRange(dataDir, 7, localDate, now);
  const target =
    typeof requestedDate === 'string' && DATE_RE.test(requestedDate.trim())
      ? requestedDate.trim()
      : today;

  if (dataDir) {
    const todayData = loadTodayDiary(dataDir, localDate, now);
    if (todayData.date === target) {
      return {
        date: target,
        markdown: renderDiary(todayData),
        recap: renderStandupRecap(todayData),
        day: todayData,
        availableDates,
        range,
      };
    }

    const archivedDay = loadDiaryDay(dataDir, target, localDate, now);
    const archivePath = path.join(dataDir, DIARY_DIR, `${target}.md`);
    try {
      const markdown = fs.readFileSync(archivePath, 'utf8');
      return {
        date: target,
        markdown,
        recap: renderStandupRecap(archivedDay || createEmptyDiaryDay(target)),
        day: archivedDay,
        availableDates,
        range,
      };
    } catch {
      // fall through to quiet day entry
    }
  }

  const empty = createEmptyDiaryDay(target);
  return {
    date: target,
    markdown: renderDiary(empty),
    recap: renderStandupRecap(empty),
    day: empty,
    availableDates,
    range,
  };
}


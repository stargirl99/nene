import { getItem, isItemUnlocked } from '../overlay/wardrobe.mjs';
import { addNote, clearDoneNotes, removeNote, toggleNote } from './notes.mjs';
import { parseRemoteWorkspace } from './remote-context.mjs';
import { redact } from './redact.mjs';
import { applyStickersToStats, evaluateStickers } from './stickers.mjs';
import { extractFileTarget, toWorkItem } from './work-items.mjs';

export const MAX_LOG_ENTRIES = 28;
export const MAX_WORK_PER_CONV = 5;
export const MAX_COMMANDS_PER_CONV = 15;
export const MAX_RECENT_FILES = 20;
export const MAX_WORK_CONVS = 12;
export const MAX_COMMAND_CONVS = 12;
export const MAX_TRACKED_CONVS = 32;
export const MAX_SESSIONS = 8;
export const MAX_HOMED_BABIES = 24;
export const CONV_IDLE_SWITCH_MS = 20 * 1000;
export const SUBAGENT_WINDOW_MS = 60 * 1000;

function normalizeWsPath(p) {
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

function countRemainingActiveBabies(babies, excludeId = '') {
  if (!babies || typeof babies !== 'object') return 0;
  let count = 0;
  for (const [id, b] of Object.entries(babies)) {
    if (!b || typeof b !== 'object' || id === excludeId) continue;
    if (b.recalled) continue;
    if (b.phase === 'returning' || b.phase === 'home' || b.phase === 'done') continue;
    if (b.workerStatus === 'done' || b.workerStatus === 'killed') continue;
    if ((b.role === 'monitor' || b.role === 'narrator') && b.workerStatus === 'waiting') continue;
    count += 1;
  }
  return count;
}

function recordSessionMeta(next, conv, ev, ts) {
  if (!conv) return;
  next.sessions = next.sessions || {};
  const prev = next.sessions[conv] || {};
  const updated = {
    ws: ev.ws || prev.ws || '',
    transcript: ev.transcript || prev.transcript || '',
    lastModel: (typeof ev.model === 'string' && ev.model) || prev.lastModel || '',
    lastPrompt: ev.prompt || prev.lastPrompt || '',
    lastActivityAt: ts,
  };
  delete next.sessions[conv];
  next.sessions[conv] = updated;
  const keys = Object.keys(next.sessions);
  while (keys.length > MAX_SESSIONS) {
    const victim = keys.find((k) => k !== next.activeConv);
    if (!victim) break;
    delete next.sessions[victim];
    keys.splice(keys.indexOf(victim), 1);
  }
}

export const SNACKS = {
  pocky: {
    id: 'pocky',
    label: 'Biscuit Sticks',
    cost: 0,
    energy: 12,
    affection: 14,
    xp: 12,
    line: 'crunch crunch. muka claimed the smallest piece.',
  },
  leaf: {
    id: 'leaf',
    label: 'Crisp Berry Leaf',
    cost: 4,
    energy: 14,
    affection: 18,
    xp: 16,
    line: 'muka did a little happy wiggle around the leaf!',
  },
  matcha: {
    id: 'matcha',
    label: 'Warm Matcha',
    cost: 6,
    energy: 18,
    affection: 8,
    xp: 12,
    line: 'mm, warm matcha... muka is sniffing the steam.',
  },
  espresso: {
    id: 'espresso',
    label: 'Late-Night Espresso',
    cost: 10,
    energy: 30,
    affection: 5,
    xp: 15,
    line: 'fresh caffeine acquired. ready for another refactor.',
  },
  boba: {
    id: 'boba',
    label: 'Brown Sugar Boba',
    cost: 12,
    energy: 22,
    affection: 18,
    xp: 18,
    line: 'brown sugar boba... easily the best treat.',
  },
  ramen: {
    id: 'ramen',
    label: 'Midnight Ramen',
    cost: 16,
    energy: 42,
    affection: 16,
    xp: 22,
    line: 'steaming midnight ramen! full recharge.',
  },
};

export const TOOL_DAILY_CAP = 80;

export const STAR_REWARDS = {
  TASK_BASE: 12,
  TASK_STREAK_STEP: 2,
  TASK_STREAK_CAP: 10,
  TOOL: 1,
  TOOL_DAILY_CAP,
  ERROR_SURVIVED: 3,
  PET: 3,
  PET_DAILY_CAP: 30,
  PLAY: 4,
  PLAY_DAILY_CAP: 24,
  CHECKIN_BASE: 30,
  CHECKIN_STREAK_STEP: 5,
  CHECKIN_STREAK_CAP: 25,
  SPRINT: 40,
  STRETCH: 15,
  COMEBACK: 15,
};

export const PET_STATES = [
  'idle',
  'thinking',
  'reading',
  'analyzing',
  'coding',
  'running',
  'browsing',
  'delegating',
  'error',
  'celebrating',
  'sleeping',
];

export const ACTIVE_TASK_STATES = new Set([
  'thinking',
  'reading',
  'analyzing',
  'coding',
  'running',
  'browsing',
  'delegating',
  'error',
]);

export const PET_NENE_LINES = [
  'nene gave a soft nod and pulled her sleeves tighter.',
  'thanks... late-night debugging feels easier with company.',
  'headpat accepted. focus restored slightly.',
  'nene smiles warmly while muka watches from her shoulder.',
];

export const PET_MUKA_LINES = [
  'muka wiggled all its tiny legs in a happy wave!',
  'muka did a proud little antenna twitch.',
  'gentle tickles! muka curled happily around your cursor.',
  'muka chirped softly and scurried a little faster.',
];

const NON_SPAWN_SWARM_RE = /^(?:swarm_wait|read_board|post_message)$/i;
const SPAWN_TOOL_RE = /^(?:invoke_subagent|browser_subagent|run_workflow|swarm)$/i;

function baseToolName(tool) {
  return String(tool || '')
    .trim()
    .replace(/^[^:]+:/, '');
}

export function isSpawnToolEvent(tool, args) {
  const base = baseToolName(tool);
  if (!base || NON_SPAWN_SWARM_RE.test(base)) return false;
  if (!SPAWN_TOOL_RE.test(base)) return false;
  if (/^swarm$/i.test(base)) {
    const action = typeof args?.action === 'string' ? args.action.toLowerCase() : '';
    return action === 'add';
  }
  return true;
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function xpForLevel(level) {
  return Math.round(100 * Math.pow(1.28, Math.max(0, level - 1)));
}

function grantXpMutable(stats, amount) {
  stats.xp = (stats.xp || 0) + amount;
  let leveledUp = false;
  while (stats.xp >= xpForLevel(stats.level || 1)) {
    stats.xp -= xpForLevel(stats.level || 1);
    stats.level = (stats.level || 1) + 1;
    leveledUp = true;
  }
  return leveledUp;
}

function localDayKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function grantStarsMutable(stats, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return 0;
  const cur = Number.isFinite(stats.stars) ? Math.max(0, Math.floor(stats.stars)) : 50;
  stats.stars = cur + n;
  return n;
}

function localHourIfReal(ts) {
  // Ignore synthetic low-epoch test timestamps so time-of-day stickers stay timezone-deterministic.
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < 1_000_000_000_000) return undefined;
  return new Date(ts).getHours();
}

function evaluateAndApplyStickers(next, ts, ctx = {}) {
  const evalRes = evaluateStickers({ stats: next.stats, ctx });
  if (!evalRes.newlyEarned.length) return;
  next.stats = applyStickersToStats(next.stats, evalRes);
  for (const sticker of evalRes.newlyEarned) {
    pushLog(next, {
      id: `sticker-${sticker.id}-${ts}`,
      ts,
      state: 'celebrating',
      event: 'Sticker',
      tool: '',
      detail: `earned sticker: ${sticker.label} (+${sticker.bonus} stars)`,
    });
  }
}

function extractShortTarget(args) {
  if (!args || typeof args !== 'object') return '';
  const pathVal = args.Path || args.path || args.TargetFile || args.AbsolutePath || args.DirectoryPath;
  if (typeof pathVal === 'string' && pathVal.trim()) {
    const clean = pathVal.replace(/\\/g, '/').split('/').filter(Boolean);
    return clean.slice(-2).join('/') || pathVal;
  }
  const cmd = args.CommandLine || args.command;
  if (typeof cmd === 'string' && cmd.trim()) {
    const safeCmd = redact(cmd.trim()).text;
    const first = safeCmd.split(/\r?\n/)[0];
    return first.length > 38 ? `${first.slice(0, 38)}...` : first;
  }
  const q = args.toolSummary || args.focus || args.query || args.Query || args.Role || args.TypeName;
  if (typeof q === 'string' && q.trim()) {
    const safeQ = redact(q.trim()).text;
    return safeQ.length > 38 ? `${safeQ.slice(0, 38)}...` : safeQ;
  }
  return '';
}

export function classifyTool(toolName = '', args = {}) {
  const name = baseToolName(toolName).toLowerCase();
  const shortTarget = extractShortTarget(args);

  if (!name) {
    return {
      state: 'thinking',
      detail: 'thinking through the next move',
      reason: 'weighing the options before picking the next tool.',
    };
  }

  if (name === 'update_focus' && typeof args?.focus === 'string') {
    const safeFocus = redact(args.focus).text;
    return {
      state: 'thinking',
      detail: safeFocus,
      reason: `shifting focus: ${safeFocus.toLowerCase()}.`,
    };
  }

  if (name === 'swarm_wait') {
    return {
      state: 'thinking',
      detail: 'listening on swarm board',
      reason: 'waiting for swarm workers to report back on the board.',
    };
  }

  if (name === 'post_message' || name === 'read_board') {
    return {
      state: 'delegating',
      detail: name === 'post_message' ? 'posting to swarm board' : 'reading swarm board',
      reason:
        name === 'post_message'
          ? 'sharing an update with the swarm on the message board.'
          : 'checking the latest swarm updates from the board.',
    };
  }

  if (
    name.includes('write_file') ||
    name.includes('edit_file') ||
    name.includes('replace_file') ||
    name.includes('multi_replace') ||
    name.includes('write_to_file')
  ) {
    return {
      state: 'coding',
      detail: shortTarget ? `editing ${shortTarget}` : 'writing code',
      reason: shortTarget
        ? `updating ${shortTarget} with the new implementation.`
        : 'writing code changes directly into the workspace.',
    };
  }

  if (
    name.includes('read_file') ||
    name.includes('view_file') ||
    name.includes('view_code')
  ) {
    return {
      state: 'reading',
      detail: shortTarget ? `reading ${shortTarget}` : 'reading files',
      reason: shortTarget
        ? `checking ${shortTarget} to verify context before making changes.`
        : 'reading project files to understand how things fit together.',
    };
  }

  if (
    name.includes('grep') ||
    name.includes('find_by_name') ||
    name.includes('list_dir') ||
    name.includes('search_web') ||
    name.includes('search_marketplace') ||
    name.includes('view_file_outline') ||
    name.includes('analyze')
  ) {
    return {
      state: 'analyzing',
      detail: shortTarget ? `analyzing ${shortTarget}` : 'scanning & analyzing',
      reason: shortTarget
        ? `searching for ${shortTarget} so we don't miss any references.`
        : 'scanning the codebase to map out where everything lives.',
    };
  }

  if (
    name.includes('subagent') ||
    name === 'swarm' ||
    name.includes('run_workflow') ||
    name.includes('send_message')
  ) {
    return {
      state: 'delegating',
      detail: shortTarget ? `coordinating ${shortTarget}` : 'coordinating helper agents',
      reason: shortTarget
        ? `handing off a slice to ${shortTarget} so we can work in parallel.`
        : 'coordinating with a helper subagent.',
    };
  }

  if (
    name.includes('run_command') ||
    name.includes('command_status') ||
    name.includes('manage_task') ||
    name.includes('send_command')
  ) {
    const summary =
      typeof args?.toolSummary === 'string' && args.toolSummary.trim()
        ? redact(args.toolSummary.trim()).text
        : '';
    return {
      state: 'running',
      detail: shortTarget ? `running ${shortTarget}` : 'running terminal command',
      reason: summary
        ? `${summary.toLowerCase()} to make sure everything builds and behaves cleanly.`
        : shortTarget
          ? `running "${shortTarget}" in the shell to verify the result.`
          : 'executing a terminal command to build or verify.',
    };
  }

  if (
    name.includes('browser') ||
    name.includes('read_url') ||
    name.includes('open_url')
  ) {
    return {
      state: 'browsing',
      detail: shortTarget ? `browsing ${shortTarget}` : 'exploring the web',
      reason: shortTarget
        ? `checking ${shortTarget} in the browser.`
        : 'inspecting live web output.',
    };
  }

  if (name === 'call_mcp_tool') {
    const mcpTool = String(args?.ToolName || '').toLowerCase();
    const mcpServer = String(args?.ServerName || '').toLowerCase();
    if (mcpServer.includes('muka') || mcpTool.includes('pet')) {
      return {
        state: 'celebrating',
        detail: 'checking in on nene & muka!',
        reason: 'popping open our little desk corner.',
      };
    }
    return {
      state: 'analyzing',
      detail: mcpTool ? `calling ${mcpTool}` : 'calling MCP tool',
      reason: mcpTool ? `invoking MCP tool ${mcpTool}.` : 'calling a connected MCP server.',
    };
  }

  if (name.includes('muka') || name.includes('pet')) {
    return {
      state: 'celebrating',
      detail: 'checking in on nene & muka!',
      reason: 'saying hi to nene & muka!',
    };
  }

  return {
    state: 'analyzing',
    detail: shortTarget ? `${name}: ${shortTarget}` : `using ${name}`,
    reason: `running ${name} to gather the next piece of context.`,
  };
}

function pushLog(next, entry) {
  next.log = [entry, ...(next.log || [])].slice(0, MAX_LOG_ENTRIES);
}

function pushRecentFile(next, entry) {
  if (!entry || !entry.fullPath) return;
  const prev = Array.isArray(next.recentFiles) ? next.recentFiles : [];
  const filtered = prev.filter(
    (item) => !(item && item.fullPath === entry.fullPath && item.kind === entry.kind)
  );
  next.recentFiles = [entry, ...filtered].slice(0, MAX_RECENT_FILES);
}

function reduceCare(next, ev) {
  const ts = typeof ev.ts === 'number' ? ev.ts : next.lastActivityAt;
  const care = ev.care || {};
  const action = care.action;

  if (action === 'preview') {
    const req = typeof care.state === 'string' ? care.state.trim() : '';
    next.previewState = req && PET_STATES.includes(req) ? req : null;
    return next;
  }

  if (action === 'baby_link') {
    const childId = typeof care.childId === 'string' ? care.childId.trim() : '';
    if (!childId) return next;
    const label = typeof care.label === 'string' ? redact(care.label.trim()).text.slice(0, 32) : '';
    const parent = typeof care.parent === 'string' ? care.parent : next.activeConv || '';
    const parentTranscript =
      typeof care.parentTranscript === 'string' ? care.parentTranscript : next.transcriptPath || '';
    next.babies = next.babies || {};
    const existing = next.babies[childId];
    if (!existing) {
      next.babies[childId] = {
        id: childId,
        label: label || 'Helper',
        role: typeof care.role === 'string' && care.role.trim() ? care.role.trim() : 'helper',
        kind: care.kind === 'swarm' ? 'swarm' : 'subagent',
        ...(typeof care.model === 'string' && care.model ? { model: care.model } : {}),
        parent,
        parentTranscript,
        phase: 'hatch',
        state: typeof care.state === 'string' && care.state ? care.state : 'thinking',
        workerStatus: typeof care.workerStatus === 'string' ? care.workerStatus : 'working',
        ...(typeof care.detail === 'string' && care.detail ? { detail: redact(care.detail).text.slice(0, 64) } : {}),
        spawnedAt: ts,
      };
      next.children = next.children || {};
      if (parent) next.children[childId] = parent;
    } else {
      if (label) existing.label = label;
      if (typeof care.role === 'string' && care.role.trim()) existing.role = care.role.trim();
      if (care.kind === 'swarm' || care.kind === 'subagent') existing.kind = care.kind;
      if (typeof care.model === 'string' && care.model) existing.model = care.model;
      if (typeof care.state === 'string' && care.state) existing.state = care.state;
      if (typeof care.workerStatus === 'string' && care.workerStatus) existing.workerStatus = care.workerStatus;
      if (typeof care.detail === 'string' && care.detail) existing.detail = redact(care.detail).text.slice(0, 64);
      if (parent && !existing.parent) existing.parent = parent;
      if (parentTranscript && !existing.parentTranscript) existing.parentTranscript = parentTranscript;
    }
    return next;
  }

  if (action === 'baby_returning' || action === 'baby_return') {
    const childId = typeof care.childId === 'string' ? care.childId.trim() : '';
    if (childId && next.babies?.[childId] && next.babies[childId].phase !== 'home') {
      const isErr = care.resultStatus === 'error' || Boolean(care.error);
      const baby = next.babies[childId];
      baby.phase = 'returning';
      baby.workerStatus = 'done';
      baby.state = isErr ? 'error' : 'celebrating';
      baby.resultStatus = isErr ? 'error' : 'ok';
      baby.returningAt = ts;
      next.lastWorkerEvent = {
        id: childId,
        label: baby.label || 'Helper',
        role: baby.role || 'helper',
        kind: baby.kind || 'subagent',
        status: isErr ? 'error' : 'done',
        remainingWorkers: countRemainingActiveBabies(next.babies, childId),
        ts,
      };
    }
    return next;
  }

  if (action === 'baby_home') {
    const childId = typeof care.childId === 'string' ? care.childId.trim() : '';
    if (childId) {
      if (next.babies?.[childId]) {
        delete next.babies[childId];
      }
      next.homedBabies = next.homedBabies || {};
      delete next.homedBabies[childId];
      next.homedBabies[childId] = ts;
      const homedKeys = Object.keys(next.homedBabies);
      while (homedKeys.length > MAX_HOMED_BABIES) {
        delete next.homedBabies[homedKeys.shift()];
      }
    }
    return next;
  }

  if (action === 'add_note') {
    const res = addNote(next.notes, care.text, { now: ts, id: care.id });
    if (!res.ok) {
      if (res.error) {
        next.reaction = { kind: 'pet', text: res.error, ts };
      }
      return next;
    }
    next.notes = res.notes;
    next.lastActivityAt = ts;
    next.reaction = { kind: 'pet', text: `pinned: ${res.note.text}`, ts };
    pushLog(next, {
      id: `note-add-${res.note.id}-${ts}`,
      ts,
      state: 'idle',
      event: 'Note',
      tool: '',
      detail: `pinned note: ${res.note.text}`,
    });
    return next;
  }

  if (action === 'toggle_note') {
    const res = toggleNote(next.notes, care.id, { now: ts, dailyStars: next.noteDailyStars });
    if (!res.ok) return next;
    next.notes = res.notes;
    next.noteDailyStars = res.dailyStars;
    next.lastActivityAt = ts;
    if (res.becameDone) {
      next.stats.notesCompleted = (next.stats.notesCompleted || 0) + 1;
      if (res.starsAwarded > 0) {
        grantStarsMutable(next.stats, res.starsAwarded);
      }
      next.reaction = {
        kind: 'snack',
        text:
          res.starsAwarded > 0
            ? `checked off "${res.note.text}" (+${res.starsAwarded} stars)`
            : `checked off "${res.note.text}"`,
        ts,
      };
      pushLog(next, {
        id: `note-done-${res.note.id}-${ts}`,
        ts,
        state: 'celebrating',
        event: 'Note',
        tool: '',
        detail:
          res.starsAwarded > 0
            ? `checked off note (+${res.starsAwarded} stars)`
            : `checked off note: ${res.note.text}`,
      });
      evaluateAndApplyStickers(next, ts);
    }
    return next;
  }

  if (action === 'remove_note') {
    const res = removeNote(next.notes, care.id);
    if (res.ok) {
      next.notes = res.notes;
      next.lastActivityAt = ts;
    }
    return next;
  }

  if (action === 'clear_done_notes') {
    next.notes = clearDoneNotes(next.notes);
    next.lastActivityAt = ts;
    return next;
  }

  if (action === 'note') {
    const text = typeof care.text === 'string' ? redact(care.text.trim()).text.slice(0, 120) : '';
    if (text) {
      next.reaction = { kind: 'pet', text, ts };
      next.lastActivityAt = ts;
    }
    return next;
  }

  if (action === 'checkin') {
    const today = typeof care.date === 'string' && care.date ? care.date : localDayKey(ts);
    if (next.stats.lastCheckinDate === today) return next;
    const streakDays = Math.max(0, Math.floor(Number(care.streakDays) || 0));
    const bonus = Math.min(
      STAR_REWARDS.CHECKIN_STREAK_CAP,
      Math.max(0, streakDays - 1) * STAR_REWARDS.CHECKIN_STREAK_STEP
    );
    const earned = grantStarsMutable(next.stats, STAR_REWARDS.CHECKIN_BASE + bonus);
    next.stats.lastCheckinDate = today;
    next.stats.checkinStreak = Math.max(next.stats.checkinStreak || 0, streakDays);
    pushLog(next, {
      id: `checkin-${today}`,
      ts,
      state: 'celebrating',
      event: 'CheckIn',
      tool: '',
      detail: `daily check-in (+${earned} stars)`,
    });
    evaluateAndApplyStickers(next, ts);
    return next;
  }

  if (action === 'reward') {
    const kind = typeof care.kind === 'string' ? care.kind : '';
    const today = localDayKey(ts);
    let earned = 0;
    let label = '';
    if (kind === 'sprint') {
      earned = grantStarsMutable(next.stats, STAR_REWARDS.SPRINT);
      grantXpMutable(next.stats, 25);
      next.stats.sprintsCompleted = (next.stats.sprintsCompleted || 0) + 1;
      label = `focus sprint done (+${earned} stars)`;
    } else if (kind === 'stretch') {
      earned = grantStarsMutable(next.stats, STAR_REWARDS.STRETCH);
      next.stats.energy = clamp((Number.isFinite(next.stats.energy) ? next.stats.energy : 70) + 10, 0, 100);
      label = `stretch break (+${earned} stars)`;
    } else if (kind === 'comeback') {
      earned = grantStarsMutable(next.stats, STAR_REWARDS.COMEBACK);
      next.stats.comebacks = (next.stats.comebacks || 0) + 1;
      label = `green comeback (+${earned} stars)`;
    } else if (kind === 'play') {
      if (next.stats.playStarsDay !== today) {
        next.stats.playStarsDay = today;
        next.stats.playStarsToday = 0;
      }
      const room = Math.max(0, STAR_REWARDS.PLAY_DAILY_CAP - (next.stats.playStarsToday || 0));
      const grant = Math.min(STAR_REWARDS.PLAY, room);
      if (grant > 0) {
        earned = grantStarsMutable(next.stats, grant);
        next.stats.playStarsToday = (next.stats.playStarsToday || 0) + earned;
        label = `played with muka (+${earned} stars)`;
      }
    }
    if (earned > 0) {
      next.lastActivityAt = ts;
      pushLog(next, {
        id: `reward-${kind}-${ts}`,
        ts,
        state: 'celebrating',
        event: 'Reward',
        tool: '',
        detail: label,
      });
    }
    evaluateAndApplyStickers(next, ts, { comeback: kind === 'comeback' });
    return next;
  }

  if (action === 'buy_item') {
    const itemId = typeof care.itemId === 'string' ? care.itemId.trim() : '';
    const item = getItem(itemId);
    if (!item) return next;
    const owned = Array.isArray(next.stats.ownedItems) ? next.stats.ownedItems : [];
    if (isItemUnlocked(item, next.stats.level || 1, owned)) {
      return next;
    }
    const balance = Number.isFinite(next.stats.stars) ? next.stats.stars : 0;
    const price = Number.isFinite(item.price) ? item.price : 0;
    if (balance < price) {
      next.reaction = {
        kind: 'pet',
        text: `need ${price} stars for ${item.label.toLowerCase()} (have ${balance})`,
        ts,
      };
      return next;
    }
    next.stats.stars = balance - price;
    next.stats.ownedItems = [...owned, item.id];
    next.stats.affection = clamp((next.stats.affection || 70) + 6, 0, 100);
    next.lastActivityAt = ts;
    next.reaction = {
      kind: 'snack',
      text: `unlocked ${item.label.toLowerCase()}!`,
      ts,
    };
    pushLog(next, {
      id: `buy-${item.id}-${ts}`,
      ts,
      state: 'celebrating',
      event: 'Shop',
      tool: '',
      detail: `bought ${item.label.toLowerCase()} (-${price} stars)`,
    });
    evaluateAndApplyStickers(next, ts);
    return next;
  }

  if (action === 'pet_nene' || action === 'pet_muka') {
    const isMuka = action === 'pet_muka';
    const lines = isMuka ? PET_MUKA_LINES : PET_NENE_LINES;
    const line = lines[(next.stats.pats || 0) % lines.length];

    next.stats.pats = (next.stats.pats || 0) + 1;
    next.stats.affection = clamp((next.stats.affection || 70) + (isMuka ? 6 : 5), 0, 100);
    const curEnergy = Number.isFinite(next.stats.energy) ? next.stats.energy : 70;
    next.stats.energy = clamp(curEnergy <= 20 ? Math.max(curEnergy + 12, 32) : curEnergy + 4, 0, 100);
    next.stats.lastDecayAt = ts;
    const leveledUp = grantXpMutable(next.stats, 8);

    const today = localDayKey(ts);
    if (next.stats.petStarsDay !== today) {
      next.stats.petStarsDay = today;
      next.stats.petStarsToday = 0;
    }
    const petRoom = Math.max(0, STAR_REWARDS.PET_DAILY_CAP - (next.stats.petStarsToday || 0));
    const petStars = Math.min(STAR_REWARDS.PET, petRoom);
    if (petStars > 0) {
      grantStarsMutable(next.stats, petStars);
      next.stats.petStarsToday = (next.stats.petStarsToday || 0) + petStars;
    }

    next.lastActivityAt = ts;
    if (next.liveState === 'sleeping') {
      next.liveState = 'idle';
      next.liveDetail = 'woke up from a cozy headpat';
      next.liveUpdatedAt = ts;
    }

    next.reaction = {
      kind: isMuka ? 'muka' : 'pet',
      text: leveledUp ? `level ${next.stats.level} reached! ${line}` : line,
      ts,
    };

    pushLog(next, {
      id: `pet-${ts}-${next.stats.pats}`,
      ts,
      state: 'celebrating',
      event: 'Care',
      tool: '',
      detail: isMuka ? 'tickled muka (+mood, +xp)' : 'petted nene (+mood, +xp)',
    });
    evaluateAndApplyStickers(next, ts);
    return next;
  }

  if (action === 'feed') {
    const snack = SNACKS[care.snack] || SNACKS.matcha;
    const cost = Number.isFinite(snack.cost) ? snack.cost : 0;
    const balance = Number.isFinite(next.stats.stars) ? next.stats.stars : 0;
    if (cost > 0 && balance < cost) {
      next.reaction = {
        kind: 'pet',
        text: `need ${cost} stars for ${snack.label.toLowerCase()} (have ${balance})`,
        ts,
      };
      return next;
    }
    if (cost > 0) {
      next.stats.stars = balance - cost;
    }
    next.stats.snacks = (next.stats.snacks || 0) + 1;
    const tried = Array.isArray(next.stats.snacksTried) ? next.stats.snacksTried : [];
    if (!tried.includes(snack.id)) {
      next.stats.snacksTried = [...tried, snack.id];
    }
    next.stats.energy = clamp((next.stats.energy || 70) + snack.energy, 0, 100);
    next.stats.affection = clamp((next.stats.affection || 70) + snack.affection, 0, 100);
    next.stats.lastDecayAt = ts;
    const leveledUp = grantXpMutable(next.stats, snack.xp);

    next.lastActivityAt = ts;
    if (next.liveState === 'sleeping') {
      next.liveState = 'idle';
      next.liveDetail = `woke up for ${snack.label.toLowerCase()}`;
      next.liveUpdatedAt = ts;
    }

    next.reaction = {
      kind: 'snack',
      text: leveledUp ? `level ${next.stats.level}! ${snack.line}` : snack.line,
      ts,
    };

    pushLog(next, {
      id: `feed-${ts}-${next.stats.snacks}`,
      ts,
      state: 'celebrating',
      event: 'Snack',
      tool: '',
      detail: `tossed ${snack.label.toLowerCase()} (+${snack.energy} energy)`,
    });
    evaluateAndApplyStickers(next, ts);
    return next;
  }

  return next;
}

const EXIT_CODE_ERR_RE = /exit(?:ed)?\s+(?:with\s+)?(?:code\s+)?(\d+)/i;

function applyEditLine(obj, ev) {
  if (!obj || typeof obj !== 'object') return obj;
  const hint = ev?.editLine;
  if (typeof hint === 'number' && Number.isFinite(hint) && hint > 1 && (obj.line || 1) <= 1) {
    return { ...obj, line: Math.floor(hint) };
  }
  return obj;
}

function parseExitCodeFromError(errText) {
  if (!errText) return undefined;
  const m = String(errText).match(EXIT_CODE_ERR_RE);
  return m ? Number(m[1]) : undefined;
}

function reduceInPlace(next, ev) {
  if (!ev || typeof ev !== 'object') return next;
  next.children = next.children || {};
  next.babies = next.babies || {};
  next.lastSpawnAt = next.lastSpawnAt || {};
  next.sessions = next.sessions || {};
  next.homedBabies = next.homedBabies || {};
  next.work = next.work || {};
  next.commands = next.commands || {};
  next.notes = Array.isArray(next.notes) ? next.notes : [];
  next.turnDots = Array.isArray(next.turnDots) ? next.turnDots : [];

  if (ev.kind === 'care') {
    return reduceCare(next, ev);
  }

  const ts = typeof ev.ts === 'number' ? ev.ts : next.lastActivityAt;
  const conv = typeof ev.conv === 'string' ? ev.conv : '';

  if (ev.kind === 'tool_pre' && conv && isSpawnToolEvent(ev.tool, ev.args)) {
    delete next.lastSpawnAt[conv];
    next.lastSpawnAt[conv] = ts;
    const spawnKeys = Object.keys(next.lastSpawnAt);
    if (spawnKeys.length > MAX_TRACKED_CONVS) {
      delete next.lastSpawnAt[spawnKeys[0]];
    }
  }

  // Decide whether this event owns liveState (root conversation focus rule).
  let ownsLive = true;
  let isChildConv = false;
  let switchedConv = false;
  if (conv) {
    if (!next.activeConv) {
      next.activeConv = conv;
      recordSessionMeta(next, conv, ev, ts);
    } else if (conv !== next.activeConv) {
      const activeSpawnAt = next.lastSpawnAt[next.activeConv] || 0;
      const evWs = normalizeWsPath(ev.ws);
      const curWs = normalizeWsPath(next.workspacePath);
      const hasDifferentWs = Boolean(evWs && curWs && evWs !== curWs);
      const isKnownChild = Boolean(next.children[conv]) && !hasDifferentWs;
      const isKnownRoot = Boolean(next.sessions[conv]) && !next.children[conv];
      const isFreshRootTurn = ev.kind === 'session';
      const looksLikeSubagent =
        !hasDifferentWs &&
        !isKnownRoot &&
        !isFreshRootTurn &&
        activeSpawnAt > 0 &&
        ts - activeSpawnAt <= SUBAGENT_WINDOW_MS;

      if (isKnownChild || looksLikeSubagent) {
        if (!next.children[conv]) {
          next.children[conv] = next.activeConv;
          const childKeys = Object.keys(next.children);
          if (childKeys.length > MAX_TRACKED_CONVS) {
            delete next.children[childKeys[0]];
          }
        }
        ownsLive = false;
        isChildConv = true;
      } else {
        recordSessionMeta(next, conv, ev, ts);
        const isExplicitNewTurn =
          ev.kind === 'session' || (ev.kind === 'invoke' && Number(ev.inv || 0) === 0);
        const activeIdle = !ACTIVE_TASK_STATES.has(next.liveState);
        if (isExplicitNewTurn || activeIdle || ts - (next.activeConvUpdatedAt || 0) >= CONV_IDLE_SWITCH_MS) {
          next.activeConv = conv;
          switchedConv = true;
        } else {
          ownsLive = false;
        }
      }
    } else {
      recordSessionMeta(next, conv, ev, ts);
    }
  }

  // Child conversation events update their baby entry and toolsObserved (P1 contract) without stealing liveState, work, or root error streak.
  if (isChildConv) {
    if (ev.kind === 'tool_pre') {
      next.stats.toolsObserved = (next.stats.toolsObserved || 0) + 1;
      if (conv && next.babies[conv]) {
        next.babies[conv].state = classifyTool(ev.tool || '', ev.args || {}).state;
        if (next.babies[conv].phase === 'hatch') next.babies[conv].phase = 'away';
      }
    } else if (ev.kind === 'tool_post' && typeof ev.error === 'string' && ev.error.trim()) {
      if (conv && next.babies[conv]) {
        next.babies[conv].state = 'error';
      }
    } else if (ev.kind === 'stop') {
      const isErr = Boolean(ev.error || ev.reason === 'ERROR' || ev.status === 'error');
      const baby = conv ? next.babies[conv] : null;
      if (baby) {
        baby.phase = 'returning';
        baby.workerStatus = 'done';
        baby.state = isErr ? 'error' : 'celebrating';
        baby.resultStatus = isErr ? 'error' : 'ok';
        baby.returningAt = ts;
      }
      if (conv) {
        next.lastWorkerEvent = {
          id: conv,
          label: baby?.label || 'Helper',
          role: baby?.role || 'helper',
          kind: baby?.kind || 'subagent',
          status: isErr ? 'error' : 'done',
          remainingWorkers: countRemainingActiveBabies(next.babies, conv),
          ts,
        };
      }
    }
    next.lastActivityAt = ts;
    return next;
  }

  if (ownsLive) {
    if (switchedConv) {
      next.turnDots = [];
      next.pendingRunCmdAt = 0;
      next.turnStartedAt = 0;
      next.parentTurnWaitingTeam = false;
      next.lastStopFullyIdle = null;
      next.lastStopReason = '';
    }
    next.activeConvUpdatedAt = ts;
    if (ev.transcript) next.transcriptPath = ev.transcript;
    if (ev.prompt) next.lastUserInput = ev.prompt;
    if (ev.ws) next.workspacePath = ev.ws;
    if (typeof ev.model === 'string' && ev.model) next.activeModel = ev.model;
    const remoteWs = parseRemoteWorkspace(ev.ws || next.workspacePath || '', {
      forceRemote: Boolean(ev.remote),
      remoteHost: ev.remoteHost || '',
    });
    if (ev.remote || remoteWs.isRemote) {
      next.remote = {
        active: true,
        source: ev.remoteSource || 'hook',
        host: ev.remoteHost || remoteWs.host || '',
        updatedAt: ts,
      };
    } else if (ev.kind === 'session' || (ev.kind === 'invoke' && ev.ws && !remoteWs.isRemote)) {
      next.remote = null;
    }
  }

  let nextState = next.liveState;
  let nextDetail = next.liveDetail;
  let nextReasoning = next.liveReasoning || '';
  let nextTool = '';
  let nextFile = next.liveFile || null;
  let logFileTarget = null;
  let shouldLog = false;
  let logEvent = ev.kind;

  if (ev.kind === 'session') {
    nextState = 'idle';
    nextDetail = 'new conversation started — kettle is warm';
    nextReasoning = '';
    nextFile = null;
    if (ownsLive) {
      next.turnDots = [];
      next.turnStartedAt = 0;
      next.pendingRunCmdAt = 0;
      next.parentTurnWaitingTeam = false;
      next.lastStopFullyIdle = null;
      next.lastStopReason = '';
    }
    logEvent = 'SessionStart';
    shouldLog = true;
  } else if (ev.kind === 'invoke') {
    const inv = Number(ev.inv || 0);
    nextState = 'thinking';
    if (ownsLive) {
      next.pendingRunCmdAt = 0;
      next.parentTurnWaitingTeam = false;
      next.lastStopFullyIdle = null;
      next.lastStopReason = '';
      if (inv === 0) {
        next.turnDots = [];
        next.turnStartedAt = ts;
      } else if (!next.turnStartedAt) {
        next.turnStartedAt = ts;
      }
    }
    if (inv === 0) {
      nextFile = null;
      nextDetail = 'locking in on your prompt...';
      const safePrompt = ev.prompt ? redact(ev.prompt).text.slice(0, 120) : '';
      nextReasoning = safePrompt
        ? `unpacking your request ("${safePrompt}") and planning the approach.`
        : 'reading your prompt and mapping out the cleanest plan.';
    } else {
      nextDetail = `reasoning through step ${inv + 1}...`;
      nextReasoning = `reviewing the tool output and deciding the next step (#${inv + 1}).`;
    }
    logEvent = 'PreInvocation';
    shouldLog = inv === 0;
  } else if (ev.kind === 'tool_pre') {
    const toolName = ev.tool || '';
    const toolArgs = ev.args || {};
    const classified = classifyTool(toolName, toolArgs);
    nextState = classified.state;
    nextDetail = classified.detail;
    nextReasoning = classified.reason || classified.detail;
    nextTool = toolName;
    next.stats.toolsObserved = (next.stats.toolsObserved || 0) + 1;
    if (classified.state === 'reading') {
      next.stats.reads = (next.stats.reads || 0) + 1;
    }
    if (isSpawnToolEvent(toolName, toolArgs)) {
      next.stats.subagentsSpawned = (next.stats.subagentsSpawned || 0) + 1;
    }
    next.stats.energy = clamp((next.stats.energy || 80) - 1, 15, 100);
    next.stats.lastDecayAt = ts;
    grantXpMutable(next.stats, 3);
    const toolToday = localDayKey(ts);
    if (next.stats.toolStarsDay !== toolToday) {
      next.stats.toolStarsDay = toolToday;
      next.stats.toolStarsToday = 0;
    }
    const toolRoom = Math.max(0, STAR_REWARDS.TOOL_DAILY_CAP - (next.stats.toolStarsToday || 0));
    const toolStars = Math.min(STAR_REWARDS.TOOL, toolRoom);
    if (toolStars > 0) {
      grantStarsMutable(next.stats, toolStars);
      next.stats.toolStarsToday = (next.stats.toolStarsToday || 0) + toolStars;
    }
    if (ownsLive) {
      next.parentTurnWaitingTeam = false;
      next.lastStopReason = '';
      next.turnDots = [...next.turnDots, { error: false }].slice(-48);
      if (String(toolName).toLowerCase().includes('run_command')) {
        next.pendingRunCmdAt = ts;
      }
    }
    const workItem = applyEditLine(toWorkItem(ev), ev);
    const fileTarget = applyEditLine(extractFileTarget(ev), ev);
    if (fileTarget) {
      nextFile = fileTarget;
      logFileTarget = fileTarget;
      if (ownsLive) {
        const kind =
          workItem?.kind === 'edit' || workItem?.kind === 'write'
            ? workItem.kind
            : nextState === 'analyzing'
              ? 'analyze'
              : 'read';
        pushRecentFile(next, {
          id: `${ts}-${kind}-${fileTarget.file}`,
          ts,
          kind,
          file: fileTarget.file,
          fullPath: fileTarget.fullPath,
          line: fileTarget.line || 1,
          ...(fileTarget.endLine ? { endLine: fileTarget.endLine } : {}),
          ...(fileTarget.matchLine ? { matchLine: fileTarget.matchLine } : {}),
          ...(typeof workItem?.added === 'number' ? { added: workItem.added } : {}),
          ...(typeof workItem?.removed === 'number' ? { removed: workItem.removed } : {}),
        });
      }
    }
    if (workItem) {
      const key = conv || '';
      if (workItem.kind === 'command') {
        const cmdItem = {
          id: workItem.id,
          ts,
          conv: key,
          kind: 'command',
          command: workItem.command,
          status: 'running',
          ...(typeof ev.callId === 'string' && ev.callId ? { callId: ev.callId } : {}),
          ...(toolArgs.IsDaemon === true ? { isDaemon: true } : {}),
        };
        const cmdList = Array.isArray(next.commands[key]) ? next.commands[key] : [];
        delete next.commands[key];
        next.commands[key] = [cmdItem, ...cmdList].slice(0, MAX_COMMANDS_PER_CONV);
        const cmdKeys = Object.keys(next.commands);
        if (cmdKeys.length > MAX_COMMAND_CONVS) {
          const victim = cmdKeys.find((k) => k !== next.activeConv);
          if (victim !== undefined) delete next.commands[victim];
        }
      } else {
        const list = Array.isArray(next.work[key]) ? next.work[key] : [];
        // Refresh insertion order for LRU eviction and never evict activeConv.
        delete next.work[key];
        next.work[key] = [workItem, ...list].slice(0, MAX_WORK_PER_CONV);
        const keys = Object.keys(next.work);
        if (keys.length > MAX_WORK_CONVS) {
          const victim = keys.find((k) => k !== next.activeConv);
          if (victim !== undefined) delete next.work[victim];
        }
      }
    }
    if (classified.state === 'reading' || isSpawnToolEvent(toolName, toolArgs)) {
      evaluateAndApplyStickers(next, ts);
    }
    logEvent = 'PreToolUse';
    shouldLog = true;
  } else if (ev.kind === 'tool_post') {
    const toolName = ev.tool || '';
    const errText = typeof ev.error === 'string' ? ev.error.trim() : '';
    const isRunCmd = String(toolName).toLowerCase().includes('run_command');
    if (ownsLive && isRunCmd) {
      next.pendingRunCmdAt = 0;
    }
    if (isRunCmd) {
      const key = conv || '';
      const cmds = next.commands[key];
      if (Array.isArray(cmds) && cmds.length > 0) {
        let targetCmd = null;
        if (typeof ev.callId === 'string' && ev.callId) {
          targetCmd = cmds.find((c) => c && c.callId === ev.callId) || null;
        }
        if (!targetCmd) {
          // Match oldest still-running command (FIFO) because cmds is stored newest-first.
          for (let ci = cmds.length - 1; ci >= 0; ci--) {
            if (cmds[ci] && cmds[ci].status === 'running') {
              targetCmd = cmds[ci];
              break;
            }
          }
        }
        if (!targetCmd && !cmds[0]?.finishedAt) {
          targetCmd = cmds[0];
        }
        if (targetCmd) {
          targetCmd.finishedAt = ts;
          targetCmd.durationMs = Math.max(0, ts - (targetCmd.ts || ts));
          targetCmd.status = errText ? 'error' : 'ok';
          if (errText) {
            targetCmd.error = redact(errText).text.slice(0, 400);
            const code = parseExitCodeFromError(errText);
            if (typeof code === 'number') targetCmd.exitCode = code;
          }
        }
      }
    }
    if (errText) {
      const safeErr = redact(errText).text;
      nextState = 'error';
      nextTool = toolName;
      nextDetail = `${toolName || 'tool'} hit an error`;
      nextReasoning = `uh-oh — ${toolName || 'the command'} failed (${safeErr.slice(0, 110)}). figuring out how to fix it.`;
      next.stats.errorsSurvived = (next.stats.errorsSurvived || 0) + 1;
      next.stats.errorsRecovered = Math.max(next.stats.errorsRecovered || 0, next.stats.errorsSurvived);
      next.stats.streak = 0;
      next.stats.affection = clamp((next.stats.affection || 70) - 1, 20, 100);
      grantStarsMutable(next.stats, STAR_REWARDS.ERROR_SURVIVED);
      evaluateAndApplyStickers(next, ts);
      if (ownsLive && next.turnDots.length > 0) {
        next.turnDots[next.turnDots.length - 1] = { error: true };
      }
      logEvent = 'PostToolUse';
      shouldLog = true;
    } else {
      nextTool = toolName;
    }
  } else if (ev.kind === 'stop') {
    if (ownsLive) {
      next.pendingRunCmdAt = 0;
    }
    const reason = String(ev.reason || '');
    const errText = typeof ev.error === 'string' ? ev.error.trim() : '';
    const isErrStop = reason === 'ERROR' || Boolean(errText);
    const stopCmds = next.commands[conv || ''];
    if (Array.isArray(stopCmds)) {
      for (const cmd of stopCmds) {
        if (cmd && cmd.status === 'running' && !cmd.isDaemon) {
          cmd.finishedAt = ts;
          cmd.durationMs = Math.max(0, ts - (cmd.ts || ts));
          cmd.status = isErrStop ? 'error' : 'ok';
          if (isErrStop && errText && !cmd.error) {
            cmd.error = redact(errText).text.slice(0, 400);
          }
        }
      }
    }
    const isWaitingTeamStop =
      !isErrStop &&
      reason !== 'USER_CANCELED' &&
      (ev.fullyIdle === false || (reason === 'TERMINAL_CUSTOM_HOOK' && ev.fullyIdle !== true));

    if (reason === 'ERROR' || errText) {
      const safeErr = errText ? redact(errText).text : '';
      nextState = 'error';
      nextDetail = 'turn ended with an error';
      nextReasoning = safeErr
        ? `hit a snag before finishing: ${safeErr.slice(0, 120)}`
        : 'something errored out — ready to debug when you are.';
      next.stats.errorsSurvived = (next.stats.errorsSurvived || 0) + 1;
      next.stats.errorsRecovered = Math.max(next.stats.errorsRecovered || 0, next.stats.errorsSurvived);
      next.stats.streak = 0;
      if (ownsLive) {
        next.parentTurnWaitingTeam = false;
        next.lastStopFullyIdle = true;
        next.lastStopReason = 'error';
      }
      logEvent = 'Stop';
      shouldLog = true;
    } else if (reason === 'USER_CANCELED') {
      nextState = 'idle';
      nextDetail = 'paused — back to wandering';
      nextReasoning = '';
      if (ownsLive) {
        next.parentTurnWaitingTeam = false;
        next.lastStopFullyIdle = true;
        next.lastStopReason = 'canceled';
      }
      logEvent = 'Stop';
      shouldLog = true;
    } else if (isWaitingTeamStop) {
      // Intermediate coordinator pause (e.g. swarm_wait or fullyIdle: false) while copies still run.
      nextState = 'thinking';
      nextDetail = 'waiting on copies...';
      nextReasoning = 'parent turn paused while copies keep working.';
      if (ownsLive) {
        next.parentTurnWaitingTeam = true;
        next.lastStopFullyIdle = false;
        next.lastStopReason = 'waiting_team';
      }
      logEvent = 'Stop';
      shouldLog = false;
    } else {
      nextState = 'celebrating';
      nextDetail = 'task wrapped up cleanly!';
      nextReasoning = 'all steps finished cleanly — going back to stroll in a moment.';
      if (ownsLive) {
        next.parentTurnWaitingTeam = false;
        next.lastStopFullyIdle = true;
        next.lastStopReason = 'done';
      }
      next.stats.tasksCompleted = (next.stats.tasksCompleted || 0) + 1;
      next.stats.streak = (next.stats.streak || 0) + 1;
      next.stats.affection = clamp((next.stats.affection || 70) + 2, 0, 100);
      const curEnergy = Number.isFinite(next.stats.energy) ? next.stats.energy : 70;
      next.stats.energy = clamp(curEnergy + 3, 0, 100);
      grantXpMutable(next.stats, 10);
      const streakBonus = Math.min(
        STAR_REWARDS.TASK_STREAK_CAP,
        Math.max(0, next.stats.streak - 1) * STAR_REWARDS.TASK_STREAK_STEP
      );
      grantStarsMutable(next.stats, STAR_REWARDS.TASK_BASE + streakBonus);
      const cleanTurnTools = Array.isArray(next.turnDots) ? next.turnDots.length : 0;
      const cleanTurnErrors = Array.isArray(next.turnDots) && next.turnDots.some((d) => d?.error);
      evaluateAndApplyStickers(next, ts, {
        taskCompleted: true,
        localHour: localHourIfReal(ts),
        cleanTurnTools,
        cleanTurnErrors,
      });
      logEvent = 'Stop';
      shouldLog = true;
    }
  }

  next.lastActivityAt = ts;

  if (ownsLive) {
    next.liveState = nextState;
    next.liveDetail = nextDetail;
    next.liveReasoning = nextReasoning;
    next.liveTool = nextTool;
    next.liveFile = nextFile;
    next.liveUpdatedAt = ts;

    if (shouldLog) {
      pushLog(next, {
        id: `${logEvent}-${ts}-${next.stats.toolsObserved}-${next.stats.tasksCompleted}`,
        ts,
        state: nextState,
        event: logEvent,
        tool: nextTool,
        detail: nextDetail,
        ...(logFileTarget ? { fileTarget: logFileTarget } : {}),
      });
    }
  }

  return next;
}

export function reduce(state, ev) {
  if (!ev || typeof ev !== 'object') return state;
  const next = structuredClone(state);
  return reduceInPlace(next, ev);
}

export function reduceBatch(state, events) {
  if (!Array.isArray(events) || events.length === 0) return state;
  const next = structuredClone(state);
  for (const ev of events) {
    if (ev && typeof ev === 'object') {
      reduceInPlace(next, ev);
    }
  }
  return next;
}

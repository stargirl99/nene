const SAFE_STAT_KEYS = [
  'affection',
  'energy',
  'xp',
  'level',
  'nextLevelXp',
  'stars',
  'pats',
  'snacks',
  'tasksCompleted',
  'toolsObserved',
  'errorsSurvived',
  'streak',
  'lastDecayAt',
  'lastCheckinDate',
  'petStarsDay',
  'petStarsToday',
  'playStarsDay',
  'playStarsToday',
];

const SAFE_PREF_KEYS = [
  'focusMode',
  'dockEnabled',
  'voice',
  'foley',
  'volume',
  'renderer',
  'roam',
  'bubble',
  'onlyInAntigravity',
  'streamWindow',
  'streamBg',
  'outfit',
  'breakNudges',
  'autostart',
  'sprintEndsAt',
  'ambient',
  'seasonal',
  'narration',
  'paperTheme',
  'sprintPreset',
  'sprintPhase',
];

function sanitizeStatsForStream(stats) {
  if (!stats || typeof stats !== 'object') return undefined;
  const out = {};
  for (const k of SAFE_STAT_KEYS) {
    if (k in stats && (typeof stats[k] === 'number' || typeof stats[k] === 'string' || typeof stats[k] === 'boolean')) {
      out[k] = stats[k];
    }
  }
  if (Array.isArray(stats.ownedItems)) {
    out.ownedItems = stats.ownedItems.filter((x) => typeof x === 'string');
  }
  return out;
}

function sanitizePrefsForStream(prefs) {
  if (!prefs || typeof prefs !== 'object') return undefined;
  const out = {};
  for (const k of SAFE_PREF_KEYS) {
    if (!(k in prefs)) continue;
    const v = prefs[k];
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (k === 'outfit' && v && typeof v === 'object') {
      const outfit = {
        head: typeof v.head === 'string' ? v.head : null,
        neck: typeof v.neck === 'string' ? v.neck : null,
        muka: typeof v.muka === 'string' ? v.muka : null,
        hoodie: typeof v.hoodie === 'string' ? v.hoodie : null,
      };
      if ('desk' in v) outfit.desk = typeof v.desk === 'string' ? v.desk : null;
      if ('mukaSkin' in v) outfit.mukaSkin = typeof v.mukaSkin === 'string' ? v.mukaSkin : null;
      out.outfit = outfit;
    }
  }
  return out;
}

export function sanitizeWorkForStream(item) {
  if (!item || typeof item !== 'object') return null;
  const kind = typeof item.kind === 'string' ? item.kind : '';
  const out = {
    id: typeof item.id === 'string' ? item.id : '',
    kind,
    ts: typeof item.ts === 'number' ? item.ts : 0,
  };
  if (kind === 'command') {
    if (typeof item.status === 'string') out.status = item.status;
    if (typeof item.exitCode === 'number') out.exitCode = item.exitCode;
    if (typeof item.durationMs === 'number') out.durationMs = item.durationMs;
    if (typeof item.finishedAt === 'number') out.finishedAt = item.finishedAt;
    return out;
  }
  if (typeof item.added === 'number') out.added = item.added;
  if (typeof item.removed === 'number') out.removed = item.removed;
  if (typeof item.hidden === 'boolean') out.hidden = item.hidden;
  return out;
}

export function sanitizeCommandForStream(cmd) {
  if (!cmd || typeof cmd !== 'object') return null;
  const out = {
    id: typeof cmd.id === 'string' ? cmd.id : '',
    ts: typeof cmd.ts === 'number' ? cmd.ts : 0,
    kind: 'command',
    status: typeof cmd.status === 'string' ? cmd.status : typeof cmd.exitCode === 'number' ? (cmd.exitCode === 0 ? 'ok' : 'error') : 'running',
  };
  if (typeof cmd.exitCode === 'number') out.exitCode = cmd.exitCode;
  if (typeof cmd.finishedAt === 'number') out.finishedAt = cmd.finishedAt;
  if (typeof cmd.durationMs === 'number') out.durationMs = cmd.durationMs;
  return out;
}

export function sanitizeBabyForStream(baby) {
  if (!baby || typeof baby !== 'object') return null;
  const out = {
    phase: typeof baby.phase === 'string' ? baby.phase : 'hatch',
    state: typeof baby.state === 'string' ? baby.state : 'idle',
  };
  if (typeof baby.label === 'string') out.label = baby.label;
  if (typeof baby.spawnedAt === 'number') out.spawnedAt = baby.spawnedAt;
  if (typeof baby.returningAt === 'number') out.returningAt = baby.returningAt;
  return out;
}

export function sanitizeReactionForStream(r) {
  if (!r || typeof r !== 'object') return null;
  const safeOverride =
    r.mukaOverride && typeof r.mukaOverride === 'object'
      ? {
          ...(r.mukaOverride.wrench ? { wrench: true } : {}),
          ...(r.mukaOverride.scoreboard === 'tests' ? { scoreboard: 'tests' } : {}),
        }
      : null;
  const out = {
    text: typeof r.streamText === 'string' ? r.streamText : '',
    mukaOverride: safeOverride && Object.keys(safeOverride).length ? safeOverride : null,
  };
  if (typeof r.kind === 'string') out.kind = r.kind;
  if (typeof r.ts === 'number') out.ts = r.ts;
  if (typeof r.expr === 'string') out.expr = r.expr;
  if (typeof r.pose === 'string') out.pose = r.pose;
  if (typeof r.snack === 'string') out.snack = r.snack;
  if (typeof r.target === 'string') out.target = r.target;
  if (typeof r.streamText === 'string') out.streamText = r.streamText;
  return out;
}

export function sanitizeRecapForStream(recap) {
  if (!recap || typeof recap !== 'object') return null;
  return {
    kind: typeof recap.kind === 'string' ? recap.kind : 'done',
    ts: typeof recap.ts === 'number' ? recap.ts : 0,
    text: typeof recap.streamText === 'string' ? recap.streamText : '',
  };
}

export function sanitizeGitEventForStream(gitEv) {
  if (!gitEv || typeof gitEv !== 'object') return null;
  const out = {
    kind: typeof gitEv.kind === 'string' ? gitEv.kind : 'other',
    ts: typeof gitEv.ts === 'number' ? gitEv.ts : Date.now(),
  };
  for (const [k, v] of Object.entries(gitEv)) {
    if (k === 'kind' || k === 'ts' || k === 'msg' || k === 'from' || k === 'to' || k === 'files') {
      continue;
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeTurnStepForStream(step) {
  if (!step || typeof step !== 'object') return null;
  const state = typeof step.state === 'string' ? step.state : 'idle';
  return {
    ts: typeof step.ts === 'number' ? step.ts : 0,
    state,
    tool: typeof step.tool === 'string' ? step.tool : '',
    status: step.error || state === 'error' ? 'error' : 'ok',
    work: step.work ? sanitizeWorkForStream(step.work) : null,
  };
}

export function sanitizeTurnStepsForStream(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.map(sanitizeTurnStepForStream).filter(Boolean);
}

export function sanitizeWorkUpdateForStream(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return {
    id: typeof payload.id === 'string' ? payload.id : '',
    exitCode: typeof payload.exitCode === 'number' ? payload.exitCode : undefined,
    output: '',
    item: payload.item ? sanitizeWorkForStream(payload.item) : null,
  };
}

export function sanitizeGitDirtyForStream(payload) {
  if (!payload || typeof payload !== 'object') return { count: 0 };
  const n = Number(payload.count);
  return { count: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
}

export function sanitizeSnapshotForStream(snap) {
  if (!snap || typeof snap !== 'object') return snap;

  const state = typeof snap.state === 'string' ? snap.state : 'idle';
  const awaitingApproval = Boolean(snap.awaitingApproval);

  const safeBabies = {};
  if (snap.babies && typeof snap.babies === 'object') {
    for (const [id, baby] of Object.entries(snap.babies)) {
      const clean = sanitizeBabyForStream(baby);
      if (clean) safeBabies[id] = clean;
    }
  }

  const out = {
    now: typeof snap.now === 'number' ? snap.now : Date.now(),
    names:
      snap.names && typeof snap.names === 'object'
        ? {
            girl: typeof snap.names.girl === 'string' ? snap.names.girl : 'Nene',
            pet: typeof snap.names.pet === 'string' ? snap.names.pet : 'Muka',
          }
        : { girl: 'Nene', pet: 'Muka' },
    state,
    lockedIn: Boolean(snap.lockedIn),
    awaitingApproval,
    detail: awaitingApproval ? 'waiting for approval' : state,
    reasoning: '',
    tool: typeof snap.tool === 'string' ? snap.tool : '',
    activeFile: null,
    isPreview: Boolean(snap.isPreview),
    idleSeconds: typeof snap.idleSeconds === 'number' ? snap.idleSeconds : 0,
    stats: sanitizeStatsForStream(snap.stats) || {},
    snacks: Array.isArray(snap.snacks) ? snap.snacks : [],
    work: Array.isArray(snap.work) ? snap.work.map(sanitizeWorkForStream).filter(Boolean) : [],
    commands: Array.isArray(snap.commands) ? snap.commands.map(sanitizeCommandForStream).filter(Boolean) : [],
    recentFiles: [],
    turnDots: Array.isArray(snap.turnDots) ? snap.turnDots.map((d) => ({ error: Boolean(d?.error) })) : [],
    turnStartedAt: typeof snap.turnStartedAt === 'number' ? snap.turnStartedAt : 0,
    babies: safeBabies,
    reaction: snap.reaction ? sanitizeReactionForStream(snap.reaction) : null,
    log: [],
  };

  if (typeof snap.mood === 'string') out.mood = snap.mood;
  if (typeof snap.xp === 'number') out.xp = snap.xp;
  if (typeof snap.level === 'number') out.level = snap.level;
  if (typeof snap.focusMode === 'boolean') out.focusMode = snap.focusMode;
  if (typeof snap.longRunningMs === 'number' && Number.isFinite(snap.longRunningMs)) {
    out.longRunningMs = Math.max(0, Math.floor(snap.longRunningMs));
  }
  if (typeof snap.gitDirtyCount === 'number' && Number.isFinite(snap.gitDirtyCount)) {
    out.gitDirtyCount = Math.max(0, Math.floor(snap.gitDirtyCount));
  }
  if (snap.prefs && typeof snap.prefs === 'object') out.prefs = sanitizePrefsForStream(snap.prefs);
  if (snap.recap && typeof snap.recap === 'object') out.recap = sanitizeRecapForStream(snap.recap);
  if (snap.sprint && typeof snap.sprint === 'object') {
    const sprint = {};
    for (const k of ['active', 'mode', 'kind', 'phase', 'preset', 'startedAt', 'endsAt', 'durationMs', 'remainingMs']) {
      const v = snap.sprint[k];
      if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
        sprint[k] = v;
      }
    }
    out.sprint = sprint;
  }

  return out;
}

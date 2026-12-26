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
  'rev',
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
  'sprintPausedRemainingMs',
  'sprintAutoBreak',
  'sprintAutoFocus',
  'sprintsCompletedToday',
  'ambient',
  'seasonal',
  'narration',
  'paperTheme',
  'sprintPreset',
  'sprintPhase',
  'avatarScale',
];

const SAFE_DONE_RECAP_RE =
  /^(all done|\d+ files?( · \+\d+ −\d+)?( · tests (green|red))?|\+\d+ −\d+( · tests (green|red))?|tests (green|red))$/i;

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

function sanitizeOutfitObj(v) {
  if (!v || typeof v !== 'object') return null;
  const outfit = {
    head: typeof v.head === 'string' ? v.head : null,
    face: typeof v.face === 'string' ? v.face : null,
    neck: typeof v.neck === 'string' ? v.neck : null,
    outerwear: typeof v.outerwear === 'string' ? v.outerwear : null,
    hoodie: typeof v.hoodie === 'string' ? v.hoodie : null,
    muka: typeof v.muka === 'string' ? v.muka : null,
  };
  if ('desk' in v) outfit.desk = typeof v.desk === 'string' ? v.desk : null;
  if ('mukaSkin' in v) outfit.mukaSkin = typeof v.mukaSkin === 'string' ? v.mukaSkin : null;
  return outfit;
}

export function sanitizePrefsForStream(prefs) {
  if (!prefs || typeof prefs !== 'object') return undefined;
  const out = {};
  for (const k of SAFE_PREF_KEYS) {
    if (!(k in prefs)) continue;
    const v = prefs[k];
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    } else if (k === 'outfit' && v && typeof v === 'object') {
      out.outfit = sanitizeOutfitObj(v);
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
    status:
      typeof cmd.status === 'string'
        ? cmd.status
        : typeof cmd.exitCode === 'number'
          ? cmd.exitCode === 0
            ? 'ok'
            : 'error'
          : 'running',
  };
  if (typeof cmd.exitCode === 'number') out.exitCode = cmd.exitCode;
  if (typeof cmd.finishedAt === 'number') out.finishedAt = cmd.finishedAt;
  if (typeof cmd.durationMs === 'number') out.durationMs = cmd.durationMs;
  return out;
}

export function sanitizeBabyForStream(baby, index = 0) {
  if (!baby || typeof baby !== 'object') return null;
  const out = {
    phase: typeof baby.phase === 'string' ? baby.phase : 'hatch',
    state: typeof baby.state === 'string' ? baby.state : 'idle',
  };
  if (typeof baby.id === 'string') out.id = baby.id;
  if (typeof baby.label === 'string' || index > 0) {
    out.label = index > 0 ? `copy ${index}` : 'copy';
  }
  if (typeof baby.role === 'string') out.role = 'copy';
  if (typeof baby.kind === 'string') out.kind = baby.kind;
  if (typeof baby.workerStatus === 'string') out.workerStatus = baby.workerStatus;
  if (typeof baby.resultStatus === 'string') out.resultStatus = baby.resultStatus;
  if (typeof baby.spawnedAt === 'number') out.spawnedAt = baby.spawnedAt;
  if (typeof baby.returningAt === 'number') out.returningAt = baby.returningAt;
  if (typeof baby.recalled === 'boolean') out.recalled = baby.recalled;
  return out;
}

export function sanitizeKnownAgentForStream(agent, index = 0) {
  if (!agent || typeof agent !== 'object') return null;
  const out = {
    id: typeof agent.id === 'string' ? agent.id : '',
    active: Boolean(agent.active),
  };
  if (typeof agent.label === 'string' || index > 0) {
    out.label = index > 0 ? `copy ${index}` : 'copy';
  }
  if (typeof agent.role === 'string') out.role = 'copy';
  if (typeof agent.kind === 'string') out.kind = agent.kind;
  if (typeof agent.workerStatus === 'string') out.workerStatus = agent.workerStatus;
  if (typeof agent.state === 'string') out.state = agent.state;
  if (typeof agent.resultStatus === 'string') out.resultStatus = agent.resultStatus;
  return out;
}

export function sanitizeWorkerEventForStream(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const out = {
    label: 'a copy',
    status: ev.status === 'error' ? 'error' : 'done',
    remainingWorkers: Number.isFinite(ev.remainingWorkers) ? Math.max(0, Math.floor(ev.remainingWorkers)) : 0,
    ts: typeof ev.ts === 'number' ? ev.ts : 0,
  };
  if (typeof ev.id === 'string') out.id = ev.id;
  if (typeof ev.role === 'string') out.role = 'copy';
  if (typeof ev.kind === 'string') out.kind = ev.kind;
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
  const kind = typeof recap.kind === 'string' ? recap.kind : 'done';
  let text = '';
  if (typeof recap.streamText === 'string') {
    text = recap.streamText;
  } else if (kind === 'error') {
    text = 'failed a step';
  } else if (kind === 'welcome') {
    text = 'welcome back';
  } else if (typeof recap.text === 'string' && SAFE_DONE_RECAP_RE.test(recap.text.trim())) {
    text = recap.text.trim();
  } else if (kind === 'done') {
    text = 'all done';
  }
  return {
    kind,
    ts: typeof recap.ts === 'number' ? recap.ts : 0,
    text,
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

function sanitizeContextForStream(ctx) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  const project = {};
  if (typeof ctx.project?.archetype === 'string') project.archetype = ctx.project.archetype;
  if (typeof ctx.project?.propHint === 'string') project.propHint = ctx.project.propHint;
  const activity = {};
  if (typeof ctx.activity?.intent === 'string') activity.intent = ctx.activity.intent;
  if (typeof ctx.activity?.fileRole === 'string') activity.fileRole = ctx.activity.fileRole;
  return { project, activity };
}

function sanitizeUsageForStream(usage) {
  if (!usage || typeof usage !== 'object') return undefined;
  const out = {};
  if (typeof usage.contextLeftPct === 'number' && Number.isFinite(usage.contextLeftPct)) {
    out.contextLeftPct = usage.contextLeftPct;
  }
  if (typeof usage.contextUsedPct === 'number' && Number.isFinite(usage.contextUsedPct)) {
    out.contextUsedPct = usage.contextUsedPct;
  }
  if (typeof usage.estimated === 'boolean') {
    out.estimated = usage.estimated;
  }
  if (usage.turnsLeftEst === null) {
    out.turnsLeftEst = null;
  } else if (typeof usage.turnsLeftEst === 'number' && Number.isFinite(usage.turnsLeftEst)) {
    out.turnsLeftEst = Math.max(0, Math.floor(usage.turnsLeftEst));
  }
  if (typeof usage.cacheHitPct === 'number' && Number.isFinite(usage.cacheHitPct)) {
    out.cacheHitPct = Math.max(0, Math.min(100, Math.round(usage.cacheHitPct)));
  }
  return Object.keys(out).length ? out : undefined;
}

function sanitizeSwarmForStream(swarm) {
  if (!swarm || typeof swarm !== 'object') return undefined;
  return {
    active: Boolean(swarm.active),
    total: Number.isFinite(swarm.total) ? Math.max(0, Math.floor(swarm.total)) : 0,
    working: Number.isFinite(swarm.working) ? Math.max(0, Math.floor(swarm.working)) : 0,
    waiting: Number.isFinite(swarm.waiting) ? Math.max(0, Math.floor(swarm.waiting)) : 0,
    done: Number.isFinite(swarm.done) ? Math.max(0, Math.floor(swarm.done)) : 0,
  };
}

function sanitizeAppearanceForStream(appearance) {
  if (!appearance || typeof appearance !== 'object') return undefined;
  return {
    outfit: sanitizeOutfitObj(appearance.outfit) || {},
    blanket: Boolean(appearance.blanket),
    headphones: Boolean(appearance.headphones),
    paperTheme: typeof appearance.paperTheme === 'string' ? appearance.paperTheme : 'default',
    focusMode: Boolean(appearance.focusMode),
    sprintActive: Boolean(appearance.sprintActive),
    outfitHash: typeof appearance.outfitHash === 'string' ? appearance.outfitHash : '',
  };
}

export function sanitizeSnapshotForStream(snap) {
  if (!snap || typeof snap !== 'object') return snap;

  const state = typeof snap.state === 'string' ? snap.state : 'idle';
  const awaitingApproval = Boolean(snap.awaitingApproval);

  const safeBabies = {};
  if (snap.babies && typeof snap.babies === 'object') {
    const entries = Object.entries(snap.babies);
    const multi = entries.length > 1;
    let idx = 0;
    for (const [id, baby] of entries) {
      idx += 1;
      const clean = sanitizeBabyForStream(baby, multi ? idx : 0);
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
  if (snap.context && typeof snap.context === 'object') out.context = sanitizeContextForStream(snap.context);
  if (snap.usage && typeof snap.usage === 'object') {
    const safeUsage = sanitizeUsageForStream(snap.usage);
    if (safeUsage) out.usage = safeUsage;
  }
  if (snap.swarm && typeof snap.swarm === 'object') out.swarm = sanitizeSwarmForStream(snap.swarm);
  if (typeof snap.turnCompletion === 'string') out.turnCompletion = snap.turnCompletion;
  if (typeof snap.activeWorkersCount === 'number' && Number.isFinite(snap.activeWorkersCount)) {
    out.activeWorkersCount = Math.max(0, Math.floor(snap.activeWorkersCount));
  }
  if (snap.lastWorkerEvent && typeof snap.lastWorkerEvent === 'object') {
    out.lastWorkerEvent = sanitizeWorkerEventForStream(snap.lastWorkerEvent);
  } else if (snap.lastWorkerEvent === null) {
    out.lastWorkerEvent = null;
  }
  if (Array.isArray(snap.knownAgents)) {
    const multi = snap.knownAgents.length > 1;
    out.knownAgents = snap.knownAgents
      .map((agent, i) => sanitizeKnownAgentForStream(agent, multi ? i + 1 : 0))
      .filter(Boolean);
  }
  if (Array.isArray(snap.dismissedBabies)) {
    out.dismissedBabies = snap.dismissedBabies.filter((x) => typeof x === 'string');
  }
  if (Array.isArray(snap.recalledBabies)) {
    out.recalledBabies = snap.recalledBabies.filter((x) => typeof x === 'string');
  }
  if (snap.appearance && typeof snap.appearance === 'object') {
    out.appearance = sanitizeAppearanceForStream(snap.appearance);
  }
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

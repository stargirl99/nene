const BREAK_MS = 5 * 60_000;
const VALID_PRESETS = new Set([15, 25, 50]);

function localDayKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizePreset(val, fallback = 25) {
  const n = Number(val);
  if (VALID_PRESETS.has(n)) return n;
  return VALID_PRESETS.has(fallback) ? fallback : 25;
}

export function createSprintController({
  getPrefs,
  savePrefsPatch,
  emitCare = () => {},
  notify = () => {},
  broadcastEvent = () => {},
  now = Date.now,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let tickTimer = null;
  let autoFocusedBySprint = false;

  function buildEventPayload(kind, p) {
    return {
      kind,
      endsAt: p.sprintEndsAt || 0,
      pausedRemainingMs: p.sprintPausedRemainingMs || 0,
      phase: p.sprintPhase === 'break' ? 'break' : 'focus',
      presetMin: normalizePreset(p.sprintPreset, 25),
      sprintsCompletedToday: p.sprintsCompletedToday || 0,
    };
  }

  function stopTimer() {
    if (tickTimer) {
      clearIntervalFn(tickTimer);
      tickTimer = null;
    }
  }

  function ensureTimer(p) {
    const t = now();
    const active = Boolean(p?.sprintEndsAt > t && !(p?.sprintPausedRemainingMs > 0));
    if (active) {
      if (!tickTimer) {
        tickTimer = setIntervalFn(checkCompletion, 1000);
        tickTimer?.unref?.();
      }
    } else {
      stopTimer();
    }
  }

  function checkCompletion() {
    const p = getPrefs();
    if (!p) {
      stopTimer();
      return;
    }
    const t = now();
    if (!(p.sprintEndsAt > 0) || p.sprintPausedRemainingMs > 0) {
      stopTimer();
      return;
    }
    if (t < p.sprintEndsAt) return;

    const phase = p.sprintPhase === 'break' ? 'break' : 'focus';
    const preset = normalizePreset(p.sprintPreset, 25);

    if (phase === 'focus') {
      const today = localDayKey(t);
      const prevCount = p.sprintsDate === today ? Number(p.sprintsCompletedToday || 0) : 0;
      const nextCount = prevCount + 1;
      const autoBreak = p.sprintAutoBreak !== false;

      const patch = {
        sprintEndsAt: autoBreak ? t + BREAK_MS : 0,
        sprintPausedRemainingMs: 0,
        sprintPhase: autoBreak ? 'break' : 'focus',
        sprintsCompletedToday: nextCount,
        sprintsDate: today,
      };
      if (autoFocusedBySprint) {
        patch.focusMode = false;
        autoFocusedBySprint = false;
      }

      const nextPrefs = savePrefsPatch(patch);
      emitCare({ action: 'reward', kind: 'sprint' });
      notify({
        title: 'Sprint done',
        body: autoBreak
          ? `${preset}m focus complete (+40 stars) — 5m break started.`
          : `${preset}m focus complete (+40 stars). take a 5m break?`,
        mood: 'done',
      });
      broadcastEvent(buildEventPayload('focus-done', nextPrefs));
      if (autoBreak) {
        broadcastEvent(buildEventPayload('break-started', nextPrefs));
      }
      ensureTimer(nextPrefs);
    } else {
      const nextPrefs = savePrefsPatch({
        sprintEndsAt: 0,
        sprintPausedRemainingMs: 0,
        sprintPhase: 'focus',
      });
      notify({
        title: 'Break finished',
        body: 'stretched and ready for the next round.',
        mood: 'idle',
      });
      broadcastEvent(buildEventPayload('break-done', nextPrefs));
      ensureTimer(nextPrefs);
    }
  }

  function handleAction(payload = {}) {
    const p = getPrefs();
    const t = now();
    const action = typeof payload?.action === 'string' ? payload.action.trim().toLowerCase() : '';

    if (action === 'start') {
      const preset = normalizePreset(payload.presetMin ?? payload.preset, p?.sprintPreset || 25);
      const patch = {
        sprintPreset: preset,
        sprintPhase: 'focus',
        sprintEndsAt: t + preset * 60_000,
        sprintPausedRemainingMs: 0,
      };
      if (p?.sprintAutoFocus && !p.focusMode) {
        patch.focusMode = true;
        autoFocusedBySprint = true;
      }
      const nextPrefs = savePrefsPatch(patch);
      broadcastEvent(buildEventPayload('started', nextPrefs));
      ensureTimer(nextPrefs);
      return { ok: true, prefs: nextPrefs, sprint: buildEventPayload('started', nextPrefs) };
    }

    if (action === 'pause') {
      if (!(p?.sprintEndsAt > t)) {
        return { ok: false, prefs: p, sprint: buildEventPayload('idle', p) };
      }
      const remaining = Math.max(1000, p.sprintEndsAt - t);
      const nextPrefs = savePrefsPatch({
        sprintEndsAt: 0,
        sprintPausedRemainingMs: remaining,
      });
      broadcastEvent(buildEventPayload('paused', nextPrefs));
      ensureTimer(nextPrefs);
      return { ok: true, prefs: nextPrefs, sprint: buildEventPayload('paused', nextPrefs) };
    }

    if (action === 'resume') {
      const remaining = Number(p?.sprintPausedRemainingMs || 0);
      if (remaining <= 0) {
        return { ok: false, prefs: p, sprint: buildEventPayload('idle', p) };
      }
      const nextPrefs = savePrefsPatch({
        sprintEndsAt: t + remaining,
        sprintPausedRemainingMs: 0,
      });
      broadcastEvent(buildEventPayload('resumed', nextPrefs));
      ensureTimer(nextPrefs);
      return { ok: true, prefs: nextPrefs, sprint: buildEventPayload('resumed', nextPrefs) };
    }

    if (action === 'break') {
      const patch = {
        sprintPhase: 'break',
        sprintEndsAt: t + BREAK_MS,
        sprintPausedRemainingMs: 0,
      };
      if (autoFocusedBySprint) {
        patch.focusMode = false;
        autoFocusedBySprint = false;
      }
      const nextPrefs = savePrefsPatch(patch);
      broadcastEvent(buildEventPayload('break-started', nextPrefs));
      ensureTimer(nextPrefs);
      return { ok: true, prefs: nextPrefs, sprint: buildEventPayload('break-started', nextPrefs) };
    }

    if (action === 'end') {
      const patch = {
        sprintEndsAt: 0,
        sprintPausedRemainingMs: 0,
        sprintPhase: 'focus',
      };
      if (autoFocusedBySprint) {
        patch.focusMode = false;
        autoFocusedBySprint = false;
      }
      const nextPrefs = savePrefsPatch(patch);
      broadcastEvent(buildEventPayload('ended', nextPrefs));
      ensureTimer(nextPrefs);
      return { ok: true, prefs: nextPrefs, sprint: buildEventPayload('ended', nextPrefs) };
    }

    return { ok: false, prefs: p, sprint: buildEventPayload('idle', p) };
  }

  function sync(prefs) {
    if (!prefs) {
      stopTimer();
      return;
    }
    if (prefs.sprintEndsAt > 0 && !(prefs.sprintPausedRemainingMs > 0) && now() >= prefs.sprintEndsAt) {
      checkCompletion();
      return;
    }
    ensureTimer(prefs);
  }

  return {
    handleAction,
    sync,
    checkCompletion,
    stop: stopTimer,
  };
}

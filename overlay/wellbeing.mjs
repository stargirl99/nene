const NUDGE_THRESHOLD_MINUTES = 90;
const NUDGE_COOLDOWN_MS = 90 * 60 * 1000;
const DEFAULT_GAP_MS = 600_000;

export function wellbeing(now, activeMinutes, lastNudgeAt = 0, snoozeUntil = 0) {
  const date = now instanceof Date ? now : new Date(now);
  const nowMs = date.getTime();
  const hour = date.getHours();
  const blanket = hour >= 1 && hour < 5;
  const mins = Number.isFinite(activeMinutes) ? activeMinutes : 0;
  const last = Number.isFinite(lastNudgeAt) ? lastNudgeAt : 0;
  const snooze = Number.isFinite(snoozeUntil) ? snoozeUntil : 0;

  const nudge =
    mins >= NUDGE_THRESHOLD_MINUTES &&
    nowMs - last >= NUDGE_COOLDOWN_MS &&
    nowMs >= snooze;

  return { blanket, nudge };
}

export function activeMinutesFrom(eventTimes, now, gapMs = DEFAULT_GAP_MS) {
  if (!Array.isArray(eventTimes) || eventTimes.length === 0) return 0;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(nowMs)) return 0;

  const sorted = eventTimes
    .filter((t) => typeof t === 'number' && Number.isFinite(t) && t <= nowMs)
    .sort((a, b) => a - b);

  if (sorted.length === 0) return 0;
  if (nowMs - sorted[sorted.length - 1] > gapMs) return 0;

  let startIdx = sorted.length - 1;
  while (startIdx > 0 && sorted[startIdx] - sorted[startIdx - 1] <= gapMs) {
    startIdx--;
  }

  return Math.max(0, (nowMs - sorted[startIdx]) / 60_000);
}


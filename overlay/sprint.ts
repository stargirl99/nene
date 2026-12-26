export const SPRINT_MS = 1_500_000;
export const BREAK_MS = 300_000;

export type SprintPreset = 15 | 25 | 50;
export type SprintPhase = 'focus' | 'break';

export const SPRINT_PRESETS: readonly SprintPreset[] = [15, 25, 50];

export interface SprintStatus {
  active: boolean;
  remainingMs: number;
  justFinished: boolean;
}

export interface SprintPhaseStatus extends SprintStatus {
  phase: SprintPhase;
  offerBreak: boolean;
}

export function normalizeSprintPreset(preset: unknown): SprintPreset {
  return preset === 15 || preset === 25 || preset === 50 ? preset : 25;
}

export function normalizeSprintPhase(phase: unknown): SprintPhase {
  return phase === 'break' ? 'break' : 'focus';
}

export function presetDurationMs(preset: unknown): number {
  return normalizeSprintPreset(preset) * 60_000;
}

export function startFocusSprint(
  now: number,
  preset: unknown = 25
): { sprintEndsAt: number; sprintPreset: SprintPreset; sprintPhase: SprintPhase } {
  const safePreset = normalizeSprintPreset(preset);
  const safeNow = Number.isFinite(now) ? now : Date.now();
  return {
    sprintEndsAt: safeNow + safePreset * 60_000,
    sprintPreset: safePreset,
    sprintPhase: 'focus',
  };
}

export function startBreakSprint(
  now: number
): { sprintEndsAt: number; sprintPhase: SprintPhase } {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  return {
    sprintEndsAt: safeNow + BREAK_MS,
    sprintPhase: 'break',
  };
}

export function sprintStatus(endsAt: number, now: number, wasActive: boolean): SprintStatus {
  if (!Number.isFinite(endsAt) || endsAt <= 0 || !Number.isFinite(now)) {
    return { active: false, remainingMs: 0, justFinished: false };
  }
  const remainingMs = endsAt - now;
  if (remainingMs > 0) {
    return { active: true, remainingMs, justFinished: false };
  }
  return { active: false, remainingMs: 0, justFinished: Boolean(wasActive) };
}

export function sprintPhaseStatus(
  endsAt: number,
  now: number,
  wasActive: boolean,
  phase: unknown = 'focus'
): SprintPhaseStatus {
  const safePhase = normalizeSprintPhase(phase);
  const base = sprintStatus(endsAt, now, wasActive);
  return {
    ...base,
    phase: safePhase,
    offerBreak: base.justFinished && safePhase === 'focus',
  };
}

export function formatSprintLeft(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms >= 60_000) return `${Math.ceil(ms / 60_000)}m`;
  return `${Math.ceil(ms / 1000)}s`;
}

export function formatSprintChipLabel(ms: number, phase: unknown = 'focus'): string {
  const left = formatSprintLeft(ms);
  return normalizeSprintPhase(phase) === 'break' ? `break ${left}` : left;
}

export function formatSprintClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function pauseSprint(
  endsAt: number,
  now: number
): { sprintEndsAt: number; sprintPausedRemainingMs: number } {
  const rem = Number.isFinite(endsAt) && Number.isFinite(now) ? Math.max(0, Math.floor(endsAt - now)) : 0;
  return { sprintEndsAt: 0, sprintPausedRemainingMs: rem };
}

export function resumeSprint(
  pausedRemainingMs: number,
  now: number
): { sprintEndsAt: number; sprintPausedRemainingMs: number } {
  const rem = Number.isFinite(pausedRemainingMs) ? Math.max(0, Math.floor(pausedRemainingMs)) : 0;
  if (rem <= 0) return { sprintEndsAt: 0, sprintPausedRemainingMs: 0 };
  const safeNow = Number.isFinite(now) ? now : Date.now();
  return { sprintEndsAt: safeNow + rem, sprintPausedRemainingMs: 0 };
}

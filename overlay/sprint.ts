export const SPRINT_MS = 1_500_000;

export interface SprintStatus {
  active: boolean;
  remainingMs: number;
  justFinished: boolean;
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

export function formatSprintLeft(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms >= 60_000) return `${Math.ceil(ms / 60_000)}m`;
  return `${Math.ceil(ms / 1000)}s`;
}

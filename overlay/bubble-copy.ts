import { COPY } from '../ui-shared/copy.mjs';
import type { BabySnapshotRecord, MascotState, PetSnapshot } from './actor/types.ts';

export type TurnCompletionKind = 'active' | 'waiting_for_team' | 'all_done' | 'error' | 'canceled' | 'idle';

export interface WorkerEventInfo {
  id: string;
  label: string;
  role?: string;
  kind?: 'swarm' | 'subagent';
  status: 'done' | 'error';
  remainingWorkers?: number;
  ts: number;
}

export interface CompletionAwareSnapshot {
  state: string;
  lockedIn?: boolean;
  awaitingApproval?: boolean;
  babies?: Record<string, BabySnapshotRecord & { recalled?: boolean }>;
  turnCompletion?: TurnCompletionKind;
  activeWorkersCount?: number;
  lastWorkerEvent?: WorkerEventInfo | null;
}

export const STATE_LABELS: Record<MascotState, string> = {
  idle: 'idle',
  thinking: 'thinking',
  reading: 'reading',
  analyzing: 'analyzing',
  coding: 'coding',
  running: 'running',
  browsing: 'browsing',
  delegating: 'agents',
  error: 'error',
  celebrating: 'done',
  sleeping: 'asleep',
};

const STANDING_HELPER_RE = /^(?:monitor|narrator)$/i;

export function countWorkingBabies(snap?: CompletionAwareSnapshot | null): number {
  if (!snap) return 0;
  if (typeof snap.activeWorkersCount === 'number' && Number.isFinite(snap.activeWorkersCount)) {
    return Math.max(0, Math.floor(snap.activeWorkersCount));
  }
  let count = 0;
  for (const b of Object.values(snap.babies || {})) {
    if (!b || b.recalled) continue;
    if (
      b.phase === 'returning' ||
      b.phase === 'handoff' ||
      b.phase === 'home' ||
      b.phase === 'done'
    ) {
      continue;
    }
    if (b.workerStatus === 'done' || b.workerStatus === 'killed') continue;
    const tag = String(b.label || b.role || '').trim();
    if (b.workerStatus === 'waiting' && STANDING_HELPER_RE.test(tag)) continue;
    count++;
  }
  return count;
}

export function isWaitingOnTeam(snap?: CompletionAwareSnapshot | null): boolean {
  if (!snap) return false;
  if (snap.turnCompletion === 'waiting_for_team') return true;
  return snap.state === 'celebrating' && countWorkingBabies(snap) > 0;
}

export function isTrulyAllDone(snap?: CompletionAwareSnapshot | null): boolean {
  if (!snap) return false;
  if (countWorkingBabies(snap) > 0) return false;
  if (snap.turnCompletion === 'all_done') return true;
  if (snap.turnCompletion && snap.turnCompletion !== 'idle') return false;
  return snap.state === 'celebrating';
}

export function formatWaitingOnCopies(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n <= 0) return 'waiting on copies';
  return n === 1 ? 'waiting on 1 copy' : `waiting on ${n} copies`;
}

export function formatWorkerDoneLine(ev: WorkerEventInfo, streamSafe = false): string {
  const who = streamSafe
    ? 'a copy'
    : String(ev.label || ev.role || 'a copy').trim().toLowerCase() || 'a copy';
  const verb = ev.status === 'error' ? 'hit a snag' : 'finished';
  const rem =
    typeof ev.remainingWorkers === 'number' && Number.isFinite(ev.remainingWorkers)
      ? Math.max(0, Math.floor(ev.remainingWorkers))
      : 0;
  if (rem > 0) {
    return `${who} ${verb} · ${rem} still working`;
  }
  return `${who} ${verb}`;
}

export function bubbleHead(snap: PetSnapshot & Partial<CompletionAwareSnapshot>, stepCount = 0): string {
  if (snap.awaitingApproval) return COPY.approvalHead;
  if (snap.state === 'error') return 'hmm, that broke';
  if (isWaitingOnTeam(snap)) return STATE_LABELS.delegating;
  const label = STATE_LABELS[snap.state] || String(snap.state || 'idle').toLowerCase();
  if (snap.lockedIn && stepCount > 0) {
    return `${label} · step ${stepCount}`;
  }
  return label;
}

export function contextBubbleHint(
  ctx?: {
    project?: { name?: string; archetype?: string };
    activity?: { intent?: string; fileRole?: string; why?: string };
  } | null,
  streamSafe = false
): string {
  if (!ctx) return '';
  if (streamSafe) {
    const intent = ctx.activity?.intent?.trim().toLowerCase();
    const arch = ctx.project?.archetype?.trim().toLowerCase();
    if (intent && arch) return `${arch} · ${intent}`;
    return intent || arch || '';
  }
  const why = ctx.activity?.why?.trim().toLowerCase();
  if (why) return why;
  const proj = ctx.project?.name?.trim().toLowerCase();
  const intent = ctx.activity?.intent?.trim().toLowerCase();
  if (proj && intent) return `${proj} · ${intent}`;
  return proj || intent || '';
}

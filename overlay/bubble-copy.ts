import { COPY } from '../ui-shared/copy.mjs';
import type { MascotState, PetSnapshot } from './actor/types.ts';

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

export function bubbleHead(snap: PetSnapshot, stepCount = 0): string {
  if (snap.awaitingApproval) return COPY.approvalHead;
  if (snap.state === 'error') return 'hmm, that broke';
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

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

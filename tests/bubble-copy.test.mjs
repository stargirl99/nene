import test from 'node:test';
import assert from 'node:assert/strict';

import { STATE_LABELS, bubbleHead, contextBubbleHint } from '../overlay/bubble-copy.ts';

test('bubbleHead produces lowercase editorial labels for approval, error, active steps, and idle', () => {
  const base = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    awaitingApproval: false,
    detail: '',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 75, energy: 80, xp: 0, level: 7, nextLevelXp: 400 },
  };

  assert.equal(bubbleHead({ ...base, state: 'running', awaitingApproval: true }, 3), 'needs your ok');
  assert.equal(bubbleHead({ ...base, state: 'error' }, 2), 'hmm, that broke');
  assert.equal(bubbleHead({ ...base, state: 'coding', lockedIn: true }, 4), 'coding · step 4');
  assert.equal(bubbleHead({ ...base, state: 'idle' }, 0), 'idle');

  for (const [state, label] of Object.entries(STATE_LABELS)) {
    assert.equal(label, label.toLowerCase(), `STATE_LABELS.${state} must be lowercase`);
    const head = bubbleHead({ ...base, state }, 0);
    assert.equal(head, head.toLowerCase(), `bubbleHead(${state}) must never contain uppercase letters`);
  }

  // Context hints remain lowercase and strip private project names in streamSafe mode
  const ctx = {
    project: { name: 'SecretApp', archetype: 'Desktop Plugin' },
    activity: { intent: 'Styling', why: 'Updating SecretApp menu' },
  };
  assert.equal(contextBubbleHint(ctx, false), 'updating secretapp menu');
  assert.equal(contextBubbleHint(ctx, true), 'desktop plugin · styling');
});


import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STATE_LABELS,
  bubbleHead,
  contextBubbleHint,
  countWorkingBabies,
  formatWaitingOnCopies,
  formatWorkerDoneLine,
  isTrulyAllDone,
  isWaitingOnTeam,
} from '../overlay/bubble-copy.ts';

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

test('completion helpers distinguish waiting_for_team, worker_done, and true all_done accurately', () => {
  const base = {
    now: 1000,
    state: 'celebrating',
    lockedIn: false,
    detail: 'task wrapped up cleanly!',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 75, energy: 80, xp: 0, level: 7, nextLevelXp: 400 },
  };

  // Active working copy blocks false done; monitor waiting and recalled copies do not count as working.
  const mixedBabies = {
    a1: { label: 'core-arch', phase: 'working', state: 'coding', workerStatus: 'working', spawnedAt: 100 },
    a2: { label: 'monitor', phase: 'working', state: 'idle', workerStatus: 'waiting', spawnedAt: 100 },
    a3: { label: 'verifier', phase: 'working', state: 'idle', workerStatus: 'done', recalled: true, spawnedAt: 100 },
    a4: { label: 'overlay-sys', phase: 'returning', state: 'celebrating', workerStatus: 'done', spawnedAt: 100 },
  };
  assert.equal(countWorkingBabies({ ...base, babies: mixedBabies }), 1);
  assert.equal(isWaitingOnTeam({ ...base, babies: mixedBabies }), true);
  assert.equal(isTrulyAllDone({ ...base, babies: mixedBabies }), false);
  assert.equal(bubbleHead({ ...base, babies: mixedBabies }, 0), 'agents');

  // Explicit server turnCompletion=waiting_for_team suppresses done even with 0 visible babies.
  assert.equal(isWaitingOnTeam({ ...base, turnCompletion: 'waiting_for_team', activeWorkersCount: 2 }), true);
  assert.equal(isTrulyAllDone({ ...base, turnCompletion: 'waiting_for_team', activeWorkersCount: 2 }), false);
  assert.equal(bubbleHead({ ...base, turnCompletion: 'waiting_for_team', activeWorkersCount: 2 }, 0), 'agents');

  // True all_done fires only when activeWorkersCount === 0 and turnCompletion === 'all_done'.
  assert.equal(isWaitingOnTeam({ ...base, turnCompletion: 'all_done', activeWorkersCount: 0 }), false);
  assert.equal(isTrulyAllDone({ ...base, turnCompletion: 'all_done', activeWorkersCount: 0 }), true);
  assert.equal(bubbleHead({ ...base, turnCompletion: 'all_done', activeWorkersCount: 0 }, 0), 'done');

  assert.equal(formatWaitingOnCopies(0), 'waiting on copies');
  assert.equal(formatWaitingOnCopies(1), 'waiting on 1 copy');
  assert.equal(formatWaitingOnCopies(3), 'waiting on 3 copies');

  assert.equal(
    formatWorkerDoneLine({ id: '1', label: 'Core-Arch', status: 'done', remainingWorkers: 2, ts: 1000 }, false),
    'core-arch finished · 2 still working'
  );
  assert.equal(
    formatWorkerDoneLine({ id: '1', label: 'Core-Arch', status: 'error', remainingWorkers: 1, ts: 1000 }, true),
    'a copy hit a snag · 1 still working'
  );
  assert.equal(
    formatWorkerDoneLine({ id: '1', label: 'UI-UX', status: 'done', remainingWorkers: 0, ts: 1000 }, false),
    'ui-ux finished'
  );
});


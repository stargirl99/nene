import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalToastFor, toastFor } from '../overlay/toasts.mjs';

test('done stop event produces Nene finished toast when unfocused', () => {
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' },
    { activeConv: 'c1', reasoning: 'All 49 tests passed and plugin refreshed.', detail: 'done' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.deepEqual(res, {
    title: 'Nene finished',
    body: 'All 49 tests passed and plugin refreshed.',
    kind: 'done',
  });
});

test('error stop event produces Something broke toast', () => {
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'ERROR', error: 'build failed' },
    { activeConv: 'c1', reasoning: 'hit a snag: build failed', detail: 'error' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.deepEqual(res, {
    title: 'Something broke',
    body: 'hit a snag: build failed',
    kind: 'error',
  });
});

test('no toast when focused, in focusMode, throttled, canceled, or non-active conv', () => {
  const stopEv = { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' };
  const snap = { activeConv: 'c1', reasoning: 'done', detail: 'done' };

  assert.equal(
    toastFor(stopEv, snap, { agFocused: true, focusMode: false, lastToastAt: 0, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(stopEv, snap, { agFocused: false, focusMode: true, lastToastAt: 0, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(stopEv, snap, { agFocused: false, focusMode: false, lastToastAt: 7000, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(
      { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' },
      snap,
      { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
    ),
    null
  );
  assert.equal(
    toastFor(
      { v: 1, ts: 10000, kind: 'stop', conv: 'other', reason: 'NO_TOOL_CALL' },
      snap,
      { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
    ),
    null
  );
});

test('truncates body to 120 chars', () => {
  const longText = 'x'.repeat(200);
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' },
    { activeConv: 'c1', reasoning: longText, detail: '' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.equal(res.body.length, 120);
  assert.ok(res.body.endsWith('…'));
});

test('approvalToastFor fires once per pending approval when unfocused and not in focusMode', () => {
  const snap = { awaitingApproval: true, detail: 'running npm test' };
  const ok = approvalToastFor(snap, { agFocused: false, focusMode: false, alreadyNotified: false });
  assert.equal(ok.kind, 'approval');
  assert.match(ok.title, /needs your ok/i);
  assert.equal(approvalToastFor(snap, { agFocused: false, focusMode: false, alreadyNotified: true }), null);
  assert.equal(approvalToastFor(snap, { agFocused: true, focusMode: false, alreadyNotified: false }), null);
  assert.equal(approvalToastFor(snap, { agFocused: false, focusMode: true, alreadyNotified: false }), null);
});


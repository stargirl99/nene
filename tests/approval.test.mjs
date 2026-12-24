import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPROVAL_MAX_MS,
  APPROVAL_PRE_EVENT,
  APPROVAL_WAIT_MS,
  approvalSignal,
  isAwaitingApproval,
} from '../server/approval.mjs';

test('approvalSignal returns maybe when run_command tool_pre is open >= 4000ms and pre-event is enabled', () => {
  const events = [
    { v: 1, ts: 1000, kind: 'invoke', conv: 'c1', inv: 0 },
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'rm x' } },
  ];
  assert.equal(approvalSignal(events, 'c1', 2000 + APPROVAL_WAIT_MS - 1, true), 'none');
  assert.equal(approvalSignal(events, 'c1', 2000 + APPROVAL_WAIT_MS, true), 'maybe');
});

test('approvalSignal returns none after tool_post, stop, or for non-command tools', () => {
  const withPost = [
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' },
    { v: 1, ts: 3000, kind: 'tool_post', conv: 'c1', tool: 'run_command' },
  ];
  assert.equal(approvalSignal(withPost, 'c1', 10000, true), 'none');

  const withStop = [
    { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' },
    { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' },
  ];
  assert.equal(approvalSignal(withStop, 'c1', 10000, true), 'none');

  const editOnly = [{ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'edit_file' }];
  assert.equal(approvalSignal(editOnly, 'c1', 10000, true), 'none');
});

test('approvalSignal always returns none when pre-event flag is false', () => {
  const events = [{ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command' }];
  assert.equal(approvalSignal(events, 'c1', 20000, false), 'none');
  assert.equal(typeof APPROVAL_PRE_EVENT, 'boolean');
});

test('isAwaitingApproval expires after APPROVAL_MAX_MS and rejects non-finite timestamps', () => {
  assert.equal(isAwaitingApproval(1000, 1000 + APPROVAL_WAIT_MS, true), true);
  assert.equal(isAwaitingApproval(1000, 1000 + APPROVAL_MAX_MS + 1, true), false);
  assert.equal(isAwaitingApproval(Infinity, 10000, true), false);
});



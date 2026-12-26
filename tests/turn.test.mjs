import test from 'node:test';
import assert from 'node:assert/strict';

import { turnSteps } from '../server/turn.mjs';

test('turnSteps slices at the last invoke with inv === 0 for the target conversation', () => {
  const events = [
    { v: 1, ts: 100, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'old turn' },
    { v: 1, ts: 110, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'old.ts' } },
    { v: 1, ts: 200, kind: 'invoke', conv: 'c2', inv: 0, prompt: 'other conv' },
    { v: 1, ts: 300, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'fix parser bug' },
    { v: 1, ts: 310, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'src/parser.ts' } },
    { v: 1, ts: 320, kind: 'invoke', conv: 'c1', inv: 1 },
    {
      v: 1,
      ts: 330,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'edit_file',
      args: { Path: 'src/parser.ts', Target: 'a', Replacement: 'b' },
    },
    { v: 1, ts: 340, kind: 'tool_post', conv: 'c1', tool: 'edit_file' },
  ];

  const steps = turnSteps(events, 'c1');
  assert.ok(steps.every((s) => s.ts >= 300), 'must exclude steps before latest inv===0');
  assert.equal(steps[0].tool, 'invoke');
  assert.match(steps[0].reason, /fix parser bug/);
  const editStep = steps.find((s) => s.tool === 'edit_file');
  assert.ok(editStep, 'should include edit step');
  assert.equal(editStep.state, 'coding');
  assert.ok(editStep.work, 'should attach WorkItem to edit step');
  assert.equal(editStep.work.kind, 'edit');
  assert.equal(editStep.work.file, 'src/parser.ts');
});

test('turnSteps attaches errors to failed tool steps and records error stops', () => {
  const events = [
    { v: 1, ts: 1000, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'run tests' },
    { v: 1, ts: 1010, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } },
    { v: 1, ts: 1050, kind: 'tool_post', conv: 'c1', tool: 'run_command', error: 'AssertionError: expected 1 to equal 2' },
    { v: 1, ts: 1060, kind: 'stop', conv: 'c1', error: 'test suite failed' },
  ];

  const steps = turnSteps(events, 'c1');
  const cmdStep = steps.find((s) => s.tool === 'run_command');
  assert.ok(cmdStep);
  assert.equal(cmdStep.state, 'error');
  assert.match(cmdStep.error, /AssertionError/);
  assert.equal(cmdStep.work?.kind, 'command');

  const stopStep = steps.find((s) => s.tool === 'stop');
  assert.ok(stopStep);
  assert.equal(stopStep.state, 'error');
  assert.match(stopStep.error, /test suite failed/);
});

test('readTurnSteps caches results when events.jsonl is unchanged', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { appendEvent } = await import('../server/events.mjs');
  const { clearTurnCache, readTurnSteps } = await import('../server/turn.mjs');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-turn-cache-'));
  try {
    clearTurnCache();
    appendEvent(dir, { v: 1, ts: 1000, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'test cache' });
    appendEvent(dir, { v: 1, ts: 1100, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'a.mjs' } });
    const first = readTurnSteps(dir, 'c1');
    assert.equal(first.length, 2);

    const second = readTurnSteps(dir, 'c1');
    assert.equal(second, first, 'unchanged events.jsonl should return cached array reference');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('turnSteps marks intermediate non-idle stops as delegating and honors TERMINAL_CUSTOM_HOOK with fullyIdle=true', () => {
  const steps = turnSteps(
    [
      { v: 1, ts: 1000, kind: 'invoke', conv: 'c1', inv: 0, prompt: '/swarm audit' },
      { v: 1, ts: 1100, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL', fullyIdle: false },
      { v: 1, ts: 1200, kind: 'stop', conv: 'c1', reason: 'TERMINAL_CUSTOM_HOOK' },
      { v: 1, ts: 1300, kind: 'stop', conv: 'c1', reason: 'TERMINAL_CUSTOM_HOOK', fullyIdle: true },
    ],
    'c1'
  );
  const stops = steps.filter((s) => s.tool === 'stop');
  assert.equal(stops.length, 3);
  assert.equal(stops[0].state, 'delegating');
  assert.equal(stops[1].state, 'delegating');
  assert.equal(stops[2].state, 'celebrating');
});


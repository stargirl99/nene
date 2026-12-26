import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { AntigravityWindowTracker } from '../overlay/window-tracker.mjs';
import { focusAntigravity, setFocusTracker } from '../overlay/focus.mjs';

function makeFakeProc() {
  const proc = new EventEmitter();
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.written = [];
  proc.stdin.on('data', (chunk) => {
    proc.written.push(chunk.toString('utf8'));
  });
  proc.killed = false;
  proc.kill = () => {
    proc.killed = true;
  };
  return proc;
}

test('AntigravityWindowTracker sends workspace hint, tracks lastHwnd, and resolves fast focus via stdin', async () => {
  const proc = makeFakeProc();
  const tracker = new AntigravityWindowTracker(1234, {
    platform: 'win32',
    spawn: () => proc,
  });

  const updates = [];
  tracker.on('update', (u) => updates.push(u));
  tracker.setWorkspace('F:\\Archive v4\\Projects\\nene');
  tracker.start();

  assert.equal(proc.written.join(''), 'ws nene\n');

  proc.stdout.write(
    `${JSON.stringify({
      found: true,
      hwnd: 264800,
      minimized: false,
      focused: true,
      selfFocused: false,
      left: 0,
      top: 0,
      width: 1920,
      height: 1032,
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(updates.length, 1);
  assert.equal(tracker.lastHwnd, 264800);

  const focusPromise = tracker.focus();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(proc.written.join('').includes('focus 264800\n'));

  proc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 264800 })}\n`);
  const ok = await focusPromise;
  assert.equal(ok, true);

  // Also test focusAntigravity fast path using setFocusTracker.
  if (process.platform === 'win32') {
    setFocusTracker(tracker);
    const fastP = focusAntigravity();
    await new Promise((r) => setTimeout(r, 10));
    proc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 264800 })}\n`);
    const fastOk = await fastP;
    assert.equal(fastOk, true);
    setFocusTracker(null);
  }

  tracker.stop();
  assert.equal(proc.killed, true);
});

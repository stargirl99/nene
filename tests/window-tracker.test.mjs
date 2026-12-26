import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { AntigravityWindowTracker } from '../overlay/window-tracker.mjs';
import { focusAntigravity, setFocusTracker } from '../overlay/focus.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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
      kind: 'ide',
      title: 'nene - Antigravity IDE',
      minimized: false,
      focused: true,
      selfFocused: false,
      fgKind: 'target',
      left: 0,
      top: 0,
      width: 1920,
      height: 1032,
      windows: [
        { hwnd: 264800, kind: 'ide', title: 'nene - Antigravity IDE', left: 0, top: 0, width: 1920, height: 1032, minimized: false, focused: true },
        { hwnd: 551100, kind: 'app', title: 'Antigravity', left: 1920, top: 0, width: 1440, height: 900, minimized: false, focused: false },
      ],
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(updates.length, 1);
  assert.equal(tracker.lastHwnd, 264800);
  assert.equal(tracker.lastKind, 'ide');
  assert.equal(tracker.windows.length, 2);
  assert.equal(updates[0].fgKind, 'target');

  // Switching to Antigravity App updates lastHwnd and lastKind cleanly
  proc.stdout.write(
    `${JSON.stringify({
      found: true,
      hwnd: 551100,
      kind: 'app',
      title: 'Antigravity',
      minimized: false,
      focused: true,
      selfFocused: false,
      fgKind: 'shell-toast',
      left: 1920,
      top: 0,
      width: 1440,
      height: 900,
      windows: [
        { hwnd: 264800, kind: 'ide', title: 'nene - Antigravity IDE', left: 0, top: 0, width: 1920, height: 1032, minimized: false, focused: false },
        { hwnd: 551100, kind: 'app', title: 'Antigravity', left: 1920, top: 0, width: 1440, height: 900, minimized: false, focused: true },
      ],
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(tracker.lastHwnd, 551100);
  assert.equal(tracker.lastKind, 'app');
  assert.equal(updates[1].fgKind, 'shell-toast');

  // shell-other fgKind is forwarded cleanly for toast grace evaluation
  proc.stdout.write(
    `${JSON.stringify({
      found: true,
      hwnd: 551100,
      kind: 'app',
      title: 'Antigravity',
      minimized: false,
      focused: false,
      selfFocused: false,
      fgKind: 'shell-other',
      left: 1920,
      top: 0,
      width: 1440,
      height: 900,
      windows: [
        { hwnd: 551100, kind: 'app', title: 'Antigravity', left: 1920, top: 0, width: 1440, height: 900, minimized: false, focused: false },
      ],
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(updates[2].fgKind, 'shell-other');

  const focusPromise = tracker.focus();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(proc.written.join('').includes('focus 551100\n'));

  proc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 551100 })}\n`);
  const ok = await focusPromise;
  assert.equal(ok, true);

  // Also test focusAntigravity fast path using setFocusTracker.
  if (process.platform === 'win32') {
    setFocusTracker(tracker);
    const fastP = focusAntigravity();
    await new Promise((r) => setTimeout(r, 10));
    proc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 551100 })}\n`);
    const fastOk = await fastP;
    assert.equal(fastOk, true);
    setFocusTracker(null);
  }

  tracker.stop();
  assert.equal(proc.killed, true);
});

test('window-tracker.ps1 notification shell classifier handles Win11 hosts without matching Start/Search/Quick settings', () => {
  const psSrc = fs.readFileSync(path.join(__dirname, '..', 'overlay', 'window-tracker.ps1'), 'utf8');
  assert.ok(psSrc.includes('IsExcludedShellSurfaceTitle'));
  for (const excluded of ['Start', 'Search', 'Quick settings', 'Control Center', 'Action Center', 'Task Switching', 'Task View']) {
    assert.ok(psSrc.includes(`"${excluded}"`), `expected excluded shell surface "${excluded}"`);
  }
  assert.ok(psSrc.includes('ShellExperienceHost'));
  assert.ok(psSrc.includes('ShellHost'));
  assert.ok(psSrc.includes('Xaml_WindowedPopupClass'));
  assert.ok(psSrc.includes('NotifyIconOverflowWindow'));
  assert.ok(!psSrc.includes('w <= 560 && h <= 380'), 'must not reject full-height Win11 toast CoreWindow rects');
});

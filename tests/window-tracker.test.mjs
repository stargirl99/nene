import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { AntigravityWindowTracker, selectWindowDriver } from '../overlay/window-tracker.mjs';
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

test('selectWindowDriver routes win32, darwin, linux X11, and linux Wayland', () => {
  const dir = path.join('tmp', 'overlay');

  const win = selectWindowDriver('win32', {}, dir);
  assert.equal(win.kind, 'win32');
  assert.equal(win.cmd, 'powershell.exe');
  assert.equal(win.args[win.args.length - 1], path.join(dir, 'window-tracker.ps1'));

  const mac = selectWindowDriver('darwin', {}, dir);
  assert.equal(mac.kind, 'darwin');
  assert.equal(mac.cmd, 'osascript');
  assert.deepEqual(mac.args, ['-l', 'JavaScript', path.join(dir, 'platform', 'macos-window-helper.js')]);

  const x11 = selectWindowDriver('linux', { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }, dir);
  assert.equal(x11.kind, 'linux-x11');
  assert.equal(x11.cmd, 'python3');
  assert.deepEqual(x11.args, [path.join(dir, 'platform', 'linux-x11-tracker.py')]);

  const wlNode = selectWindowDriver('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }, dir, {});
  assert.equal(wlNode.kind, 'linux-wayland');
  assert.equal(wlNode.cmd, process.execPath);
  assert.deepEqual(wlNode.args, [path.join(dir, 'platform', 'linux-wayland-tracker.mjs')]);
  assert.equal(wlNode.env?.ELECTRON_RUN_AS_NODE, undefined);

  const wlElectron = selectWindowDriver(
    'linux',
    { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' },
    dir,
    { electron: '45.0.0' }
  );
  assert.equal(wlElectron.kind, 'linux-wayland');
  assert.equal(wlElectron.env?.ELECTRON_RUN_AS_NODE, '1');

  const hypr = selectWindowDriver('linux', { HYPRLAND_INSTANCE_SIGNATURE: 'sig-1' }, dir);
  assert.equal(hypr.kind, 'linux-wayland');

  const sway = selectWindowDriver('linux', { SWAYSOCK: '/run/user/1000/sway.sock' }, dir);
  assert.equal(sway.kind, 'linux-wayland');

  assert.equal(selectWindowDriver('freebsd', {}, dir), null);
});

test('AntigravityWindowTracker spawns platform drivers on darwin and linux and resolves focus', async () => {
  // macOS JXA driver
  const macCalls = [];
  const macProc = makeFakeProc();
  const macTracker = new AntigravityWindowTracker(4321, {
    platform: 'darwin',
    env: { HOME: '/Users/test' },
    spawn: (cmd, args, opts) => {
      macCalls.push({ cmd, args, opts });
      return macProc;
    },
  });

  const macUpdates = [];
  macTracker.on('update', (u) => macUpdates.push(u));
  macTracker.setWorkspace('/Users/test/projects/nene');
  macTracker.start();

  assert.equal(macCalls.length, 1);
  assert.equal(macCalls[0].cmd, 'osascript');
  assert.equal(macCalls[0].args[0], '-l');
  assert.equal(macCalls[0].args[1], 'JavaScript');
  assert.ok(macCalls[0].args[2].endsWith(path.join('platform', 'macos-window-helper.js')));
  assert.equal(macCalls[0].opts.env.MUKA_SELF_PID, '4321');
  assert.equal(macProc.written.join(''), 'ws nene\n');

  macProc.stdout.write(
    `${JSON.stringify({
      found: true,
      hwnd: 9012,
      kind: 'ide',
      title: 'nene - Antigravity IDE',
      minimized: false,
      focused: true,
      selfFocused: false,
      fgKind: 'target',
      coordSpace: 'dip',
      permissions: { accessibility: false },
      left: 40,
      top: 60,
      width: 1200,
      height: 800,
      windows: [],
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(macUpdates.length, 1);
  assert.equal(macUpdates[0].coordSpace, 'dip');
  assert.deepEqual(macUpdates[0].permissions, { accessibility: false });
  assert.equal(macTracker.lastHwnd, 9012);

  const macFocusP = macTracker.focus();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(macProc.written.join('').includes('focus 9012\n'));
  macProc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 9012 })}\n`);
  assert.equal(await macFocusP, true);
  macTracker.stop();

  // Linux X11 driver
  const x11Calls = [];
  const x11Proc = makeFakeProc();
  const x11Tracker = new AntigravityWindowTracker(5678, {
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
    spawn: (cmd, args, opts) => {
      x11Calls.push({ cmd, args, opts });
      return x11Proc;
    },
  });
  x11Tracker.start();
  assert.equal(x11Calls.length, 1);
  assert.equal(x11Calls[0].cmd, 'python3');
  assert.ok(x11Calls[0].args[0].endsWith(path.join('platform', 'linux-x11-tracker.py')));

  const x11FocusP = x11Tracker.focus(777);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(x11Proc.written.join('').includes('focus 777\n'));
  x11Proc.stdout.write(`${JSON.stringify({ focusResult: true, hwnd: 777 })}\n`);
  assert.equal(await x11FocusP, true);
  x11Tracker.stop();

  // Linux Wayland driver
  const wlCalls = [];
  const wlProc = makeFakeProc();
  const wlTracker = new AntigravityWindowTracker(9999, {
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' },
    spawn: (cmd, args, opts) => {
      wlCalls.push({ cmd, args, opts });
      return wlProc;
    },
  });
  const wlUpdates = [];
  wlTracker.on('update', (u) => wlUpdates.push(u));
  wlTracker.start();
  assert.equal(wlCalls.length, 1);
  assert.equal(wlCalls[0].cmd, process.execPath);
  assert.ok(wlCalls[0].args[0].endsWith(path.join('platform', 'linux-wayland-tracker.mjs')));
  wlProc.stdout.write(
    `${JSON.stringify({
      found: true,
      hwnd: 1,
      kind: 'ide',
      minimized: false,
      focused: true,
      coordSpace: 'dip',
      waylandFallback: true,
      left: 0,
      top: 0,
      width: 0,
      height: 0,
      windows: [],
    })}\n`
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(wlUpdates.length, 1);
  assert.equal(wlUpdates[0].waylandFallback, true);
  wlTracker.stop();
});

test('AntigravityWindowTracker caps consecutive ENOENT/crash retries and resets counter on valid JSON', async () => {
  // ENOENT spawn errors cap after maxConsecutiveErrors (even if both error and exit fire)
  let enoentSpawns = 0;
  const errors = [];
  const enoentTracker = new AntigravityWindowTracker(1111, {
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
    maxConsecutiveErrors: 3,
    retryMs: 5,
    spawn: () => {
      enoentSpawns += 1;
      const p = makeFakeProc();
      queueMicrotask(() => {
        const err = new Error('spawn python3 ENOENT');
        err.code = 'ENOENT';
        p.emit('error', err);
        p.emit('exit', null, null);
      });
      return p;
    },
  });
  enoentTracker.on('error', (err) => errors.push(err.code));
  enoentTracker.start();

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(enoentSpawns, 3);
  assert.deepEqual(errors, ['ENOENT', 'ENOENT', 'ENOENT']);
  enoentTracker.stop();

  // Valid JSON resets consecutive failure counter
  let recoverySpawns = 0;
  const recoveryTracker = new AntigravityWindowTracker(2222, {
    platform: 'darwin',
    maxConsecutiveErrors: 3,
    retryMs: 5,
    spawn: () => {
      recoverySpawns += 1;
      const attempt = recoverySpawns;
      const p = makeFakeProc();
      queueMicrotask(() => {
        if (attempt === 3) {
          // Third spawn succeeds briefly, resetting consecutive failure count, then exits
          p.stdout.write(`${JSON.stringify({ found: false, windows: [] })}\n`);
          setTimeout(() => p.emit('exit', 1, null), 2);
        } else {
          // Immediate crash without valid JSON
          p.emit('exit', 1, null);
        }
      });
      return p;
    },
  });
  recoveryTracker.start();

  // Expect: 1 (fail 1), 2 (fail 2), 3 (valid JSON -> reset 0, exits), 4 (fail 1), 5 (fail 2), 6 (fail 3 -> stop)
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(recoverySpawns, 6);
  recoveryTracker.stop();
});

test('focusAntigravity uses resident tracker on all OSes and runs platform one-shot fallbacks cleanly', async () => {
  function spawnSeq(handlers) {
    const calls = [];
    const fn = (cmd, args, opts) => {
      const idx = calls.length;
      calls.push({ cmd, args, opts });
      const proc = new EventEmitter();
      proc.stdout = new PassThrough();
      proc.kill = () => {};
      const handler = handlers[idx] || { code: 1 };
      queueMicrotask(() => {
        if (handler.error) {
          proc.emit('error', handler.error);
          return;
        }
        if (handler.stdout) {
          proc.stdout.write(handler.stdout);
        }
        proc.stdout.end();
        proc.emit('close', handler.code ?? 0);
      });
      return proc;
    };
    return { calls, fn };
  }

  // Resident tracker fast path works on darwin and linux
  const seenHwnds = [];
  setFocusTracker({
    focus: async (hwnd) => {
      seenHwnds.push(hwnd);
      return true;
    },
  });
  try {
    assert.equal(await focusAntigravity({ platform: 'darwin', hwnd: 321 }), true);
    assert.equal(await focusAntigravity({ platform: 'linux', hwnd: 654 }), true);
    assert.deepEqual(seenHwnds, [321, 654]);
  } finally {
    setFocusTracker(null);
  }

  // Resident tracker returning false falls through to OS one-shot fallback
  setFocusTracker({ focus: async () => false });
  try {
    const { calls, fn } = spawnSeq([{ code: 0 }]);
    const ok = await focusAntigravity({ platform: 'darwin', spawn: fn });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'osascript');
  } finally {
    setFocusTracker(null);
  }

  // macOS fallback: tries Antigravity IDE, then falls back to Antigravity
  {
    const { calls, fn } = spawnSeq([{ code: 1 }, { code: 0 }]);
    const ok = await focusAntigravity({ platform: 'darwin', spawn: fn });
    assert.equal(ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].cmd, 'osascript');
    assert.ok(calls[0].args.join(' ').includes('Antigravity IDE'));
    assert.equal(calls[1].cmd, 'osascript');
    assert.ok(calls[1].args.join(' ').includes('"Antigravity"'));
  }

  // macOS fallback with kind: 'app' targets "Antigravity" directly
  {
    const { calls, fn } = spawnSeq([{ code: 0 }]);
    const ok = await focusAntigravity({ platform: 'darwin', kind: 'app', spawn: fn });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].args.join(' ').includes('"Antigravity"'));
    assert.ok(!calls[0].args.join(' ').includes('Antigravity IDE'));
  }

  // Linux Hyprland fallback
  {
    const { calls, fn } = spawnSeq([{ code: 0, stdout: 'ok\n' }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { HYPRLAND_INSTANCE_SIGNATURE: 'sig-1' },
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'hyprctl');
    assert.equal(calls[0].args[0], 'dispatch');
    assert.equal(calls[0].args[1], 'focuswindow');
  }

  // Linux Sway fallback with hwnd
  {
    const { calls, fn } = spawnSeq([{ code: 0, stdout: '[{"success":true}]\n' }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { SWAYSOCK: '/tmp/sway.sock' },
      hwnd: 42,
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'swaymsg');
    assert.deepEqual(calls[0].args, ['[con_id=42]', 'focus']);
  }

  // Linux X11 fallback: wmctrl ENOENT falls back to xdotool, missing both returns false cleanly
  {
    const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    const { calls, fn } = spawnSeq([{ error: err }, { code: 0 }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
      hwnd: 42,
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].cmd, 'wmctrl');
    assert.deepEqual(calls[0].args, ['-i', '-a', '0x2a']);
    assert.equal(calls[1].cmd, 'xdotool');
    assert.deepEqual(calls[1].args, ['windowactivate', '42']);
  }

  {
    const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    const { calls, fn } = spawnSeq([{ error: err }, { error: err }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
      hwnd: 42,
      spawn: fn,
    });
    assert.equal(ok, false);
    assert.equal(calls.length, 2);
  }

  // Linux generic Wayland returns false cleanly without spawning
  {
    const { calls, fn } = spawnSeq([]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' },
      spawn: fn,
    });
    assert.equal(ok, false);
    assert.equal(calls.length, 0);
  }

  // Windows one-shot fallback preserves powershell.exe + FOCUSED contract
  {
    const { calls, fn } = spawnSeq([{ code: 0, stdout: 'FOCUSED\r\n' }]);
    const ok = await focusAntigravity({ platform: 'win32', hwnd: 77, spawn: fn });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'powershell.exe');
    assert.ok(calls[0].args.includes('-TargetHwnd'));
    assert.ok(calls[0].args.includes('77'));
  }

  // Hyprland valid address falls through to class/title fallbacks if address fails
  {
    const { calls, fn } = spawnSeq([
      { code: 0, stdout: 'No such window found\n' },
      { code: 0, stdout: 'ok\n' },
    ]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { HYPRLAND_INSTANCE_SIGNATURE: 'sig-1' },
      address: '0x55a1b2c3',
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].args, ['dispatch', 'focuswindow', 'address:0x55a1b2c3']);
    assert.deepEqual(calls[1].args, ['dispatch', 'focuswindow', 'class:(?i)antigravity']);
  }

  // Hyprland malformed address is rejected before spawning hyprctl
  {
    const { calls, fn } = spawnSeq([{ code: 0, stdout: 'ok\n' }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { HYPRLAND_INSTANCE_SIGNATURE: 'sig-1' },
      address: '0x123; exec evil',
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, ['dispatch', 'focuswindow', 'class:(?i)antigravity']);
  }

  // Infinity and out-of-range hwnd values are rejected (treated as 0)
  {
    const { calls, fn } = spawnSeq([{ code: 0 }]);
    const ok = await focusAntigravity({
      platform: 'linux',
      env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
      hwnd: Infinity,
      spawn: fn,
    });
    assert.equal(ok, true);
    assert.equal(calls[0].cmd, 'wmctrl');
    assert.deepEqual(calls[0].args, ['-a', 'Antigravity IDE']);
  }
});

test('AntigravityWindowTracker sanitizes workspace names, validates hwnd, and fails open without error listener', async () => {
  // Newline/null injection in workspace path is stripped; backslash paths work on POSIX too
  const proc = makeFakeProc();
  const tracker = new AntigravityWindowTracker(3333, {
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
    spawn: () => proc,
  });
  tracker.setWorkspace('F:\\Archive v4\\Projects\\nene\nquit\r\nfocus 999\0');
  tracker.start();
  assert.equal(proc.written.join(''), 'ws nenequitfocus 999\n');

  // Infinity / huge float hwnd is ignored rather than sent as focus Infinity
  const p = tracker.focus(Infinity);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(proc.written.join('').includes('focus\n'));
  assert.ok(!proc.written.join('').includes('Infinity'));
  proc.stdout.write(`${JSON.stringify({ focusResult: true })}\n`);
  assert.equal(await p, true);
  tracker.stop();

  // ENOENT without an error listener fails open without throwing and caps retries
  let enoentCount = 0;
  const noListenerEnoent = new AntigravityWindowTracker(4444, {
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' },
    maxConsecutiveErrors: 2,
    retryMs: 5,
    spawn: () => {
      enoentCount += 1;
      const fp = makeFakeProc();
      queueMicrotask(() => {
        const err = Object.assign(new Error('spawn python3 ENOENT'), { code: 'ENOENT' });
        fp.emit('error', err);
      });
      return fp;
    },
  });
  noListenerEnoent.start();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(enoentCount, 2);
  noListenerEnoent.stop();

  // Synchronous spawn throw without an error listener fails open and caps retries
  let syncThrowCount = 0;
  const noListenerSync = new AntigravityWindowTracker(5555, {
    platform: 'darwin',
    maxConsecutiveErrors: 2,
    retryMs: 5,
    spawn: () => {
      syncThrowCount += 1;
      throw Object.assign(new Error('spawn EACCES'), { code: 'EACCES' });
    },
  });
  assert.doesNotThrow(() => noListenerSync.start());
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(syncThrowCount, 2);
  noListenerSync.stop();
});

test('window-tracker.ps1 filters DWM-cloaked frames and keeps Antigravity App focused on owned popups', () => {
  const ps1 = fs.readFileSync(path.join(__dirname, '..', 'overlay', 'window-tracker.ps1'), 'utf8');
  assert.match(ps1, /DWMWA_CLOAKED\s*=\s*14/);
  assert.match(ps1, /IsCloakedWindow/);
  assert.match(ps1, /GA_ROOTOWNER\s*=\s*3/);
  assert.match(ps1, /IsForegroundOwnedByTarget/);
  assert.match(ps1, /antigravity desktop/);
});

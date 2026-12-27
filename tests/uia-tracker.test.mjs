import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import {
  UiaTracker,
  parseUiaScanLine,
  physToWindowCss,
  selectAccessibilityDriver,
} from '../overlay/uia-tracker.mjs';

test('physToWindowCss converts physical screen rect to window-relative CSS px at 1.25 and 1.5 scale', () => {
  const win = { x: 100, y: 50, width: 1500, height: 900 };
  const r125 = physToWindowCss([600, 300, 500, 100], win, 1.25);
  assert.deepEqual(r125, { x: 400, y: 200, width: 400, height: 80 });

  const r150 = physToWindowCss([400, 200, 450, 90], win, 1.5);
  assert.deepEqual(r150, { x: 200, y: 100, width: 300, height: 60 });

  // Degenerate or zero scale falls back safely to 1
  const rZero = physToWindowCss([200, 150, 100, 40], win, 0);
  assert.deepEqual(rZero, { x: 100, y: 100, width: 100, height: 40 });
});

test('parseUiaScanLine parses valid scan payload and returns null on corrupt or empty lines', () => {
  assert.equal(parseUiaScanLine(''), null);
  assert.equal(parseUiaScanLine('not json {'), null);
  assert.equal(parseUiaScanLine('null'), null);

  const line = JSON.stringify({
    ts: 1700000000000,
    win: { x: 0, y: 0, width: 1920, height: 1032 },
    els: [{ role: 'ComboBox', name: 'Message input', aid: '', cls: '', rect: [1407, 917, 492, 40] }],
  });
  const parsed = parseUiaScanLine(line);
  assert.equal(parsed.win.width, 1920);
  assert.equal(parsed.els.length, 1);
  assert.equal(parsed.els[0].role, 'ComboBox');
});

function makeFakeProc() {
  const proc = new EventEmitter();
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.killed = false;
  proc.kill = () => {
    proc.killed = true;
  };
  return proc;
}

test('UiaTracker swallows stdin EPIPE, resets buf on restart, and ignores stale proc exit', () => {
  const procs = [];
  const tracker = new UiaTracker({
    platform: 'win32',
    spawn: () => {
      const p = makeFakeProc();
      procs.push(p);
      return p;
    },
  });

  const scans = [];
  tracker.on('scan', (s) => scans.push(s));

  tracker.start();
  assert.equal(procs.length, 1);
  const p1 = procs[0];

  // Async EPIPE on stdin must not throw an uncaught error.
  assert.doesNotThrow(() => {
    const err = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    p1.stdin.emit('error', err);
  });

  // Leave a partial corrupt fragment in buf, then stop and restart.
  p1.stdout.write('{"partial_corrupt": ');
  tracker.stop();
  tracker.start();
  assert.equal(procs.length, 2);
  const p2 = procs[1];

  // Stale exit from p1 must not clobber active p2.
  p1.emit('exit', 1);
  assert.equal(tracker.proc, p2);

  // Clean scan from p2 must parse without being corrupted by p1's partial fragment.
  p2.stdout.write(
    JSON.stringify({
      ts: 1700000001000,
      win: { x: 0, y: 0, width: 1280, height: 800 },
      els: [],
    }) + '\n'
  );
  assert.equal(scans.length, 1);
  assert.equal(scans[0].win.width, 1280);

  tracker.stop();
});

test('selectAccessibilityDriver routes win32, darwin (cached Swift binary or null), and linux AT-SPI2', () => {
  const baseDir = path.resolve('overlay');

  const winDriver = selectAccessibilityDriver('win32', {}, '', baseDir);
  assert.equal(winDriver.kind, 'win32');
  assert.equal(winDriver.cmd, 'powershell.exe');
  assert.ok(winDriver.args.includes(path.join(baseDir, 'uia-tracker.ps1')));

  // macOS without dataDir fails open cleanly.
  assert.equal(selectAccessibilityDriver('darwin', {}, '', baseDir), null);

  // macOS when swiftc / binary unavailable fails open cleanly.
  const macMissing = selectAccessibilityDriver('darwin', {}, '/tmp/nene-data', baseDir, {
    resolveMacAxBinary: () => null,
  });
  assert.equal(macMissing, null);

  // macOS with resolved Swift AX binary returns executable driver.
  let seenOpts = null;
  const macOk = selectAccessibilityDriver('darwin', {}, '/tmp/nene-data', baseDir, {
    resolveMacAxBinary: (o) => {
      seenOpts = o;
      return { binPath: '/tmp/nene-data/bin/muka-mac-ax-12345678' };
    },
  });
  assert.equal(seenOpts.dataDir, '/tmp/nene-data');
  assert.equal(seenOpts.scriptPath, path.join(baseDir, 'platform', 'macos-ax-helper.swift'));
  assert.deepEqual(macOk, {
    kind: 'darwin',
    cmd: '/tmp/nene-data/bin/muka-mac-ax-12345678',
    args: [],
  });

  // Linux routes to python3 + linux-atspi-tracker.py.
  const linuxDriver = selectAccessibilityDriver('linux', {}, '', baseDir);
  assert.equal(linuxDriver.kind, 'linux');
  assert.equal(linuxDriver.cmd, 'python3');
  assert.deepEqual(linuxDriver.args, [path.join(baseDir, 'platform', 'linux-atspi-tracker.py')]);

  // Unsupported platform returns null.
  assert.equal(selectAccessibilityDriver('freebsd', {}, '', baseDir), null);
});

test('UiaTracker stops restarting on clean code 0 exit and handles synchronous spawn errors fail-open', () => {
  // Clean exit 0 on Linux (e.g. AT-SPI2 disabled) must not schedule a restart.
  const linuxProcs = [];
  const linuxTracker = new UiaTracker({
    platform: 'linux',
    spawn: (cmd, args) => {
      const p = makeFakeProc();
      p.cmd = cmd;
      p.args = args;
      linuxProcs.push(p);
      return p;
    },
  });
  linuxTracker.start();
  assert.equal(linuxProcs.length, 1);
  assert.equal(linuxProcs[0].cmd, 'python3');
  linuxProcs[0].emit('exit', 0, null);
  assert.equal(linuxTracker.proc, null);
  assert.equal(linuxTracker.restartTimer, null);
  assert.equal(linuxTracker.crashCount, 0);
  linuxTracker.stop();

  // Non-zero exit schedules restart.
  const crashProcs = [];
  const crashTracker = new UiaTracker({
    platform: 'darwin',
    dataDir: '/tmp/nene-data',
    resolveMacAxBinary: () => ({ binPath: '/tmp/nene-data/bin/muka-mac-ax-abcdef12' }),
    spawn: (cmd, args) => {
      const p = makeFakeProc();
      p.cmd = cmd;
      p.args = args;
      crashProcs.push(p);
      return p;
    },
  });
  crashTracker.start();
  assert.equal(crashProcs.length, 1);
  assert.equal(crashProcs[0].cmd, '/tmp/nene-data/bin/muka-mac-ax-abcdef12');
  crashProcs[0].emit('exit', 1, null);
  assert.equal(crashTracker.proc, null);
  assert.ok(crashTracker.restartTimer !== null);
  assert.equal(crashTracker.crashCount, 1);
  crashTracker.stop();

  // Synchronous spawn failure fails open without throwing.
  const failTracker = new UiaTracker({
    platform: 'linux',
    spawn: () => {
      throw new Error('spawn ENOENT');
    },
  });
  assert.doesNotThrow(() => failTracker.start());
  assert.equal(failTracker.proc, null);
  failTracker.stop();
});


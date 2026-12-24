import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ensureOverlay,
  isOverlayRunning,
  resolveLaunchSpec,
  shouldAutostart,
} from '../overlay/launcher.mjs';
import { savePrefs } from '../overlay/prefs.mjs';

test('shouldAutostart matrix respects autostart flag, sessionBootAt, and 12h fallback', () => {
  const now = 1_750_000_000_000;
  const h = 3_600_000;

  assert.equal(shouldAutostart({ autostart: false, dismissedAt: 0, sessionBootAt: 200, now }), false);
  assert.equal(shouldAutostart({ autostart: true, dismissedAt: 100, sessionBootAt: 200, now }), true);
  assert.equal(shouldAutostart({ autostart: true, dismissedAt: 300, sessionBootAt: 200, now }), false);
  assert.equal(shouldAutostart({ autostart: true, dismissedAt: now - h, sessionBootAt: null, now }), false);
  assert.equal(shouldAutostart({ autostart: true, dismissedAt: now - 13 * h, sessionBootAt: null, now }), true);
  assert.equal(shouldAutostart({ autostart: true, dismissedAt: 0, sessionBootAt: null, now }), true);
});

test('isOverlayRunning handles missing, dead, live, and corrupt pid files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-pid-'));
  try {
    assert.equal(isOverlayRunning(dir), false);

    fs.writeFileSync(path.join(dir, 'overlay.pid'), '999999', 'utf8');
    assert.equal(isOverlayRunning(dir), false);

    fs.writeFileSync(path.join(dir, 'overlay.pid'), String(process.pid), 'utf8');
    assert.equal(isOverlayRunning(dir), true);

    fs.writeFileSync(path.join(dir, 'overlay.pid'), 'abc', 'utf8');
    assert.equal(isOverlayRunning(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveLaunchSpec validates launcher.json and target paths', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-spec-'));
  try {
    assert.equal(resolveLaunchSpec(dir), null);

    const mainPath = path.join(dir, 'main.mjs');
    fs.writeFileSync(mainPath, '// main\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'launcher.json'),
      JSON.stringify({ electronPath: path.join(dir, 'missing-electron.exe'), mainPath }),
      'utf8'
    );
    assert.equal(resolveLaunchSpec(dir), null);

    const electronPath = path.join(dir, 'electron.exe');
    fs.writeFileSync(electronPath, 'stub', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'launcher.json'),
      JSON.stringify({ electronPath, mainPath }),
      'utf8'
    );
    assert.deepEqual(resolveLaunchSpec(dir), { electronPath, mainPath });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureOverlay spawns detached, strips ELECTRON_RUN_AS_NODE, and is idempotent', () => {
  const pluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-plug-'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-data-'));
  const prevRunAsNode = process.env.ELECTRON_RUN_AS_NODE;
  try {
    // Missing launcher.json -> missing-electron + logged
    assert.equal(
      ensureOverlay({ pluginRoot, dataDir, reason: 'mcp-boot' }),
      'missing-electron'
    );
    assert.ok(fs.existsSync(path.join(dataDir, 'overlay.log')));

    const electronPath = path.join(pluginRoot, 'electron.exe');
    const mainPath = path.join(pluginRoot, 'main.mjs');
    fs.writeFileSync(electronPath, 'stub', 'utf8');
    fs.writeFileSync(mainPath, '// main', 'utf8');
    fs.writeFileSync(
      path.join(pluginRoot, 'launcher.json'),
      JSON.stringify({ electronPath, mainPath }),
      'utf8'
    );

    process.env.ELECTRON_RUN_AS_NODE = '1';
    const calls = [];
    let unrefCalled = false;
    let errorHandlerAttached = false;
    const fakeSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return {
        pid: process.pid,
        on(ev, fn) {
          if (ev === 'error' && typeof fn === 'function') {
            errorHandlerAttached = true;
          }
        },
        unref() {
          unrefCalled = true;
        },
      };
    };

    const r1 = ensureOverlay({
      pluginRoot,
      dataDir,
      reason: 'mcp-boot',
      spawnFn: fakeSpawn,
    });
    assert.equal(r1, 'spawned');
    assert.equal(calls.length, 1);
    assert.equal(unrefCalled, true);
    assert.equal(errorHandlerAttached, true, 'spawned child must attach an error listener to avoid unhandled crashes');
    assert.equal(calls[0].cmd, electronPath);
    assert.equal(calls[0].args[0], mainPath);
    assert.equal(calls[0].opts.detached, true);
    assert.equal(calls[0].opts.stdio, 'ignore');
    assert.equal('ELECTRON_RUN_AS_NODE' in calls[0].opts.env, false);
    assert.equal(calls[0].opts.env.PLUGIN_DATA, dataDir);

    // Second call sees live pid and returns running without re-spawning
    const r2 = ensureOverlay({
      pluginRoot,
      dataDir,
      reason: 'session-start',
      spawnFn: fakeSpawn,
    });
    assert.equal(r2, 'running');
    assert.equal(calls.length, 1);

    // Remove pid file, test disabled and dismissed
    fs.unlinkSync(path.join(dataDir, 'overlay.pid'));
    savePrefs(dataDir, { autostart: false });
    assert.equal(
      ensureOverlay({ pluginRoot, dataDir, reason: 'first-turn', spawnFn: fakeSpawn }),
      'disabled'
    );

    savePrefs(dataDir, { autostart: true, dismissedAt: 500 });
    fs.writeFileSync(path.join(dataDir, 'session.json'), JSON.stringify({ bootAt: 400 }), 'utf8');
    assert.equal(
      ensureOverlay({ pluginRoot, dataDir, reason: 'first-turn', spawnFn: fakeSpawn, now: 600 }),
      'dismissed'
    );
  } finally {
    if (prevRunAsNode === undefined) {
      delete process.env.ELECTRON_RUN_AS_NODE;
    } else {
      process.env.ELECTRON_RUN_AS_NODE = prevRunAsNode;
    }
    fs.rmSync(pluginRoot, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});


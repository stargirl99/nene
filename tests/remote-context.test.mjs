import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canAccessLocalWorkspace,
  createRemoteConversationPoller,
  isRemoteWorkspacePath,
  parseRemoteWorkspace,
} from '../server/remote-context.mjs';
import { clearProjectContextCache, resolveProjectContext } from '../server/project-context.mjs';
import { createDefaultState, deriveSnapshot } from '../server/state.mjs';
import { reduce } from '../server/reducer.mjs';

test('parseRemoteWorkspace detects SSH, WSL, remote URI, and remote POSIX workspaces cleanly', () => {
  const sshUri = parseRemoteWorkspace('vscode-remote://ssh-remote+haven/home/haven/summers_haven', {
    platform: 'win32',
  });
  assert.equal(sshUri.isRemote, true);
  assert.equal(sshUri.kind, 'ssh-remote');
  assert.equal(sshUri.host, 'haven');
  assert.equal(sshUri.projectName, 'summers_haven');

  const prefix = parseRemoteWorkspace('ssh-remote+devbox/srv/api-service', { platform: 'win32' });
  assert.equal(prefix.isRemote, true);
  assert.equal(prefix.host, 'devbox');
  assert.equal(prefix.projectName, 'api-service');

  const wsl = parseRemoteWorkspace('wsl+Ubuntu/home/sky/nene', { platform: 'win32' });
  assert.equal(wsl.isRemote, true);
  assert.equal(wsl.kind, 'wsl');
  assert.equal(wsl.host, 'Ubuntu');
  assert.equal(wsl.projectName, 'nene');

  const posixOnWin = parseRemoteWorkspace('/home/haven/summers_haven', { platform: 'win32' });
  assert.equal(posixOnWin.isRemote, true);
  assert.equal(posixOnWin.projectName, 'summers_haven');
  assert.equal(isRemoteWorkspacePath('/home/haven/summers_haven', { platform: 'win32' }), true);

  const localWin = parseRemoteWorkspace('f:\\Archive v4\\Projects\\nene', { platform: 'win32' });
  assert.equal(localWin.isRemote, false);
  assert.equal(localWin.projectName, 'nene');
  assert.equal(canAccessLocalWorkspace('vscode-remote://ssh-remote+haven/home/haven/app', { platform: 'win32' }), false);
});

test('resolveProjectContext and deriveSnapshot handle remote workspaces and UIA remote running fallback', () => {
  clearProjectContextCache();
  const ws = 'vscode-remote://ssh-remote+haven/home/haven/summers_haven';
  let st = createDefaultState(10_000);
  st = reduce(st, {
    v: 1,
    ts: 11_000,
    kind: 'invoke',
    conv: 'remote-conv-1',
    ws,
    inv: 0,
    remote: true,
    remoteHost: 'haven',
    remoteSource: 'relay',
    prompt: 'deploy remote server',
  });

  const ctx = resolveProjectContext(ws, st);
  assert.equal(ctx.project.name, 'summers_haven');
  assert.equal(ctx.project.remote, true);
  assert.equal(ctx.project.remoteHost, 'haven');

  const snap = deriveSnapshot(st, 12_000);
  assert.equal(snap.remote?.active, true);
  assert.equal(snap.remote?.host, 'haven');
  assert.equal(snap.remote?.label, 'remote · haven');

  // Zero-config UIA fallback wakes idle/sleeping Nene when a remote task's Stop/Cancel button is visible.
  const idleSt = createDefaultState(10_000);
  const remoteUiSnap = deriveSnapshot(idleSt, 500_000, { uiaRunning: true });
  assert.equal(remoteUiSnap.state, 'thinking');
  assert.equal(remoteUiSnap.lockedIn, true);
  assert.equal(remoteUiSnap.remote?.active, true);
  assert.equal(remoteUiSnap.remote?.source, 'uia');
});

test('createRemoteConversationPoller syncs RUN_STATE_RUNNING -> IDLE transitions via documented LS env vars', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-remote-poll-'));
  try {
    // Disabled cleanly when documented env vars are missing.
    const disabled = createRemoteConversationPoller({ dataDir: tmpDir, env: {} });
    assert.equal(disabled.enabled, false);
    assert.deepEqual(await disabled.pollOnce(), []);

    let now = 1_766_800_000_000;
    let phase = 'running';
    let lastLocalAt = 0;
    const emitted = [];
    const requests = [];

    const poller = createRemoteConversationPoller({
      dataDir: tmpDir,
      env: {
        ANTIGRAVITY_LS_ADDRESS: 'localhost:53255',
        ANTIGRAVITY_CSRF_TOKEN: 'test-token',
      },
      nowFn: () => now,
      getLastLocalEventAt: () => lastLocalAt,
      onEvent: (ev) => emitted.push(ev),
      fetchFn: async (url, init) => {
        requests.push({ url, headers: init.headers });
        return {
          ok: true,
          async json() {
            return {
              conversations: [
                {
                  id: 'cloud-conv-1',
                  metadata: { environmentId: 'cloud-vm-1' },
                  annotations: { title: 'Remote build' },
                  state: {
                    summary: 'Building remote image',
                    runState: phase === 'running' ? 'RUN_STATE_RUNNING' : 'RUN_STATE_IDLE',
                  },
                },
              ],
            };
          },
        };
      },
    });

    assert.equal(poller.enabled, true);

    // When local hooks just fired, poller skips synthesizing duplicate invoke.
    lastLocalAt = now - 1000;
    const skipped = await poller.pollOnce();
    assert.equal(skipped.length, 0);

    // Once local hooks are quiet (remote task), poller emits remote invoke.
    lastLocalAt = 0;
    const started = await poller.pollOnce();
    assert.equal(started.length, 1);
    assert.equal(started[0].kind, 'invoke');
    assert.equal(started[0].conv, 'cloud-conv-1');
    assert.equal(started[0].remote, true);
    assert.equal(started[0].remoteSource, 'api');
    assert.equal(started[0].remoteHost, 'cloud-vm-1');
    assert.equal(requests[0].headers['x-antigravity-csrf-token'], 'test-token');

    // Transition to IDLE emits remote stop.
    phase = 'idle';
    now += 5000;
    const stopped = await poller.pollOnce();
    assert.equal(stopped.length, 1);
    assert.equal(stopped[0].kind, 'stop');
    assert.equal(stopped[0].conv, 'cloud-conv-1');
    assert.equal(stopped[0].remote, true);
    assert.equal(emitted.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

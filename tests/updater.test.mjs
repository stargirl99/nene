import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  applyUpdate,
  checkForUpdates,
  createUpdateController,
  getInitialUpdateStatus,
  inferRepoRootFromElectronPath,
  isValidBranchName,
  parseGitHubOwnerRepo,
  resolveElectronPathFromRepo,
  resolveRepoContext,
} from '../server/updater.mjs';

function rmDirSafe(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  const clearRo = (p) => {
    try {
      const st = fs.lstatSync(p);
      if (st.isDirectory()) {
        for (const entry of fs.readdirSync(p)) {
          clearRo(path.join(p, entry));
        }
      }
      fs.chmodSync(p, 0o666);
    } catch {
      // ignore permission errors on temp cleanup
    }
  };
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 40 });
  } catch {
    clearRo(dir);
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 40 });
    } catch {
      // best-effort temp cleanup on Windows
    }
  }
}

function gitSync(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Bot',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Bot',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_TERMINAL_PROMPT: '0',
    },
  }).trim();
}

function makeTempGitFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-updater-'));
  const bare = path.join(base, 'origin.git');
  const seed = path.join(base, 'seed');
  const clone = path.join(base, 'clone');
  const dataDir = path.join(base, 'data');

  fs.mkdirSync(bare, { recursive: true });
  fs.mkdirSync(seed, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  gitSync(bare, ['init', '--bare']);
  gitSync(seed, ['init', '-b', 'main']);
  fs.writeFileSync(
    path.join(seed, 'package.json'),
    JSON.stringify({ name: 'muka-pet', version: '0.9.0-beta.1', dependencies: {} }, null, 2),
    'utf8'
  );
  fs.mkdirSync(path.join(seed, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'scripts', 'build-ui.mjs'),
    `import fs from 'node:fs';\nfs.writeFileSync('built.marker', 'ok', 'utf8');\n`,
    'utf8'
  );
  fs.writeFileSync(path.join(seed, 'README.md'), 'v1\n', 'utf8');
  gitSync(seed, ['add', '.']);
  gitSync(seed, ['commit', '-m', 'initial release']);
  gitSync(seed, ['remote', 'add', 'origin', bare]);
  gitSync(seed, ['push', '-u', 'origin', 'main']);
  gitSync(bare, ['symbolic-ref', 'HEAD', 'refs/heads/main']);

  gitSync(base, ['clone', bare, clone]);
  fs.mkdirSync(path.join(clone, 'node_modules'), { recursive: true });

  return { base, bare, seed, clone, dataDir };
}

test('isValidBranchName and parseGitHubOwnerRepo validate inputs strictly', () => {
  assert.equal(isValidBranchName('main'), true);
  assert.equal(isValidBranchName('feat/auto-update_1'), true);
  assert.equal(isValidBranchName('HEAD'), false);
  assert.equal(isValidBranchName('--upload-pack=evil'), false);
  assert.equal(isValidBranchName('main..other'), false);
  assert.equal(isValidBranchName(''), false);

  assert.deepEqual(parseGitHubOwnerRepo('https://github.com/stargirl99/nene.git'), {
    owner: 'stargirl99',
    repo: 'nene',
  });
  assert.deepEqual(parseGitHubOwnerRepo('https://github.com/stargirl99/nene'), {
    owner: 'stargirl99',
    repo: 'nene',
  });
  assert.deepEqual(parseGitHubOwnerRepo('git@github.com:stargirl99/nene.git'), {
    owner: 'stargirl99',
    repo: 'nene',
  });
  assert.equal(parseGitHubOwnerRepo('https://example.com/foo/bar'), null);
});

test('resolveRepoContext locates repo from direct checkout, launcher repoRoot, or legacy electronPath', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ctx-'));
  try {
    const repo = path.join(base, 'repo');
    const plugin = path.join(base, 'plugin');
    const electronBin = path.join(repo, 'node_modules', 'electron', 'dist', 'electron.exe');
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    fs.mkdirSync(path.dirname(electronBin), { recursive: true });
    fs.mkdirSync(plugin, { recursive: true });
    fs.writeFileSync(electronBin, 'stub', 'utf8');
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ version: '0.9.0-beta.1' }), 'utf8');

    // Direct checkout
    const direct = resolveRepoContext(repo);
    assert.equal(direct.canApply, true);
    assert.equal(direct.runningFromPlugin, false);
    assert.equal(direct.repoRoot, repo);

    // Plugin with legacy launcher.json (no repoRoot field, inferred from electronPath)
    fs.writeFileSync(
      path.join(plugin, 'launcher.json'),
      JSON.stringify({ electronPath: electronBin, mainPath: path.join(plugin, 'overlay', 'main.mjs') }),
      'utf8'
    );
    const legacy = resolveRepoContext(plugin);
    assert.equal(legacy.canApply, true);
    assert.equal(legacy.runningFromPlugin, true);
    assert.equal(legacy.repoRoot, repo);

    // Standalone plugin with no git checkout anywhere
    const isolated = path.join(base, 'isolated');
    fs.mkdirSync(isolated, { recursive: true });
    fs.writeFileSync(path.join(isolated, 'plugin.json'), JSON.stringify({ version: '0.9.0-beta.1' }), 'utf8');
    const noGit = resolveRepoContext(isolated);
    assert.equal(noGit.canApply, false);
    assert.equal(noGit.installedVersion, '0.9.0-beta.1');
  } finally {
    rmDirSafe(base);
  }
});

test('resolveElectronPathFromRepo and inferRepoRootFromElectronPath support macOS .app bundle depth and Linux/Windows paths', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-mac-ctx-'));
  try {
    const repo = path.join(base, 'repo');
    const plugin = path.join(base, 'plugin');
    const macElectron = path.join(
      repo,
      'node_modules',
      'electron',
      'dist',
      'Electron.app',
      'Contents',
      'MacOS',
      'Electron'
    );
    const linuxElectron = path.join(repo, 'node_modules', 'electron', 'dist', 'electron');
    const winElectron = path.join(repo, 'node_modules', 'electron', 'dist', 'electron.exe');

    fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    fs.mkdirSync(path.dirname(macElectron), { recursive: true });
    fs.mkdirSync(plugin, { recursive: true });
    fs.writeFileSync(macElectron, 'stub', 'utf8');
    fs.writeFileSync(linuxElectron, 'stub', 'utf8');
    fs.writeFileSync(winElectron, 'stub', 'utf8');

    // Legacy launcher.json pointing into 6-level macOS .app bundle resolves repoRoot
    fs.writeFileSync(
      path.join(plugin, 'launcher.json'),
      JSON.stringify({ electronPath: macElectron, mainPath: path.join(plugin, 'overlay', 'main.mjs') }),
      'utf8'
    );
    const macCtx = resolveRepoContext(plugin);
    assert.equal(macCtx.repoRoot, repo);
    assert.equal(macCtx.canApply, true);
    assert.equal(macCtx.runningFromPlugin, true);

    assert.equal(resolveElectronPathFromRepo(repo, 'darwin'), macElectron);
    assert.equal(resolveElectronPathFromRepo(repo, 'linux'), linuxElectron);
    assert.equal(resolveElectronPathFromRepo(repo, 'win32'), winElectron);
    assert.equal(resolveElectronPathFromRepo(plugin, 'darwin'), '');

    assert.equal(
      inferRepoRootFromElectronPath('/Users/alice/nene/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
      '/Users/alice/nene'
    );
    assert.equal(
      inferRepoRootFromElectronPath('/home/alice/nene/node_modules/electron/dist/electron'),
      '/home/alice/nene'
    );
    assert.equal(
      inferRepoRootFromElectronPath('C:\\Projects\\nene\\node_modules\\electron\\dist\\electron.exe'),
      'C:\\Projects\\nene'
    );
    assert.equal(inferRepoRootFromElectronPath('/Applications/Electron.app/Contents/MacOS/Electron'), '');
  } finally {
    rmDirSafe(base);
  }
});

test('checkForUpdates and applyUpdate work end-to-end against a real git remote and guard dirty worktrees', async () => {
  const fx = makeTempGitFixture();
  try {
    // 1. Initially synced -> up-to-date
    const st1 = await checkForUpdates({ appRoot: fx.clone, dataDir: fx.dataDir });
    assert.equal(st1.phase, 'up-to-date');
    assert.equal(st1.available, false);
    assert.equal(st1.behind, 0);
    assert.equal(st1.canApply, true);

    const noop = await applyUpdate({ appRoot: fx.clone, dataDir: fx.dataDir, skipInstallPlugin: true });
    assert.equal(noop.ok, true);
    assert.equal(noop.updated, false);
    assert.equal(noop.status.phase, 'up-to-date');

    // 2. Push a new commit to bare origin -> checkForUpdates detects 1 commit behind
    fs.writeFileSync(path.join(fx.seed, 'README.md'), 'v2\n', 'utf8');
    gitSync(fx.seed, ['add', 'README.md']);
    gitSync(fx.seed, ['commit', '-m', 'add shiny feature']);
    gitSync(fx.seed, ['push', 'origin', 'main']);

    const st2 = await checkForUpdates({ appRoot: fx.clone, dataDir: fx.dataDir });
    assert.equal(st2.phase, 'available');
    assert.equal(st2.available, true);
    assert.equal(st2.behind, 1);
    assert.equal(st2.updateCount, 1);
    assert.equal(st2.summary, 'add shiny feature');
    assert.equal(st2.commits.length, 1);

    // 3. Dirty tracked file blocks pull safely without losing user edits
    fs.writeFileSync(path.join(fx.clone, 'README.md'), 'local wip\n', 'utf8');
    const blocked = await applyUpdate({ appRoot: fx.clone, dataDir: fx.dataDir, skipInstallPlugin: true });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.updated, false);
    assert.equal(blocked.status.reason, 'dirty-worktree');
    assert.equal(fs.readFileSync(path.join(fx.clone, 'README.md'), 'utf8'), 'local wip\n');

    // 4. Clean working tree -> applyUpdate pulls, builds, persists state, and requests restart
    gitSync(fx.clone, ['checkout', '--', 'README.md']);
    const phases = [];
    const applied = await applyUpdate({
      appRoot: fx.clone,
      dataDir: fx.dataDir,
      skipInstallPlugin: true,
      onProgress: (s) => phases.push(s.phase),
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.updated, true);
    assert.equal(applied.needsRestart, true);
    assert.equal(applied.status.phase, 'updated');
    assert.equal(applied.status.available, false);
    assert.equal(applied.status.behind, 0);
    assert.ok(applied.status.restartToken > 0);
    assert.equal(fs.readFileSync(path.join(fx.clone, 'README.md'), 'utf8').trim(), 'v2');
    assert.equal(fs.readFileSync(path.join(fx.clone, 'built.marker'), 'utf8'), 'ok');
    assert.ok(phases.includes('pulling'));
    assert.ok(phases.includes('building'));
    assert.ok(phases.includes('updated'));

    // 5. Initial status after restart reads persisted commit cleanly
    const persisted = getInitialUpdateStatus({ appRoot: fx.clone, dataDir: fx.dataDir });
    assert.equal(persisted.phase, 'updated');
    assert.equal(persisted.currentCommit, applied.status.currentCommit);

    // 6. Plugin copy with older installedCommit detects local ahead commit without remote behind
    const pluginDir = path.join(fx.base, 'plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'launcher.json'),
      JSON.stringify({
        electronPath: '',
        mainPath: '',
        repoRoot: fx.clone,
        branch: 'main',
        installedCommit: '0000000000000000000000000000000000000000',
        installedShort: '0000000',
        installedVersion: '0.9.0-beta.1',
      }),
      'utf8'
    );
    const localAhead = await checkForUpdates({ appRoot: pluginDir, dataDir: fx.dataDir });
    assert.equal(localAhead.available, true);
    assert.equal(localAhead.source, 'local');
    assert.equal(localAhead.behind, 0);
    assert.equal(localAhead.updateCount, 1);
  } finally {
    rmDirSafe(fx.base);
  }
});

test('checkForUpdates falls back to GitHub API when no local git checkout exists', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-gh-'));
  const plugin = path.join(base, 'plugin');
  const dataDir = path.join(base, 'data');
  try {
    fs.mkdirSync(plugin, { recursive: true });
    fs.writeFileSync(
      path.join(plugin, 'launcher.json'),
      JSON.stringify({
        electronPath: '',
        mainPath: '',
        repoUrl: 'https://github.com/stargirl99/nene.git',
        branch: 'main',
        installedCommit: '1111111111111111111111111111111111111111',
        installedShort: '1111111',
        installedVersion: '0.9.0-beta.1',
      }),
      'utf8'
    );

    const mockFetch = async () => ({
      ok: true,
      json: async () => ({
        sha: '2222222222222222222222222222222222222222',
        commit: { message: 'new release on github\n\ndetails' },
      }),
    });

    const st = await checkForUpdates({ appRoot: plugin, dataDir, fetchFn: mockFetch });
    assert.equal(st.phase, 'available');
    assert.equal(st.available, true);
    assert.equal(st.canApply, false);
    assert.equal(st.source, 'github');
    assert.equal(st.remoteShort, '2222222');
    assert.equal(st.summary, 'new release on github');
  } finally {
    rmDirSafe(base);
  }
});

test('createUpdateController respects autoUpdate toggle, defers when busy, and supports manual load when off', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ctrl-'));
  try {
    let autoOn = false;
    let busy = true;
    let checkCalls = 0;
    let applyCalls = 0;
    const restarts = [];

    const ctrl = createUpdateController({
      appRoot: dataDir,
      dataDir,
      isAutoEnabled: () => autoOn,
      isBusy: () => busy,
      bootDelayMs: 20,
      intervalMs: 0,
      checkFn: async () => {
        checkCalls++;
        return {
          phase: 'available',
          available: true,
          canApply: true,
          dirty: false,
          updateCount: 2,
          currentShort: 'aaaa111',
          remoteShort: 'bbbb222',
          lastCheckedAt: Date.now(),
        };
      },
      applyFn: async () => {
        applyCalls++;
        return {
          ok: true,
          updated: true,
          needsRestart: true,
          status: {
            phase: 'updated',
            available: false,
            canApply: true,
            currentShort: 'bbbb222',
            restartToken: Date.now(),
          },
        };
      },
      onRestart: (st) => restarts.push(st),
    });

    // 1. Auto-update OFF: start() runs zero background checks
    ctrl.start();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(checkCalls, 0);
    assert.equal(applyCalls, 0);

    // 2. Manual loadNow() STILL works when auto-update is OFF!
    const manualRes = await ctrl.loadNow();
    assert.equal(manualRes.ok, true);
    assert.equal(applyCalls, 1);
    assert.equal(restarts.length, 1);

    // 3. Turn auto-update ON while busy -> defers apply until onActivityIdle()
    autoOn = true;
    busy = true;
    ctrl.start();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(checkCalls, 1);
    assert.equal(applyCalls, 1, 'must defer auto-apply while busy');
    assert.equal(ctrl.getStatus().autoPending, true);

    // Still busy -> stays deferred
    ctrl.onActivityIdle();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(applyCalls, 1);

    // Becomes idle -> flushes deferred auto-apply and restarts
    busy = false;
    ctrl.onActivityIdle();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(applyCalls, 2);
    assert.equal(restarts.length, 2);

    // 4. External update-state.json restart token triggers restart once
    const extToken = Date.now() + 5000;
    ctrl.handleExternalState({ phase: 'updated', restartToken: extToken, currentShort: 'cccc333' });
    ctrl.handleExternalState({ phase: 'updated', restartToken: extToken, currentShort: 'cccc333' });
    assert.equal(restarts.length, 3);

    ctrl.stop();
  } finally {
    rmDirSafe(dataDir);
  }
});

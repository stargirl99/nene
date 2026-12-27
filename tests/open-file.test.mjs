import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGotoTarget,
  findEditorLaunchSpec,
  locateLineInText,
  openFileInEditor,
  openFileInEditorAsync,
  resolveEventFileAndWork,
  resolveFileTarget,
  resolveWorkItem,
} from '../server/open-file.mjs';
import { reduce } from '../server/reducer.mjs';
import { createDefaultState, deriveSnapshot } from '../server/state.mjs';
import { turnSteps } from '../server/turn.mjs';
import { formatFileLabel, formatHeaderMeta } from '../overlay/work-card-helpers.ts';

test('buildGotoTarget appends safe 1-based line number', () => {
  assert.equal(buildGotoTarget('C:\\repo\\a.ts', 42), 'C:\\repo\\a.ts:42');
  assert.equal(buildGotoTarget('C:\\repo\\a.ts', 0), 'C:\\repo\\a.ts:1');
  assert.equal(buildGotoTarget('C:\\repo\\a.ts', undefined), 'C:\\repo\\a.ts:1');
});

test('locateLineInText prefers nearby match when lines shifted slightly', () => {
  const lines = [
    'const target = 1;',
    'line 2',
    'line 3',
    'line 4',
    'line 5',
    'line 6',
    'line 7',
    'line 8',
    'line 9',
    'line 10',
    'line 11',
    'line 12',
    'line 13',
    'line 14',
    'line 15',
    'line 16',
    'line 17',
    'line 18',
    'line 19',
    'line 20',
    '  const target = 1;',
    'line 22',
  ].join('\n');

  assert.equal(locateLineInText(lines, 'const target = 1;', 19), 21);
  assert.equal(locateLineInText(lines, 'const target = 1;', 2), 1);
  assert.equal(locateLineInText(lines, 'missing_line', 7), 7);
});

test('findEditorLaunchSpec prefers Antigravity IDE cli.js on Windows', () => {
  const existing = new Set([
    'C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity IDE\\Antigravity IDE.exe',
    'C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity IDE\\resources\\app\\out\\cli.js',
  ]);
  const spec = findEditorLaunchSpec({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' },
    existsSync: (p) => existing.has(p),
  });
  assert.equal(spec.command, 'C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity IDE\\Antigravity IDE.exe');
  assert.deepEqual(spec.prefixArgs, [
    'C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity IDE\\resources\\app\\out\\cli.js',
  ]);
  assert.equal(spec.extraEnv?.ELECTRON_RUN_AS_NODE, '1');
});

test('openFileInEditor validates paths and spawns reuse-window goto with refined line', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-open-'));
  const file = path.join(tmpDir, 'sample.ts');
  fs.writeFileSync(file, 'line1\nline2\n  const answer = 42;\nline4\n', 'utf8');

  try {
    assert.equal(openFileInEditor({ filePath: '' }).ok, false);
    assert.equal(openFileInEditor({ filePath: 'https://example.com/a.ts' }).ok, false);
    assert.equal(openFileInEditor({ filePath: tmpDir }).ok, false);
    assert.equal(openFileInEditor({ filePath: path.join(tmpDir, 'missing.ts') }).ok, false);

    let spawned = null;
    const res = openFileInEditor(
      { filePath: file, line: 2, matchLine: 'const answer = 42;' },
      {
        platform: 'win32',
        env: { MUKA_EDITOR_BIN: 'custom-ide' },
        spawn: (cmd, args, opts) => {
          spawned = { cmd, args, opts };
          return { on() {}, unref() {} };
        },
      }
    );

    assert.equal(res.ok, true);
    assert.equal(res.line, 3);
    assert.equal(spawned.cmd, 'custom-ide');
    assert.deepEqual(spawned.args, ['--reuse-window', '--goto', `${path.resolve(file)}:3`]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractFileTarget and toWorkItem resolve edit lines both before and after edit', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-line-'));
  const file = path.join(tmpDir, 'mod.ts');
  const beforeFile = ['// header', 'export function foo() {', '  const a = 1;', '  return a;', '}'].join('\n');
  fs.writeFileSync(file, beforeFile, 'utf8');

  try {
    const ev = {
      v: 1,
      ts: 500,
      kind: 'tool_pre',
      conv: 'c1',
      ws: tmpDir,
      tool: 'edit_file',
      args: {
        Path: 'mod.ts',
        Target: 'export function foo() {\n  const a = 1;\n  return a;',
        Replacement: 'export function foo() {\n  const a = 2;\n  return a;',
      },
    };

    // Before edit hits disk: matches Target and offsets to line 3 (first changed line)
    const preItem = resolveWorkItem(ev);
    assert.equal(preItem.fullPath, path.resolve(tmpDir, 'mod.ts'));
    assert.equal(preItem.line, 3);
    assert.equal(preItem.matchLine, 'const a = 2;');

    // After edit hits disk: matches Replacement and still resolves to line 3
    fs.writeFileSync(file, beforeFile.replace('const a = 1;', 'const a = 2;'), 'utf8');
    const postItem = resolveWorkItem(ev);
    assert.equal(postItem.line, 3);

    // read_file captures StartLine and EndLine
    const readTarget = resolveFileTarget({
      v: 1,
      ts: 501,
      kind: 'tool_pre',
      conv: 'c1',
      ws: tmpDir,
      tool: 'read_file',
      args: { Path: file, StartLine: 2, EndLine: 4 },
    });
    assert.equal(readTarget.fullPath, file);
    assert.equal(readTarget.line, 2);
    assert.equal(readTarget.endLine, 4);

    // grep on a directory is not treated as an openable file
    assert.equal(
      resolveFileTarget({
        v: 1,
        ts: 502,
        kind: 'tool_pre',
        conv: 'c1',
        tool: 'grep_search',
        args: { SearchPath: tmpDir },
      }),
      null
    );

    // hidden secret file does not leak matchLine
    const envTarget = resolveFileTarget({
      v: 1,
      ts: 503,
      kind: 'tool_pre',
      conv: 'c1',
      ws: tmpDir,
      tool: 'edit_file',
      args: { Path: '.env', Target: 'API_KEY=old', Replacement: 'API_KEY=supersecretvalue' },
    });
    assert.equal(envTarget.matchLine, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reducer and turnSteps expose fileTarget on log, activeFile, and read steps', () => {
  let state = createDefaultState(1000);
  const readEv = {
    v: 1,
    ts: 1100,
    kind: 'tool_pre',
    conv: 'c1',
    ws: 'C:\\repo',
    tool: 'read_file',
    args: { Path: 'src/app.ts', StartLine: 24, EndLine: 60 },
  };
  state = reduce(state, { v: 1, ts: 1050, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'check app' });
  state = reduce(state, readEv);

  const snap = deriveSnapshot(state, 1200);
  assert.equal(snap.activeFile?.file, 'src/app.ts');
  assert.equal(snap.activeFile?.line, 24);
  assert.equal(snap.log[0].fileTarget?.line, 24);

  const steps = turnSteps(
    [{ v: 1, ts: 1050, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'check app' }, readEv],
    'c1'
  );
  const readStep = steps.find((s) => s.tool === 'read_file');
  assert.equal(readStep?.fileTarget?.file, 'src/app.ts');
  assert.equal(readStep?.fileTarget?.line, 24);
});

test('formatFileLabel and formatHeaderMeta include line suffix only when line > 1', () => {
  assert.equal(formatFileLabel('src/a.ts', 1), 'src/a.ts');
  assert.equal(formatFileLabel('src/a.ts', 18), 'src/a.ts:18');
  const meta = formatHeaderMeta({
    id: '1',
    ts: 1,
    conv: 'c',
    kind: 'edit',
    file: 'src/a.ts',
    line: 18,
    added: 2,
    removed: 1,
  });
  assert.equal(meta.label, 'src/a.ts:18');
  const readMeta = formatHeaderMeta({
    id: '2',
    ts: 2,
    conv: 'c',
    kind: 'read',
    file: 'src/b.ts',
    line: 10,
    endLine: 45,
  });
  assert.equal(readMeta.label, 'src/b.ts:10');
  assert.equal(readMeta.badge, 'read L10–45');
});

test('recentFiles keeps touched files across intervening commands', () => {
  let state = createDefaultState(1000);
  state = reduce(state, { v: 1, ts: 1010, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'work' });
  state = reduce(state, {
    v: 1,
    ts: 1020,
    kind: 'tool_pre',
    conv: 'c1',
    ws: 'C:\\repo',
    tool: 'edit_file',
    args: { Path: 'src/a.ts', Target: 'x', Replacement: 'y' },
  });
  for (let i = 0; i < 6; i++) {
    state = reduce(state, {
      v: 1,
      ts: 1030 + i,
      kind: 'tool_pre',
      conv: 'c1',
      ws: 'C:\\repo',
      tool: 'run_command',
      args: { CommandLine: `echo ${i}` },
    });
  }
  const snap = deriveSnapshot(state, 1100);
  assert.equal(snap.work.length, 1);
  assert.equal(snap.work[0].kind, 'edit');
  assert.equal(snap.commands.length, 6);
  assert.equal(snap.recentFiles.length, 1);
  assert.equal(snap.recentFiles[0].file, 'src/a.ts');
  assert.equal(snap.activeFile?.file, 'src/a.ts');
});

test('findEditorLaunchSpec resolves Windows PATH .cmd shims and whereSync fallback', () => {
  const pathDir = 'C:\\Tools\\bin';
  const cmdShim = path.win32.join(pathDir, 'code.cmd');
  const spec = findEditorLaunchSpec({
    platform: 'win32',
    env: { PATH: pathDir },
    existsSync: (p) => p === cmdShim,
  });
  assert.equal(spec.command, cmdShim);
  assert.equal(spec.isCmd, true);

  const whereSpec = findEditorLaunchSpec({
    platform: 'win32',
    env: {},
    existsSync: () => false,
    whereSync: (name) => (name === 'antigravity-ide' ? 'C:\\Bin\\antigravity-ide.cmd' : ''),
  });
  assert.equal(whereSpec.command, 'C:\\Bin\\antigravity-ide.cmd');
  assert.equal(whereSpec.isCmd, true);

  const noneSpec = findEditorLaunchSpec({
    platform: 'win32',
    env: {},
    existsSync: () => false,
    whereSync: () => '',
  });
  assert.equal(noneSpec, null);
});

test('openFileInEditor wraps Windows .cmd shims safely and openFileInEditorAsync propagates spawn errors', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-open-cmd-'));
  const file = path.join(tmpDir, 'demo.ts');
  fs.writeFileSync(file, 'export const x = 1;\n', 'utf8');

  try {
    // Missing editor binary returns ok: false
    const missing = openFileInEditor(
      { filePath: file, line: 1 },
      { platform: 'win32', env: {}, existsSync: () => false, whereSync: () => '' }
    );
    assert.equal(missing.ok, false);
    assert.match(missing.error, /not found/i);

    // .cmd shim invokes cmd.exe /d /s /c with windowsVerbatimArguments
    let cmdSpawn = null;
    const cmdShim = 'C:\\Tools\\code.cmd';
    const okRes = openFileInEditor(
      { filePath: file, line: 1 },
      {
        platform: 'win32',
        env: { PATH: 'C:\\Tools', ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
        existsSync: (p) => p === cmdShim,
        spawn: (cmd, args, opts) => {
          cmdSpawn = { cmd, args, opts };
          return { on() {}, unref() {} };
        },
      }
    );
    assert.equal(okRes.ok, true);
    assert.equal(cmdSpawn.cmd, 'C:\\Windows\\System32\\cmd.exe');
    assert.deepEqual(cmdSpawn.args.slice(0, 3), ['/d', '/s', '/c']);
    assert.equal(cmdSpawn.opts.windowsVerbatimArguments, true);
    assert.ok(cmdSpawn.args[3].includes(cmdShim));

    // Async spawn error propagation
    let loggedErr = null;
    const errRes = await openFileInEditorAsync(
      { filePath: file, line: 1 },
      {
        platform: 'win32',
        env: { MUKA_EDITOR_BIN: 'missing-ide' },
        existsSync: () => false,
        onError: (err) => {
          loggedErr = err;
        },
        spawn: () => {
          const child = new EventEmitter();
          child.unref = () => {};
          queueMicrotask(() => child.emit('error', Object.assign(new Error('spawn missing-ide ENOENT'), { code: 'ENOENT' })));
          return child;
        },
      }
    );
    assert.equal(errRes.ok, false);
    assert.match(errRes.error, /ENOENT/);
    assert.ok(loggedErr);

    // Async spawn success
    const goodRes = await openFileInEditorAsync(
      { filePath: file, line: 1 },
      {
        platform: 'win32',
        env: { MUKA_EDITOR_BIN: 'good-ide' },
        existsSync: () => false,
        spawn: () => {
          const child = new EventEmitter();
          child.unref = () => {};
          queueMicrotask(() => child.emit('spawn'));
          return child;
        },
      }
    );
    assert.equal(goodRes.ok, true);

    // resolveEventFileAndWork respects ev.editLine without disk scan
    const combined = resolveEventFileAndWork({
      v: 1,
      ts: 900,
      kind: 'tool_pre',
      conv: 'c1',
      ws: tmpDir,
      tool: 'edit_file',
      editLine: 17,
      args: { Path: 'nonexistent-for-test.ts', Target: 'a', Replacement: 'b' },
    });
    assert.equal(combined.fileTarget?.line, 17);
    assert.equal(combined.work?.line, 17);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reduce uses ev.editLine purely without reading files from disk', () => {
  let state = createDefaultState(1000);
  state = reduce(state, {
    v: 1,
    ts: 1020,
    kind: 'tool_pre',
    conv: 'c1',
    ws: 'C:\\nonexistent-repo-should-not-be-read',
    tool: 'edit_file',
    editLine: 42,
    args: { Path: 'src/a.ts', Target: 'x', Replacement: 'y' },
  });
  const snap = deriveSnapshot(state, 1100);
  assert.equal(snap.work[0].line, 42);
  assert.equal(snap.recentFiles[0].line, 42);
  assert.equal(snap.activeFile?.line, 42);
});

test('findEditorLaunchSpec respects targetKind (app vs ide) on Windows and macOS with fallback', () => {
  const localAppData = 'C:\\Users\\sky\\AppData\\Local';
  const ideExe = 'C:\\Users\\sky\\AppData\\Local\\Programs\\Antigravity IDE\\Antigravity IDE.exe';
  const ideCli = 'C:\\Users\\sky\\AppData\\Local\\Programs\\Antigravity IDE\\resources\\app\\out\\cli.js';
  const appExe = 'C:\\Users\\sky\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe';
  const bothPresent = new Set([ideExe, ideCli, appExe]);

  const ideSpec = findEditorLaunchSpec({
    platform: 'win32',
    targetKind: 'ide',
    env: { LOCALAPPDATA: localAppData },
    existsSync: (p) => bothPresent.has(p),
  });
  assert.equal(ideSpec.command, ideExe);
  assert.deepEqual(ideSpec.prefixArgs, [ideCli]);

  const appSpec = findEditorLaunchSpec({
    platform: 'win32',
    targetKind: 'app',
    env: { LOCALAPPDATA: localAppData },
    existsSync: (p) => bothPresent.has(p),
  });
  assert.equal(appSpec.command, appExe);
  assert.deepEqual(appSpec.prefixArgs, []);

  // When targetKind is 'app' but only IDE is installed, falls back cleanly to IDE.
  const fallbackSpec = findEditorLaunchSpec({
    platform: 'win32',
    targetKind: 'app',
    env: { LOCALAPPDATA: localAppData },
    existsSync: (p) => p === ideExe || p === ideCli,
  });
  assert.equal(fallbackSpec.command, ideExe);

  // macOS prefers Antigravity.app when targetKind is 'app'.
  const macAppBin = '/Applications/Antigravity.app/Contents/Resources/app/bin/antigravity';
  const macIdeBin = '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide';
  const macSpec = findEditorLaunchSpec({
    platform: 'darwin',
    targetKind: 'app',
    env: {},
    existsSync: (p) => p === macAppBin || p === macIdeBin,
  });
  assert.equal(macSpec.command, macAppBin);
});

test('findEditorLaunchSpec resolves macOS ~/Applications, POSIX PATH, and fallback', () => {
  const userIdeBin = '/Users/alice/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide';
  const userSpec = findEditorLaunchSpec({
    platform: 'darwin',
    env: { HOME: '/Users/alice', PATH: '' },
    existsSync: (p) => p === userIdeBin,
  });
  assert.equal(userSpec.command, userIdeBin);
  assert.equal(userSpec.isCmd, false);

  // Resolves CLI symlink from POSIX PATH when no .app bundle is present
  const pathIdeBin = '/usr/local/bin/antigravity-ide';
  const pathSpec = findEditorLaunchSpec({
    platform: 'darwin',
    env: { HOME: '/Users/alice', PATH: '/opt/homebrew/bin:/usr/local/bin' },
    existsSync: (p) => p === pathIdeBin,
  });
  assert.equal(pathSpec.command, pathIdeBin);

  // Respects targetKind === 'app' on POSIX PATH
  const pathAppBin = '/opt/homebrew/bin/antigravity';
  const pathAppSpec = findEditorLaunchSpec({
    platform: 'darwin',
    targetKind: 'app',
    env: { HOME: '/Users/alice', PATH: '/opt/homebrew/bin:/usr/local/bin' },
    existsSync: (p) => p === pathIdeBin || p === pathAppBin,
  });
  assert.equal(pathAppSpec.command, pathAppBin);

  // Falls back cleanly when no bundle or PATH binary is found
  const fallbackSpec = findEditorLaunchSpec({
    platform: 'darwin',
    targetKind: 'app',
    env: { HOME: '/Users/alice', PATH: '' },
    existsSync: () => false,
  });
  assert.equal(fallbackSpec.command, 'antigravity');
});

test('findEditorLaunchSpec resolves Linux POSIX PATH, standard install paths, and code fallback', () => {
  const pathIde = '/usr/local/bin/antigravity-ide';
  const pathApp = '/usr/bin/antigravity';

  const fromPath = findEditorLaunchSpec({
    platform: 'linux',
    env: { HOME: '/home/alice', PATH: '/usr/local/bin:/usr/bin' },
    existsSync: (p) => p === pathIde || p === pathApp,
  });
  assert.equal(fromPath.command, pathIde);

  const appFromPath = findEditorLaunchSpec({
    platform: 'linux',
    targetKind: 'app',
    env: { HOME: '/home/alice', PATH: '/usr/local/bin:/usr/bin' },
    existsSync: (p) => p === pathIde || p === pathApp,
  });
  assert.equal(appFromPath.command, pathApp);

  // Standard /opt and ~/.local/bin install paths when PATH has no match
  const optIde = '/opt/antigravity-ide/antigravity-ide';
  const fromOpt = findEditorLaunchSpec({
    platform: 'linux',
    env: { HOME: '/home/alice', PATH: '/usr/local/bin:/usr/bin' },
    existsSync: (p) => p === optIde,
  });
  assert.equal(fromOpt.command, optIde);

  const localBinIde = '/home/alice/.local/bin/antigravity-ide';
  const fromLocalBin = findEditorLaunchSpec({
    platform: 'linux',
    env: { HOME: '/home/alice', PATH: '' },
    existsSync: (p) => p === localBinIde,
  });
  assert.equal(fromLocalBin.command, localBinIde);

  // Falls back to code on PATH or standard install path when Antigravity is absent
  const codePath = '/usr/bin/code';
  const fromCode = findEditorLaunchSpec({
    platform: 'linux',
    env: { HOME: '/home/alice', PATH: '/usr/local/bin:/usr/bin' },
    existsSync: (p) => p === codePath,
  });
  assert.equal(fromCode.command, codePath);

  const fallback = findEditorLaunchSpec({
    platform: 'linux',
    env: { HOME: '/home/alice', PATH: '' },
    existsSync: () => false,
  });
  assert.equal(fallback.command, 'antigravity-ide');
});

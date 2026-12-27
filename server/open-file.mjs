import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractEditPairs,
  extractFileTarget,
  firstDiffOffsets,
  toWorkItem,
} from './work-items.mjs';

const MAX_SCAN_BYTES = 2 * 1024 * 1024;
const MAX_LINE_SCAN_BYTES = 512 * 1024;
const WIN_CMD_EXT_RE = /\.(?:cmd|bat)$/i;
const WIN_EDITOR_CANDIDATES = ['antigravity-ide', 'antigravity', 'code'];
const WIN_APP_EDITOR_CANDIDATES = ['antigravity', 'antigravity-ide', 'code'];

function normalizeNewlines(str) {
  return String(str || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function countNewlinesBefore(text, idx) {
  let count = 0;
  for (let i = 0; i < idx; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

export function findEditLineInFile(fullPath, before, after) {
  const offsets = firstDiffOffsets(before, after);
  if (!fullPath || !path.isAbsolute(fullPath)) {
    return 1;
  }
  let text = '';
  try {
    const st = fs.statSync(fullPath);
    if (!st.isFile() || st.size > MAX_LINE_SCAN_BYTES) return 1;
    text = normalizeNewlines(fs.readFileSync(fullPath, 'utf8'));
  } catch {
    return 1;
  }

  const normBefore = normalizeNewlines(before);
  if (normBefore) {
    const idx = text.indexOf(normBefore);
    if (idx >= 0) return countNewlinesBefore(text, idx) + offsets.beforeOffset + 1;
  }

  const normAfter = normalizeNewlines(after);
  if (normAfter) {
    const idx = text.indexOf(normAfter);
    if (idx >= 0) return countNewlinesBefore(text, idx) + offsets.afterOffset + 1;
  }

  if (offsets.matchLine) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim() === offsets.matchLine) return i + 1;
    }
  }
  return 1;
}

function resolveEditLineFromEvent(fullPath, currentLine, ev) {
  if (currentLine && currentLine > 1) return currentLine;
  if (Number.isFinite(Number(ev?.editLine)) && Number(ev.editLine) > 1) {
    return Math.floor(Number(ev.editLine));
  }
  const tool = String(ev?.tool || '').toLowerCase();
  if (
    !tool.includes('edit_file') &&
    !tool.includes('replace_file') &&
    !tool.includes('multi_replace')
  ) {
    return currentLine || 1;
  }
  const pairs = extractEditPairs(ev?.args);
  if (!pairs.length) return currentLine || 1;
  const [before, after] = pairs[0];
  return findEditLineInFile(fullPath, String(before ?? ''), String(after ?? ''));
}

export function resolveFileTarget(ev) {
  const target = extractFileTarget(ev);
  if (!target) return null;
  const line = resolveEditLineFromEvent(target.fullPath, target.line, ev);
  return line !== target.line ? { ...target, line } : target;
}

export function resolveWorkItem(ev) {
  const item = toWorkItem(ev);
  if (!item || item.kind !== 'edit' || !item.fullPath) return item;
  const line = resolveEditLineFromEvent(item.fullPath, item.line, ev);
  return line !== item.line ? { ...item, line } : item;
}

export function resolveEventFileAndWork(ev) {
  const target = extractFileTarget(ev);
  const item = toWorkItem(ev);
  const fullPath = item?.kind === 'edit' && item.fullPath ? item.fullPath : target?.fullPath || '';
  const initialLine = (item?.kind === 'edit' ? item.line : target?.line) || 1;
  const line = fullPath ? resolveEditLineFromEvent(fullPath, initialLine, ev) : initialLine;
  return {
    fileTarget: target ? (line !== target.line ? { ...target, line } : target) : null,
    work: item && item.kind === 'edit' && line !== item.line ? { ...item, line } : item,
  };
}

export function buildGotoTarget(filePath, line = 1) {
  const safeLine = Number.isFinite(Number(line)) && Number(line) >= 1 ? Math.floor(Number(line)) : 1;
  return `${filePath}:${safeLine}`;
}

export function locateLineInText(content, matchLine, hintLine = 1) {
  const safeHint =
    Number.isFinite(Number(hintLine)) && Number(hintLine) >= 1 ? Math.floor(Number(hintLine)) : 1;
  const needle = typeof matchLine === 'string' ? matchLine.trim() : '';
  if (!needle || typeof content !== 'string' || !content) return safeHint;

  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (safeHint <= lines.length && lines[safeHint - 1].trim() === needle) {
    return safeHint;
  }

  // Prefer a match close to hintLine before scanning the entire file.
  const winStart = Math.max(0, safeHint - 1 - 16);
  const winEnd = Math.min(lines.length - 1, safeHint - 1 + 16);
  let best = -1;
  let bestDist = Infinity;
  for (let i = winStart; i <= winEnd; i++) {
    if (lines[i].trim() === needle) {
      const dist = Math.abs(i + 1 - safeHint);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    }
  }
  if (best > 0) return best;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === needle) return i + 1;
  }
  return safeHint;
}

function resolveOnWinPath(names, env, existsSync) {
  const rawPath = env.PATH || env.Path || '';
  if (!rawPath) return '';
  const dirs = rawPath
    .split(';')
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);

  for (const name of names) {
    const hasExt = /\.[a-z0-9]+$/i.test(name);
    const suffixes = hasExt ? [''] : ['.exe', '.cmd'];
    for (const dir of dirs) {
      for (const ext of suffixes) {
        const candidate = path.win32.join(dir, `${name}${ext}`);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return '';
}

function resolveOnPosixPath(names, env, existsSync) {
  const rawPath = env.PATH || '';
  if (!rawPath) return '';
  const dirs = rawPath
    .split(':')
    .map((d) => d.trim())
    .filter(Boolean);

  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.posix.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return '';
}

function defaultWhereSync(name) {
  try {
    const res = spawnSync('where.exe', [name], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 1500,
    });
    if (res.status !== 0 || !res.stdout) return '';
    const lines = res.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const exe = lines.find((l) => /\.exe$/i.test(l));
    if (exe) return exe;
    const cmd = lines.find((l) => WIN_CMD_EXT_RE.test(l));
    return cmd || '';
  } catch {
    return '';
  }
}

function quoteForCmd(arg) {
  // Reject control characters and embedded quotes before passing through cmd.exe /c.
  const safe = String(arg ?? '').replace(/[\r\n\0"]/g, '');
  return `"${safe}"`;
}

function buildSpawnInvocation(spec, rawArgs, env) {
  if (spec.isCmd) {
    const comspec = env.ComSpec || env.COMSPEC || 'cmd.exe';
    const cmdLine = [spec.command, ...rawArgs].map(quoteForCmd).join(' ');
    return {
      command: comspec,
      args: ['/d', '/s', '/c', `"${cmdLine}"`],
      extraOpts: { windowsVerbatimArguments: true },
    };
  }
  return {
    command: spec.command,
    args: rawArgs,
    extraOpts: {},
  };
}

const cachedDefaultEditorSpecs = new Map();
const MAX_EDITOR_SPEC_CACHE = 16;

export function clearEditorSpecCache() {
  cachedDefaultEditorSpecs.clear();
}

export function findEditorLaunchSpec(opts = {}) {
  const targetKind = opts.targetKind === 'app' ? 'app' : opts.targetKind === 'ide' ? 'ide' : '';
  const isDefaultCall =
    !opts.platform && !opts.env && !opts.existsSync && !opts.whereSync;
  const env = opts.env || process.env;
  const cacheKey = isDefaultCall
    ? `${targetKind || 'auto'}\0${env.MUKA_EDITOR_BIN || ''}\0${env.PATH || env.Path || ''}`
    : '';
  if (isDefaultCall && cachedDefaultEditorSpecs.has(cacheKey)) {
    return cachedDefaultEditorSpecs.get(cacheKey);
  }

  const platform = opts.platform || process.platform;
  const existsSync = opts.existsSync || fs.existsSync;
  const whereSync = opts.whereSync || (opts.existsSync ? null : defaultWhereSync);

  const finish = (spec) => {
    if (isDefaultCall) {
      cachedDefaultEditorSpecs.delete(cacheKey);
      cachedDefaultEditorSpecs.set(cacheKey, spec);
      if (cachedDefaultEditorSpecs.size > MAX_EDITOR_SPEC_CACHE) {
        const oldest = cachedDefaultEditorSpecs.keys().next().value;
        if (oldest !== undefined) cachedDefaultEditorSpecs.delete(oldest);
      }
    }
    return spec;
  };

  const customBin = typeof env.MUKA_EDITOR_BIN === 'string' ? env.MUKA_EDITOR_BIN.trim() : '';
  if (customBin) {
    if (platform === 'win32' && !/[\\/]/.test(customBin) && !/\.[a-z0-9]+$/i.test(customBin)) {
      const resolvedCustom = resolveOnWinPath([customBin], env, existsSync);
      if (resolvedCustom) {
        return finish({
          command: resolvedCustom,
          prefixArgs: [],
          extraEnv: null,
          isCmd: WIN_CMD_EXT_RE.test(resolvedCustom),
        });
      }
    }
    return finish({
      command: customBin,
      prefixArgs: [],
      extraEnv: null,
      isCmd: platform === 'win32' && WIN_CMD_EXT_RE.test(customBin),
    });
  }

  if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Programs') : '',
      env.ProgramFiles || '',
      env['ProgramFiles(x86)'] || '',
    ].filter(Boolean);

    const installs =
      targetKind === 'app'
        ? [
            ['Antigravity', 'Antigravity.exe'],
            ['Antigravity IDE', 'Antigravity IDE.exe'],
            ['Microsoft VS Code', 'Code.exe'],
          ]
        : [
            ['Antigravity IDE', 'Antigravity IDE.exe'],
            ['Antigravity', 'Antigravity.exe'],
            ['Microsoft VS Code', 'Code.exe'],
          ];
    const pathCandidates = targetKind === 'app' ? WIN_APP_EDITOR_CANDIDATES : WIN_EDITOR_CANDIDATES;

    for (const base of roots) {
      for (const [dirName, exeName] of installs) {
        const installDir = path.win32.join(base, dirName);
        const exePath = path.win32.join(installDir, exeName);
        if (!existsSync(exePath)) continue;
        const cliJs = path.win32.join(installDir, 'resources', 'app', 'out', 'cli.js');
        if (existsSync(cliJs)) {
          // Matches bin/antigravity-ide.cmd without spawning cmd.exe or flashing a console window.
          return finish({
            command: exePath,
            prefixArgs: [cliJs],
            extraEnv: { ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' },
            isCmd: false,
          });
        }
        return finish({ command: exePath, prefixArgs: [], extraEnv: null, isCmd: false });
      }
    }

    const fromPath = resolveOnWinPath(pathCandidates, env, existsSync);
    if (fromPath) {
      return finish({
        command: fromPath,
        prefixArgs: [],
        extraEnv: null,
        isCmd: WIN_CMD_EXT_RE.test(fromPath),
      });
    }

    if (typeof whereSync === 'function') {
      for (const name of pathCandidates) {
        const found = whereSync(name);
        if (found) {
          return finish({
            command: found,
            prefixArgs: [],
            extraEnv: null,
            isCmd: WIN_CMD_EXT_RE.test(found),
          });
        }
      }
    }

    return finish(null);
  }

  const posixCandidates = targetKind === 'app' ? WIN_APP_EDITOR_CANDIDATES : WIN_EDITOR_CANDIDATES;
  const homeDir = typeof env.HOME === 'string' ? env.HOME.trim() : '';

  if (platform === 'darwin') {
    const macRoots = ['/Applications'];
    if (homeDir) macRoots.push(path.posix.join(homeDir, 'Applications'));
    const macRelBins =
      targetKind === 'app'
        ? [
            'Antigravity.app/Contents/Resources/app/bin/antigravity',
            'Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
            'Visual Studio Code.app/Contents/Resources/app/bin/code',
          ]
        : [
            'Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
            'Antigravity.app/Contents/Resources/app/bin/antigravity',
            'Visual Studio Code.app/Contents/Resources/app/bin/code',
          ];
    for (const rel of macRelBins) {
      for (const root of macRoots) {
        const bin = path.posix.join(root, rel);
        if (existsSync(bin)) {
          return finish({ command: bin, prefixArgs: [], extraEnv: null, isCmd: false });
        }
      }
    }
    const fromPath = resolveOnPosixPath(posixCandidates, env, existsSync);
    if (fromPath) {
      return finish({ command: fromPath, prefixArgs: [], extraEnv: null, isCmd: false });
    }
  }

  if (platform === 'linux') {
    const fromPath = resolveOnPosixPath(posixCandidates, env, existsSync);
    if (fromPath) {
      return finish({ command: fromPath, prefixArgs: [], extraEnv: null, isCmd: false });
    }
    const localIde = homeDir ? [path.posix.join(homeDir, '.local/bin/antigravity-ide')] : [];
    const localApp = homeDir ? [path.posix.join(homeDir, '.local/bin/antigravity')] : [];
    const linuxBins =
      targetKind === 'app'
        ? [
            '/opt/antigravity/bin/antigravity',
            '/opt/antigravity/antigravity',
            ...localApp,
            '/opt/antigravity-ide/bin/antigravity-ide',
            '/opt/antigravity-ide/antigravity-ide',
            ...localIde,
            '/usr/share/code/bin/code',
            '/usr/bin/code',
          ]
        : [
            '/opt/antigravity-ide/bin/antigravity-ide',
            '/opt/antigravity-ide/antigravity-ide',
            '/opt/antigravity/bin/antigravity',
            '/opt/antigravity/antigravity',
            ...localIde,
            ...localApp,
            '/usr/share/code/bin/code',
            '/usr/bin/code',
          ];
    for (const bin of linuxBins) {
      if (existsSync(bin)) {
        return finish({ command: bin, prefixArgs: [], extraEnv: null, isCmd: false });
      }
    }
  }

  return finish({
    command: targetKind === 'app' ? 'antigravity' : 'antigravity-ide',
    prefixArgs: [],
    extraEnv: null,
    isCmd: false,
  });
}

function prepareOpenFile(target, deps = {}) {
  if (!target || typeof target !== 'object') {
    return { ok: false, error: 'missing file target' };
  }

  const rawPath = typeof target.filePath === 'string' ? target.filePath.trim() : '';
  if (
    !rawPath ||
    rawPath.includes('\0') ||
    /[\r\n"]/.test(rawPath) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawPath)
  ) {
    return { ok: false, error: 'invalid file path' };
  }

  const statSync = deps.statSync || fs.statSync;
  const readFileSync = deps.readFileSync || fs.readFileSync;
  const existsSync = deps.existsSync || fs.existsSync;
  const env = deps.env || process.env;
  const platform = deps.platform || process.platform;

  const resolved = path.resolve(rawPath);
  let st;
  try {
    st = statSync(resolved);
  } catch {
    return { ok: false, error: 'file not found' };
  }
  if (!st || typeof st.isFile !== 'function' || !st.isFile()) {
    return { ok: false, error: 'not a regular file' };
  }

  let targetLine =
    Number.isFinite(Number(target.line)) && Number(target.line) >= 1 ? Math.floor(Number(target.line)) : 1;

  if (typeof target.matchLine === 'string' && target.matchLine.trim() && st.size <= MAX_SCAN_BYTES) {
    try {
      const text = readFileSync(resolved, 'utf8');
      targetLine = locateLineInText(text, target.matchLine, targetLine);
    } catch {
      // keep hint line if file cannot be read
    }
  }

  const targetKind = target.targetKind || deps.targetKind || '';
  const spec = findEditorLaunchSpec({ platform, env, existsSync, whereSync: deps.whereSync, targetKind });
  if (!spec || !spec.command) {
    return { ok: false, error: 'editor binary not found' };
  }

  const rawArgs = [...spec.prefixArgs, '--reuse-window', '--goto', buildGotoTarget(resolved, targetLine)];
  const invocation = buildSpawnInvocation(spec, rawArgs, env);
  const childEnv = spec.extraEnv ? { ...env, ...spec.extraEnv } : env;

  return {
    ok: true,
    resolved,
    targetLine,
    invocation,
    childEnv,
  };
}

export function openFileInEditor(target, deps = {}) {
  const prep = prepareOpenFile(target, deps);
  if (!prep.ok) return prep;

  const spawnFn = deps.spawn || spawn;
  try {
    const child = spawnFn(prep.invocation.command, prep.invocation.args, {
      env: prep.childEnv,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      ...prep.invocation.extraOpts,
    });
    child?.on?.('error', (err) => {
      if (typeof deps.onError === 'function') deps.onError(err);
    });
    child?.unref?.();
    return { ok: true, filePath: prep.resolved, line: prep.targetLine };
  } catch (err) {
    return { ok: false, error: err?.message || 'failed to launch editor' };
  }
}

export function openFileInEditorAsync(target, deps = {}) {
  const prep = prepareOpenFile(target, deps);
  if (!prep.ok) return Promise.resolve(prep);

  const spawnFn = deps.spawn || spawn;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      const child = spawnFn(prep.invocation.command, prep.invocation.args, {
        env: prep.childEnv,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        ...prep.invocation.extraOpts,
      });
      if (!child || typeof child.on !== 'function') {
        finish({ ok: true, filePath: prep.resolved, line: prep.targetLine });
        return;
      }
      const listen = typeof child.once === 'function' ? child.once.bind(child) : child.on.bind(child);
      listen('spawn', () => {
        child.unref?.();
        finish({ ok: true, filePath: prep.resolved, line: prep.targetLine });
      });
      listen('error', (err) => {
        if (typeof deps.onError === 'function') deps.onError(err);
        finish({ ok: false, error: err?.message || 'failed to launch editor' });
      });
    } catch (err) {
      finish({ ok: false, error: err?.message || 'failed to launch editor' });
    }
  });
}


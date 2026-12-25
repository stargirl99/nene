import { spawn } from 'node:child_process';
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

export function findEditorLaunchSpec(opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const existsSync = opts.existsSync || fs.existsSync;

  const customBin = typeof env.MUKA_EDITOR_BIN === 'string' ? env.MUKA_EDITOR_BIN.trim() : '';
  if (customBin) {
    return { command: customBin, prefixArgs: [], extraEnv: null };
  }

  if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Programs') : '',
      env.ProgramFiles || '',
      env['ProgramFiles(x86)'] || '',
    ].filter(Boolean);

    const installs = [
      ['Antigravity IDE', 'Antigravity IDE.exe'],
      ['Antigravity', 'Antigravity.exe'],
      ['Microsoft VS Code', 'Code.exe'],
    ];

    for (const base of roots) {
      for (const [dirName, exeName] of installs) {
        const installDir = path.win32.join(base, dirName);
        const exePath = path.win32.join(installDir, exeName);
        if (!existsSync(exePath)) continue;
        const cliJs = path.win32.join(installDir, 'resources', 'app', 'out', 'cli.js');
        if (existsSync(cliJs)) {
          // Matches bin/antigravity-ide.cmd without spawning cmd.exe or flashing a console window.
          return {
            command: exePath,
            prefixArgs: [cliJs],
            extraEnv: { ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' },
          };
        }
        return { command: exePath, prefixArgs: [], extraEnv: null };
      }
    }
    return { command: 'antigravity-ide', prefixArgs: [], extraEnv: null };
  }

  if (platform === 'darwin') {
    const macBins = [
      '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
      '/Applications/Antigravity.app/Contents/Resources/app/bin/antigravity',
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    ];
    for (const bin of macBins) {
      if (existsSync(bin)) return { command: bin, prefixArgs: [], extraEnv: null };
    }
  }

  return { command: 'antigravity-ide', prefixArgs: [], extraEnv: null };
}

export function openFileInEditor(target, deps = {}) {
  if (!target || typeof target !== 'object') {
    return { ok: false, error: 'missing file target' };
  }

  const rawPath = typeof target.filePath === 'string' ? target.filePath.trim() : '';
  if (!rawPath || rawPath.includes('\0') || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawPath)) {
    return { ok: false, error: 'invalid file path' };
  }

  const statSync = deps.statSync || fs.statSync;
  const readFileSync = deps.readFileSync || fs.readFileSync;
  const spawnFn = deps.spawn || spawn;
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

  const spec = findEditorLaunchSpec({ platform, env, existsSync });
  const args = [...spec.prefixArgs, '--reuse-window', '--goto', buildGotoTarget(resolved, targetLine)];

  try {
    const childEnv = spec.extraEnv ? { ...env, ...spec.extraEnv } : env;
    const child = spawnFn(spec.command, args, {
      env: childEnv,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child?.on?.('error', () => {});
    child?.unref?.();
    return { ok: true, filePath: resolved, line: targetLine };
  } catch (err) {
    return { ok: false, error: err?.message || 'failed to launch editor' };
  }
}


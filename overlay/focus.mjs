import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectLinuxSession } from './platform/common.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'focus-antigravity.ps1');

let pending = null;
let residentTracker = null;

export function setFocusTracker(tracker) {
  residentTracker = tracker && typeof tracker.focus === 'function' ? tracker : null;
}

function runOneShot(spawnFn, cmd, args, { env, timeoutMs = 4000, checkOutput } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let out = '';
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Boolean(ok));
    };

    let proc;
    try {
      proc = spawnFn(cmd, args, {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        env,
      });
    } catch {
      finish(false);
      return;
    }

    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      finish(false);
    }, timeoutMs);
    timer.unref();

    if (proc.stdout) {
      proc.stdout.setEncoding?.('utf8');
      proc.stdout.on('data', (chunk) => {
        out += chunk;
      });
    }
    proc.on('error', () => finish(false));
    proc.on('close', (code) => {
      if (checkOutput) {
        finish(checkOutput(out, code));
      } else {
        finish(code === 0);
      }
    });
  });
}

async function focusWindowsFallback(spawnFn, hwnd, env) {
  const args = [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-WindowStyle',
    'Hidden',
    '-File',
    psFile,
  ];
  if (hwnd > 0) {
    args.push('-TargetHwnd', String(hwnd));
  }
  return runOneShot(spawnFn, 'powershell.exe', args, {
    env,
    checkOutput: (out) => out.trim() === 'FOCUSED',
  });
}

async function focusDarwinFallback(spawnFn, kind, env) {
  const appNames = kind === 'app' ? ['Antigravity'] : ['Antigravity IDE', 'Antigravity'];
  for (const name of appNames) {
    const ok = await runOneShot(
      spawnFn,
      'osascript',
      ['-e', `tell application "${name}" to activate`],
      { env }
    );
    if (ok) return true;
  }
  return false;
}

async function focusLinuxFallback(spawnFn, hwnd, kind, opts, env) {
  const session = detectLinuxSession(env);

  if (session === 'wayland-hyprland') {
    const rawAddr = typeof opts?.address === 'string' ? opts.address.trim() : '';
    const cleanAddr = /^0x[0-9a-f]+$/i.test(rawAddr) ? rawAddr : '';
    const selectors = cleanAddr
      ? [`address:${cleanAddr}`, 'class:(?i)antigravity', 'title:(?i)antigravity']
      : ['class:(?i)antigravity', 'title:(?i)antigravity'];
    for (const sel of selectors) {
      const ok = await runOneShot(spawnFn, 'hyprctl', ['dispatch', 'focuswindow', sel], {
        env,
        checkOutput: (out, code) => code === 0 && !/no such window|error|invalid/i.test(out),
      });
      if (ok) return true;
    }
    return false;
  }

  if (session === 'wayland-sway') {
    const criteria =
      hwnd > 0
        ? [`[con_id=${hwnd}]`, '[app_id="(?i)antigravity"]', '[class="(?i)antigravity"]']
        : ['[app_id="(?i)antigravity"]', '[class="(?i)antigravity"]'];
    for (const crit of criteria) {
      const ok = await runOneShot(spawnFn, 'swaymsg', [crit, 'focus'], {
        env,
        checkOutput: (out, code) => code === 0 && !/"success"\s*:\s*false/i.test(out),
      });
      if (ok) return true;
    }
    return false;
  }

  if (session === 'x11') {
    if (hwnd > 0) {
      if (await runOneShot(spawnFn, 'wmctrl', ['-i', '-a', `0x${hwnd.toString(16)}`], { env })) {
        return true;
      }
      return runOneShot(spawnFn, 'xdotool', ['windowactivate', String(hwnd)], { env });
    }
    const titles = kind === 'app' ? ['Antigravity'] : ['Antigravity IDE', 'Antigravity'];
    for (const title of titles) {
      if (await runOneShot(spawnFn, 'wmctrl', ['-a', title], { env })) {
        return true;
      }
    }
    return runOneShot(spawnFn, 'xdotool', ['search', '--name', 'Antigravity', 'windowactivate'], { env });
  }

  // Generic Wayland compositors (GNOME/KDE) do not expose unprivileged window activation.
  return false;
}

export function focusAntigravity(opts = {}) {
  if (pending) return pending;

  const platform = opts?.platform || process.platform;
  const env = opts?.env || process.env;
  const spawnFn = opts?.spawn || spawn;
  const rawHwnd = opts?.hwnd;
  const hwnd =
    typeof rawHwnd === 'number' &&
    Number.isFinite(rawHwnd) &&
    rawHwnd > 0 &&
    rawHwnd <= Number.MAX_SAFE_INTEGER
      ? Math.floor(rawHwnd)
      : 0;
  const kind = opts?.kind === 'app' || opts?.kind === 'ide' ? opts.kind : '';

  pending = (async () => {
    try {
      // Fast path: reuse resident window tracker (<5ms, zero cold helper spawn).
      if (residentTracker && typeof residentTracker.focus === 'function') {
        try {
          const fastOk = await residentTracker.focus(hwnd);
          if (fastOk) {
            return true;
          }
        } catch {
          // fall through to platform one-shot helper
        }
      }

      if (platform === 'win32') {
        return await focusWindowsFallback(spawnFn, hwnd, env);
      }
      if (platform === 'darwin') {
        return await focusDarwinFallback(spawnFn, kind, env);
      }
      if (platform === 'linux') {
        return await focusLinuxFallback(spawnFn, hwnd, kind, opts, env);
      }
      return false;
    } finally {
      pending = null;
    }
  })();

  return pending;
}

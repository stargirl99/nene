import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'focus-antigravity.ps1');

let pending = null;
let residentTracker = null;

export function setFocusTracker(tracker) {
  residentTracker = tracker && typeof tracker.focus === 'function' ? tracker : null;
}

export function focusAntigravity(opts = {}) {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (pending) return pending;

  const hwnd = typeof opts?.hwnd === 'number' && opts.hwnd > 0 ? Math.floor(opts.hwnd) : 0;

  pending = (async () => {
    try {
      // Fast path: reuse resident Win32 tracker (<5ms, zero cold PowerShell spawn).
      if (residentTracker && typeof residentTracker.focus === 'function') {
        try {
          const fastOk = await residentTracker.focus(hwnd);
          if (fastOk) {
            return true;
          }
        } catch {
          // fall through to one-shot PowerShell script
        }
      }

      return await new Promise((resolve) => {
        let settled = false;
        let out = '';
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
        const proc = spawn('powershell.exe', args, {
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        });
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        };
        const timer = setTimeout(() => {
          try {
            proc.kill();
          } catch {
            // ignore
          }
          finish(false);
        }, 4000);
        timer.unref();

        proc.stdout.setEncoding('utf8');
        proc.stdout.on('data', (chunk) => {
          out += chunk;
        });
        proc.on('error', () => finish(false));
        proc.on('close', () => {
          finish(out.trim() === 'FOCUSED');
        });
      });
    } finally {
      pending = null;
    }
  })();

  return pending;
}

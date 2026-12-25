import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'focus-antigravity.ps1');

let pending = null;

export function focusAntigravity() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (pending) return pending;

  pending = new Promise((resolve) => {
    let settled = false;
    let out = '';
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psFile],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
    );
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pending = null;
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

  return pending;
}


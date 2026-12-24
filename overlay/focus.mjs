import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'focus-antigravity.ps1');

export function focusAntigravity() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    let out = '';
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psFile],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
    );
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      out += chunk;
    });
    proc.on('error', () => resolve(false));
    proc.on('close', () => {
      resolve(out.trim() === 'FOCUSED');
    });
    setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      resolve(false);
    }, 4000).unref();
  });
}


import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'window-tracker.ps1');

export class AntigravityWindowTracker extends EventEmitter {
  constructor(selfPid) {
    super();
    this.selfPid = selfPid || process.pid;
    this.proc = null;
    this.buf = '';
    this.stopped = false;
    this.retryTimer = null;
    this.retryMs = 500;
  }

  start() {
    if (process.platform !== 'win32' || this.proc) return;
    this.stopped = false;
    this._spawn();
  }

  _spawn() {
    if (this.stopped || this.proc) return;
    this.buf = '';
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psFile],
      {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        env: { ...process.env, MUKA_SELF_PID: String(this.selfPid) },
      }
    );
    this.proc = proc;

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      this.retryMs = 500;
      this.buf += chunk;
      const lines = this.buf.split(/\r?\n/);
      this.buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          this.emit('update', parsed);
        } catch {
          // ignore partial lines
        }
      }
    });

    proc.on('error', (err) => {
      this.emit('error', err);
    });

    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      if (this.stopped) return;
      const delay = this.retryMs;
      this.retryMs = Math.min(5000, this.retryMs * 2);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this._spawn();
      }, delay);
      this.retryTimer.unref();
    });
  }

  stop() {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

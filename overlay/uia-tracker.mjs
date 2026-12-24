import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { physToWindowCss } from './uia-classify.mjs';

export { physToWindowCss };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function parseUiaScanLine(line) {
  const trimmed = typeof line === 'string' ? line.trim() : '';
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || !parsed.win || !Array.isArray(parsed.els)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class UiaTracker extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.buf = '';
    this.stopped = false;
    this.paused = true;
    this.restartTimer = null;
    this.crashCount = 0;
  }

  start() {
    if (process.platform !== 'win32' || this.proc) return;
    this.stopped = false;

    const scriptPath = path.join(__dirname, 'uia-tracker.ps1');
    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      }
    );

    if (!this.paused) {
      this._sendCmd('resume');
    }

    this.proc.on('error', () => {
      this.proc = null;
      this._scheduleRestart();
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buf += chunk;
      let idx;
      while ((idx = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, idx);
        this.buf = this.buf.slice(idx + 1);
        const parsed = parseUiaScanLine(line);
        if (parsed) {
          this.crashCount = 0;
          this.emit('scan', parsed);
        }
      }
    });

    this.proc.on('exit', () => {
      this.proc = null;
      this._scheduleRestart();
    });
  }

  _scheduleRestart() {
    if (this.stopped || this.restartTimer) return;
    this.crashCount++;
    if (this.crashCount > 5) return;
    const delay = Math.min(30_000, 2500 * Math.pow(2, this.crashCount - 1));
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, delay);
    this.restartTimer.unref();
  }

  _sendCmd(cmd) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) return;
    try {
      this.proc.stdin.write(`${cmd}\n`);
    } catch {
      // ignore broken pipe during shutdown
    }
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this._sendCmd('pause');
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this._sendCmd('resume');
  }

  stop() {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      this._sendCmd('quit');
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

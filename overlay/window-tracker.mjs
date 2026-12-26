import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const psFile = path.join(__dirname, 'window-tracker.ps1');

export class AntigravityWindowTracker extends EventEmitter {
  constructor(selfPid, opts = {}) {
    super();
    this.selfPid = selfPid || process.pid;
    this._spawnFn = opts.spawn || spawn;
    this._platform = opts.platform || process.platform;
    this.proc = null;
    this.buf = '';
    this.stopped = false;
    this.retryTimer = null;
    this.retryMs = 500;
    this.lastHwnd = 0;
    this.lastKind = 'ide';
    this.windows = [];
    this.preferredWs = '';
    this._focusWaiters = [];
  }

  start() {
    if (this._platform !== 'win32' || this.proc) return;
    this.stopped = false;
    this._spawn();
  }

  _sendCmd(cmd) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) return false;
    try {
      this.proc.stdin.write(`${cmd}\n`);
      return true;
    } catch {
      return false;
    }
  }

  setWorkspace(wsPath) {
    const clean = typeof wsPath === 'string' ? wsPath.replace(/[\\/]+$/, '').trim() : '';
    const base = clean ? path.basename(clean) : '';
    if (base === this.preferredWs) return;
    this.preferredWs = base;
    if (this.proc) {
      this._sendCmd(`ws ${base}`);
    }
  }

  focus(hwnd = 0) {
    if (this._platform !== 'win32' || !this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
      return Promise.resolve(false);
    }
    const target = Number.isFinite(Number(hwnd)) && Number(hwnd) > 0 ? Math.floor(Number(hwnd)) : this.lastHwnd;
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const idx = this._focusWaiters.indexOf(done);
        if (idx >= 0) this._focusWaiters.splice(idx, 1);
        resolve(Boolean(ok));
      };
      const timer = setTimeout(() => done(false), 450);
      timer.unref();
      this._focusWaiters.push(done);
      const sent = this._sendCmd(target > 0 ? `focus ${target}` : 'focus');
      if (!sent) done(false);
    });
  }

  _spawn() {
    if (this.stopped || this.proc) return;
    this.buf = '';
    const proc = this._spawnFn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psFile],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env: { ...process.env, MUKA_SELF_PID: String(this.selfPid) },
      }
    );
    this.proc = proc;

    proc.stdin?.on('error', () => {});
    if (this.preferredWs) {
      this._sendCmd(`ws ${this.preferredWs}`);
    }

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      if (this.proc !== proc) return;
      this.retryMs = 500;
      this.buf += chunk;
      const lines = this.buf.split(/\r?\n/);
      this.buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object' && 'focusResult' in parsed) {
            const waiter = this._focusWaiters.shift();
            if (waiter) waiter(Boolean(parsed.focusResult));
            continue;
          }
          if (typeof parsed?.hwnd === 'number' && parsed.hwnd > 0) {
            this.lastHwnd = parsed.hwnd;
          }
          if (parsed?.kind === 'app' || parsed?.kind === 'ide') {
            this.lastKind = parsed.kind;
          }
          if (Array.isArray(parsed?.windows)) {
            this.windows = parsed.windows;
          }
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
      while (this._focusWaiters.length) {
        const w = this._focusWaiters.shift();
        w?.(false);
      }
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
    while (this._focusWaiters.length) {
      const w = this._focusWaiters.shift();
      w?.(false);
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

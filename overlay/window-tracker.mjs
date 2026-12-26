import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectLinuxSession } from './platform/common.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeHwnd(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER ? Math.floor(n) : 0;
}

export function selectWindowDriver(
  platform = process.platform,
  env = process.env,
  baseDir = __dirname,
  versions = process.versions
) {
  if (platform === 'win32') {
    return {
      kind: 'win32',
      cmd: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        path.join(baseDir, 'window-tracker.ps1'),
      ],
    };
  }
  if (platform === 'darwin') {
    return {
      kind: 'darwin',
      cmd: 'osascript',
      args: ['-l', 'JavaScript', path.join(baseDir, 'platform', 'macos-window-helper.js')],
    };
  }
  if (platform === 'linux') {
    if (detectLinuxSession(env) === 'x11') {
      return {
        kind: 'linux-x11',
        cmd: 'python3',
        args: [path.join(baseDir, 'platform', 'linux-x11-tracker.py')],
      };
    }
    // Under Electron, run the .mjs helper as plain Node instead of booting another app instance.
    const extraEnv = versions?.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};
    return {
      kind: 'linux-wayland',
      cmd: process.execPath,
      args: [path.join(baseDir, 'platform', 'linux-wayland-tracker.mjs')],
      env: extraEnv,
    };
  }
  return null;
}

export class AntigravityWindowTracker extends EventEmitter {
  constructor(selfPid, opts = {}) {
    super();
    this.selfPid = selfPid || process.pid;
    this._spawnFn = opts.spawn || spawn;
    this._platform = opts.platform || process.platform;
    this._env = opts.env || process.env;
    this._baseDir = opts.baseDir || __dirname;
    this._initialRetryMs =
      Number.isFinite(Number(opts.retryMs)) && Number(opts.retryMs) >= 0
        ? Number(opts.retryMs)
        : 500;
    this._maxConsecutiveErrors =
      Number.isFinite(Number(opts.maxConsecutiveErrors)) && Number(opts.maxConsecutiveErrors) > 0
        ? Math.floor(Number(opts.maxConsecutiveErrors))
        : 5;
    this._consecutiveFailures = 0;
    this._driver = null;
    this.proc = null;
    this.buf = '';
    this.stopped = false;
    this.retryTimer = null;
    this.retryMs = this._initialRetryMs;
    this.lastHwnd = 0;
    this.lastKind = 'ide';
    this.windows = [];
    this.preferredWs = '';
    this._focusWaiters = [];
  }

  start() {
    if (this.proc) return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const driver = selectWindowDriver(this._platform, this._env, this._baseDir);
    if (!driver) return;
    this._driver = driver;
    this.stopped = false;
    this._consecutiveFailures = 0;
    this.retryMs = this._initialRetryMs;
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
    // Normalize Windows separators so basename works on POSIX too, and strip control chars to prevent stdin command injection.
    const normalized =
      typeof wsPath === 'string'
        ? wsPath.replace(/[\r\n\0]+/g, '').replace(/\\/g, '/').replace(/\/+$/, '').trim()
        : '';
    const base = normalized ? path.posix.basename(normalized).trim() : '';
    if (base === this.preferredWs) return;
    this.preferredWs = base;
    if (this.proc) {
      this._sendCmd(`ws ${base}`);
    }
  }

  focus(hwnd = 0) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
      return Promise.resolve(false);
    }
    const reqHwnd = normalizeHwnd(hwnd);
    const target = reqHwnd > 0 ? reqHwnd : normalizeHwnd(this.lastHwnd);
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

  _scheduleRetry(isFailure) {
    while (this._focusWaiters.length) {
      const w = this._focusWaiters.shift();
      w?.(false);
    }
    if (this.stopped) return;
    if (isFailure) {
      this._consecutiveFailures += 1;
      if (this._consecutiveFailures >= this._maxConsecutiveErrors) {
        return;
      }
    }
    const delay = this.retryMs;
    this.retryMs = Math.min(5000, this.retryMs * 2);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this._spawn();
    }, delay);
    this.retryTimer.unref();
  }

  _emitError(err) {
    // Only emit when observed so missing OS runtimes fail open instead of crashing Node.
    if (this.listenerCount('error') > 0) {
      this.emit('error', err);
    }
  }

  _spawn() {
    if (this.stopped || this.proc) return;
    const driver = this._driver || selectWindowDriver(this._platform, this._env, this._baseDir);
    if (!driver) return;
    this._driver = driver;
    this.buf = '';

    let proc;
    try {
      proc = this._spawnFn(driver.cmd, driver.args, {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env: { ...this._env, ...(driver.env || {}), MUKA_SELF_PID: String(this.selfPid) },
      });
    } catch (err) {
      this._scheduleRetry(true);
      this._emitError(err);
      return;
    }
    this.proc = proc;

    let receivedValidJson = false;
    let settled = false;

    const finishAttempt = (isFailure) => {
      if (settled) return;
      settled = true;
      if (this.proc === proc) this.proc = null;
      this._scheduleRetry(isFailure);
    };

    proc.stdin?.on('error', () => {});
    if (this.preferredWs) {
      this._sendCmd(`ws ${this.preferredWs}`);
    }

    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk) => {
      if (this.proc !== proc) return;
      this.buf += chunk;
      const lines = this.buf.split(/\r?\n/);
      this.buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (!parsed || typeof parsed !== 'object') continue;
          receivedValidJson = true;
          this._consecutiveFailures = 0;
          this.retryMs = this._initialRetryMs;
          if ('focusResult' in parsed) {
            const waiter = this._focusWaiters.shift();
            if (waiter) waiter(Boolean(parsed.focusResult));
            continue;
          }
          const parsedHwnd = typeof parsed.hwnd === 'number' ? normalizeHwnd(parsed.hwnd) : 0;
          if (parsedHwnd > 0) {
            this.lastHwnd = parsedHwnd;
          }
          if (parsed.kind === 'app' || parsed.kind === 'ide') {
            this.lastKind = parsed.kind;
          }
          if (Array.isArray(parsed.windows)) {
            this.windows = parsed.windows;
          }
          this.emit('update', parsed);
        } catch {
          // ignore partial lines
        }
      }
    });

    proc.on('error', (err) => {
      finishAttempt(true);
      this._emitError(err);
    });

    proc.on('exit', () => {
      finishAttempt(!receivedValidJson);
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

import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveMacAxBinary } from './platform/macos-ax-runner.mjs';
import { physToWindowCss } from './uia-classify.mjs';

export { physToWindowCss };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function selectAccessibilityDriver(
  platform = process.platform,
  _env = process.env,
  dataDir = '',
  baseDir = __dirname,
  opts = {}
) {
  if (platform === 'win32') {
    return {
      kind: 'win32',
      cmd: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(baseDir, 'uia-tracker.ps1'),
      ],
    };
  }
  if (platform === 'darwin') {
    if (!dataDir) return null;
    const resolveFn = opts.resolveMacAxBinary || resolveMacAxBinary;
    const resolved = resolveFn({
      scriptPath: path.join(baseDir, 'platform', 'macos-ax-helper.swift'),
      dataDir,
    });
    if (!resolved?.binPath) return null;
    return {
      kind: 'darwin',
      cmd: resolved.binPath,
      args: [],
    };
  }
  if (platform === 'linux') {
    return {
      kind: 'linux',
      cmd: 'python3',
      args: [path.join(baseDir, 'platform', 'linux-atspi-tracker.py')],
    };
  }
  return null;
}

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
  constructor(opts = {}) {
    super();
    this._spawnFn = opts.spawn || spawn;
    this._platform = opts.platform || process.platform;
    this._env = opts.env || process.env;
    this._dataDir = opts.dataDir || '';
    this._baseDir = opts.baseDir || __dirname;
    this._resolveMacAxBinary = opts.resolveMacAxBinary || resolveMacAxBinary;
    this._driver = null;
    this.proc = null;
    this.buf = '';
    this.stopped = false;
    this.paused = true;
    this.busy = false;
    this.restartTimer = null;
    this.crashCount = 0;
  }

  start() {
    if (this.proc) return;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    const driver =
      this._driver ||
      selectAccessibilityDriver(this._platform, this._env, this._dataDir, this._baseDir, {
        resolveMacAxBinary: this._resolveMacAxBinary,
      });
    if (!driver) return;
    this._driver = driver;
    this.stopped = false;
    this.buf = '';

    let proc;
    try {
      proc = this._spawnFn(driver.cmd, driver.args, {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env: { ...this._env, ...(driver.env || {}) },
      });
    } catch {
      this._scheduleRestart();
      return;
    }
    this.proc = proc;

    // Swallow async EPIPE errors if helper exits mid-write.
    proc.stdin?.on('error', () => {});

    if (this.busy) {
      this._sendCmd('busy');
    }
    if (!this.paused) {
      this._sendCmd('resume');
    }

    proc.on('error', () => {
      if (this.proc !== proc) return;
      this.proc = null;
      this._scheduleRestart();
    });

    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk) => {
      if (this.proc !== proc) return;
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

    proc.on('exit', (code, signal) => {
      if (this.proc !== proc) return;
      this.proc = null;
      // Code 0 signals intentional opt-out (e.g. macOS AX untrusted or Linux AT-SPI2 unavailable).
      if (code === 0 && !signal) return;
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

  setBusy(flag) {
    const next = Boolean(flag);
    if (next === this.busy) return;
    this.busy = next;
    this._sendCmd(next ? 'busy' : 'idle');
  }

  requestScan() {
    if (!this.paused) {
      this._sendCmd('scan');
    }
  }

  stop() {
    this.stopped = true;
    this._driver = null;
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

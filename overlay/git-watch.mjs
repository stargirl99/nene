import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const GIT_DIRTY_THROTTLE_MS = 10_000;

export function countPorcelainDirty(stdout) {
  if (typeof stdout !== 'string' || !stdout) return 0;
  let count = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.trim().length > 0) count += 1;
  }
  return count;
}

export function createGitDirtyPoller(ws, onDirty, opts = {}) {
  const minIntervalMs =
    typeof opts.minIntervalMs === 'number' && opts.minIntervalMs >= 0
      ? opts.minIntervalMs
      : GIT_DIRTY_THROTTLE_MS;
  const execFileFn = typeof opts.execFileFn === 'function' ? opts.execFileFn : execFile;
  const nowFn = typeof opts.now === 'function' ? opts.now : Date.now;

  if (!ws || typeof ws !== 'string' || typeof onDirty !== 'function') {
    return { check: () => {}, stop: () => {} };
  }

  let closed = false;
  let inFlight = false;
  let lastRunAt = -Infinity;

  const check = (force = false) => {
    if (closed || inFlight) return;
    const now = nowFn();
    if (!force && now - lastRunAt < minIntervalMs) return;
    lastRunAt = now;
    inFlight = true;
    try {
      execFileFn(
        'git',
        ['-C', ws, 'status', '--porcelain'],
        { timeout: 4000, windowsHide: true, maxBuffer: 512 * 1024 },
        (err, stdout) => {
          inFlight = false;
          if (closed || err) return;
          onDirty(countPorcelainDirty(String(stdout || '')));
        }
      );
    } catch {
      inFlight = false;
    }
  };

  return {
    check,
    stop() {
      closed = true;
    },
  };
}

export function parseReflogLine(line) {
  const raw = String(line || '').trim();
  const tabIdx = raw.indexOf('\t');
  const body = tabIdx >= 0 ? raw.slice(tabIdx + 1).trim() : raw;

  if (/^commit\s+\(initial\):/i.test(body)) {
    return { kind: 'initial', msg: body.replace(/^commit\s+\(initial\):\s*/i, '').trim() };
  }
  if (/^commit\s+\(amend\):/i.test(body)) {
    return { kind: 'amend', msg: body.replace(/^commit\s+\(amend\):\s*/i, '').trim() };
  }
  if (/^commit:/i.test(body)) {
    return { kind: 'commit', msg: body.replace(/^commit:\s*/i, '').trim() };
  }
  if (/^checkout:/i.test(body)) {
    const rest = body.replace(/^checkout:\s*/i, '').trim();
    const m = rest.match(/^moving from\s+(\S+)\s+to\s+(\S+)/i);
    if (m) {
      return { kind: 'checkout', from: m[1], to: m[2], msg: rest };
    }
    return { kind: 'checkout', msg: rest };
  }
  if (/^merge\b/i.test(body)) {
    return { kind: 'merge', msg: body.replace(/^merge\s*/i, '').trim() };
  }
  if (/^reset:/i.test(body)) {
    return { kind: 'reset', msg: body.replace(/^reset:\s*/i, '').trim() };
  }
  if (/^rebase\b/i.test(body)) {
    return { kind: 'rebase', msg: body.replace(/^rebase\b[^:]*:\s*/i, '').trim() };
  }
  if (/^update by push\b/i.test(body)) {
    return { kind: 'push', msg: body };
  }
  return { kind: 'other', msg: body };
}

export function resolveGitDir(ws) {
  if (!ws || typeof ws !== 'string') return null;
  const dotGit = path.join(ws, '.git');
  try {
    const st = fs.statSync(dotGit);
    if (st.isDirectory()) return dotGit;
    if (st.isFile()) {
      const text = fs.readFileSync(dotGit, 'utf8');
      const m = text.match(/^gitdir:\s*(.+)$/im);
      if (m && m[1]) {
        return path.resolve(ws, m[1].trim());
      }
    }
  } catch {
    return null;
  }
  return null;
}

function resolveCommonDir(gitDir) {
  try {
    const p = path.join(gitDir, 'commondir');
    if (fs.existsSync(p)) {
      const rel = fs.readFileSync(p, 'utf8').trim();
      if (rel) return path.resolve(gitDir, rel);
    }
  } catch {
    // ignore
  }
  return gitDir;
}

function collectFiles(dir, out = []) {
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) collectFiles(full, out);
      else if (ent.isFile()) out.push(full);
    }
  } catch {
    // ignore missing or unreadable dirs
  }
  return out;
}

async function collectFilesAsync(dir, out = []) {
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) await collectFilesAsync(full, out);
      else if (ent.isFile()) out.push(full);
    }
  } catch {
    // ignore missing or unreadable dirs
  }
  return out;
}

const REMOTE_POLL_MIN_MS = 4500;

export function watchGit(ws, onGit, opts = {}) {
  const gitDir = resolveGitDir(ws);
  if (!gitDir || typeof onGit !== 'function') {
    return () => {};
  }

  const dirtyPoller =
    typeof opts?.onDirty === 'function' ? createGitDirtyPoller(ws, opts.onDirty, opts) : null;

  const commonDir = resolveCommonDir(gitDir);
  const headLog = path.join(gitDir, 'logs', 'HEAD');
  const remotesDir = path.join(commonDir, 'logs', 'refs', 'remotes');

  let closed = false;
  let scanningHead = false;
  let scanningRemotes = false;
  let lastRemotePollAt = 0;

  const offsets = new Map();
  const seedFile = (file) => {
    try {
      offsets.set(file, fs.statSync(file).size);
    } catch {
      offsets.set(file, 0);
    }
  };

  seedFile(headLog);
  for (const f of collectFiles(remotesDir)) {
    seedFile(f);
  }

  const readNewLinesAsync = async (file, isRemote = false) => {
    if (closed) return;
    let fh = null;
    try {
      const st = await fs.promises.stat(file);
      if (closed) return;
      const prev = offsets.has(file) ? offsets.get(file) : st.size;
      if (st.size < prev) {
        offsets.set(file, st.size);
        return;
      }
      if (st.size === prev) return;

      fh = await fs.promises.open(file, 'r');
      const buf = Buffer.alloc(st.size - prev);
      const { bytesRead } = await fh.read(buf, 0, buf.length, prev);
      if (closed) return;
      const slice = buf.subarray(0, bytesRead);
      const lastNl = slice.lastIndexOf(0x0a);
      if (lastNl === -1) return;
      offsets.set(file, prev + lastNl + 1);

      const chunk = slice.subarray(0, lastNl + 1).toString('utf8');
      for (const raw of chunk.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const parsed = parseReflogLine(line);
        if (isRemote && parsed.kind === 'other' && /push/i.test(parsed.msg)) {
          onGit({ ...parsed, kind: 'push' });
        } else {
          onGit(parsed);
        }
        dirtyPoller?.check(false);
      }
    } catch {
      // fail open on transient lock or missing file
    } finally {
      if (fh) {
        try {
          await fh.close();
        } catch {
          // ignore
        }
      }
    }
  };

  const pollHead = async () => {
    if (closed || scanningHead) return;
    scanningHead = true;
    try {
      await readNewLinesAsync(headLog, false);
    } finally {
      scanningHead = false;
    }
  };

  const pollRemotes = async (force = false) => {
    if (closed || scanningRemotes) return;
    const now = Date.now();
    if (!force && now - lastRemotePollAt < REMOTE_POLL_MIN_MS) return;
    lastRemotePollAt = now;
    scanningRemotes = true;
    try {
      const files = await collectFilesAsync(remotesDir);
      for (const f of files) {
        if (closed) break;
        if (!offsets.has(f)) offsets.set(f, 0);
        await readNewLinesAsync(f, true);
      }
    } finally {
      scanningRemotes = false;
    }
  };

  const watchers = [];
  const tryWatch = (dir, cb, recursive = false) => {
    try {
      if (!fs.existsSync(dir)) return false;
      const w = fs.watch(dir, { recursive }, () => cb());
      w.on('error', () => {});
      watchers.push(w);
      return true;
    } catch {
      return false;
    }
  };

  tryWatch(path.dirname(headLog), () => {
    pollHead();
  }, false);

  const supportsRecursive = process.platform === 'win32' || process.platform === 'darwin';
  const watchedRemotesRecursively =
    supportsRecursive &&
    tryWatch(remotesDir, () => {
      pollRemotes(true);
    }, true);

  if (!watchedRemotesRecursively) {
    tryWatch(remotesDir, () => {
      pollRemotes(true);
    }, false);
    tryWatch(path.join(remotesDir, 'origin'), () => {
      pollRemotes(true);
    }, false);
  }

  const pollMs = watchers.length > 0 ? 4000 : 1500;
  const timer = setInterval(() => {
    pollHead();
    pollRemotes(false);
  }, pollMs);
  timer.unref();

  return () => {
    closed = true;
    dirtyPoller?.stop();
    clearInterval(timer);
    for (const w of watchers) {
      try {
        w.close();
      } catch {
        // ignore
      }
    }
  };
}


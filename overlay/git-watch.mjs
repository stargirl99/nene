import fs from 'node:fs';
import path from 'node:path';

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

export function watchGit(ws, onGit) {
  const gitDir = resolveGitDir(ws);
  if (!gitDir || typeof onGit !== 'function') {
    return () => {};
  }

  const commonDir = resolveCommonDir(gitDir);
  const headLog = path.join(gitDir, 'logs', 'HEAD');
  const remotesDir = path.join(commonDir, 'logs', 'refs', 'remotes');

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

  const readNewLines = (file, isRemote = false) => {
    try {
      const st = fs.statSync(file);
      const prev = offsets.has(file) ? offsets.get(file) : st.size;
      if (st.size < prev) {
        offsets.set(file, st.size);
        return;
      }
      if (st.size === prev) return;

      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(st.size - prev);
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, buf, 0, buf.length, prev);
      } finally {
        fs.closeSync(fd);
      }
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
      }
    } catch {
      // fail open on transient lock or missing file
    }
  };

  const pollAll = () => {
    readNewLines(headLog, false);
    for (const f of collectFiles(remotesDir)) {
      if (!offsets.has(f)) offsets.set(f, 0);
      readNewLines(f, true);
    }
  };

  const watchers = [];
  const tryWatch = (dir) => {
    try {
      if (!fs.existsSync(dir)) return;
      const w = fs.watch(dir, { recursive: false }, () => pollAll());
      w.on('error', () => {});
      watchers.push(w);
    } catch {
      // ignore watch unsupported
    }
  };

  tryWatch(path.dirname(headLog));
  tryWatch(remotesDir);

  const timer = setInterval(pollAll, 1500);
  timer.unref();

  return () => {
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


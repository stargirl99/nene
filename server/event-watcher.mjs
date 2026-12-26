import fs from 'node:fs';
import path from 'node:path';
import { EVENTS_FILE, EVENTS_PREV_FILE } from './events.mjs';

function statSafe(filePath) {
  try {
    return fs.statSync(filePath, { bigint: true });
  } catch {
    return null;
  }
}

function readCompleteLines(filePath, startOffset, onEvent) {
  const st = statSafe(filePath);
  if (!st) return startOffset;
  const size = Number(st.size);
  if (size <= startOffset) return startOffset;

  const bytesToRead = size - startOffset;
  const buf = Buffer.alloc(bytesToRead);
  let bytesRead = 0;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      bytesRead = fs.readSync(fd, buf, 0, bytesToRead, startOffset);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // transient ENOENT/EPERM during concurrent rotation
    return startOffset;
  }

  const slice = buf.subarray(0, bytesRead);
  const lastNl = slice.lastIndexOf(0x0a);
  if (lastNl === -1) return startOffset;

  const text = slice.subarray(0, lastNl + 1).toString('utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      const ev = JSON.parse(line);
      onEvent(ev);
    } catch {
      // skip corrupt line
    }
  }
  return startOffset + lastNl + 1;
}

const PREFS_FILE = 'overlay-prefs.json';
const HEALTHY_POLL_MS = 2000;
const FALLBACK_POLL_MS = 500;

export function watchEvents(dataDir, onEvent, opts = {}) {
  const curPath = path.join(dataDir, EVENTS_FILE);
  const prevPath = path.join(dataDir, EVENTS_PREV_FILE);
  let closed = false;
  let watcher = null;
  let pollId = null;
  let pollMs = 0;
  let offset = 0;
  let curIno = null;
  let curBirth = 0;

  const initStat = statSafe(curPath);
  if (initStat) {
    curIno = initStat.ino;
    curBirth = Number(initStat.birthtimeMs);
    if (opts.fromEnd) {
      offset = Number(initStat.size);
    }
  }

  function schedulePoll() {
    if (closed) return;
    const desired = watcher ? HEALTHY_POLL_MS : FALLBACK_POLL_MS;
    if (pollId && pollMs === desired) return;
    if (pollId) clearInterval(pollId);
    pollMs = desired;
    pollId = setInterval(drain, desired);
    pollId.unref();
  }

  function ensureDirWatch() {
    if (closed || watcher) return;
    if (!fs.existsSync(dataDir)) return;
    try {
      watcher = fs.watch(dataDir, (_evType, filename) => {
        if (closed) return;
        if (typeof filename === 'string' && filename && filename !== EVENTS_FILE && filename !== EVENTS_PREV_FILE) {
          return;
        }
        drain();
      });
      watcher.on('error', () => {
        try {
          watcher?.close();
        } catch {
          // ignore
        }
        watcher = null;
        schedulePoll();
      });
      schedulePoll();
    } catch {
      watcher = null;
      schedulePoll();
    }
  }

  function drain() {
    if (closed) return;
    ensureDirWatch();

    const st = statSafe(curPath);
    if (!st) {
      // If cur was just rotated away before the new cur is written, finish draining prev once.
      const prevSt = statSafe(prevPath);
      if (prevSt && curIno !== null && prevSt.ino === curIno) {
        offset = readCompleteLines(prevPath, offset, onEvent);
        curIno = null;
        curBirth = 0;
        offset = 0;
      }
      return;
    }

    const size = Number(st.size);
    const birth = Number(st.birthtimeMs);
    const rotated =
      curIno !== null &&
      (st.ino !== curIno || size < offset || (curBirth > 0 && Math.abs(birth - curBirth) > 2));

    if (rotated) {
      const prevSt = statSafe(prevPath);
      const truncatedInPlace = st.ino === curIno && size < offset && prevSt && Number(prevSt.size) >= offset;
      if (prevSt && (prevSt.ino === curIno || truncatedInPlace)) {
        readCompleteLines(prevPath, offset, onEvent);
      }
      offset = 0;
      curIno = st.ino;
      curBirth = birth;
    } else if (curIno === null) {
      curIno = st.ino;
      curBirth = birth;
    }

    if (size > offset) {
      offset = readCompleteLines(curPath, offset, onEvent);
    }
  }

  ensureDirWatch();
  schedulePoll();
  if (!opts.fromEnd) {
    // Deliver pre-existing events on next tick so callers receive stop() first.
    queueMicrotask(drain);
  }

  return () => {
    closed = true;
    if (pollId) {
      clearInterval(pollId);
      pollId = null;
    }
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      watcher = null;
    }
  };
}

export function watchPrefs(dataDir, onChange, opts = {}) {
  if (!dataDir || typeof onChange !== 'function') {
    return () => {};
  }
  const prefsPath = path.join(dataDir, PREFS_FILE);
  const debounceMs = Number.isFinite(opts.debounceMs) ? Math.max(0, opts.debounceMs) : 40;
  let closed = false;
  let watcher = null;
  let pollId = null;
  let pollMs = 0;
  let debounceTimer = null;
  let lastSig = '';

  const readStatSig = () => {
    const st = statSafe(prefsPath);
    if (!st) return '';
    return `${st.ino}:${st.size}:${Number(st.mtimeMs)}`;
  };

  lastSig = readStatSig();

  function emitIfChanged() {
    if (closed) return;
    ensureDirWatch();
    const sig = readStatSig();
    if (!sig || sig === lastSig) return;
    try {
      const raw = fs.readFileSync(prefsPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        lastSig = sig;
        onChange(parsed);
      }
    } catch {
      // Transient partial write or Windows lock; next poll/fs event retries.
    }
  }

  function scheduleCheck() {
    if (closed) return;
    if (debounceMs <= 0) {
      emitIfChanged();
      return;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      emitIfChanged();
    }, debounceMs);
    debounceTimer.unref();
  }

  function schedulePoll() {
    if (closed) return;
    const desired = watcher ? HEALTHY_POLL_MS : FALLBACK_POLL_MS;
    if (pollId && pollMs === desired) return;
    if (pollId) clearInterval(pollId);
    pollMs = desired;
    pollId = setInterval(emitIfChanged, desired);
    pollId.unref();
  }

  function ensureDirWatch() {
    if (closed || watcher) return;
    if (!fs.existsSync(dataDir)) return;
    try {
      watcher = fs.watch(dataDir, (_evType, filename) => {
        if (closed) return;
        if (typeof filename === 'string' && filename && filename !== PREFS_FILE) {
          return;
        }
        scheduleCheck();
      });
      watcher.on('error', () => {
        try {
          watcher?.close();
        } catch {
          // ignore
        }
        watcher = null;
        schedulePoll();
      });
      schedulePoll();
    } catch {
      watcher = null;
      schedulePoll();
    }
  }

  ensureDirWatch();
  schedulePoll();

  return () => {
    closed = true;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (pollId) {
      clearInterval(pollId);
      pollId = null;
    }
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
      watcher = null;
    }
  };
}


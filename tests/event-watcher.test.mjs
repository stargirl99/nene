import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EVENTS_FILE, EVENTS_PREV_FILE, appendEvent } from '../server/events.mjs';
import { watchEvents, watchPrefs } from '../server/event-watcher.mjs';

async function waitFor(pred, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for condition');
}

test('delivers appended events in order', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-w1-'));
  const got = [];
  const stop = watchEvents(dir, (ev) => got.push(ev));
  try {
    appendEvent(dir, { v: 1, ts: 1, kind: 'session', conv: 'c1' });
    appendEvent(dir, { v: 1, ts: 2, kind: 'invoke', conv: 'c1', inv: 0 });
    appendEvent(dir, { v: 1, ts: 3, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
    await waitFor(() => got.length === 3);
    assert.deepEqual(
      got.map((e) => e.ts),
      [1, 2, 3]
    );
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('holds a partial line until newline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-w2-'));
  const cur = path.join(dir, EVENTS_FILE);
  const got = [];
  const stop = watchEvents(dir, (ev) => got.push(ev));
  try {
    const line = JSON.stringify({ v: 1, ts: 10, kind: 'session', conv: 'c1' });
    fs.writeFileSync(cur, line.slice(0, 14), 'utf8');
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(got.length, 0);

    fs.appendFileSync(cur, line.slice(14) + '\n', 'utf8');
    await waitFor(() => got.length === 1);
    assert.equal(got[0].ts, 10);
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('survives rotation without drops or duplicates', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-w3-'));
  const cur = path.join(dir, EVENTS_FILE);
  const prev = path.join(dir, EVENTS_PREV_FILE);
  const got = [];
  const stop = watchEvents(dir, (ev) => got.push(ev));
  try {
    appendEvent(dir, { v: 1, ts: 1, kind: 'session', conv: 'c1' });
    await waitFor(() => got.length === 1);

    // Append one more event to cur, rotate cur -> prev, then start new cur with ts 3
    fs.appendFileSync(cur, JSON.stringify({ v: 1, ts: 2, kind: 'invoke', conv: 'c1', inv: 0 }) + '\n', 'utf8');
    fs.renameSync(cur, prev);
    fs.writeFileSync(cur, JSON.stringify({ v: 1, ts: 3, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' }) + '\n', 'utf8');

    await waitFor(() => got.length === 3);
    assert.deepEqual(
      got.map((e) => e.ts),
      [1, 2, 3]
    );
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('skips a corrupt line and keeps going', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-w4-'));
  const cur = path.join(dir, EVENTS_FILE);
  const got = [];
  const stop = watchEvents(dir, (ev) => got.push(ev));
  try {
    fs.writeFileSync(
      cur,
      `${JSON.stringify({ v: 1, ts: 1, kind: 'session', conv: 'c1' })}\n{broken json\n${JSON.stringify({ v: 1, ts: 2, kind: 'stop', conv: 'c1' })}\n`,
      'utf8'
    );
    await waitFor(() => got.length === 2);
    assert.deepEqual(
      got.map((e) => e.ts),
      [1, 2]
    );
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('works when the file does not exist yet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-w5-'));
  const nested = path.join(dir, 'sub');
  const got = [];
  const stop = watchEvents(nested, (ev) => got.push(ev));
  try {
    await new Promise((r) => setTimeout(r, 80));
    appendEvent(nested, { v: 1, ts: 42, kind: 'session', conv: 'c1' });
    await waitFor(() => got.length === 1);
    assert.equal(got[0].ts, 42);
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('watchPrefs delivers external overlay-prefs.json updates cleanly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-wp-'));
  const prefsPath = path.join(dir, 'overlay-prefs.json');
  fs.writeFileSync(prefsPath, JSON.stringify({ rev: 1, focusMode: false }), 'utf8');
  const seen = [];
  const stop = watchPrefs(dir, (p) => seen.push(p), { debounceMs: 10 });
  try {
    await new Promise((r) => setTimeout(r, 40));
    fs.writeFileSync(prefsPath, JSON.stringify({ rev: 2, focusMode: true, outfit: { head: 'beret' } }), 'utf8');
    await waitFor(() => seen.length >= 1);
    assert.equal(seen[seen.length - 1].focusMode, true);
    assert.equal(seen[seen.length - 1].outfit.head, 'beret');
  } finally {
    stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


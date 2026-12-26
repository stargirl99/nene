import test from 'node:test';
import assert from 'node:assert/strict';

import { WELCOME_TEXT, buildRecap, createRecapTracker } from '../overlay/recap.mjs';
import { mountRecapPill } from '../overlay/recap-pill.ts';

function makeMockEl(id = 'recap-pill') {
  const classes = new Set();
  const listeners = new Map();
  const children = [];
  const el = {
    id,
    hidden: false,
    textContent: '',
    dataset: {},
    style: { transform: '' },
    offsetWidth: 200,
    offsetHeight: 28,
    classList: {
      add(...names) {
        for (const n of names) classes.add(n);
      },
      contains(n) {
        return classes.has(n);
      },
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatch(type, event = { stopPropagation() {} }) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    children,
    ownerDocument: {
      createElement() {
        return makeMockEl('');
      },
    },
  };
  return el;
}

test('buildRecap done text joins files, diff, and tests', () => {
  assert.equal(
    buildRecap(
      { files: 4, added: 120, removed: 8, tests: 'green', toolCalls: 9, errors: 0, lastFailedCommand: '' },
      { error: false },
      { streamSafe: false, now: 1 }
    ).text,
    '4 files · +120 −8 · tests green'
  );

  // Singular file + red tests
  const single = buildRecap(
    { files: 1, added: 0, removed: 3, tests: 'red', toolCalls: 2, errors: 1, lastFailedCommand: '' },
    { error: false },
    { streamSafe: false, now: 42 }
  );
  assert.deepEqual(single, { kind: 'done', text: '1 file · +0 −3 · tests red', ts: 42 });
});

test('buildRecap error uses truncated failing command, stream-safe hides it', () => {
  const longCmd = 'npm run very-long-command-name -- --flag-alpha --flag-beta --extra';
  const err = buildRecap(
    { files: 1, added: 2, removed: 0, tests: 'red', toolCalls: 3, errors: 1, lastFailedCommand: longCmd },
    { error: true },
    { streamSafe: false, now: 10 }
  );
  assert.equal(err.kind, 'error');
  assert.ok(err.text.startsWith('failed: '));
  const cmdPart = err.text.slice('failed: '.length);
  assert.ok(cmdPart.length <= 40);
  assert.ok(cmdPart.endsWith('…'));

  const noCmd = buildRecap(
    { files: 0, added: 0, removed: 0, tests: null, toolCalls: 1, errors: 1, lastFailedCommand: '' },
    { error: true },
    { streamSafe: false, now: 11 }
  );
  assert.equal(noCmd.text, 'stopped with an error');

  const safe = buildRecap(
    { files: 1, added: 2, removed: 0, tests: 'red', toolCalls: 3, errors: 1, lastFailedCommand: 'secret-cmd --token=abc' },
    { error: true },
    { streamSafe: true, now: 12 }
  );
  assert.deepEqual(safe, { kind: 'error', text: 'failed a step', ts: 12 });
});

test('buildRecap empty done says all done', () => {
  const r = buildRecap(
    { files: 0, added: 0, removed: 0, tests: null, toolCalls: 2, errors: 0, lastFailedCommand: '' },
    { error: false },
    { streamSafe: false, now: 5 }
  );
  assert.deepEqual(r, { kind: 'done', text: 'all done', ts: 5 });
});

test('tracker keeps only the latest recap while away and clears on prompt (Review Focus 2)', () => {
  const tracker = createRecapTracker({ awayMs: 30 * 60_000 });
  const errRecap = { kind: 'error', text: 'failed: npm test', ts: 1000 };
  const cleanRecap = { kind: 'done', text: '2 files · +10 −2', ts: 2000 };

  tracker.onFocusChange(false, 500);
  // Error first, then later clean turn -> clean (latest) wins
  tracker.onStop(errRecap, false);
  tracker.onStop(cleanRecap, false);
  assert.deepEqual(tracker.pending(), cleanRecap);

  // Returning focus returns pending and keeps it pending until prompt
  assert.deepEqual(tracker.onFocusChange(true, 3000), cleanRecap);
  assert.deepEqual(tracker.pending(), cleanRecap);

  // Prompt clears pending
  tracker.onPrompt();
  assert.equal(tracker.pending(), null);

  // Clean first, then later error turn -> error (latest) wins
  tracker.onFocusChange(false, 4000);
  tracker.onStop(cleanRecap, false);
  tracker.onStop(errRecap, false);
  assert.deepEqual(tracker.onFocusChange(true, 5000), errRecap);
});

test('no recap when the turn finished while focused', () => {
  const tracker = createRecapTracker();
  tracker.onStop({ kind: 'done', text: 'all done', ts: 100 }, true);
  assert.equal(tracker.pending(), null);
  assert.equal(tracker.onFocusChange(true, 200), null);
});

test('welcome only after >= 30 min away with no pending recap', () => {
  const tracker = createRecapTracker({ awayMs: 30 * 60_000 });
  tracker.onFocusChange(false, 1_000);
  // 29m away -> null
  assert.equal(tracker.onFocusChange(true, 1_000 + 29 * 60_000), null);

  // Repeated unfocused events preserve original leave timestamp
  tracker.onFocusChange(false, 10_000);
  tracker.onFocusChange(false, 10_000 + 20 * 60_000);
  const welcome = tracker.onFocusChange(true, 10_000 + 30 * 60_000);
  assert.deepEqual(welcome, { kind: 'welcome', text: WELCOME_TEXT, ts: 10_000 + 30 * 60_000 });
  assert.equal(WELCOME_TEXT, 'welcome back');

  // Pending recap takes precedence over welcome even after >= 30 min
  tracker.onFocusChange(false, 100_000);
  const done = { kind: 'done', text: '1 file', ts: 105_000 };
  tracker.onStop(done, false);
  assert.deepEqual(tracker.onFocusChange(true, 100_000 + 45 * 60_000), done);
});

test('mountRecapPill renders lowercase interactive pill, positions inside bounds, and hides on click', () => {
  const host = makeMockEl('recap-pill');
  const pill = mountRecapPill(host);
  assert.equal(pill.visible(), false);
  assert.equal(host.classList.contains('interactive'), true);
  assert.equal(host.hidden, true);

  pill.show({ kind: 'done', text: '2 Files · +10 −2', ts: 1 });
  assert.equal(pill.visible(), true);
  assert.equal(host.hidden, false);
  assert.equal(host.dataset.kind, 'done');
  assert.equal(host.textContent, '2 files · +10 −2');

  pill.position({ x: 500, y: 400 }, { w: 1200, h: 800 }, true);
  assert.equal(host.style.transform, 'translate3d(400px, 364px, 0)');

  // Clamps to left/top edge
  pill.position({ x: 5, y: 5 }, { w: 1200, h: 800 }, true);
  assert.equal(host.style.transform, 'translate3d(10px, 10px, 0)');
  assert.deepEqual(pill.getBox(), { x: 10, y: 10, w: 200, h: 28 });

  // Click hides pill
  host.dispatch('click');
  assert.equal(pill.visible(), false);
  assert.equal(host.hidden, true);
  assert.equal(pill.getBox(), null);
});

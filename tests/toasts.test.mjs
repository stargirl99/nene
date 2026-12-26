import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  APP_DISPLAY_NAME,
  APP_USER_MODEL_ID,
  ICON_FILENAME,
  buildToastRegCommands,
  buildToastXml,
  pruneOldToastIcons,
  registerToastIdentity,
} from '../overlay/toast-identity.mjs';
import {
  LONG_CMD_THRESHOLD_MS,
  LOOP_TOAST_COOLDOWN_MS,
  allDoneToastFor,
  approvalToastFor,
  countActiveWorkers,
  formatLongDuration,
  longCmdToastFor,
  loopToastFor,
  toastFor,
} from '../overlay/toasts.mjs';

test('done stop event produces Nene finished toast when unfocused', () => {
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' },
    { activeConv: 'c1', reasoning: 'All 49 tests passed and plugin refreshed.', detail: 'done' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.deepEqual(res, {
    title: 'Nene finished',
    body: 'All 49 tests passed and plugin refreshed.',
    kind: 'done',
  });
});

test('error stop event produces Something broke toast', () => {
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'ERROR', error: 'build failed' },
    { activeConv: 'c1', reasoning: 'hit a snag: build failed', detail: 'error' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.deepEqual(res, {
    title: 'Something broke',
    body: 'hit a snag: build failed',
    kind: 'error',
  });
});

test('no toast when focused, in focusMode, throttled, canceled, or non-active conv', () => {
  const stopEv = { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' };
  const snap = { activeConv: 'c1', reasoning: 'done', detail: 'done' };

  assert.equal(
    toastFor(stopEv, snap, { agFocused: true, focusMode: false, lastToastAt: 0, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(stopEv, snap, { agFocused: false, focusMode: true, lastToastAt: 0, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(stopEv, snap, { agFocused: false, focusMode: false, sprintActive: true, lastToastAt: 0, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(stopEv, snap, { agFocused: false, focusMode: false, lastToastAt: 7000, now: 10000 }),
    null
  );
  assert.equal(
    toastFor(
      { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' },
      snap,
      { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
    ),
    null
  );
  assert.equal(
    toastFor(
      { v: 1, ts: 10000, kind: 'stop', conv: 'other', reason: 'NO_TOOL_CALL' },
      snap,
      { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
    ),
    null
  );
});

test('truncates body to 120 chars', () => {
  const longText = 'x'.repeat(200);
  const res = toastFor(
    { v: 1, ts: 10000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' },
    { activeConv: 'c1', reasoning: longText, detail: '' },
    { agFocused: false, focusMode: false, lastToastAt: 0, now: 10000 }
  );
  assert.equal(res.body.length, 120);
  assert.ok(res.body.endsWith('…'));
});

test('approvalToastFor fires once per pending approval when unfocused and not in focusMode', () => {
  const snap = { awaitingApproval: true, detail: 'running npm test' };
  const ok = approvalToastFor(snap, { agFocused: false, focusMode: false, alreadyNotified: false });
  assert.equal(ok.kind, 'approval');
  assert.match(ok.title, /needs your ok/i);
  assert.equal(approvalToastFor(snap, { agFocused: false, focusMode: false, alreadyNotified: true }), null);
  assert.equal(approvalToastFor(snap, { agFocused: true, focusMode: false, alreadyNotified: false }), null);
  assert.equal(approvalToastFor(snap, { agFocused: false, focusMode: true, alreadyNotified: false }), null);
});

test('registerToastIdentity writes PNG icon and registers HKCU AppUserModelId on Windows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-toast-id-'));
  try {
    const calls = [];
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const res = registerToastIdentity({
      dataDir: dir,
      iconPng: fakePng,
      platform: 'win32',
      runReg: (args) => calls.push(args),
    });

    const expectedIcon = path.join(dir, ICON_FILENAME);
    assert.equal(res.registered, true);
    assert.equal(res.iconPath, expectedIcon);
    assert.equal(fs.existsSync(expectedIcon), true);
    assert.equal(calls.length, 3);
    assert.ok(calls.some((a) => a.includes('DisplayName') && a.includes(APP_DISPLAY_NAME)));
    assert.ok(calls.some((a) => a.includes('IconUri') && a.includes(expectedIcon)));
    assert.ok(calls[0][1].endsWith(`\\${APP_USER_MODEL_ID}`));

    // Non-Windows skips registry calls cleanly
    const macCalls = [];
    const macRes = registerToastIdentity({
      dataDir: dir,
      platform: 'darwin',
      runReg: (args) => macCalls.push(args),
    });
    assert.equal(macRes.registered, false);
    assert.equal(macCalls.length, 0);

    const cmdsNoIcon = buildToastRegCommands({ iconPath: '' });
    assert.equal(cmdsNoIcon.length, 2);

    // Content-hashed outfit icons prune stale hashed PNGs cleanly
    const hashedCalls = [];
    const h1 = registerToastIdentity({
      dataDir: dir,
      iconPng: fakePng,
      iconHash: 'abcd1234',
      platform: 'win32',
      runReg: (args) => hashedCalls.push(args),
    });
    assert.ok(h1.iconPath.endsWith('nene-toast-abcd1234.png'));
    assert.equal(fs.existsSync(h1.iconPath), true);

    const h2 = registerToastIdentity({
      dataDir: dir,
      iconPng: fakePng,
      iconHash: 'ef567890',
      platform: 'win32',
      runReg: (args) => hashedCalls.push(args),
    });
    assert.ok(h2.iconPath.endsWith('nene-toast-ef567890.png'));
    assert.equal(fs.existsSync(h2.iconPath), true);
    assert.equal(fs.existsSync(h1.iconPath), false, 'stale hashed toast icon should be pruned');
    assert.equal(pruneOldToastIcons(dir, 'nene-toast-ef567890.png'), 0);

    const xml = buildToastXml({ title: 'Nene & Muka', body: 'a < b', iconPath: h2.iconPath });
    assert.ok(xml.includes('Nene &amp; Muka'));
    assert.ok(xml.includes('a &lt; b'));
    assert.ok(xml.includes('appLogoOverride'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loopToastFor respects focus, sprint, child, throttle, and streamSafe wording', () => {
  const normal = loopToastFor('src/server/auth.ts', false, {
    agFocused: false,
    focusMode: false,
    sprintActive: false,
    lastLoopToastAt: 0,
    now: 50_000,
  });
  assert.deepEqual(normal, {
    title: 'nene hit a loop',
    body: "nene's stuck on auth.ts - might need a hint",
    kind: 'loop',
  });

  // Stream mode never exposes filename
  const safe = loopToastFor('src/server/auth.ts', true, { now: 50_000 });
  assert.equal(safe.body, "nene's stuck in a loop - might need a hint");
  assert.equal(safe.body.includes('auth.ts'), false);

  // Throttled inside cooldown window
  assert.equal(
    loopToastFor('auth.ts', false, { lastLoopToastAt: 50_000, now: 50_000 + LOOP_TOAST_COOLDOWN_MS - 1 }),
    null
  );
  assert.ok(
    loopToastFor('auth.ts', false, { lastLoopToastAt: 50_000, now: 50_000 + LOOP_TOAST_COOLDOWN_MS })
  );

  // Suppressed when focused, in focusMode, in sprint, or child subagent
  assert.equal(loopToastFor('auth.ts', false, { agFocused: true, now: 50_000 }), null);
  assert.equal(loopToastFor('auth.ts', false, { focusMode: true, now: 50_000 }), null);
  assert.equal(loopToastFor('auth.ts', false, { sprintActive: true, now: 50_000 }), null);
  assert.equal(loopToastFor('auth.ts', false, { isChild: true, now: 50_000 }), null);
});

test('longCmdToastFor enforces >120s threshold, approval exclusion, streamSafe, and subagent isolation', () => {
  assert.equal(formatLongDuration(125_000), '2m 5s');
  assert.equal(formatLongDuration(120_000), '2m');
  assert.equal(formatLongDuration(3_720_000), '1h 2m');

  // Below threshold
  assert.equal(longCmdToastFor(LONG_CMD_THRESHOLD_MS - 1, true, { now: 100_000 }), null);

  // Normal ok and error
  const ok = longCmdToastFor(145_000, true, { command: 'npm run build', now: 100_000 });
  assert.deepEqual(ok, {
    title: 'long command done',
    body: 'npm run build finished after 2m 25s.',
    kind: 'long-cmd-done',
  });

  const err = longCmdToastFor(180_000, false, { command: 'pytest -q', now: 100_000 });
  assert.deepEqual(err, {
    title: 'long command failed',
    body: 'pytest -q failed after 3m.',
    kind: 'long-cmd-error',
  });

  // Stream mode hides command text
  const safe = longCmdToastFor(145_000, true, {
    command: 'psql secret_db',
    streamSafe: true,
    now: 100_000,
  });
  assert.equal(safe.body, 'long command finished after 2m 25s.');
  assert.equal(safe.body.includes('psql'), false);

  // Guards
  assert.equal(longCmdToastFor(145_000, true, { awaitingApproval: true, now: 100_000 }), null);
  assert.equal(longCmdToastFor(145_000, true, { agFocused: true, now: 100_000 }), null);
  assert.equal(longCmdToastFor(145_000, true, { focusMode: true, now: 100_000 }), null);
  assert.equal(longCmdToastFor(145_000, true, { sprintActive: true, now: 100_000 }), null);
  assert.equal(longCmdToastFor(145_000, true, { isChild: true, now: 100_000 }), null);
  assert.equal(longCmdToastFor(145_000, true, { lastToastAt: 98_000, now: 100_000 }), null);
});

test('toastFor suppresses child stops, intermediate fullyIdle:false/TERMINAL_CUSTOM_HOOK stops, and active workers', () => {
  const snapWithWorkers = {
    activeConv: 'c1',
    reasoning: 'dispatched workers',
    detail: 'waiting on copies',
    babies: {
      w1: { id: 'w1', label: 'core-arch', phase: 'working', workerStatus: 'working' },
      w2: { id: 'w2', label: 'monitor', phase: 'working', workerStatus: 'waiting' },
      w3: { id: 'w3', label: 'ui-ux', phase: 'working', workerStatus: 'working', recalled: true },
      w4: { id: 'w4', label: 'verifier', phase: 'returning', workerStatus: 'done' },
    },
  };
  // Only w1 counts as an active non-recalled working copy (monitor waiting, recalled, returning excluded)
  assert.equal(countActiveWorkers(snapWithWorkers), 1);

  const stopEv = { v: 1, ts: 20_000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' };
  const cleanSnap = { activeConv: 'c1', reasoning: 'all done', detail: 'done', babies: {} };

  // Child stop never fires Nene finished
  assert.equal(toastFor(stopEv, cleanSnap, { isChild: true, now: 20_000 }), null);
  // fullyIdle === false or TERMINAL_CUSTOM_HOOK without fullyIdle:true never fires Nene finished
  assert.equal(
    toastFor({ ...stopEv, fullyIdle: false }, cleanSnap, { now: 20_000 }),
    null
  );
  assert.equal(
    toastFor({ ...stopEv, reason: 'TERMINAL_CUSTOM_HOOK' }, cleanSnap, { now: 20_000 }),
    null
  );
  assert.equal(
    toastFor({ ...stopEv, reason: 'TERMINAL_CUSTOM_HOOK', fullyIdle: false }, cleanSnap, { now: 20_000 }),
    null
  );
  // TERMINAL_CUSTOM_HOOK with fullyIdle === true is a real completion and fires Nene finished
  assert.deepEqual(
    toastFor({ ...stopEv, reason: 'TERMINAL_CUSTOM_HOOK', fullyIdle: true }, cleanSnap, { now: 20_000 }),
    {
      title: 'Nene finished',
      body: 'all done',
      kind: 'done',
    }
  );
  // Active working copies suppress premature Nene finished
  assert.equal(toastFor(stopEv, snapWithWorkers, { now: 20_000 }), null);
  assert.equal(
    toastFor(stopEv, { ...cleanSnap, turnCompletion: 'waiting_for_team' }, { now: 20_000 }),
    null
  );
  // Error stops still fire immediately even while workers exist
  const errRes = toastFor(
    { ...stopEv, reason: 'ERROR', error: 'boom' },
    snapWithWorkers,
    { now: 20_000 }
  );
  assert.equal(errRes?.kind, 'error');

  // Deferred allDoneToastFor fires once active workers drop to 0 and respects focus/sprint guards
  assert.equal(allDoneToastFor(snapWithWorkers, { agFocused: false, now: 20_000 }), null);
  assert.equal(allDoneToastFor(cleanSnap, { agFocused: true, now: 20_000 }), null);
  assert.equal(allDoneToastFor(cleanSnap, { focusMode: true, now: 20_000 }), null);
  assert.equal(allDoneToastFor(cleanSnap, { sprintActive: true, now: 20_000 }), null);
  assert.deepEqual(allDoneToastFor(cleanSnap, { agFocused: false, now: 20_000 }), {
    title: 'Nene finished',
    body: 'all done',
    kind: 'done',
  });
});

test('all toast helpers suppress OS toasts whenever agFocused is true (including on-stage / menu viewing)', () => {
  const stopEv = { v: 1, ts: 30_000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' };
  const snap = { activeConv: 'c1', reasoning: 'finished', detail: 'done', awaitingApproval: true };
  assert.equal(toastFor(stopEv, snap, { agFocused: true, now: 30_000 }), null);
  assert.equal(allDoneToastFor(snap, { agFocused: true, now: 30_000 }), null);
  assert.equal(approvalToastFor(snap, { agFocused: true }), null);
  assert.equal(loopToastFor('app.ts', false, { agFocused: true, now: 30_000 }), null);
  assert.equal(longCmdToastFor(180_000, true, { agFocused: true, now: 30_000 }), null);
});


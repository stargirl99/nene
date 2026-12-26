import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MOMENTUM,
  createMomentum,
  fileMood,
  formatLongRunningBadge,
  longRunningMs,
} from '../overlay/momentum.mjs';

function makeLines(n, prefix = 'line') {
  return Array.from({ length: n }, (_, i) => `${prefix} ${i}`).join('\n');
}

function editEv(filePath, addedLines = 1, conv = 'root') {
  return {
    v: 1,
    ts: 1000,
    kind: 'tool_pre',
    conv,
    tool: 'edit_file',
    args: {
      Path: filePath,
      Target: 'old',
      Replacement: makeLines(addedLines, 'new'),
    },
  };
}

function writeEv(filePath, lines = 1, conv = 'root') {
  return {
    v: 1,
    ts: 1000,
    kind: 'tool_pre',
    conv,
    tool: 'write_file',
    args: {
      Path: filePath,
      Content: makeLines(lines, 'row'),
    },
  };
}

test('fileMood classifies style, test, shell, docs, and null', () => {
  assert.equal(fileMood('src/app.css'), 'style');
  assert.equal(fileMood('ui/theme.scss'), 'style');
  assert.equal(fileMood('tests/foo.test.mjs'), 'test');
  assert.equal(fileMood('src\\tests\\helper.js'), 'test');
  assert.equal(fileMood('pkg/server_test.go'), 'test');
  assert.equal(fileMood('py/test_auth.py'), 'test');
  assert.equal(fileMood('scripts/run.ps1'), 'shell');
  assert.equal(fileMood('bin/deploy.sh'), 'shell');
  assert.equal(fileMood('README.md'), 'docs');
  assert.equal(fileMood('docs/guide.mdx'), 'docs');
  assert.equal(fileMood('src/main.ts'), null);
  assert.equal(fileMood(''), null);
  assert.equal(fileMood(null), null);
});

test('three failed tool_posts in a turn raise one loop reaction and struggle until stop', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });

  assert.deepEqual(m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'e1' }), []);
  assert.equal(m.isStruggling(), false);
  assert.deepEqual(m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'e2' }), []);
  assert.equal(m.isStruggling(), false);

  const r3 = m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'e3' });
  assert.equal(r3.length, 1);
  assert.equal(r3[0].kind, 'loop');
  assert.equal(r3[0].intensity, 2);
  assert.equal(r3[0].text, 'stubborn bug...');
  assert.equal(r3[0].pose, 'think');
  assert.equal(r3[0].expr, 'focused');
  assert.equal(r3[0].ms, 2600);
  assert.equal(m.isStruggling(), true);

  // Fourth error does not re-emit loop
  t += 10_000;
  assert.deepEqual(m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'e4' }), []);
  assert.equal(m.isStruggling(), true);

  // Stop clears struggle
  m.onEvent({ kind: 'stop', conv: 'root', reason: 'done' });
  assert.equal(m.isStruggling(), false);
});

test('same file edited four times raises loop once', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });

  for (let i = 0; i < 3; i++) {
    const out = m.onEvent(editEv('src/main.ts', 1, 'root'));
    assert.equal(out.filter((r) => r.kind === 'loop').length, 0);
  }
  const fourth = m.onEvent(editEv('src/main.ts', 1, 'root'));
  const loops = fourth.filter((r) => r.kind === 'loop');
  assert.equal(loops.length, 1);
  assert.equal(loops[0].text, 'stubborn bug...');
  assert.equal(m.isStruggling(), true);

  t += 20_000;
  const fifth = m.onEvent(editEv('src/main.ts', 1, 'root'));
  assert.equal(fifth.filter((r) => r.kind === 'loop').length, 0);
});

test('three red summaries then green yields intensity 3 comeback', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });

  assert.deepEqual(m.onTestSummary({ passed: 2, failed: 1, skipped: 0 }), []);
  assert.deepEqual(m.onTestSummary({ passed: 2, failed: 2, skipped: 0 }), []);
  // Persists across turn boundary (session counter)
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  assert.deepEqual(m.onTestSummary({ passed: 2, failed: 1, skipped: 0 }), []);
  assert.equal(m.turnSummary().tests, 'red');

  const green = m.onTestSummary({ passed: 5, failed: 0, skipped: 0 });
  assert.equal(green.length, 1);
  assert.equal(green[0].kind, 'comeback');
  assert.equal(green[0].intensity, 3);
  assert.equal(green[0].text, 'finally green. that was a fight.');
  assert.equal(green[0].streamText, 'tests green!');
  assert.equal(green[0].pose, 'cheer');
  assert.equal(green[0].expr, 'happy');
  assert.equal(green[0].ms, 3200);
  assert.equal(m.turnSummary().tests, 'green');

  // Counter reset on pass; only 2 fails before next pass does not trigger comeback
  m.onTestSummary({ passed: 1, failed: 1, skipped: 0 });
  m.onTestSummary({ passed: 1, failed: 1, skipped: 0 });
  assert.deepEqual(m.onTestSummary({ passed: 5, failed: 0, skipped: 0 }), []);
});

test('+250 line edit or write yields big-diff with the count', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });

  const small = m.onEvent(editEv('src/main.ts', 249, 'root'));
  assert.equal(small.filter((r) => r.kind === 'big-diff').length, 0);

  const big = m.onEvent(editEv('src/main.ts', MOMENTUM.BIG_DIFF, 'root'));
  const bd = big.find((r) => r.kind === 'big-diff');
  assert.ok(bd);
  assert.equal(bd.intensity, 2);
  assert.equal(bd.text, '+250 lines. ambitious.');
  assert.equal(bd.pose, 'inspect');
  assert.equal(bd.expr, 'surprised');
  assert.equal(bd.ms, 2400);

  t += 10_000;
  const bigWrite = m.onEvent(writeEv('src/newfile.ts', 260, 'root'));
  const bw = bigWrite.find((r) => r.kind === 'big-diff');
  assert.ok(bw);
  assert.equal(bw.text, '+260 lines. ambitious.');
});

test('git push at 02:00 yields late-push copy "pushing at 2am. bold."', () => {
  let h = 2;
  let t = 10_000;
  const m = createMomentum({ now: () => t, hour: () => h });

  const r = m.onGit({ kind: 'push', msg: 'update by push' });
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'late-push');
  assert.equal(r[0].intensity, 1);
  assert.equal(r[0].text, 'pushing at 2am. bold.');
  assert.equal(r[0].pose, 'sip');
  assert.equal(r[0].expr, 'blink');
  assert.equal(r[0].ms, 2600);

  t += 10_000;
  h = 0;
  const midnight = m.onGit({ kind: 'push' });
  assert.equal(midnight[0].text, 'pushing at 12am. bold.');

  t += 10_000;
  assert.deepEqual(m.onGit({ kind: 'commit' }), []);

  h = 5;
  assert.deepEqual(m.onGit({ kind: 'push' }), []);
  h = 14;
  assert.deepEqual(m.onGit({ kind: 'push' }), []);
});

test('clean stop after 5 files or 12 clean tools yields big-turn; canceled or errored stop does not', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  for (let i = 0; i < 5; i++) {
    m.onEvent(editEv(`src/f${i}.ts`, 1, 'root'));
  }

  // Canceled does not fire
  assert.deepEqual(m.onEvent({ kind: 'stop', conv: 'root', reason: 'USER_CANCELED' }), []);
  // Error stop does not fire
  assert.deepEqual(m.onEvent({ kind: 'stop', conv: 'root', reason: 'ERROR' }), []);

  const clean = m.onEvent({ kind: 'stop', conv: 'root', reason: 'done' });
  assert.equal(clean.length, 1);
  assert.equal(clean[0].kind, 'big-turn');
  assert.equal(clean[0].intensity, 3);
  assert.equal(clean[0].text, 'big one. clean, too.');
  assert.equal(clean[0].pose, 'cheer');
  assert.equal(clean[0].expr, 'happy');
  assert.equal(clean[0].ms, 3200);

  // 12 tool calls with 0 errors triggers big-turn
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  for (let i = 0; i < 12; i++) {
    m.onEvent({ kind: 'tool_pre', conv: 'root', tool: 'read_file', args: { Path: 'src/main.ts' } });
  }
  const clean12 = m.onEvent({ kind: 'stop', conv: 'root', reason: 'done' });
  assert.equal(clean12.length, 1);
  assert.equal(clean12[0].kind, 'big-turn');

  // 12 tool calls with 1 error and < 5 files does not
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  for (let i = 0; i < 12; i++) {
    m.onEvent({ kind: 'tool_pre', conv: 'root', tool: 'read_file', args: { Path: 'src/main.ts' } });
  }
  m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'fail' });
  assert.deepEqual(m.onEvent({ kind: 'stop', conv: 'root', reason: 'done' }), []);
});

test('two baby-homes within 30s yield one army reaction', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });

  assert.deepEqual(m.onBabyHome(), []);
  t += 5_000;
  const second = m.onBabyHome();
  assert.equal(second.length, 1);
  assert.equal(second[0].kind, 'army');
  assert.equal(second[0].intensity, 3);
  assert.equal(second[0].text, "squad's back.");
  assert.equal(second[0].pose, 'cheer');
  assert.equal(second[0].expr, 'happy');
  assert.equal(second[0].ms, 3000);

  // Third inside window does not repeat
  t += 5_000;
  assert.deepEqual(m.onBabyHome(), []);

  // After window elapses, needs 2 fresh returns
  t += 35_000;
  assert.deepEqual(m.onBabyHome(), []);
  t += 1_000;
  assert.equal(m.onBabyHome().length, 1);
});

test('file moods fire on first edit per file per turn with 20s cooldown', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });

  const css = m.onEvent(editEv('ui/app.css', 1, 'root'));
  assert.equal(css.length, 1);
  assert.equal(css[0].kind, 'mood');
  assert.equal(css[0].intensity, 0);
  assert.equal(css[0].text, '');
  assert.equal(css[0].pose, 'inspect');
  assert.equal(css[0].ms, 1400);

  // Within 20s cooldown, another file mood is suppressed
  t += 5_000;
  assert.deepEqual(m.onEvent(editEv('README.md', 1, 'root')), []);

  // After 20s, same css file already seen in turn -> suppressed
  t += 20_000;
  assert.deepEqual(m.onEvent(editEv('ui/app.css', 1, 'root')), []);

  // New test file -> scoreboard override
  const tst = m.onEvent(editEv('tests/foo.test.mjs', 1, 'root'));
  assert.equal(tst.length, 1);
  assert.deepEqual(tst[0].mukaOverride, { scoreboard: 'tests' });
  assert.equal(tst[0].ms, 6000);

  // New shell file after 20s -> wrench override
  t += 20_000;
  const sh = m.onEvent(editEv('scripts/build.ps1', 1, 'root'));
  assert.equal(sh.length, 1);
  assert.deepEqual(sh[0].mukaOverride, { wrench: true });
  assert.equal(sh[0].ms, 6000);

  // New docs file after 20s -> read pose
  t += 20_000;
  const doc = m.onEvent(editEv('CHANGELOG.md', 1, 'root'));
  assert.equal(doc.length, 1);
  assert.equal(doc[0].pose, 'read');
  assert.equal(doc[0].ms, 1400);
});

test('bubble gate drops a second intensity-2 text within 8s but keeps intensity 3', () => {
  let t = 10_000;
  const m = createMomentum({ now: () => t });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });

  const first = m.onEvent(editEv('src/a.ts', 260, 'root'));
  assert.equal(first[0].text, '+260 lines. ambitious.');

  // 2s later: another intensity-2 reaction loses text but keeps pose
  t += 2_000;
  const second = m.onEvent(editEv('src/b.ts', 260, 'root'));
  assert.equal(second.length, 1);
  assert.equal(second[0].text, '');
  assert.equal(second[0].streamText, '');
  assert.equal(second[0].pose, 'inspect');

  // 1s later: intensity-3 comeback bypasses the 8s gate
  t += 1_000;
  m.onTestSummary({ passed: 0, failed: 1 });
  m.onTestSummary({ passed: 0, failed: 1 });
  m.onTestSummary({ passed: 0, failed: 1 });
  const third = m.onTestSummary({ passed: 4, failed: 0 });
  assert.equal(third.length, 1);
  assert.equal(third[0].text, 'finally green. that was a fight.');

  // After 8s from third, intensity-2 text works again
  t += 8_000;
  const fourth = m.onEvent(editEv('src/c.ts', 255, 'root'));
  assert.equal(fourth[0].text, '+255 lines. ambitious.');
});

test('turnSummary tracks files, diff totals, tests, and last failed command', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  m.onEvent(editEv('src/a.ts', 5, 'root'));
  m.onEvent(editEv('src/b.ts', 3, 'root'));
  m.onEvent({ kind: 'tool_pre', conv: 'root', tool: 'run_command', args: { CommandLine: 'npm test' } });
  m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'exit 1' });
  m.onTestSummary({ passed: 10, failed: 1 });
  m.onEvent({ kind: 'stop', conv: 'root', reason: 'done' });

  const s = m.turnSummary();
  assert.equal(s.files, 2);
  assert.equal(s.toolCalls, 3);
  assert.equal(s.errors, 1);
  assert.equal(s.added, 8);
  assert.equal(s.removed, 2);
  assert.equal(s.tests, 'red');
  assert.equal(s.lastFailedCommand, 'npm test');
});

test('invoke inv=0 resets per-turn counters while inv>0 preserves them', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  m.onEvent(editEv('src/a.ts', 4, 'root'));
  m.onEvent({ kind: 'invoke', inv: 1, conv: 'root' });
  assert.equal(m.turnSummary().files, 1);

  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  assert.deepEqual(m.turnSummary(), {
    files: 0,
    toolCalls: 0,
    errors: 0,
    added: 0,
    removed: 0,
    tests: null,
    lastFailedCommand: '',
  });
});

test('events from another conversation or child=true never count toward the turn', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });

  // Child conversation events with different conv
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(m.onEvent(editEv('src/child.ts', 300, 'child-1')), []);
    assert.deepEqual(m.onEvent({ kind: 'tool_post', conv: 'child-1', tool: 'run_command', error: 'boom' }), []);
  }
  // Events explicitly marked child: true (even if conv matches or inv===0)
  assert.deepEqual(m.onEvent({ kind: 'invoke', inv: 0, conv: 'child-2', child: true }), []);
  assert.deepEqual(m.onEvent({ ...editEv('src/c2.ts', 300, 'root'), child: true }), []);
  assert.deepEqual(m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'boom', child: true }), []);

  assert.equal(m.isStruggling(), false);
  assert.equal(m.turnSummary().errors, 0);
  assert.equal(m.turnSummary().files, 0);
  assert.equal(m.turnSummary().toolCalls, 0);
  assert.equal(m.turnSummary().added, 0);
});

test('loop reaction exposes short filename and loopTarget helper, isolated from child events', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  assert.equal(m.loopTarget(), '');

  for (let i = 0; i < 3; i++) {
    m.onEvent(editEv('C:\\proj\\src\\auth.ts', 1, 'root'));
  }
  const fourth = m.onEvent(editEv('C:\\proj\\src\\auth.ts', 1, 'root'));
  const loop = fourth.find((r) => r.kind === 'loop');
  assert.ok(loop);
  assert.equal(loop.file, 'auth.ts');
  assert.equal(m.loopTarget(), 'auth.ts');

  // New turn clears loopTarget
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  assert.equal(m.loopTarget(), '');

  // Child edits/errors never set loopTarget
  for (let i = 0; i < 4; i++) {
    m.onEvent({ ...editEv('src/child.ts', 1, 'root'), child: true });
    m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: 'e', child: true });
  }
  assert.equal(m.loopTarget(), '');
});

test('longRunningMs and formatLongRunningBadge enforce 120s threshold and approval exclusion', () => {
  assert.equal(MOMENTUM.LONG_CMD_MS, 120_000);
  assert.equal(longRunningMs(10_000, 129_999), 0);
  assert.equal(longRunningMs(10_000, 130_000), 120_000);
  assert.equal(longRunningMs(10_000, 200_000, { awaitingApproval: true }), 0);
  assert.equal(longRunningMs(0, 200_000), 0);

  assert.equal(formatLongRunningBadge(119_000), '');
  assert.equal(formatLongRunningBadge(120_000), 'running 2m+');
  assert.equal(formatLongRunningBadge(305_000), 'running 5m+');
});

test('intermediate stops (fullyIdle:false or TERMINAL_CUSTOM_HOOK without fullyIdle:true) neither clear struggle nor fire big-turn', () => {
  const m = createMomentum({ now: () => 10_000 });
  m.onEvent({ kind: 'invoke', inv: 0, conv: 'root' });
  for (let i = 0; i < 5; i++) {
    m.onEvent(editEv(`src/f${i}.ts`, 1, 'root'));
  }
  for (let i = 0; i < 3; i++) {
    m.onEvent({ kind: 'tool_post', conv: 'root', tool: 'run_command', error: `e${i}` });
  }
  assert.equal(m.isStruggling(), true);

  // Intermediate stop with fullyIdle: false does nothing
  assert.deepEqual(
    m.onEvent({ kind: 'stop', conv: 'root', reason: 'NO_TOOL_CALL', fullyIdle: false }),
    []
  );
  assert.equal(m.isStruggling(), true);

  // TERMINAL_CUSTOM_HOOK without fullyIdle: true is treated as intermediate
  assert.deepEqual(
    m.onEvent({ kind: 'stop', conv: 'root', reason: 'TERMINAL_CUSTOM_HOOK' }),
    []
  );
  assert.equal(m.isStruggling(), true);

  // TERMINAL_CUSTOM_HOOK with fullyIdle: true IS a real completion -> clears struggle and fires big-turn
  const done = m.onEvent({
    kind: 'stop',
    conv: 'root',
    reason: 'TERMINAL_CUSTOM_HOOK',
    fullyIdle: true,
  });
  assert.equal(m.isStruggling(), false);
  assert.equal(done.length, 1);
  assert.equal(done[0].kind, 'big-turn');
});

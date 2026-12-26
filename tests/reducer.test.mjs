import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendEvent, EVENTS_FILE, EVENTS_PREV_FILE } from '../server/events.mjs';
import { STAR_REWARDS, TOOL_DAILY_CAP, classifyTool, reduce, reduceBatch } from '../server/reducer.mjs';
import { createDefaultState, deriveSnapshot, loadSnapshot } from '../server/state.mjs';

test('tool_pre edit_file transitions to coding', () => {
  const s0 = createDefaultState(1000);
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'src/app.ts' },
  });
  assert.equal(s1.liveState, 'coding');
  assert.equal(s1.activeConv, 'c1');
  assert.equal(s1.stats.toolsObserved, 1);
  assert.equal(s1.stats.xp, 3);
});

test('tool_post with error transitions to error, increments errorsSurvived, resets streak', () => {
  let s = createDefaultState(1000);
  s.stats.streak = 4;
  s = reduce(s, {
    v: 1,
    ts: 2000,
    kind: 'tool_post',
    conv: 'c1',
    tool: 'run_command',
    error: 'exit status 1',
  });
  assert.equal(s.liveState, 'error');
  assert.equal(s.stats.errorsSurvived, 1);
  assert.equal(s.stats.streak, 0);
});

test('stop NO_TOOL_CALL celebrates and grants task + xp', () => {
  const s0 = createDefaultState(1000);
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'stop',
    conv: 'c1',
    reason: 'NO_TOOL_CALL',
  });
  assert.equal(s1.liveState, 'celebrating');
  assert.equal(s1.stats.tasksCompleted, 1);
  assert.equal(s1.stats.streak, 1);
  assert.equal(s1.stats.xp, 10);
});

test('stop USER_CANCELED returns to idle', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 1500, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: {} });
  s = reduce(s, { v: 1, ts: 2000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' });
  assert.equal(s.liveState, 'idle');
});

test('care feed espresso boosts energy +30 and affection +5', () => {
  const s0 = createDefaultState(1000);
  s0.stats.energy = 50;
  s0.stats.affection = 60;
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'care',
    conv: '',
    care: { action: 'feed', snack: 'espresso' },
  });
  assert.equal(s1.stats.energy, 80);
  assert.equal(s1.stats.affection, 65);
  assert.equal(s1.stats.snacks, 1);
  assert.equal(s1.reaction?.kind, 'snack');
});

test('care pet_muka boosts affection +6', () => {
  const s0 = createDefaultState(1000);
  s0.stats.affection = 70;
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'care',
    conv: '',
    care: { action: 'pet_muka' },
  });
  assert.equal(s1.stats.affection, 76);
  assert.equal(s1.stats.pats, 1);
  assert.equal(s1.reaction?.kind, 'muka');
});

test('care preview coding sets previewState', () => {
  const s0 = createDefaultState(1000);
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'care',
    conv: '',
    care: { action: 'preview', state: 'coding' },
  });
  assert.equal(s1.previewState, 'coding');
});

test('follows most recent conversation after 20s idle', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 10000, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: {} });
  assert.equal(s.activeConv, 'c1');
  assert.equal(s.liveState, 'reading');

  // 5s later: c2 should not steal liveState, but stats still count
  s = reduce(s, { v: 1, ts: 15000, kind: 'tool_pre', conv: 'c2', tool: 'edit_file', args: {} });
  assert.equal(s.activeConv, 'c1');
  assert.equal(s.liveState, 'reading');
  assert.equal(s.stats.toolsObserved, 2);

  // 21s after c1 last spoke (31000): c2 becomes activeConv
  s = reduce(s, { v: 1, ts: 31000, kind: 'tool_pre', conv: 'c2', tool: 'edit_file', args: {} });
  assert.equal(s.activeConv, 'c2');
  assert.equal(s.liveState, 'coding');
});

test('subagent conversation does not steal focus', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 10000,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'invoke_subagent',
    args: { Role: 'Researcher' },
  });
  assert.equal(s.activeConv, 'c1');
  assert.equal(s.liveState, 'delegating');

  s = reduce(s, {
    v: 1,
    ts: 12000,
    kind: 'tool_pre',
    conv: 'c9',
    tool: 'edit_file',
    args: { Path: 'a.ts' },
  });
  assert.equal(s.activeConv, 'c1');
  assert.equal(s.children.c9, 'c1');
  assert.equal(s.liveState, 'delegating');
  assert.equal(s.stats.toolsObserved, 2);
});

test('reduce is pure and does not mutate input state', () => {
  const s0 = createDefaultState(1000);
  const copy = structuredClone(s0);
  const s1 = reduce(s0, {
    v: 1,
    ts: 2000,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'x.ts' },
  });
  assert.deepEqual(s0, copy);
  assert.notEqual(s1, s0);
});

test('classifyTool is exported from reducer', () => {
  const res = classifyTool('run_command', { CommandLine: 'npm test' });
  assert.equal(res.state, 'running');
});

test('loadSnapshot replays events.jsonl and survives rotation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-snap-'));
  try {
    appendEvent(dir, { v: 1, ts: 1000, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: {} });
    const first = loadSnapshot(dir);
    assert.equal(first.state.liveState, 'reading');
    assert.ok(first.cursor > 0);

    // Simulate rotation: move current file to events.1.jsonl, append one more event to it, then start fresh events.jsonl
    const curPath = path.join(dir, EVENTS_FILE);
    const prevPath = path.join(dir, EVENTS_PREV_FILE);
    fs.renameSync(curPath, prevPath);
    fs.appendFileSync(
      prevPath,
      JSON.stringify({ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: {} }) + '\n',
      'utf8'
    );
    appendEvent(dir, { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });

    const second = loadSnapshot(dir);
    assert.equal(second.state.liveState, 'celebrating');
    assert.equal(second.state.stats.toolsObserved, 2);
    assert.equal(second.state.stats.tasksCompleted, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('work and commands buffers stay isolated with independent caps and lifecycle', () => {
  let s = createDefaultState(1000);
  for (let i = 1; i <= 7; i++) {
    s = reduce(s, {
      v: 1,
      ts: 1000 + i * 100,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'edit_file',
      args: { Path: `src/f${i}.ts`, Target: 'a', Replacement: `b${i}` },
    });
  }
  // 6 commands in c1 must NOT evict edits in s.work.c1
  for (let i = 1; i <= 6; i++) {
    s = reduce(s, {
      v: 1,
      ts: 2000 + i * 200,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'run_command',
      args: { CommandLine: `echo run-${i}` },
    });
    s = reduce(s, {
      v: 1,
      ts: 2000 + i * 200 + 80,
      kind: 'tool_post',
      conv: 'c1',
      tool: 'run_command',
      ...(i === 6 ? { error: 'Process exited with code 2' } : {}),
    });
  }
  s = reduce(s, {
    v: 1,
    ts: 9000,
    kind: 'tool_pre',
    conv: 'c2',
    tool: 'run_command',
    args: { CommandLine: 'npm test' },
  });
  assert.equal(s.work.c1.length, 5);
  assert.equal(s.work.c1[0].file, 'src/f7.ts');
  assert.equal(s.work.c1[4].file, 'src/f3.ts');
  assert.equal(s.work.c2, undefined);
  assert.equal(s.commands.c1.length, 6);
  assert.equal(s.commands.c1[0].status, 'error');
  assert.equal(s.commands.c1[0].exitCode, 2);
  assert.equal(s.commands.c1[0].durationMs, 80);
  assert.equal(s.commands.c1[1].status, 'ok');
  assert.equal(s.commands.c1[1].durationMs, 80);
  assert.equal(s.commands.c2.length, 1);
  assert.equal(s.commands.c2[0].kind, 'command');
  assert.equal(s.commands.c2[0].status, 'running');

  // stop settles running command
  s = reduce(s, { v: 1, ts: 9500, kind: 'stop', conv: 'c2', reason: 'NO_TOOL_CALL' });
  assert.equal(s.commands.c2[0].status, 'ok');
  assert.equal(s.commands.c2[0].durationMs, 500);

  // Cap at 15 commands per conversation
  for (let i = 1; i <= 18; i++) {
    s = reduce(s, {
      v: 1,
      ts: 10000 + i * 10,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'run_command',
      args: { CommandLine: `cmd-${i}` },
    });
  }
  assert.equal(s.commands.c1.length, 15);
  assert.equal(s.commands.c1[0].command, 'cmd-18');
  assert.equal(s.commands.c1[14].command, 'cmd-4');
});

test('hydrateState migrates legacy command items out of work into commands and recentFilesBackfilled runs once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-migrate-'));
  try {
    const legacyState = createDefaultState(1000);
    legacyState.activeConv = 'c1';
    legacyState.work.c1 = [
      { id: 'cmd-1', ts: 1200, conv: 'c1', kind: 'command', command: 'npm test', exitCode: 0 },
      { id: 'edit-1', ts: 1100, conv: 'c1', kind: 'edit', file: 'a.ts', added: 1, removed: 0, diff: [] },
    ];
    fs.writeFileSync(
      path.join(dir, 'pet-state.json'),
      JSON.stringify({ cursor: 0, ino: '', birthtimeMs: 0, state: legacyState }),
      'utf8'
    );
    appendEvent(dir, { v: 1, ts: 1300, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'echo hi' } });

    const loaded = loadSnapshot(dir);
    assert.equal(loaded.state.work.c1.length, 1);
    assert.equal(loaded.state.work.c1[0].kind, 'edit');
    assert.equal(loaded.state.commands.c1.length, 2);
    assert.equal(loaded.state.recentFilesBackfilled, true);

    const snap = deriveSnapshot(loaded.state, 1400);
    assert.equal(snap.work.every((w) => w.kind !== 'command'), true);
    assert.equal(snap.commands.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('boba and ramen snacks deduct stars when affordable and reject when stars < cost', () => {
  let s = createDefaultState(1000);
  s.stats.stars = 20;
  s = reduce(s, { v: 1, ts: 1100, kind: 'care', conv: '', care: { action: 'feed', snack: 'boba' } });
  assert.equal(s.stats.stars, 8);
  assert.equal(s.reaction?.kind, 'snack');

  // ramen costs 16, only 8 stars left -> rejected
  s = reduce(s, { v: 1, ts: 1200, kind: 'care', conv: '', care: { action: 'feed', snack: 'ramen' } });
  assert.equal(s.stats.stars, 8);
  assert.match(s.reaction?.text || '', /^need 16 stars/);

  // grant stars and retry ramen
  s.stats.stars = 16;
  s = reduce(s, { v: 1, ts: 1300, kind: 'care', conv: '', care: { action: 'feed', snack: 'ramen' } });
  assert.equal(s.stats.stars, 0);
  assert.equal(s.reaction?.kind, 'snack');
});

test('reduceBatch matches sequential reduce and commands LRU preserves activeConv and skips children', () => {
  const events = [
    { v: 1, ts: 1000, kind: 'invoke', conv: 'root', inv: 0, prompt: 'start' },
    { v: 1, ts: 1100, kind: 'tool_pre', conv: 'root', tool: 'run_command', args: { CommandLine: 'npm test' } },
    { v: 1, ts: 1200, kind: 'tool_post', conv: 'root', tool: 'run_command' },
  ];
  for (let i = 1; i <= 15; i++) {
    events.push({
      v: 1,
      ts: 1200 + i * 200,
      kind: 'tool_pre',
      conv: `side${i}`,
      tool: 'run_command',
      args: { CommandLine: `echo ${i}` },
    });
  }
  events.push(
    { v: 1, ts: 8000, kind: 'tool_pre', conv: 'root', tool: 'invoke_subagent', args: { Role: 'Helper' } },
    { v: 1, ts: 8500, kind: 'tool_pre', conv: 'child1', tool: 'run_command', args: { CommandLine: 'echo child' } }
  );

  const s0 = createDefaultState(900);
  let seq = s0;
  for (const ev of events) seq = reduce(seq, ev);
  const batch = reduceBatch(s0, events);

  assert.deepEqual(batch, seq);
  assert.ok(Array.isArray(batch.commands.root) && batch.commands.root.length === 1);
  assert.equal(batch.commands.child1, undefined);
  assert.ok(Object.keys(batch.commands).length <= 12);
});

test('loadSnapshot replays prevPath from offset 0 when prevPath inode differs from savedIno', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-double-rot-'));
  try {
    appendEvent(dir, { v: 1, ts: 1000, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'a.ts' } });
    const first = loadSnapshot(dir);
    assert.equal(first.state.stats.toolsObserved, 1);

    // Simulate double rotation: savedIno points to an older file now gone, prevPath is a brand-new file with events at offset 0.
    const curPath = path.join(dir, EVENTS_FILE);
    const prevPath = path.join(dir, EVENTS_PREV_FILE);
    fs.unlinkSync(curPath);
    fs.writeFileSync(
      prevPath,
      JSON.stringify({ v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: { Path: 'b.ts', Target: 'a', Replacement: 'b' } }) + '\n',
      'utf8'
    );
    appendEvent(dir, { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });

    const second = loadSnapshot(dir);
    assert.equal(second.state.stats.toolsObserved, 2);
    assert.equal(second.state.stats.tasksCompleted, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('reducer redacts secrets in command detail, prompt, error, and note', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 1100,
    kind: 'invoke',
    conv: 'c1',
    inv: 0,
    prompt: 'use API_KEY=mysecret99 to test',
  });
  assert.ok(!s.liveReasoning.includes('mysecret99'));

  s = reduce(s, {
    v: 1,
    ts: 1200,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'run_command',
    args: { CommandLine: 'API_KEY=cmdsecret123 node x.js' },
  });
  assert.ok(!s.liveDetail.includes('cmdsecret123'));
  assert.ok(!s.liveReasoning.includes('cmdsecret123'));
  assert.ok(!s.log[0].detail.includes('cmdsecret123'));

  s = reduce(s, {
    v: 1,
    ts: 1300,
    kind: 'tool_post',
    conv: 'c1',
    tool: 'run_command',
    error: 'failed with token=errsecret456',
  });
  assert.ok(!s.liveReasoning.includes('errsecret456'));
});

test('work buffer LRU eviction preserves active root conversation and skips children', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 1000,
    kind: 'tool_pre',
    conv: 'root',
    tool: 'edit_file',
    args: { Path: 'src/root.ts', Target: 'a', Replacement: 'b' },
  });
  // Spawn 15 unrelated side convs over time, keeping root active via recent edits
  for (let i = 1; i <= 15; i++) {
    s = reduce(s, {
      v: 1,
      ts: 1000 + i * 500,
      kind: 'tool_pre',
      conv: `side${i}`,
      tool: 'edit_file',
      args: { Path: `src/s${i}.ts`, Target: 'a', Replacement: 'b' },
    });
  }
  assert.ok(Array.isArray(s.work.root) && s.work.root.length === 1, 'active root work must not be evicted');

  // Child conv work must not populate work map
  s = reduce(s, {
    v: 1,
    ts: 12000,
    kind: 'tool_pre',
    conv: 'root',
    tool: 'invoke_subagent',
    args: { Role: 'Helper' },
  });
  s = reduce(s, {
    v: 1,
    ts: 13000,
    kind: 'tool_pre',
    conv: 'child1',
    tool: 'edit_file',
    args: { Path: 'src/c.ts', Target: 'a', Replacement: 'b' },
  });
  assert.equal(s.work.child1, undefined);
});

test('care resets lastDecayAt so feeding is not immediately eroded by passive decay', () => {
  const s0 = createDefaultState(1000);
  s0.stats.energy = 50;
  s0.stats.lastDecayAt = 1000;
  const feedTime = 1000 + 60 * 60 * 1000; // 1 hour later
  const s1 = reduce(s0, {
    v: 1,
    ts: feedTime,
    kind: 'care',
    conv: '',
    care: { action: 'feed', snack: 'espresso' },
  });
  assert.equal(s1.stats.lastDecayAt, feedTime);
});

test('turnDots tracks per-turn tool steps and marks error dots', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 1100, kind: 'invoke', conv: 'c1', inv: 0 });
  s = reduce(s, { v: 1, ts: 1200, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: {} });
  s = reduce(s, { v: 1, ts: 1300, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: {} });
  s = reduce(s, { v: 1, ts: 1400, kind: 'tool_post', conv: 'c1', tool: 'run_command', error: 'fail' });
  assert.deepEqual(s.turnDots, [{ error: false }, { error: true }]);

  // New turn resets turnDots
  s = reduce(s, { v: 1, ts: 2000, kind: 'invoke', conv: 'c1', inv: 0 });
  assert.deepEqual(s.turnDots, []);
});

test('pendingRunCmdAt survives overlapping non-command tools and corrupt turnDots are sanitized', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 2000, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } });
  assert.equal(s.pendingRunCmdAt, 2000);
  // Overlapping read_file should not erase the in-flight run_command timestamp
  s = reduce(s, { v: 1, ts: 2500, kind: 'tool_pre', conv: 'c1', tool: 'read_file', args: { Path: 'a.ts' } });
  s = reduce(s, { v: 1, ts: 2600, kind: 'tool_post', conv: 'c1', tool: 'read_file' });
  assert.equal(s.pendingRunCmdAt, 2000);
  // run_command tool_post clears it
  s = reduce(s, { v: 1, ts: 3000, kind: 'tool_post', conv: 'c1', tool: 'run_command' });
  assert.equal(s.pendingRunCmdAt, 0);

  // Corrupt turnDots in pet-state.json must be sanitized on load
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-dots-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'pet-state.json'),
      JSON.stringify({ cursor: 0, state: { turnDots: [null, { error: true }, 'bad'] } }),
      'utf8'
    );
    const loaded = loadSnapshot(dir);
    assert.deepEqual(loaded.state.turnDots, [{ error: true }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('babies link, track child events, fallback return via baby_returning, and expire after 20 min', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 2000, kind: 'invoke', conv: 'parent-1', inv: 0, prompt: 'run review' });
  s = reduce(s, {
    v: 1,
    ts: 2100,
    kind: 'care',
    care: { action: 'baby_link', childId: 'child-1', label: 'Code Reviewer', parent: 'parent-1' },
  });
  assert.equal(s.babies['child-1'].phase, 'hatch');
  assert.equal(s.babies['child-1'].label, 'Code Reviewer');

  // If child hooks fire, they update baby state without stealing activeConv
  s = reduce(s, { v: 1, ts: 2500, kind: 'tool_pre', conv: 'child-1', tool: 'read_file', args: { Path: 'a.ts' } });
  assert.equal(s.activeConv, 'parent-1');
  assert.equal(s.babies['child-1'].state, 'reading');

  // Child stop moves baby to returning
  s = reduce(s, { v: 1, ts: 3000, kind: 'stop', conv: 'child-1', reason: 'NO_TOOL_CALL' });
  assert.equal(s.babies['child-1'].phase, 'returning');

  // Fallback return via baby_returning (when no child hooks fired)
  s = reduce(s, {
    v: 1,
    ts: 4000,
    kind: 'care',
    care: { action: 'baby_link', childId: 'child-2', label: 'Researcher', parent: 'parent-1' },
  });
  s = reduce(s, { v: 1, ts: 5000, kind: 'care', care: { action: 'baby_returning', childId: 'child-2' } });
  assert.equal(s.babies['child-2'].phase, 'returning');
  s = reduce(s, { v: 1, ts: 6000, kind: 'care', care: { action: 'baby_home', childId: 'child-2' } });
  assert.equal(s.babies['child-2'], undefined, 'baby_home prunes finished baby from persisted map');
});

test('child tool_post error updates baby state without mutating root error stats or liveState', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 2000, kind: 'invoke', conv: 'parent-1', inv: 0 });
  s = reduce(s, {
    v: 1,
    ts: 2100,
    kind: 'care',
    care: { action: 'baby_link', childId: 'child-err', label: 'Runner', parent: 'parent-1' },
  });
  const beforeErrors = s.stats.errorsSurvived;
  const beforeLive = s.liveState;
  s = reduce(s, { v: 1, ts: 2200, kind: 'tool_pre', conv: 'child-err', tool: 'run_command', args: {} });
  s = reduce(s, { v: 1, ts: 2300, kind: 'tool_post', conv: 'child-err', tool: 'run_command', error: 'boom' });
  assert.equal(s.babies['child-err'].state, 'error');
  assert.equal(s.liveState, beforeLive, 'child errors must not overwrite root liveState');
  assert.equal(s.stats.errorsSurvived, beforeErrors, 'child errors must not mutate root errorsSurvived');
});

test('new prompt sets turnStartedAt and switches activeConv immediately for non-child conversations', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 10000, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'first prompt' });
  assert.equal(s.activeConv, 'c1');
  assert.equal(s.turnStartedAt, 10000);
  s = reduce(s, { v: 1, ts: 12000, kind: 'invoke', conv: 'c1', inv: 1, prompt: 'first prompt' });
  assert.equal(s.turnStartedAt, 10000, 'inv >= 1 preserves original turnStartedAt');
  s = reduce(s, { v: 1, ts: 14000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });

  // Sending a prompt in another root conversation 3s later must immediately lock in
  s = reduce(s, { v: 1, ts: 17000, kind: 'invoke', conv: 'c2', inv: 0, prompt: 'second prompt' });
  assert.equal(s.activeConv, 'c2');
  assert.equal(s.liveState, 'thinking');
  assert.equal(s.turnStartedAt, 17000);
  assert.ok(s.liveReasoning.includes('second prompt'));

  // A spawned subagent firing inv=0 still must not steal focus
  s = reduce(s, {
    v: 1,
    ts: 18000,
    kind: 'tool_pre',
    conv: 'c2',
    tool: 'invoke_subagent',
    args: { Role: 'Helper' },
  });
  s = reduce(s, { v: 1, ts: 19000, kind: 'invoke', conv: 'c-sub', inv: 0, prompt: 'subtask' });
  assert.equal(s.activeConv, 'c2');
  assert.equal(s.children['c-sub'], 'c2');
});

test('petting wakes Nene up from low energy and low energy waits 45s idle before sleeping', async () => {
  const { deriveSnapshot } = await import('../server/state.mjs');
  let s = createDefaultState(1000);
  s.stats.energy = 15;
  s.lastActivityAt = 10_000;
  s.liveState = 'idle';

  // Immediately after activity, low energy alone should not snap straight to sleeping
  const awakeSnap = deriveSnapshot(s, 20_000);
  assert.equal(awakeSnap.state, 'idle');

  // After 45s of quiet idle with low energy, she peacefully goes to sleep
  const sleepySnap = deriveSnapshot(s, 60_000);
  assert.equal(sleepySnap.state, 'sleeping');

  // Petting when drowsy lifts energy past the sleep threshold so she stays awake
  s = reduce(s, { v: 1, ts: 61_000, kind: 'care', conv: '', care: { action: 'pet_nene' } });
  assert.ok(s.stats.energy >= 32, `expected energy >= 32 after waking pet, got ${s.stats.energy}`);
  const afterPetSnap = deriveSnapshot(s, 120_000);
  assert.equal(afterPetSnap.state, 'idle');
});

test('isSpawnToolEvent matches invoke_subagent, run_workflow, and swarm add only', async () => {
  const { isSpawnToolEvent } = await import('../server/reducer.mjs');
  assert.equal(isSpawnToolEvent('invoke_subagent', { Role: 'Helper' }), true);
  assert.equal(isSpawnToolEvent('run_workflow', {}), true);
  assert.equal(isSpawnToolEvent('swarm', { action: 'add', name: 'soul-core' }), true);
  assert.equal(isSpawnToolEvent('swarm', { action: 'status' }), false);
  assert.equal(isSpawnToolEvent('swarm', { action: 'title', title: 'demo' }), false);
  assert.equal(isSpawnToolEvent('swarm', { action: 'kill', name: 'soul-core' }), false);
  assert.equal(isSpawnToolEvent('read_file', {}), false);
});

test('stars currency earns across tasks, non-dev rewards, check-in, and pets with daily cap', () => {
  let s = createDefaultState(1000);
  assert.equal(s.stats.stars, 50);

  // Any clean task completion grants base + streak stars
  s = reduce(s, { v: 1, ts: 2000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
  assert.equal(s.stats.stars, 62);

  // Daily check-in grants once per local date
  s = reduce(s, { v: 1, ts: 3000, kind: 'care', conv: '', care: { action: 'checkin', date: '2026-12-24', streakDays: 3 } });
  assert.equal(s.stats.stars, 102); // +30 base + 10 streak
  s = reduce(s, { v: 1, ts: 4000, kind: 'care', conv: '', care: { action: 'checkin', date: '2026-12-24', streakDays: 3 } });
  assert.equal(s.stats.stars, 102, 'second check-in on same day is a no-op');

  // Non-dev sprint and stretch rewards
  s = reduce(s, { v: 1, ts: 5000, kind: 'care', conv: '', care: { action: 'reward', kind: 'sprint' } });
  assert.equal(s.stats.stars, 142);
  s = reduce(s, { v: 1, ts: 6000, kind: 'care', conv: '', care: { action: 'reward', kind: 'stretch' } });
  assert.equal(s.stats.stars, 157);

  // Petting caps at 30 stars per day
  const beforePets = s.stats.stars;
  for (let i = 0; i < 15; i++) {
    s = reduce(s, { v: 1, ts: 7000 + i * 100, kind: 'care', conv: '', care: { action: 'pet_nene' } });
  }
  assert.equal(s.stats.stars, beforePets + 30);
});

test('buying snacks and closet items deducts stars and guards insufficient balance', () => {
  let s = createDefaultState(1000);
  s.stats.stars = 5;

  // Paid snack when short on stars does not deduct or feed
  const shortFeed = reduce(s, { v: 1, ts: 2000, kind: 'care', conv: '', care: { action: 'feed', snack: 'boba' } });
  assert.equal(shortFeed.stats.stars, 5);
  assert.equal(shortFeed.stats.snacks, 0);
  assert.ok(shortFeed.reaction?.text.includes('need 12 stars'));

  // Free biscuits always work even at 0 stars
  s.stats.stars = 0;
  const freeFeed = reduce(s, { v: 1, ts: 2500, kind: 'care', conv: '', care: { action: 'feed', snack: 'pocky' } });
  assert.equal(freeFeed.stats.stars, 0);
  assert.equal(freeFeed.stats.snacks, 1);

  // Buying a closet item early unlocks it permanently
  s.stats.stars = 70;
  const bought = reduce(s, { v: 1, ts: 3000, kind: 'care', conv: '', care: { action: 'buy_item', itemId: 'hoodie-sage' } });
  assert.equal(bought.stats.stars, 10);
  assert.ok(bought.stats.ownedItems.includes('hoodie-sage'));

  // Buying same item again is a no-op
  const dup = reduce(bought, { v: 1, ts: 3500, kind: 'care', conv: '', care: { action: 'buy_item', itemId: 'hoodie-sage' } });
  assert.equal(dup.stats.stars, 10);
});

test('economy rebalance: tool star reward is 1 with 80/day cap and shopOnly items are purchasable at high level', () => {
  assert.equal(STAR_REWARDS.TOOL, 1);
  assert.equal(TOOL_DAILY_CAP, 80);

  const day1 = new Date(2026, 11, 25, 14, 0, 0).getTime();
  const day2 = new Date(2026, 11, 26, 14, 0, 0).getTime();
  let s = createDefaultState(day1);
  s.stats.stars = 0;

  for (let i = 0; i < 95; i++) {
    s = reduce(s, {
      v: 1,
      ts: day1 + i * 100,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'edit_file',
      args: { Path: 'a.ts' },
    });
  }
  assert.equal(s.stats.stars, 80, 'tool stars must cap at 80 per local day');
  assert.equal(s.stats.toolStarsToday, 80);

  // Next day resets tool star cap
  s = reduce(s, {
    v: 1,
    ts: day2,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'edit_file',
    args: { Path: 'a.ts' },
  });
  assert.equal(s.stats.stars, 81);
  assert.equal(s.stats.toolStarsToday, 1);

  // Even at level 15, shopOnly items can be purchased with stars (cozy-caretaker badge already earned)
  s.stats.level = 15;
  s.stats.badges = ['cozy-caretaker'];
  s.stats.stars = 200;
  s = reduce(s, { v: 1, ts: day2 + 100, kind: 'care', conv: '', care: { action: 'buy_item', itemId: 'desk-lamp' } });
  assert.equal(s.stats.stars, 20);
  assert.ok(s.stats.ownedItems.includes('desk-lamp'));
});

test('pinned micro-notes care actions manage notes, enforce daily star cap, and expose on snapshot', () => {
  const baseTs = new Date(2026, 11, 25, 14, 0, 0).getTime();
  let s = createDefaultState(baseTs);
  s.stats.stars = 10;

  s = reduce(s, { v: 1, ts: baseTs + 10, kind: 'care', conv: '', care: { action: 'add_note', id: 'n1', text: 'fix build' } });
  s = reduce(s, { v: 1, ts: baseTs + 20, kind: 'care', conv: '', care: { action: 'add_note', id: 'n2', text: 'write tests' } });
  assert.equal(s.notes.length, 2);

  s = reduce(s, { v: 1, ts: baseTs + 30, kind: 'care', conv: '', care: { action: 'toggle_note', id: 'n1' } });
  assert.equal(s.notes[0].done, true);
  assert.equal(s.stats.stars, 15);
  assert.equal(s.stats.notesCompleted, 1);

  // Uncheck and re-check does not farm extra stars
  s = reduce(s, { v: 1, ts: baseTs + 40, kind: 'care', conv: '', care: { action: 'toggle_note', id: 'n1' } });
  s = reduce(s, { v: 1, ts: baseTs + 50, kind: 'care', conv: '', care: { action: 'toggle_note', id: 'n1' } });
  assert.equal(s.stats.stars, 15);

  const snap = deriveSnapshot(s, baseTs + 60);
  assert.equal(snap.notes.length, 2);

  s = reduce(s, { v: 1, ts: baseTs + 70, kind: 'care', conv: '', care: { action: 'remove_note', id: 'n2' } });
  assert.deepEqual(
    s.notes.map((n) => n.id),
    ['n1']
  );
});

test('stickers evaluate on stop, care, and checkin and award +25 stars once per sticker', () => {
  const lateTs = new Date(2026, 11, 25, 2, 30, 0).getTime();
  let s = createDefaultState(lateTs);
  s.stats.stars = 0;

  // 10 clean tools + stop at 2:30am unlocks both night-owl and clean-run (+50 bonus + 10 tool + 12 task = 72)
  for (let i = 0; i < 10; i++) {
    s = reduce(s, { v: 1, ts: lateTs + i * 100, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: { Path: 'a.ts' } });
  }
  s = reduce(s, { v: 1, ts: lateTs + 2000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
  assert.ok(s.stats.badges.includes('night-owl'));
  assert.ok(s.stats.badges.includes('clean-run'));
  const starsAfterFirst = s.stats.stars;
  assert.equal(starsAfterFirst, 10 + 12 + 50);

  // Second stop at 2:31am must not re-award night-owl or clean-run
  s = reduce(s, { v: 1, ts: lateTs + 60_000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
  assert.equal(s.stats.stars, starsAfterFirst + 14); // base 12 + streak step 2, 0 duplicate sticker bonus

  // 7-day checkin unlocks seven-day-streak (+25)
  const beforeCheckin = s.stats.stars;
  s = reduce(s, {
    v: 1,
    ts: lateTs + 120_000,
    kind: 'care',
    conv: '',
    care: { action: 'checkin', date: '2026-12-25', streakDays: 7 },
  });
  assert.ok(s.stats.badges.includes('seven-day-streak'));
  assert.equal(s.stats.stars, beforeCheckin + 30 + 25 + 25); // 30 base + 25 streak cap + 25 sticker

  // Comeback reward unlocks green-comeback (+25)
  const beforeComeback = s.stats.stars;
  s = reduce(s, { v: 1, ts: lateTs + 180_000, kind: 'care', conv: '', care: { action: 'reward', kind: 'comeback' } });
  assert.ok(s.stats.badges.includes('green-comeback'));
  assert.equal(s.stats.stars, beforeComeback + 15 + 25);

  // Feeding all 6 distinct snacks unlocks snack-connoisseur (+25)
  s.stats.stars = 100;
  for (const snack of ['pocky', 'leaf', 'matcha', 'espresso', 'boba', 'ramen']) {
    s = reduce(s, { v: 1, ts: lateTs + 200_000, kind: 'care', conv: '', care: { action: 'feed', snack } });
  }
  assert.ok(s.stats.badges.includes('snack-connoisseur'));
});

test('isSpawnToolEvent excludes swarm_wait/read_board/post_message and strips namespace prefixes', async () => {
  const { isSpawnToolEvent } = await import('../server/reducer.mjs');
  assert.equal(isSpawnToolEvent('swarm_wait', { since: 4 }), false);
  assert.equal(isSpawnToolEvent('read_board', { since: 4 }), false);
  assert.equal(isSpawnToolEvent('post_message', { text: 'hi' }), false);
  assert.equal(isSpawnToolEvent('default_api:swarm', { action: 'add', name: 'w1' }), true);
  assert.equal(isSpawnToolEvent('default_api:swarm', { action: 'status' }), false);
  assert.equal(classifyTool('swarm_wait', { since: 1 }).state, 'thinking');
  assert.equal(classifyTool('post_message', { text: 'done' }).state, 'delegating');
  assert.equal(classifyTool('run_workflow', { Description: 'fan out' }).state, 'delegating');
});

test('overlapping commands settle by callId or FIFO, daemon commands survive stop, and stickers evaluate on tool_pre/tool_post', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 2000,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'run_command',
    callId: 'cmd-1',
    args: { CommandLine: 'npm run dev', IsDaemon: true },
  });
  s = reduce(s, {
    v: 1,
    ts: 2100,
    kind: 'tool_pre',
    conv: 'c1',
    tool: 'run_command',
    callId: 'cmd-2',
    args: { CommandLine: 'npm test' },
  });
  s = reduce(s, {
    v: 1,
    ts: 2500,
    kind: 'tool_post',
    conv: 'c1',
    tool: 'run_command',
    callId: 'cmd-2',
  });
  // cmd-2 finished, daemon cmd-1 still running even after stop
  assert.equal(s.commands.c1[0].callId, 'cmd-2');
  assert.equal(s.commands.c1[0].status, 'ok');
  assert.equal(s.commands.c1[1].callId, 'cmd-1');
  assert.equal(s.commands.c1[1].status, 'running');

  s = reduce(s, { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
  assert.equal(s.commands.c1[1].status, 'running', 'daemon command must stay running across turn stop');

  // Stickers trigger directly on tool_pre (squad-leader) and tool_post (bug-squasher)
  for (let i = 0; i < 3; i++) {
    s = reduce(s, {
      v: 1,
      ts: 4000 + i * 10,
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'swarm',
      args: { action: 'add', name: `w${i}` },
    });
  }
  assert.ok(s.stats.badges.includes('squad-leader'));

  for (let i = 0; i < 10; i++) {
    s = reduce(s, {
      v: 1,
      ts: 5000 + i * 10,
      kind: 'tool_post',
      conv: 'c1',
      tool: 'run_command',
      error: `err ${i}`,
    });
  }
  assert.ok(s.stats.badges.includes('bug-squasher'));
});

test('sanitizePrefsPatch supports outerwear, legacy winter-coat migration, outfitPresets, and sprint fields', async () => {
  const { sanitizePrefsPatch } = await import('../server/state.mjs');
  const s = createDefaultState(1000);
  s.stats.level = 15;
  s.stats.ownedItems = ['muka-crown', 'theme-midnight'];

  const clean = sanitizePrefsPatch(
    {
      focusMode: true,
      sprintPausedRemainingMs: 120_000,
      sprintAutoBreak: false,
      sprintAutoFocus: true,
      pinnedNoteId: 'note-1',
      paperTheme: 'midnight',
      outfit: { neck: 'winter-coat', head: 'beret', muka: 'muka-crown' },
      outfitPresets: [{ name: 'cozy', outfit: { outerwear: 'cardigan-knit' }, paperTheme: 'midnight' }, null, null],
    },
    s
  );

  assert.equal(clean.outfit.outerwear, 'winter-coat');
  assert.equal(clean.outfit.neck, null);
  assert.equal(clean.outfit.head, 'beret');
  assert.equal(clean.outfit.muka, 'muka-crown');
  assert.equal(clean.paperTheme, 'midnight');
  assert.equal(clean.sprintPausedRemainingMs, 120_000);
  assert.equal(clean.sprintAutoBreak, false);
  assert.equal(clean.sprintAutoFocus, true);
  assert.equal(clean.pinnedNoteId, 'note-1');
  assert.equal(clean.outfitPresets[0].outfit.outerwear, 'cardigan-knit');
});

test('baby_return sets returning/done/resultStatus and expires in deriveSnapshot after 9s', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 2000,
    kind: 'care',
    care: { action: 'baby_link', childId: 'sub-9', label: 'Scout', parent: 'c1' },
  });
  s = reduce(s, {
    v: 1,
    ts: 5000,
    kind: 'care',
    care: { action: 'baby_return', childId: 'sub-9', resultStatus: 'ok' },
  });
  assert.equal(s.babies['sub-9'].phase, 'returning');
  assert.equal(s.babies['sub-9'].workerStatus, 'done');
  assert.equal(s.babies['sub-9'].resultStatus, 'ok');
  assert.equal(s.babies['sub-9'].returningAt, 5000);

  const mid = deriveSnapshot(s, 10_000);
  assert.ok(mid.babies['sub-9']);
  assert.equal(mid.lastWorkerEvent?.id, 'sub-9');
  assert.equal(mid.lastWorkerEvent?.status, 'done');
  const after = deriveSnapshot(s, 15_000);
  assert.equal(after.babies['sub-9'], undefined, 'returning baby must expire after 9s depart grace');
});

test('stop with fullyIdle=false or TERMINAL_CUSTOM_HOOK enters waiting_for_team without false celebration or task rewards', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 2000, kind: 'invoke', conv: 'coord', inv: 0, prompt: '/swarm run audit' });
  const starsBefore = s.stats.stars;
  const xpBefore = s.stats.xp;

  s = reduce(s, {
    v: 1,
    ts: 3000,
    kind: 'stop',
    conv: 'coord',
    reason: 'NO_TOOL_CALL',
    fullyIdle: false,
  });
  assert.equal(s.liveState, 'thinking');
  assert.equal(s.parentTurnWaitingTeam, true);
  assert.equal(s.lastStopFullyIdle, false);
  assert.equal(s.stats.tasksCompleted, 0, 'must not increment tasksCompleted on fullyIdle:false stop');
  assert.equal(s.stats.stars, starsBefore, 'must not grant task stars on fullyIdle:false stop');
  assert.equal(s.stats.xp, xpBefore);

  let s2 = createDefaultState(1000);
  s2 = reduce(s2, {
    v: 1,
    ts: 2500,
    kind: 'stop',
    conv: 'coord',
    reason: 'TERMINAL_CUSTOM_HOOK',
  });
  assert.equal(s2.liveState, 'thinking');
  assert.equal(s2.parentTurnWaitingTeam, true);
  assert.equal(s2.stats.tasksCompleted, 0);

  // Subsequent invoke clears parentTurnWaitingTeam, and true fullyIdle:true stop celebrates cleanly.
  s = reduce(s, { v: 1, ts: 4000, kind: 'invoke', conv: 'coord', inv: 1 });
  assert.equal(s.parentTurnWaitingTeam, false);
  s = reduce(s, { v: 1, ts: 5000, kind: 'stop', conv: 'coord', reason: 'NO_TOOL_CALL', fullyIdle: true });
  assert.equal(s.liveState, 'celebrating');
  assert.equal(s.stats.tasksCompleted, 1);
  assert.equal(deriveSnapshot(s, 5500).turnCompletion, 'all_done');
});

test('child stop never triggers root celebration and records lastWorkerEvent with remaining count', () => {
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 1500, kind: 'invoke', conv: 'root', inv: 0, ws: 'f:\\repo', prompt: 'run team' });
  s = reduce(s, {
    v: 1,
    ts: 2000,
    kind: 'care',
    care: { action: 'baby_link', childId: 'w1', label: 'core-arch', role: 'worker', kind: 'swarm', parent: 'root' },
  });
  s = reduce(s, {
    v: 1,
    ts: 2100,
    kind: 'care',
    care: { action: 'baby_link', childId: 'w2', label: 'ui-ux', role: 'worker', kind: 'swarm', parent: 'root' },
  });
  s = reduce(s, { v: 1, ts: 3000, kind: 'stop', conv: 'w1', reason: 'NO_TOOL_CALL' });

  assert.equal(s.liveState, 'thinking', 'child stop must never flip root to celebrating');
  assert.equal(s.stats.tasksCompleted, 0);
  assert.equal(s.babies.w1.phase, 'returning');
  assert.equal(s.babies.w1.workerStatus, 'done');
  assert.equal(s.lastWorkerEvent?.id, 'w1');
  assert.equal(s.lastWorkerEvent?.label, 'core-arch');
  assert.equal(s.lastWorkerEvent?.status, 'done');
  assert.equal(s.lastWorkerEvent?.remainingWorkers, 1);
});

test('simultaneous App and IDE conversations in different workspaces are never misclassified as child subagents', () => {
  let s = createDefaultState(1000);
  s = reduce(s, {
    v: 1,
    ts: 10_000,
    kind: 'invoke',
    conv: 'app-conv',
    inv: 0,
    ws: 'f:\\Projects\\app-a',
    prompt: 'work on app a',
  });
  s = reduce(s, {
    v: 1,
    ts: 11_000,
    kind: 'tool_pre',
    conv: 'app-conv',
    ws: 'f:\\Projects\\app-a',
    tool: 'invoke_subagent',
    args: { Role: 'Helper' },
  });

  // 2s later (well within 60s SUBAGENT_WINDOW_MS), IDE opens a different workspace.
  s = reduce(s, {
    v: 1,
    ts: 13_000,
    kind: 'tool_pre',
    conv: 'ide-conv',
    ws: 'f:\\Projects\\ide-b',
    tool: 'read_file',
    args: { Path: 'f:\\Projects\\ide-b\\index.ts' },
  });
  assert.equal(s.children['ide-conv'], undefined, 'different workspace must never be classified as a child subagent');
  assert.ok(s.sessions['ide-conv'], 'ide-conv must be tracked as an independent root session');

  // Same workspace fresh SessionStart in another window also stays a root conversation, not a child.
  s = reduce(s, {
    v: 1,
    ts: 14_000,
    kind: 'session',
    conv: 'ide-same-ws',
    ws: 'f:\\Projects\\app-a',
  });
  assert.equal(s.children['ide-same-ws'], undefined);
  assert.equal(s.activeConv, 'ide-same-ws');
});

test('TERMINAL_CUSTOM_HOOK with fullyIdle=true completes task and sanitizePrefsPatch supports avatarScale', async () => {
  const { pickSafePrefs, sanitizePrefsPatch } = await import('../server/state.mjs');
  let s = createDefaultState(1000);
  s = reduce(s, { v: 1, ts: 2000, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'wrap up' });
  s = reduce(s, {
    v: 1,
    ts: 3000,
    kind: 'stop',
    conv: 'c1',
    reason: 'TERMINAL_CUSTOM_HOOK',
    fullyIdle: true,
  });
  assert.equal(s.liveState, 'celebrating');
  assert.equal(s.parentTurnWaitingTeam, false);
  assert.equal(s.stats.tasksCompleted, 1);

  assert.equal(pickSafePrefs({ avatarScale: 1.25 }).avatarScale, 1.25);
  assert.equal(pickSafePrefs({ avatarScale: 0.75 }).avatarScale, 0.75);
  assert.equal(pickSafePrefs({ avatarScale: 2.5 }).avatarScale, 1);
  assert.equal(sanitizePrefsPatch({ avatarScale: 0.75 }, s).avatarScale, 0.75);
  assert.equal(sanitizePrefsPatch({ avatarScale: 99 }, s).avatarScale, undefined);

  // face slot & legacy head:'glasses-round' migration in sanitizePrefsPatch
  s.stats.level = 12;
  const migratedPatch = sanitizePrefsPatch({ outfit: { head: 'glasses-round', outerwear: 'flannel-plaid' } }, s);
  assert.equal(migratedPatch.outfit.face, 'glasses-round');
  assert.equal(migratedPatch.outfit.head, null);
  assert.equal(migratedPatch.outfit.outerwear, 'flannel-plaid');

  const layeredPatch = sanitizePrefsPatch({ outfit: { head: 'beret', face: 'glasses-half' } }, s);
  assert.equal(layeredPatch.outfit.head, 'beret');
  assert.equal(layeredPatch.outfit.face, 'glasses-half');
});





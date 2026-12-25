import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  countPorcelainDirty,
  createGitDirtyPoller,
  parseReflogLine,
  resolveGitDir,
  watchGit,
} from '../overlay/git-watch.mjs';

const H = '0000000000000000000000000000000000000000 1111111111111111111111111111111111111111 April <a@b.c> 1700000000 +0000\t';

test('parseReflogLine parses all git reflog action kinds', () => {
  assert.deepEqual(parseReflogLine(`${H}commit: fix bubble`), { kind: 'commit', msg: 'fix bubble' });
  assert.deepEqual(parseReflogLine(`${H}commit (initial): init`), { kind: 'initial', msg: 'init' });
  assert.deepEqual(parseReflogLine(`${H}commit (amend): x`), { kind: 'amend', msg: 'x' });
  assert.deepEqual(parseReflogLine(`${H}checkout: moving from main to feat/dock`), {
    kind: 'checkout',
    from: 'main',
    to: 'feat/dock',
    msg: 'moving from main to feat/dock',
  });
  assert.equal(parseReflogLine(`${H}merge feat: Fast-forward`).kind, 'merge');
  assert.equal(parseReflogLine(`${H}reset: moving to HEAD~1`).kind, 'reset');
  assert.equal(parseReflogLine(`${H}rebase (finish): returning to refs/heads/main`).kind, 'rebase');
  assert.equal(parseReflogLine(`${H}update by push`).kind, 'push');
  assert.equal(parseReflogLine(`${H}something unusual`).kind, 'other');
});

test('resolveGitDir handles .git folder, worktree .git file, and non-git dir', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-git-'));
  try {
    // No .git
    assert.equal(resolveGitDir(tmp), null);

    // Normal .git directory
    const repoA = path.join(tmp, 'repo-a');
    fs.mkdirSync(path.join(repoA, '.git'), { recursive: true });
    assert.equal(resolveGitDir(repoA), path.join(repoA, '.git'));

    // Worktree .git file pointing to external gitdir
    const repoB = path.join(tmp, 'repo-b');
    const wtGit = path.join(tmp, 'main-git', 'worktrees', 'repo-b');
    fs.mkdirSync(repoB, { recursive: true });
    fs.mkdirSync(wtGit, { recursive: true });
    fs.writeFileSync(path.join(repoB, '.git'), `gitdir: ${wtGit}\n`, 'utf8');
    assert.equal(resolveGitDir(repoB), path.resolve(wtGit));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('watchGit emits appended reflog events and fails open on non-git dir', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-git-watch-'));
  try {
    const noop = watchGit(tmp, () => {});
    noop();

    const headLog = path.join(tmp, '.git', 'logs', 'HEAD');
    fs.mkdirSync(path.dirname(headLog), { recursive: true });
    fs.writeFileSync(headLog, `${H}commit (initial): old\n`, 'utf8');

    const events = [];
    const stop = watchGit(tmp, (e) => events.push(e));
    try {
      await new Promise((r) => setTimeout(r, 80));
      fs.appendFileSync(headLog, `${H}commit: ship p6\n`, 'utf8');
      await new Promise((r) => setTimeout(r, 260));
    } finally {
      stop();
    }
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, 'commit');
    assert.equal(events[0].msg, 'ship p6');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('watchGit detects remote push reflog updates under remotes/origin', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-git-remote-'));
  try {
    const headLog = path.join(tmp, '.git', 'logs', 'HEAD');
    const originMain = path.join(tmp, '.git', 'logs', 'refs', 'remotes', 'origin', 'main');
    fs.mkdirSync(path.dirname(headLog), { recursive: true });
    fs.mkdirSync(path.dirname(originMain), { recursive: true });
    fs.writeFileSync(headLog, `${H}commit (initial): init\n`, 'utf8');
    fs.writeFileSync(originMain, `${H}fetch origin\n`, 'utf8');

    const events = [];
    const stop = watchGit(tmp, (e) => events.push(e));
    try {
      await new Promise((r) => setTimeout(r, 80));
      fs.appendFileSync(originMain, `${H}update by push\n`, 'utf8');
      await new Promise((r) => setTimeout(r, 350));
    } finally {
      stop();
    }
    assert.ok(events.some((e) => e.kind === 'push'), `expected push event, got ${JSON.stringify(events)}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('countPorcelainDirty counts modified and untracked lines accurately', () => {
  assert.equal(countPorcelainDirty(''), 0);
  assert.equal(countPorcelainDirty('\n  \n'), 0);
  assert.equal(countPorcelainDirty(' M overlay/main.mjs\n?? new-file.ts\nA  staged.js\n'), 3);
});

test('createGitDirtyPoller runs async git status throttled to max once per 10s', () => {
  let fakeNow = 100_000;
  let calls = 0;
  const reported = [];
  const execFileFn = (_bin, args, _opts, cb) => {
    calls += 1;
    assert.deepEqual(args, ['-C', '/repo', 'status', '--porcelain']);
    cb(null, ' M a.ts\n?? b.ts\n');
  };

  const poller = createGitDirtyPoller('/repo', (n) => reported.push(n), {
    minIntervalMs: 10_000,
    execFileFn,
    now: () => fakeNow,
  });

  poller.check();
  assert.equal(calls, 1);
  assert.deepEqual(reported, [2]);

  // Within 10s cooldown -> skipped
  fakeNow += 5_000;
  poller.check();
  assert.equal(calls, 1);

  // After 10s cooldown -> runs again
  fakeNow += 5_000;
  poller.check();
  assert.equal(calls, 2);
  assert.deepEqual(reported, [2, 2]);

  // After stop() -> no more calls
  poller.stop();
  fakeNow += 20_000;
  poller.check(true);
  assert.equal(calls, 2);
});


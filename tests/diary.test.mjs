import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createEmptyDiaryDay,
  foldDiary,
  renderDiary,
  topFiles,
  recordDiaryEvent,
  getDiaryEntry,
  loadDiaryDay,
} from '../server/diary.mjs';

test('foldDiary counts edits, commands, errors, tasks, streak, and top-5 files', () => {
  const localDate = () => '2026-12-24';
  let day = createEmptyDiaryDay('2026-12-24');

  const fileNames = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts'];
  let ts = 1_700_000_000_000;

  // Touch a.ts 3 times, b.ts 2 times, c..f 1 time each.
  const touches = ['a.ts', 'a.ts', 'a.ts', 'b.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts'];
  for (const f of touches) {
    day = foldDiary(
      day,
      {
        v: 1,
        ts: (ts += 1000),
        kind: 'tool_pre',
        conv: 'c1',
        tool: 'edit_file',
        args: { Path: `c:/proj/src/${f}`, Target: 'x', Replacement: 'y' },
      },
      localDate,
    );
    day = foldDiary(
      day,
      {
        v: 1,
        ts: (ts += 500),
        kind: 'tool_post',
        conv: 'c1',
        tool: 'edit_file',
      },
      localDate,
    );
  }

  // Run 2 commands, one errors.
  day = foldDiary(
    day,
    { v: 1, ts: (ts += 1000), kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } },
    localDate,
  );
  day = foldDiary(
    day,
    { v: 1, ts: (ts += 1000), kind: 'tool_post', conv: 'c1', tool: 'run_command', error: 'exit 1' },
    localDate,
  );
  day = foldDiary(
    day,
    { v: 1, ts: (ts += 1000), kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } },
    localDate,
  );
  day = foldDiary(
    day,
    { v: 1, ts: (ts += 1000), kind: 'tool_post', conv: 'c1', tool: 'run_command' },
    localDate,
  );
  day = foldDiary(day, { v: 1, ts: (ts += 1000), kind: 'stop', conv: 'c1', reason: 'done' }, localDate);

  assert.equal(day.edits, 9);
  assert.equal(day.commands, 2);
  assert.equal(day.errors, 1);
  assert.equal(day.tasks, 1);
  assert.equal(day.longestStreak, 9);
  assert.ok(day.firstTs > 0 && day.lastTs > day.firstTs);

  const top = topFiles(day, 5);
  assert.equal(top.length, 5);
  assert.equal(top[0][0], 'src/a.ts');
  assert.equal(top[0][1], 3);
  assert.equal(top[1][0], 'src/b.ts');
  assert.equal(top[1][1], 2);
  assert.equal(fileNames.length, 6);
});

test('renderDiary is deterministic for the same date and produces quiet day when empty', () => {
  const empty = createEmptyDiaryDay('2026-12-24');
  const quiet = renderDiary(empty);
  assert.match(quiet, /quiet day/i);
  assert.equal(quiet, renderDiary(empty));

  const active = {
    date: '2026-12-24',
    files: { 'src/app.ts': 4, 'src/util.ts': 2 },
    edits: 6,
    commands: 3,
    errors: 1,
    tasks: 2,
    longestStreak: 5,
    firstTs: 1_700_000_000_000,
    lastTs: 1_700_003_600_000,
  };
  const md1 = renderDiary(active);
  const md2 = renderDiary(active);
  assert.equal(md1, md2);
  assert.match(md1, /^# 2026-12-24/);
  assert.match(md1, /src\/app\.ts/);
  // 3-5 sentences in lowercase voice.
  const body = md1.replace(/^# [^\n]+\n+/, '').trim();
  const sentences = body.split(/(?<=[.!?])\s+/).filter(Boolean);
  assert.ok(sentences.length >= 3 && sentences.length <= 5, `expected 3-5 sentences, got ${sentences.length}: ${body}`);
});

test('recordDiaryEvent rolls over into YYYY-MM-DD.md using local timezone date', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-diary-'));
  try {
    // Simulate a timezone where 2026-12-24T23:59 local and 2026-12-25T00:01 local are 2 minutes apart.
    const tDay1 = Date.UTC(2026, 11, 25, 4, 59, 0); // e.g. UTC-5 -> 2026-12-24 23:59
    const tDay2 = Date.UTC(2026, 11, 25, 5, 1, 0);  // e.g. UTC-5 -> 2026-12-25 00:01
    const fakeLocalDate = (ts) => (ts < Date.UTC(2026, 11, 25, 5, 0, 0) ? '2026-12-24' : '2026-12-25');

    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay1, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: { Path: 'a.ts', Target: 'a', Replacement: 'b' } },
      fakeLocalDate,
    );
    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay2, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } },
      fakeLocalDate,
    );

    const archivedPath = path.join(tmpDir, 'diary', '2026-12-24.md');
    assert.ok(fs.existsSync(archivedPath), 'previous local day should be archived to markdown');
    const archived = fs.readFileSync(archivedPath, 'utf8');
    assert.match(archived, /^# 2026-12-24/);
    assert.match(archived, /a\.ts/);

    const fetchedArchive = getDiaryEntry(tmpDir, '2026-12-24', fakeLocalDate);
    assert.equal(fetchedArchive.date, '2026-12-24');
    assert.match(fetchedArchive.markdown, /a\.ts/);
    assert.ok(fetchedArchive.availableDates.includes('2026-12-24'));
    assert.ok(fetchedArchive.availableDates.includes('2026-12-25'));

    const today = getDiaryEntry(tmpDir, undefined, fakeLocalDate, tDay2);
    assert.equal(today.date, '2026-12-25');
    assert.equal(today.day.commands, 1);

    // Out-of-order older event must NOT wipe today.json backwards
    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay1, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: { Path: 'stale.ts' } },
      fakeLocalDate,
    );
    const stillToday = getDiaryEntry(tmpDir, undefined, fakeLocalDate, tDay2);
    assert.equal(stillToday.date, '2026-12-25');
    assert.equal(stillToday.day.commands, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('foldDiary skips USER_CANCELED stop and counts reason ERROR as error', () => {
  const localDate = () => '2026-12-24';
  let day = createEmptyDiaryDay('2026-12-24');
  day = foldDiary(day, { v: 1, ts: 1000, kind: 'tool_post', conv: 'c1', tool: 'read_file' }, localDate);
  day = foldDiary(day, { v: 1, ts: 2000, kind: 'stop', conv: 'c1', reason: 'USER_CANCELED' }, localDate);
  assert.equal(day.tasks, 0, 'USER_CANCELED must not count as a completed task');
  assert.equal(day.errors, 0);

  day = foldDiary(day, { v: 1, ts: 3000, kind: 'stop', conv: 'c1', reason: 'ERROR' }, localDate);
  assert.equal(day.errors, 1, 'reason ERROR must count as an error');
  assert.equal(day.tasks, 0);
  assert.equal(day.currentStreak, 0);
});

test('rollover writes both md and json archives and loadDiaryDay reads json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-diary-json-'));
  try {
    const tDay1 = Date.UTC(2026, 11, 24, 18, 0, 0);
    const tDay2 = Date.UTC(2026, 11, 25, 9, 0, 0);
    const fakeLocalDate = (ts) => (ts < Date.UTC(2026, 11, 25, 0, 0, 0) ? '2026-12-24' : '2026-12-25');

    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay1, kind: 'tool_pre', conv: 'c1', tool: 'edit_file', args: { Path: 'overlay/shimeji.ts' } },
      fakeLocalDate
    );
    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay1 + 1000, kind: 'stop', conv: 'c1', reason: 'done' },
      fakeLocalDate
    );
    recordDiaryEvent(
      tmpDir,
      { v: 1, ts: tDay2, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' } },
      fakeLocalDate
    );

    const mdPath = path.join(tmpDir, 'diary', '2026-12-24.md');
    const jsonPath = path.join(tmpDir, 'diary', '2026-12-24.json');
    assert.ok(fs.existsSync(mdPath), 'md archive should exist');
    assert.ok(fs.existsSync(jsonPath), 'json archive should exist');

    const archived = loadDiaryDay(tmpDir, '2026-12-24', fakeLocalDate, tDay2);
    assert.ok(archived);
    assert.equal(archived.date, '2026-12-24');
    assert.equal(archived.edits, 1);
    assert.equal(archived.tasks, 1);
    assert.equal(archived.files['overlay/shimeji.ts'], 1);

    const today = loadDiaryDay(tmpDir, '2026-12-25', fakeLocalDate, tDay2);
    assert.ok(today);
    assert.equal(today.date, '2026-12-25');
    assert.equal(today.commands, 1);

    assert.equal(loadDiaryDay(tmpDir, '2026-12-20', fakeLocalDate, tDay2), null);
    assert.equal(loadDiaryDay(tmpDir, 'not-a-date', fakeLocalDate, tDay2), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('recordDiaryEvent skips disk writes for care events and cleans up .tmp on failed atomic rename', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-diary-care-'));
  try {
    const res = recordDiaryEvent(tmpDir, {
      v: 1,
      ts: Date.now(),
      kind: 'care',
      conv: '',
      care: { action: 'pet_nene' },
    });
    assert.equal(res, null);
    assert.equal(fs.existsSync(path.join(tmpDir, 'diary', 'today.json')), false);

    // Block today.json with a directory so fs.renameSync fails; verify no .tmp file is leaked.
    const diaryDir = path.join(tmpDir, 'diary');
    fs.mkdirSync(path.join(diaryDir, 'today.json'), { recursive: true });
    recordDiaryEvent(tmpDir, {
      v: 1,
      ts: Date.now(),
      kind: 'tool_pre',
      conv: 'c1',
      tool: 'edit_file',
      args: { Path: 'a.ts' },
    });
    const leftoverTmp = fs.readdirSync(diaryDir).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftoverTmp, [], 'failed atomic write must clean up its temporary file');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


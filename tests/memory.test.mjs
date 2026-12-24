import test from 'node:test';
import assert from 'node:assert/strict';

import { diaryStreakDays, pickMemoryLine } from '../server/memory.mjs';

test('diaryStreakDays counts back from yesterday and adds today when active', () => {
  assert.equal(
    diaryStreakDays(['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-20'], '2026-12-24', true),
    3
  );
  assert.equal(
    diaryStreakDays(['2026-12-24', '2026-12-23', '2026-12-22'], '2026-12-24', false),
    2
  );

  // Month, leap year, and year boundaries
  assert.equal(diaryStreakDays(['2026-02-28', '2026-02-27'], '2026-03-01', true), 3);
  assert.equal(diaryStreakDays(['2024-02-29', '2024-02-28'], '2024-03-01', false), 2);
  assert.equal(diaryStreakDays(['2026-12-31', '2026-12-30'], '2027-01-01', true), 3);

  // Empty or broken streak
  assert.equal(diaryStreakDays([], '2026-12-24', true), 1);
  assert.equal(diaryStreakDays([], '2026-12-24', false), 0);
  assert.equal(diaryStreakDays(['2026-12-23'], 'invalid', true), 0);
});

test('pickMemoryLine priority, daily cap, and roll gate', () => {
  const bigYesterday = {
    date: '2026-12-23',
    edits: 45,
    tasks: 3,
    files: { 'overlay/shimeji.ts': 10 },
  };

  // Daily cap: already shown today -> null
  assert.equal(
    pickMemoryLine({
      streakDays: 5,
      yesterday: bigYesterday,
      today: '2026-12-24',
      lastMemoryDate: '2026-12-24',
      roll: 0.1,
    }),
    null
  );

  // Roll gate: >= 0.35 -> null
  assert.equal(
    pickMemoryLine({
      streakDays: 5,
      yesterday: bigYesterday,
      today: '2026-12-24',
      lastMemoryDate: '2026-12-23',
      roll: 0.35,
    }),
    null
  );

  // Priority 1: streakDays >= 3
  assert.equal(
    pickMemoryLine({
      streakDays: 4,
      yesterday: bigYesterday,
      today: '2026-12-24',
      lastMemoryDate: '2026-12-23',
      roll: 0.2,
    }),
    '4-day streak going'
  );

  // Priority 2: big session yesterday (edits >= 40 or tasks >= 8)
  assert.equal(
    pickMemoryLine({
      streakDays: 2,
      yesterday: bigYesterday,
      today: '2026-12-24',
      lastMemoryDate: '',
      roll: 0.34,
    }),
    'big session yesterday'
  );
  assert.equal(
    pickMemoryLine({
      streakDays: 2,
      yesterday: { date: '2026-12-23', edits: 5, tasks: 8, files: { 'a.ts': 2 } },
      today: '2026-12-24',
      lastMemoryDate: '',
      roll: 0.1,
    }),
    'big session yesterday'
  );

  // Priority 3: yesterday top file basename <= 24 chars
  assert.equal(
    pickMemoryLine({
      streakDays: 2,
      yesterday: { date: '2026-12-23', edits: 12, tasks: 2, files: { 'overlay/shimeji.ts': 7, 'a.ts': 2 } },
      today: '2026-12-24',
      lastMemoryDate: '',
      roll: 0.1,
    }),
    'back to shimeji.ts?'
  );

  // Basename > 24 chars -> null
  assert.equal(
    pickMemoryLine({
      streakDays: 1,
      yesterday: { date: '2026-12-23', edits: 4, tasks: 1, files: { 'src/extremely-long-component-filename.tsx': 3 } },
      today: '2026-12-24',
      lastMemoryDate: '',
      roll: 0.1,
    }),
    null
  );

  // No matching condition -> null
  assert.equal(
    pickMemoryLine({
      streakDays: 1,
      yesterday: null,
      today: '2026-12-24',
      lastMemoryDate: '',
      roll: 0.1,
    }),
    null
  );
});

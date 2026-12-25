import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STICKERS,
  STICKER_BONUS_STARS,
  applyStickersToStats,
  evaluateStickers,
  getSticker,
  listStickers,
} from '../server/stickers.mjs';

test('STICKERS catalog has 12 unique lowercase plain-ASCII milestones with +25 star bonus', () => {
  assert.equal(STICKERS.length, 12);
  assert.equal(STICKER_BONUS_STARS, 25);

  const ids = new Set();
  for (const s of listStickers()) {
    assert.ok(!ids.has(s.id), `duplicate sticker id: ${s.id}`);
    ids.add(s.id);
    assert.equal(s.bonus, 25);
    assert.equal(s.label, s.label.toLowerCase());
    assert.equal(s.desc, s.desc.toLowerCase());
    assert.match(s.label, /^[\x20-\x7e]+$/);
    assert.match(s.desc, /^[\x20-\x7e]+$/);
    assert.deepEqual(getSticker(s.id), s);
  }
  assert.equal(getSticker('nope'), null);
});

test('evaluateStickers unlocks each of the 12 milestones deterministically and awards +25 once only', () => {
  const cases = [
    ['green-comeback', { stats: {}, ctx: { comeback: true } }],
    ['night-owl', { stats: {}, ctx: { taskCompleted: true, localHour: 2 } }],
    ['squad-leader', { stats: { subagentsSpawned: 3 } }],
    ['seven-day-streak', { stats: { checkinStreak: 7 } }],
    ['zen-sprinter', { stats: { sprintsCompleted: 3 } }],
    ['snack-connoisseur', { stats: { snacksTried: ['pocky', 'leaf', 'matcha', 'espresso', 'boba', 'ramen'] } }],
    ['clean-run', { diary: { longestStreak: 10 } }],
    ['early-bird', { stats: {}, ctx: { taskCompleted: true, localHour: 6 } }],
    ['bookworm', { stats: { reads: 25 } }],
    ['bug-squasher', { stats: { errorsRecovered: 10 } }],
    ['sticky-finisher', { stats: { notesCompleted: 5 } }],
    ['cozy-caretaker', { stats: { level: 5 } }],
  ];

  for (const [expectedId, input] of cases) {
    const first = evaluateStickers(input);
    assert.ok(
      first.newlyEarned.some((s) => s.id === expectedId),
      `expected ${expectedId} to unlock`
    );
    assert.ok(first.nextBadges.includes(expectedId));
    assert.equal(first.bonusStars, first.newlyEarned.length * 25);

    // Re-evaluating with earned badges grants 0 stars and no duplicates.
    const second = evaluateStickers({
      ...input,
      stats: { ...(input.stats || {}), badges: first.nextBadges },
    });
    assert.deepEqual(second.newlyEarned, []);
    assert.equal(second.bonusStars, 0);
    assert.deepEqual(second.nextBadges, first.nextBadges);
  }
});

test('applyStickersToStats is pure and adds bonus stars cleanly', () => {
  const original = { level: 5, stars: 60, badges: [] };
  const ev = evaluateStickers({ stats: original });
  assert.equal(ev.newlyEarned.length, 1);
  assert.equal(ev.newlyEarned[0].id, 'cozy-caretaker');

  const updated = applyStickersToStats(original, ev);
  assert.equal(updated.stars, 85);
  assert.deepEqual(updated.badges, ['cozy-caretaker']);
  // Input object was not mutated
  assert.equal(original.stars, 60);
  assert.deepEqual(original.badges, []);
});

test('night-owl and early-bird require task completion and respect hour boundaries', () => {
  assert.deepEqual(evaluateStickers({ stats: {}, ctx: { localHour: 2 } }).newlyEarned, []);
  assert.deepEqual(
    evaluateStickers({ stats: {}, ctx: { taskCompleted: true, localHour: 5 } }).newlyEarned.map((s) => s.id),
    ['early-bird']
  );
  assert.deepEqual(
    evaluateStickers({ stats: {}, ctx: { taskCompleted: true, localHour: 0 } }).newlyEarned.map((s) => s.id),
    ['night-owl']
  );
  assert.deepEqual(
    evaluateStickers({ stats: {}, ctx: { taskCompleted: true, localHour: 8 } }).newlyEarned,
    []
  );
});

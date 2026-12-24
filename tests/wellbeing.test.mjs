import test from 'node:test';
import assert from 'node:assert/strict';

import { wellbeing, activeMinutesFrom } from '../overlay/wellbeing.mjs';

test('wellbeing blanket respects local hour boundaries [1, 5)', () => {
  const mk = (h, m) => new Date(2026, 11, 24, h, m, 0, 0);

  assert.equal(wellbeing(mk(0, 59), 0, 0, 0).blanket, false);
  assert.equal(wellbeing(mk(1, 0), 0, 0, 0).blanket, true);
  assert.equal(wellbeing(mk(4, 59), 0, 0, 0).blanket, true);
  assert.equal(wellbeing(mk(5, 0), 0, 0, 0).blanket, false);
});

test('wellbeing nudge enforces 90m active threshold, 90m cooldown, and snooze', () => {
  const now = new Date(2026, 11, 24, 15, 0, 0, 0);
  const nowMs = now.getTime();
  const min = 60_000;

  assert.equal(wellbeing(now, 89, 0, 0).nudge, false);
  assert.equal(wellbeing(now, 90, 0, 0).nudge, true);

  assert.equal(wellbeing(now, 120, nowMs - 89 * min, 0).nudge, false);
  assert.equal(wellbeing(now, 120, nowMs - 90 * min, 0).nudge, true);

  assert.equal(wellbeing(now, 120, 0, nowMs + 1000).nudge, false);
  assert.equal(wellbeing(now, 120, 0, nowMs).nudge, true);
});

test('activeMinutesFrom computes continuous run ending now and resets on gaps', () => {
  const min = 60_000;
  const now = 1_700_000_000_000;

  assert.equal(activeMinutesFrom([], now), 0);

  // Events separated by <= 10 min form one continuous run of 95 min.
  const continuous = [];
  for (let m = 95; m >= 5; m -= 8) {
    continuous.push(now - m * min);
  }
  assert.equal(activeMinutesFrom(continuous, now), 95);

  // A 15 min gap at -30..-15 breaks the earlier run, leaving only the recent 15 min.
  const withGap = [
    now - 100 * min,
    now - 92 * min,
    now - 30 * min,
    now - 15 * min,
    now - 8 * min,
    now - 2 * min,
  ];
  assert.equal(activeMinutesFrom(withGap, now), 15);

  // If the last event was > 10 min ago, active run is 0.
  assert.equal(activeMinutesFrom([now - 25 * min, now - 11 * min], now), 0);
});


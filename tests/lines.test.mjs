import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import { daypartEnergy, daypartOf } from '../overlay/actor/daypart.ts';
import {
  COMBO_LINES,
  GREETINGS,
  PERCH_LINES,
  SALTY_LINES,
  SPRINT_LINES,
  WELCOME_LINE,
  greetingFor,
  pickLine,
} from '../overlay/actor/lines.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

test('daypartOf boundaries and daypartEnergy values', () => {
  assert.equal(daypartOf(0), 'late');
  assert.equal(daypartOf(4), 'late');
  assert.equal(daypartOf(5), 'morning');
  assert.equal(daypartOf(10), 'morning');
  assert.equal(daypartOf(11), 'day');
  assert.equal(daypartOf(17), 'day');
  assert.equal(daypartOf(18), 'evening');
  assert.equal(daypartOf(22), 'evening');
  assert.equal(daypartOf(23), 'late');

  assert.equal(daypartEnergy('morning'), 1);
  assert.equal(daypartEnergy('day'), 1);
  assert.equal(daypartEnergy('evening'), 0.85);
  assert.equal(daypartEnergy('late'), 0.6);
});

test('every line in every deck is lowercase, non-empty, and <= 40 chars', () => {
  const all = [
    ...Object.values(GREETINGS).flat(),
    ...SALTY_LINES,
    ...PERCH_LINES,
    ...COMBO_LINES,
    ...Object.values(SPRINT_LINES),
    WELCOME_LINE,
  ];
  assert.ok(all.length >= 20);
  for (const l of all) {
    assert.equal(l, l.toLowerCase(), `not lowercase: ${l}`);
    assert.ok(l.length > 0 && l.length <= 40, `length out of range (${l.length}): ${l}`);
  }
  assert.ok(GREETINGS.morning.includes(greetingFor('morning', () => 0)));
  assert.equal(pickLine(['a', 'b'], () => 0.99), 'b');
});

test('late daypart lowers wander pressure in a 10-minute soak', () => {
  const countWanders = (daypart, seed) => {
    const surfaces = windowSurfaces(1280, 800);
    const floor = surfaces.find((s) => s.kind === 'floor');
    const rng = mulberry32(seed);
    const brain = createBrain(rng);
    let body = { pos: { x: 640, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: -1 };
    const snap = {
      now: 0,
      state: 'idle',
      lockedIn: false,
      detail: 'chilling',
      reasoning: '',
      tool: '',
      reaction: null,
      stats: { affection: 80, energy: 85, xp: 0, level: 1, nextLevelXp: 100 },
    };

    let wanderStarts = 0;
    let prevB = '';
    const dt = 1 / 30;
    for (let i = 0; i < 10 * 60 * 30; i++) {
      const f = brain.tick(
        {
          now: i * (1000 * dt),
          snap,
          body,
          surfaces,
          bounds: { w: 1280, h: 800 },
          cursor: null,
          cursorMovedMs: 9999,
          hoverMs: 0,
          anchor: null,
          daypart,
          rng,
        },
        dt
      );
      body = brain.getBody();
      if (f.behavior === 'wander' && prevB !== 'wander') wanderStarts++;
      prevB = f.behavior;
    }
    return wanderStarts;
  };

  let dayTotal = 0;
  let lateTotal = 0;
  for (const seed of [11, 22, 33, 44]) {
    dayTotal += countWanders('day', seed);
    lateTotal += countWanders('late', seed);
  }
  assert.ok(lateTotal < dayTotal, `expected late wanders (${lateTotal}) < day wanders (${dayTotal})`);
});

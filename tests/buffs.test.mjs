import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import {
  EMPTY_BUFFS,
  ZOOM_SPEED_MUL,
  applySnackBuff,
  cozyActive,
  zoomActive,
} from '../overlay/actor/buffs.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

function makeSnap() {
  return {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'chilling',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 85, xp: 0, level: 1, nextLevelXp: 100 },
  };
}

test('espresso zoom caps at 45s and clears cozy', () => {
  let b = applySnackBuff(EMPTY_BUFFS, 'matcha', 1000);
  assert.equal(cozyActive(b, 1000), true);
  assert.equal(zoomActive(b, 1000), false);

  b = applySnackBuff(b, 'espresso', 2000);
  assert.equal(b.cozyUntil, 0);
  assert.equal(b.zoomUntil, 32_000);
  assert.equal(zoomActive(b, 31_999), true);
  assert.equal(zoomActive(b, 32_000), false);
});

test('matcha cozy caps at 90s and clears zoom', () => {
  let b = applySnackBuff(EMPTY_BUFFS, 'espresso', 1000);
  assert.equal(zoomActive(b, 1000), true);

  b = applySnackBuff(b, 'matcha', 2000);
  assert.equal(b.zoomUntil, 0);
  assert.equal(b.cozyUntil, 62_000);

  // Second matcha caps at now + 90s
  b = applySnackBuff(b, 'matcha', 2000);
  assert.equal(b.cozyUntil, 92_000);

  // Unrelated snack leaves buffs unchanged
  const same = applySnackBuff(b, 'leaf', 3000);
  assert.deepEqual(same, b);
});

test('five espressos never exceed 45s or speed 1.8', () => {
  let b = EMPTY_BUFFS;
  for (let i = 0; i < 5; i++) {
    b = applySnackBuff(b, 'espresso', 10_000);
  }
  assert.equal(b.zoomUntil, 55_000);
  assert.equal(b.cozyUntil, 0);
  assert.equal(ZOOM_SPEED_MUL, 1.8);
});

test('zoomed brain walks at 1.8x and reports gait', () => {
  const runWalk = (buffs) => {
    const surfaces = windowSurfaces(1280, 800);
    const floor = surfaces.find((s) => s.kind === 'floor');
    const rng = mulberry32(77);
    const brain = createBrain(rng);
    brain.forceBehavior('wander');
    let body = { pos: { x: 200, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };
    const startX = body.pos.x;
    let sawGait = 1;
    let totalDist = 0;
    let prevX = startX;
    for (let i = 0; i < 120; i++) {
      const f = brain.tick(
        {
          now: i * (1000 / 120),
          snap: makeSnap(),
          body,
          surfaces,
          bounds: { w: 1280, h: 800 },
          cursor: null,
          cursorMovedMs: 9999,
          hoverMs: 0,
          anchor: null,
          buffs,
          rng,
        },
        1 / 120
      );
      body = brain.getBody();
      totalDist += Math.abs(body.pos.x - prevX);
      prevX = body.pos.x;
      if (f.pose === 'walk' && f.gait) sawGait = Math.max(sawGait, f.gait);
    }
    return { totalDist, sawGait };
  };

  const normal = runWalk(EMPTY_BUFFS);
  const zoomed = runWalk(applySnackBuff(EMPTY_BUFFS, 'espresso', 0));
  assert.equal(zoomed.sawGait, ZOOM_SPEED_MUL);
  assert.ok(
    zoomed.totalDist > normal.totalDist * 1.5,
    `expected zoomed dist (${zoomed.totalDist}) > 1.5x normal (${normal.totalDist})`
  );
});

test('cozy brain prefers sip and never climbs in a 2-minute soak', () => {
  const surfaces = windowSurfaces(1280, 800);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const rng = mulberry32(88);
  const brain = createBrain(rng);
  let body = { pos: { x: 640, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: -1 };
  const buffs = { zoomUntil: 0, cozyUntil: 200_000 };

  let sipTicks = 0;
  const totalTicks = 2 * 60 * 30;
  for (let i = 0; i < totalTicks; i++) {
    const f = brain.tick(
      {
        now: i * (1000 / 30),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        buffs,
        rng,
      },
      1 / 30
    );
    body = brain.getBody();
    assert.notEqual(f.behavior, 'climb-wall');
    assert.notEqual(f.behavior, 'hang-ceiling');
    assert.notEqual(f.behavior, 'peek-edge');
    if (f.behavior === 'sip') sipTicks++;
  }
  assert.ok(sipTicks > totalTicks * 0.4, `expected cozy brain to spend >40% sipping, got ${(sipTicks / totalTicks).toFixed(2)}`);
});

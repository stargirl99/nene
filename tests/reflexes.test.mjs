import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import { REFLEX, createReflexes, resolveDrop } from '../overlay/actor/reflexes.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { addLedges, windowSurfaces } from '../overlay/actor/surfaces.ts';

function makeSnap(overrides = {}) {
  return {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'chilling',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 75, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
    ...overrides,
  };
}

function makeCtx(body, surfaces, now, overrides = {}) {
  return {
    now,
    snap: makeSnap(),
    body,
    surfaces,
    bounds: { w: 1200, h: 800 },
    cursor: null,
    cursorMovedMs: 9999,
    hoverMs: 0,
    anchor: null,
    rng: mulberry32(1),
    ...overrides,
  };
}

test('resolveDrop perches on a nearby ledge when released gently', () => {
  const s = addLedges(windowSurfaces(1200, 800), [{ id: 'terminal', x: 300, y: 500, w: 400, h: 200 }], 120);
  const r = resolveDrop({ x: 420, y: 470 }, { x: 40, y: 20 }, s);
  assert.equal(r.kind, 'perch');
  assert.equal(r.y, s.find((x) => x.kind === 'ledge').a.y);
  assert.equal(r.surfaceId, 'ledge:terminal');
});

test('resolveDrop falls when flung hard or far from surfaces', () => {
  const s = addLedges(windowSurfaces(1200, 800), [{ id: 'terminal', x: 300, y: 500, w: 400, h: 200 }], 120);
  assert.equal(resolveDrop({ x: 420, y: 470 }, { x: 900, y: 0 }, s).kind, 'fall');
  assert.equal(resolveDrop({ x: 900, y: 200 }, { x: 0, y: 0 }, s).kind, 'fall');
});

test('resolveDrop clings to a side wall high above the floor', () => {
  const s = windowSurfaces(1200, 800);
  const r = resolveDrop({ x: 70, y: 300 }, { x: -50, y: 0 }, s);
  assert.equal(r.kind, 'cling');
  assert.equal(r.surfaceId, 'wall-left');
  // Too close to floor -> fall
  const low = resolveDrop({ x: 70, y: 740 }, { x: 0, y: 0 }, s);
  assert.equal(low.kind, 'fall');
});

test('perch holds sit-ledge then hops down; lockedIn bails within 1500ms', () => {
  const s = addLedges(windowSurfaces(1200, 800), [{ id: 'terminal', x: 300, y: 500, w: 400, h: 200 }], 120);
  const rng = mulberry32(12);
  const brain = createBrain(rng);
  const floor = s.find((x) => x.kind === 'floor');
  let body = { pos: { x: 420, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  // Seed lastSurfaces with a tick, then hold over ledge and gently drop
  brain.tick(makeCtx(body, s, 0, { rng }), 1 / 120);
  brain.setHeld({ x: 420, y: 475 });
  brain.tick(makeCtx(brain.getBody(), s, 10, { rng }), 1 / 120);
  brain.fling({ x: 30, y: 10 });

  let frame;
  for (let i = 1; i <= 360; i++) {
    frame = brain.tick(makeCtx(brain.getBody(), s, 10 + i * (1000 / 120), { rng }), 1 / 120);
  }
  assert.equal(frame.pose, 'sit-ledge');
  const evs = brain.drainEvents();
  assert.ok(evs.some((e) => e.kind === 'perch' && e.gentle === true), `expected perch event, got ${JSON.stringify(evs)}`);

  // Now lock in -> must bail within 1500ms
  const bailStart = 10 + 360 * (1000 / 120);
  let leftLedge = false;
  for (let i = 1; i <= 185; i++) {
    brain.tick(
      makeCtx(brain.getBody(), s, bailStart + i * (1000 / 120), {
        rng,
        snap: makeSnap({ state: 'coding', lockedIn: true }),
      }),
      1 / 120
    );
    const b = brain.getBody();
    if (b.surfaceId !== 'ledge:terminal') {
      leftLedge = true;
      break;
    }
  }
  assert.ok(leftLedge, 'expected lockedIn to bail perch within 1500ms');
});

test('hard wall impact within fling window dazes for 1600ms', () => {
  const s = windowSurfaces(1200, 800);
  const rng = mulberry32(17);
  const brain = createBrain(rng);
  const floor = s.find((x) => x.kind === 'floor');
  const initBody = { pos: { x: 600, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  brain.tick(makeCtx(initBody, s, 0, { rng }), 1 / 120);
  brain.setHeld({ x: 600, y: 350 });
  brain.tick(makeCtx(brain.getBody(), s, 10, { rng }), 1 / 120);
  brain.fling({ x: 2400, y: -200 });

  let sawFlustered = false;
  let flusteredFrames = 0;
  for (let i = 1; i <= 360; i++) {
    const frame = brain.tick(makeCtx(brain.getBody(), s, 10 + i * (1000 / 120), { rng }), 1 / 120);
    if (frame.pose === 'flustered') {
      sawFlustered = true;
      flusteredFrames++;
    }
  }
  const evs = brain.drainEvents();
  assert.ok(sawFlustered, 'expected flustered pose after hard wall fling');
  assert.ok(flusteredFrames >= 150, `expected ~1600ms daze, saw ${flusteredFrames} frames`);
  assert.ok(evs.some((e) => e.kind === 'dazed'), `expected dazed event, got ${JSON.stringify(evs)}`);
});

test('ledge removed mid-perch drops to floor without entering avoidRects', () => {
  const base = windowSurfaces(1200, 800);
  const withLedge = addLedges(base, [{ id: 'terminal', x: 300, y: 500, w: 400, h: 200 }], 120);
  const avoidRects = [{ x: 800, y: 600, width: 400, height: 200 }];
  const rng = mulberry32(21);
  const brain = createBrain(rng);
  const floor = base.find((x) => x.kind === 'floor');
  const initBody = { pos: { x: 420, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  brain.tick(makeCtx(initBody, withLedge, 0, { rng, avoidRects }), 1 / 120);
  brain.setHeld({ x: 420, y: 480 });
  brain.tick(makeCtx(brain.getBody(), withLedge, 10, { rng, avoidRects }), 1 / 120);
  brain.fling({ x: 10, y: 0 });
  const perched = brain.tick(makeCtx(brain.getBody(), withLedge, 20, { rng, avoidRects }), 1 / 120);
  assert.equal(perched.pose, 'sit-ledge');

  // Remove ledge on next frames
  let sawAirAfterRemoval = false;
  for (let i = 1; i <= 240; i++) {
    brain.tick(makeCtx(brain.getBody(), base, 20 + i * (1000 / 120), { rng, avoidRects }), 1 / 120);
    const b = brain.getBody();
    if (b.mode === 'air') sawAirAfterRemoval = true;
    assert.ok(b.pos.x < 800, `body entered avoidRects at x=${b.pos.x}`);
  }
  const finalBody = brain.getBody();
  assert.ok(sawAirAfterRemoval, 'expected Nene to drop through air rather than teleport');
  assert.equal(finalBody.mode, 'ground');
  assert.equal(finalBody.surfaceId, 'floor');
  assert.ok(finalBody.pos.x < 800);
});

test('setHeld cancels an active perch immediately', () => {
  const s = addLedges(windowSurfaces(1200, 800), [{ id: 'terminal', x: 300, y: 500, w: 400, h: 200 }], 120);
  const rng = mulberry32(29);
  const brain = createBrain(rng);
  const floor = s.find((x) => x.kind === 'floor');
  const initBody = { pos: { x: 420, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  brain.tick(makeCtx(initBody, s, 0, { rng }), 1 / 120);
  brain.setHeld({ x: 420, y: 480 });
  brain.tick(makeCtx(brain.getBody(), s, 10, { rng }), 1 / 120);
  brain.fling({ x: 0, y: 0 });
  const perched = brain.tick(makeCtx(brain.getBody(), s, 20, { rng }), 1 / 120);
  assert.equal(perched.pose, 'sit-ledge');

  brain.setHeld({ x: 500, y: 300 });
  const held = brain.tick(makeCtx(brain.getBody(), s, 30, { rng }), 1 / 120);
  assert.equal(held.pose, 'held');

  // Drop in midair away from ledges -> must not resume old perch
  brain.fling({ x: 0, y: 0 });
  const falling = brain.tick(makeCtx(brain.getBody(), s, 40, { rng }), 1 / 120);
  assert.notEqual(falling.pose, 'sit-ledge');
});

test('createReflexes wall cling holds then climbs down to floor', () => {
  const s = windowSurfaces(1200, 800);
  const r = createReflexes(mulberry32(3));
  const evs = r.onDrop({ kind: 'cling', surfaceId: 'wall-left', x: 61, y: 300 }, 100);
  assert.deepEqual(evs, [{ kind: 'cling' }]);
  assert.equal(r.active(), true);
  assert.equal(REFLEX.DAZE_MS, 1600);

  const wallBody = { pos: { x: 61, y: 300 }, vel: { x: 0, y: 0 }, mode: 'wall', surfaceId: 'wall-left', facing: -1 };
  const holdStep = r.step(makeCtx(wallBody, s, 200), 0.1);
  assert.equal(holdStep.pose, 'climb');
  assert.equal(holdStep.input.climb, 0);

  let downStep = holdStep;
  for (let i = 0; i < 60; i++) {
    downStep = r.step(makeCtx(wallBody, s, 200 + i * 100), 0.1);
    if (downStep.input.climb === -1) break;
  }
  assert.equal(downStep.input.climb, -1);

  const groundBody = { pos: { x: 61, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: -1 };
  const doneStep = r.step(makeCtx(groundBody, s, 6000), 0.1);
  assert.equal(doneStep.done, true);
  assert.equal(r.active(), false);
});

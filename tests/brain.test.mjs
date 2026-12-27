import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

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

function makeBody(surfaces, x = 500) {
  const floor = surfaces.find((s) => s.kind === 'floor');
  return { pos: { x, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: -1 };
}

test('lockedIn preempts idle behavior within one evaluation', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(7);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 400);

  let frame = brain.tick(
    { now: 0, snap: makeSnap(), body, surfaces, bounds: { w: 1280, h: 800 }, cursor: null, cursorMovedMs: 9999, hoverMs: 0, anchor: null, rng },
    1 / 120
  );
  assert.notEqual(frame.behavior, 'lock-in');

  // Within 600ms of lockedIn turning true, brain must switch to lock-in
  for (let i = 1; i <= 72; i++) {
    frame = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap({ state: 'coding', lockedIn: true }),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }
  assert.equal(frame.behavior, 'lock-in');
});

test('flee-cursor triggers after 3.5s hover and moves away from cursor', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(11);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 600);
  const cursor = { x: 600, y: body.pos.y - 40 };

  // 3.0s hover must not trigger flee
  for (let i = 0; i <= 90; i++) {
    const f = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor,
        cursorMovedMs: 5000,
        hoverMs: 3000,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    assert.notEqual(f.behavior, 'flee-cursor');
  }

  // Reset position near cursor and hover for 3.6s -> must flee
  const brain2 = createBrain(mulberry32(11));
  let body2 = makeBody(surfaces, 600);
  let frame;
  for (let i = 0; i <= 180; i++) {
    frame = brain2.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body: body2,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor,
        cursorMovedMs: 5000,
        hoverMs: 3600,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body2 = brain2.getBody();
  }
  assert.ok(Math.abs(body2.pos.x - 600) > 100, `expected flee away from 600, got ${body2.pos.x}`);
  assert.ok(frame.behavior === 'flee-cursor' || Math.abs(body2.pos.x - 600) >= 180);
});

test('rejects wander targets near a moving cursor', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(99);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 200);
  const cursor = { x: 600, y: 740 };

  for (let i = 0; i < 600; i++) {
    brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor,
        cursorMovedMs: 100,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }
  assert.ok(Math.abs(body.pos.x - cursor.x) >= 140 || body.mode !== 'ground');
});

test('brain is deterministic with the same seed', () => {
  const runOnce = () => {
    const surfaces = windowSurfaces(1000, 700);
    const rng = mulberry32(2026);
    const brain = createBrain(rng);
    let body = makeBody(surfaces, 500);
    let frame;
    for (let i = 0; i < 600; i++) {
      frame = brain.tick(
        {
          now: i * (1000 / 120),
          snap: makeSnap(),
          body,
          surfaces,
          bounds: { w: 1000, h: 700 },
          cursor: null,
          cursorMovedMs: 9999,
          hoverMs: 0,
          anchor: null,
          rng,
        },
        1 / 120
      );
      body = brain.getBody();
    }
    return frame;
  };
  assert.deepEqual(runOnce(), runOnce());
});

test('10-minute idle soak covers >= 6 behaviors, stays in bounds, and never gets stuck > 90s', () => {
  const surfaces = windowSurfaces(1280, 800);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const ceiling = surfaces.find((s) => s.kind === 'ceiling');
  const rng = mulberry32(42);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 640);
  const snap = makeSnap({ stats: { affection: 80, energy: 85, xp: 0, level: 1, nextLevelXp: 100 } });

  const seen = new Set();
  let curBehavior = '';
  let behaviorStartedAt = 0;

  const dt = 1 / 120;
  const totalSteps = 10 * 60 * 120; // 10 simulated minutes at 120Hz
  for (let i = 0; i < totalSteps; i++) {
    const now = i * (1000 * dt);
    const frame = brain.tick(
      {
        now,
        snap,
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      dt
    );
    body = brain.getBody();
    seen.add(frame.behavior);

    if (frame.behavior !== curBehavior) {
      curBehavior = frame.behavior;
      behaviorStartedAt = now;
    } else if (curBehavior !== 'nap' && curBehavior !== 'lock-in') {
      assert.ok(now - behaviorStartedAt <= 90000, `behavior ${curBehavior} stuck > 90s`);
    }

    assert.ok(body.pos.x >= floor.a.x - 0.5 && body.pos.x <= floor.b.x + 0.5, `x out of bounds: ${body.pos.x}`);
    assert.ok(body.pos.y >= ceiling.a.y - 0.5 && body.pos.y <= floor.a.y + 0.5, `y out of bounds: ${body.pos.y}`);
  }

  assert.ok(seen.size >= 6, `expected >= 6 distinct behaviors, saw ${seen.size}: ${[...seen].join(', ')}`);
});

test('peek-edge positions ActorFrame ~60% past side edge while keeping body inside bounds', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(19);
  const brain = createBrain(rng);
  brain.forceBehavior('peek-edge');
  let body = makeBody(surfaces, 120);
  let peekFrame = null;

  for (let i = 0; i < 120 * 30; i++) {
    const frame = brain.tick(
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
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    if (frame.pose === 'peek') {
      peekFrame = frame;
      break;
    }
  }

  assert.ok(peekFrame, 'expected peek pose');
  assert.ok(body.pos.x >= 61 && body.pos.x <= 1219, `physics body must stay in bounds: ${body.pos.x}`);
  const pastLeft = peekFrame.pos.x <= 0;
  const pastRight = peekFrame.pos.x >= 1280;
  assert.ok(pastLeft || pastRight, `expected frame.pos.x past window edge for 60% peek, got ${peekFrame.pos.x}`);
});

test('wide 1920px window lets lock-in and peek-edge reach target without mid-screen timeout', () => {
  const surfaces = windowSurfaces(1920, 1080);
  const rng = mulberry32(5);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 61);
  let frame;
  for (let i = 0; i < 120 * 14; i++) {
    frame = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap({ state: 'coding', lockedIn: true }),
        body,
        surfaces,
        bounds: { w: 1920, h: 1080 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }
  assert.ok(Math.abs(body.pos.x - (1920 - 145)) <= 12, `expected lock-in near 1775, stopped at ${body.pos.x}`);
  assert.equal(frame.pose, 'type');
});

test('flee-cursor respects cooldownMs and yields instead of looping on tiny window', () => {
  const surfaces = windowSurfaces(300, 220);
  const rng = mulberry32(23);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 150);
  const cursor = { x: 150, y: 160 };

  let sawFlee = false;
  let yieldedAfterFlee = false;
  for (let i = 0; i < 120 * 3; i++) {
    const frame = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 300, h: 220 },
        cursor,
        cursorMovedMs: 5000,
        hoverMs: 3600,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    if (frame.behavior === 'flee-cursor') sawFlee = true;
    else if (sawFlee) yieldedAfterFlee = true;
  }
  assert.ok(sawFlee, 'expected flee-cursor to trigger');
  assert.ok(yieldedAfterFlee, 'expected flee-cursor to yield during its 4s cooldown instead of looping');
});

test('forced climb-wall restarts cleanly after completion and bubbleAnchor follows rotated wall body', () => {
  const surfaces = windowSurfaces(800, 600);
  const rng = mulberry32(31);
  const brain = createBrain(rng);
  brain.forceBehavior('climb-wall');
  let body = makeBody(surfaces, 739);
  let sawWallAnchor = false;
  let lastFrame;

  for (let i = 0; i < 120 * 35; i++) {
    lastFrame = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 800, h: 600 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    if (body.mode === 'wall' && lastFrame.pose === 'climb') {
      assert.ok(
        Math.abs(lastFrame.bubbleAnchor.y - (body.pos.y - 66)) < 20,
        `expected wall bubbleAnchor near body center y, got ${lastFrame.bubbleAnchor.y} vs ${body.pos.y}`
      );
      sawWallAnchor = true;
    }
  }
  assert.ok(sawWallAnchor, 'expected to climb wall');
  assert.notEqual(
    body.mode === 'ground' && lastFrame.pose === 'fall',
    true,
    'forced climb-wall must not stall in pose:fall on the floor'
  );
});

test('lock-in preempts climb-wall and tiny-window moving cursor stays in bounds', () => {
  const surfaces = windowSurfaces(300, 220);
  const rng = mulberry32(77);
  const brain = createBrain(rng);
  brain.forceBehavior('climb-wall');
  let body = makeBody(surfaces, 61);

  for (let i = 0; i < 120 * 4; i++) {
    brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 300, h: 220 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }

  brain.forceBehavior(null);
  let frame;
  for (let i = 0; i < 120 * 3; i++) {
    frame = brain.tick(
      {
        now: (480 + i) * (1000 / 120),
        snap: makeSnap({ state: 'running', lockedIn: true }),
        body,
        surfaces,
        bounds: { w: 300, h: 220 },
        cursor: { x: 150, y: 180 },
        cursorMovedMs: 100,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    assert.ok(body.pos.x >= 61 && body.pos.x <= 239);
    assert.ok(body.pos.y >= 32 && body.pos.y <= 196);
  }
  assert.equal(frame.behavior, 'lock-in');
  assert.equal(body.mode, 'ground');
});

test('tap-glass preempts lock-in when awaitingApproval is true', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(15);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 640);

  let frame;
  for (let i = 0; i <= 90; i++) {
    frame = brain.tick(
      {
        now: i * (1000 / 120),
        snap: makeSnap({ state: 'running', lockedIn: true, awaitingApproval: true }),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }
  assert.equal(frame.behavior, 'tap-glass');
  assert.equal(frame.pose, 'knock');
});

test('brain queues land events and drainEvents empties the queue', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(41);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 500);
  brain.summon({ x: 500, y: 200 });

  for (let i = 0; i < 240; i++) {
    brain.tick(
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
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }

  const events = brain.drainEvents();
  const landEv = events.find((e) => e.kind === 'land');
  assert.ok(landEv && landEv.speed > 0, `expected land event with speed > 0, got ${JSON.stringify(events)}`);
  assert.deepEqual(brain.drainEvents(), []);
});

test('startle hops only when grounded and ignores held state', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(43);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 500);

  const tickOnce = (now) => {
    brain.tick(
      {
        now,
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  };

  tickOnce(0);
  assert.equal(body.mode, 'ground');
  brain.startle();
  tickOnce(1000 / 120);
  assert.equal(body.mode, 'air');
  assert.ok(body.vel.y < 0, `expected upward velocity after startle, got ${body.vel.y}`);

  brain.setHeld({ x: 500, y: 400 });
  brain.startle();
  tickOnce(2000 / 120);
  assert.equal(body.mode, 'held');
});

test('nap starts with stretch/yawn for ~1.6s then transitions to sleep', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(55);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 500);
  const snap = makeSnap({ state: 'sleeping' });

  let sawStretch = false;
  let stretchFrames = 0;
  let lastFrame;
  for (let i = 0; i < 360; i++) {
    lastFrame = brain.tick(
      {
        now: i * (1000 / 120),
        snap,
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
    if (lastFrame.pose === 'stretch') {
      assert.equal(lastFrame.expr, 'yawn');
      sawStretch = true;
      stretchFrames++;
    }
  }
  assert.ok(sawStretch, 'expected nap to begin with stretch pose');
  assert.ok(stretchFrames >= 160 && stretchFrames <= 210, `expected ~1.6s stretch (~192 frames), got ${stretchFrames}`);
  assert.equal(lastFrame.pose, 'sleep');
  assert.equal(lastFrame.expr, 'sleep');
});

test('parked brain walks to the left park spot clear of avoidRects, alternates sit/sip, and ignores cursor hover flee', () => {
  const surfaces = windowSurfaces(1280, 800);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const expectedSpot = floor.a.x + (floor.b.x - floor.a.x) * 0.12;
  const avoidRects = [{ x: 900, y: 680, width: 340, height: 120 }];
  const rng = mulberry32(61);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 600);

  let sawSit = false;
  let sawSip = false;
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 45; i++) {
    const f = brain.tick(
      {
        now: i * (1000 * dt),
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: { x: body.pos.x, y: body.pos.y - 40 },
        cursorMovedMs: 5000,
        hoverMs: 5000,
        anchor: null,
        avoidRects,
        parked: true,
        rng,
      },
      dt
    );
    body = brain.getBody();
    assert.notEqual(f.behavior, 'flee-cursor', 'flee-cursor must be disabled while parked');
    if (f.behavior === 'park' && f.pose === 'sit') sawSit = true;
    if (f.behavior === 'park' && f.pose === 'sip') {
      sawSip = true;
      assert.equal(f.prop, 'mug');
    }
  }
  assert.ok(Math.abs(body.pos.x - expectedSpot) <= 14, `expected parked near ${expectedSpot}, got ${body.pos.x}`);
  assert.ok(sawSit && sawSip, 'expected parked brain to alternate sit and sip');
});

test('lock-in preempts park and park resumes after', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(63);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 200);
  const dt = 1 / 60;

  let t = 0;
  let frame;
  for (let i = 0; i < 60 * 3; i++) {
    t += 1000 * dt;
    frame = brain.tick(
      {
        now: t,
        snap: makeSnap(),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        parked: true,
        rng,
      },
      dt
    );
    body = brain.getBody();
  }
  assert.equal(frame.behavior, 'park');

  // Lock-in preempts within 1s
  let locked = false;
  for (let i = 0; i < 60; i++) {
    t += 1000 * dt;
    frame = brain.tick(
      {
        now: t,
        snap: makeSnap({ state: 'coding', lockedIn: true }),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        parked: true,
        rng,
      },
      dt
    );
    body = brain.getBody();
    if (frame.behavior === 'lock-in') {
      locked = true;
      break;
    }
  }
  assert.ok(locked, 'expected lock-in to preempt park');

  // Unlock -> park resumes
  let resumed = false;
  for (let i = 0; i < 60 * 2; i++) {
    t += 1000 * dt;
    frame = brain.tick(
      {
        now: t,
        snap: makeSnap({ state: 'idle', lockedIn: false }),
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        parked: true,
        rng,
      },
      dt
    );
    body = brain.getBody();
    if (frame.behavior === 'park') {
      resumed = true;
      break;
    }
  }
  assert.ok(resumed, 'expected park to resume after lock-in');
});

test('held mode clones muka.points and updates muka.facing during drags', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(71);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 400);
  const snap = makeSnap();

  const ctx = (now) => ({
    now,
    snap,
    body,
    surfaces,
    bounds: { w: 1280, h: 800 },
    cursor: null,
    cursorMovedMs: 9999,
    hoverMs: 0,
    anchor: null,
    rng,
  });

  brain.tick(ctx(0), 1 / 60);
  brain.setHeld({ x: 400, y: 300 });
  body = brain.getBody();
  const f1 = brain.tick(ctx(16), 1 / 60);
  assert.equal(f1.pose, 'held');

  // Mutating the returned frame must not corrupt internal mukaPoints on the next tick.
  f1.muka.points[0].x = -99999;
  const f2 = brain.tick(ctx(32), 1 / 60);
  assert.ok(f2.muka.points[0].x > 0, `internal mukaPoints corrupted: ${f2.muka.points[0].x}`);

  // Dragging across screen to the right flips mukaFacing to +1.
  let lastFrame = f2;
  for (let i = 1; i <= 40; i++) {
    brain.setHeld({ x: 400 + i * 15, y: 300 });
    body = brain.getBody();
    lastFrame = brain.tick(ctx(32 + i * 16), 1 / 60);
  }
  assert.equal(lastFrame.muka.facing, 1);
});

test('window transfer preempts intro/wander and returns cleanly to active brain behaviors after landing', () => {
  const surfaces = windowSurfaces(1280, 800);
  const rng = mulberry32(73);
  const brain = createBrain(rng);
  let body = makeBody(surfaces, 500);
  const snap = makeSnap({ state: 'coding', lockedIn: true });

  const step = (now) => {
    const f = brain.tick(
      {
        now,
        snap,
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: { x: 900, y: 776 },
        rng,
      },
      1 / 60
    );
    body = brain.getBody();
    return f;
  };

  brain.startIntro();
  step(0);
  assert.equal(brain.isIntroActive(), true);

  brain.startTransferDepart({ direction: 'left', durationMs: 180 });
  assert.equal(brain.isIntroActive(), false);
  assert.equal(brain.isTransferActive(), true);

  let t = 16;
  while (brain.isTransferActive() && t < 600) {
    step(t);
    t += 16;
  }
  assert.equal(brain.isTransferActive(), false);
  assert.ok(brain.drainEvents().some((e) => e.kind === 'transfer-depart-done'));

  brain.startTransferArrive({ direction: 'left', durationMs: 360 });
  while (brain.isTransferActive() && t < 1600) {
    step(t);
    t += 16;
  }
  assert.equal(brain.isTransferActive(), false);
  assert.ok(brain.drainEvents().some((e) => e.kind === 'transfer-land'));

  const resumed = step(t + 16);
  assert.equal(resumed.behavior, 'lock-in');
});

test('parkour-hop and vault-play interact with ledges, shelves, and chat obstacles cleanly', async () => {
  const { namedToSurfaces, extractObstacles } = await import('../overlay/actor/layout.ts');
  const base = windowSurfaces(1440, 900);
  const rich = {
    sidebar: { x: 40, y: 35, width: 220, height: 830 },
    editorPane: { x: 260, y: 35, width: 680, height: 830 },
    sidePane: { x: 940, y: 35, width: 480, height: 830 },
    chatInput: { x: 960, y: 780, width: 420, height: 56 },
    editorTabs: [],
    approval: false,
  };
  const surfaces = namedToSurfaces(rich, base);
  const obstacles = extractObstacles(rich, [{ x: 480, y: 780, width: 160, height: 64 }]);

  // 1) vault-play hurdles an obstacle with vault pose and emits a vault event
  const rng1 = mulberry32(31);
  const brain1 = createBrain(rng1);
  brain1.forceBehavior('vault-play');
  let body1 = makeBody(surfaces, 340);
  let sawVaultPose = false;
  let sawVaultEvent = false;
  for (let i = 0; i < 60 * 10; i++) {
    const f = brain1.tick(
      {
        now: i * (1000 / 60),
        snap: makeSnap({ stats: { affection: 80, energy: 90, xp: 0, level: 1, nextLevelXp: 100 } }),
        body: body1,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng1,
      },
      1 / 60
    );
    body1 = brain1.getBody();
    if (f.pose === 'vault') sawVaultPose = true;
    for (const ev of brain1.drainEvents()) {
      if (ev.kind === 'vault') sawVaultEvent = true;
    }
    if (sawVaultPose && sawVaultEvent) break;
  }
  assert.ok(sawVaultPose, 'expected vault-play to enter vault pose');
  assert.ok(sawVaultEvent, 'expected vault-play to emit vault actor event');

  // 2) parkour-hop climbs/hops onto elevated ledges and lands cleanly
  const rng2 = mulberry32(47);
  const brain2 = createBrain(rng2);
  brain2.forceBehavior('parkour-hop');
  let body2 = makeBody(surfaces, 180);
  let reachedLedge = false;
  let sawJump = false;
  for (let i = 0; i < 60 * 18; i++) {
    const f = brain2.tick(
      {
        now: i * (1000 / 60),
        snap: makeSnap({ stats: { affection: 80, energy: 90, xp: 0, level: 1, nextLevelXp: 100 } }),
        body: body2,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng2,
      },
      1 / 60
    );
    body2 = brain2.getBody();
    if (f.pose === 'jump') sawJump = true;
    if (body2.mode === 'ground' && body2.surfaceId?.startsWith('ledge:')) {
      reachedLedge = true;
      break;
    }
  }
  assert.ok(sawJump || reachedLedge, 'expected parkour-hop to leap onto elevated ledges');
  assert.ok(reachedLedge, `expected parkour-hop to land on a UI ledge, stayed on ${body2.surfaceId}`);
});

test('blue-crawl glides smoothly in 2D and chatbox-jump leaps between ground, roof, and chatbox', async () => {
  const { namedToSurfaces, extractObstacles } = await import('../overlay/actor/layout.ts');
  const base = windowSurfaces(1440, 900);
  const rich = {
    sidePane: { x: 940, y: 35, width: 480, height: 830 },
    chatInput: { x: 960, y: 780, width: 420, height: 56 },
    editorTabs: [],
    approval: false,
  };
  const surfaces = namedToSurfaces(rich, base);
  const obstacles = extractObstacles(rich);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const ceil = surfaces.find((s) => s.kind === 'ceiling');

  // 1) blue-crawl enters crawl mode with smooth rotated heading and can be preempted by lock-in
  const rng1 = mulberry32(101);
  const brain1 = createBrain(rng1);
  brain1.forceBehavior('blue-crawl');
  let body1 = makeBody(surfaces, 420);
  let sawCrawl = false;
  let movedUpY = false;
  for (let i = 0; i < 60 * 6; i++) {
    const f = brain1.tick(
      {
        now: i * (1000 / 60),
        snap: makeSnap({ stats: { affection: 80, energy: 90, xp: 0, level: 1, nextLevelXp: 100 } }),
        body: body1,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng1,
      },
      1 / 60
    );
    body1 = brain1.getBody();
    if (f.pose === 'crawl' && body1.mode === 'crawl') {
      sawCrawl = true;
      if (body1.pos.y < floor.a.y - 120) movedUpY = true;
    }
  }
  assert.ok(sawCrawl, 'expected blue-crawl to enter crawl pose and crawl mode');
  assert.ok(movedUpY, 'expected blue-crawl to climb freely across the interior blue zone');

  // Preempting blue-crawl with lock-in must detach cleanly and land on ground
  brain1.forceBehavior(null);
  let settledLocked = false;
  for (let i = 0; i < 60 * 4; i++) {
    const f = brain1.tick(
      {
        now: 6000 + i * (1000 / 60),
        snap: makeSnap({ state: 'coding', lockedIn: true }),
        body: body1,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng1,
      },
      1 / 60
    );
    body1 = brain1.getBody();
    if (f.behavior === 'lock-in' && body1.mode === 'ground') {
      settledLocked = true;
      break;
    }
  }
  assert.ok(settledLocked, 'lock-in must detach from blue-crawl and land cleanly');

  // 2) chatbox-jump: ground -> chatbox -> ground
  const rng2 = mulberry32(202);
  const brain2 = createBrain(rng2);
  brain2.forceBehavior('chatbox-jump');
  let body2 = makeBody(surfaces, 450);
  let landedOnChat = false;
  let jumpedBackToFloor = false;
  for (let i = 0; i < 60 * 10; i++) {
    brain2.tick(
      {
        now: i * (1000 / 60),
        snap: makeSnap({ stats: { affection: 80, energy: 90, xp: 0, level: 1, nextLevelXp: 100 } }),
        body: body2,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng2,
      },
      1 / 60
    );
    body2 = brain2.getBody();
    if (body2.mode === 'ground' && body2.surfaceId === 'ledge:chat-rim') {
      landedOnChat = true;
    } else if (landedOnChat && body2.mode === 'ground' && body2.surfaceId === 'floor') {
      jumpedBackToFloor = true;
      break;
    }
  }
  assert.ok(landedOnChat, 'expected chatbox-jump to jump from ground onto ledge:chat-rim');
  assert.ok(jumpedBackToFloor, 'expected chatbox-jump to jump smoothly back down from chatbox to floor');

  // 3) chatbox-jump from roof (ceiling) directly to chatbox
  const rng3 = mulberry32(303);
  const brain3 = createBrain(rng3);
  brain3.forceBehavior('chatbox-jump');
  let body3 = { pos: { x: 280, y: ceil.a.y }, vel: { x: 0, y: 0 }, mode: 'ceiling', surfaceId: 'ceiling', facing: 1 };
  let roofLandedChat = false;
  for (let i = 0; i < 60 * 5; i++) {
    brain3.tick(
      {
        now: i * (1000 / 60),
        snap: makeSnap({ stats: { affection: 80, energy: 90, xp: 0, level: 1, nextLevelXp: 100 } }),
        body: body3,
        surfaces,
        obstacles,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        rng: rng3,
      },
      1 / 60
    );
    body3 = brain3.getBody();
    if (body3.mode === 'ground' && body3.surfaceId === 'ledge:chat-rim') {
      roofLandedChat = true;
      break;
    }
  }
  assert.ok(roofLandedChat, 'expected big jump from roof directly onto ledge:chat-rim');
});


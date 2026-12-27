import test from 'node:test';
import assert from 'node:assert/strict';
import { flingVelocity } from '../overlay/actor/fling.ts';
import { PHYS, physicsStep, solveBallisticJump } from '../overlay/actor/physics.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { addLedges, windowSurfaces } from '../overlay/actor/surfaces.ts';

const IDLE_INPUT = { moveX: 0, run: false, climb: 0, jump: false, release: false };

test('falls and lands exactly on the floor y', () => {
  const surfaces = windowSurfaces(1280, 800);
  const floorY = surfaces.find((s) => s.kind === 'floor').a.y;
  let body = { pos: { x: 500, y: 300 }, vel: { x: 0, y: 0 }, mode: 'air', surfaceId: null, facing: 1 };
  for (let i = 0; i < 360; i++) {
    body = physicsStep(body, surfaces, IDLE_INPUT, 1 / 120);
  }
  assert.equal(body.mode, 'ground');
  assert.equal(body.pos.y, floorY);
  assert.equal(body.vel.y, 0);
});

test('walk stops at wall without climb input', () => {
  const surfaces = windowSurfaces(800, 600);
  const floor = surfaces.find((s) => s.kind === 'floor');
  let body = { pos: { x: floor.b.x - 10, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };
  for (let i = 0; i < 120; i++) {
    body = physicsStep(body, surfaces, { ...IDLE_INPUT, moveX: 1 }, 1 / 120);
  }
  assert.equal(body.mode, 'ground');
  assert.equal(body.pos.x, floor.b.x);
});

test('climbs wall to ceiling, hangs, and release goes to air', () => {
  const surfaces = windowSurfaces(800, 600);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const ceiling = surfaces.find((s) => s.kind === 'ceiling');
  let body = { pos: { x: floor.b.x, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  body = physicsStep(body, surfaces, { ...IDLE_INPUT, moveX: 1, climb: 1 }, 1 / 120);
  assert.equal(body.mode, 'wall');

  for (let i = 0; i < 1200 && body.mode === 'wall'; i++) {
    body = physicsStep(body, surfaces, { ...IDLE_INPUT, climb: 1 }, 1 / 120);
  }
  assert.equal(body.mode, 'ceiling');
  assert.equal(body.pos.y, ceiling.a.y);

  body = physicsStep(body, surfaces, { ...IDLE_INPUT, release: true }, 1 / 120);
  assert.equal(body.mode, 'air');
});

test('no tunneling at max speed (vy 2400 lands on floor)', () => {
  const surfaces = windowSurfaces(800, 600);
  const floorY = surfaces.find((s) => s.kind === 'floor').a.y;
  let body = { pos: { x: 400, y: floorY - 5 }, vel: { x: 0, y: 2400 }, mode: 'air', surfaceId: null, facing: 1 };
  body = physicsStep(body, surfaces, IDLE_INPUT, 1 / 120);
  assert.ok(body.pos.y <= floorY, `tunneled past floor: ${body.pos.y} > ${floorY}`);
  // Bounced with restitution because |vy| > 900
  assert.ok(body.vel.y < 0);
});

test('resnaps after resize when on wall or ceiling', () => {
  const big = windowSurfaces(1280, 800);
  const rightWall = big.find((s) => s.kind === 'wall-right');
  const onWall = { pos: { x: rightWall.a.x, y: 700 }, vel: { x: 0, y: 0 }, mode: 'wall', surfaceId: rightWall.id, facing: 1 };

  const small = windowSurfaces(600, 400);
  const smallRight = small.find((s) => s.kind === 'wall-right');
  const after = physicsStep(onWall, small, IDLE_INPUT, 1 / 120);
  assert.equal(after.pos.x, smallRight.a.x);
  assert.ok(after.pos.y <= smallRight.b.y && after.pos.y >= smallRight.a.y);
});

test('10,000 random physics steps always stay inside window bounds', () => {
  const surfaces = windowSurfaces(900, 600);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const ceiling = surfaces.find((s) => s.kind === 'ceiling');
  const rng = mulberry32(1337);
  let body = { pos: { x: 450, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };

  for (let i = 0; i < 10000; i++) {
    const input = {
      moveX: rng() < 0.33 ? -1 : rng() < 0.66 ? 1 : 0,
      run: rng() < 0.3,
      climb: rng() < 0.25 ? 1 : rng() < 0.4 ? -1 : 0,
      jump: rng() < 0.05,
      release: rng() < 0.04,
    };
    body = physicsStep(body, surfaces, input, 1 / 120);
    assert.ok(Number.isFinite(body.pos.x) && Number.isFinite(body.pos.y));
    assert.ok(body.pos.x >= floor.a.x && body.pos.x <= floor.b.x, `x out of bounds: ${body.pos.x}`);
    assert.ok(body.pos.y >= ceiling.a.y && body.pos.y <= floor.a.y, `y out of bounds: ${body.pos.y}`);
  }
});

test('flingVelocity computes linear velocity, caps at 2400, and returns zero for single sample', () => {
  assert.deepEqual(flingVelocity([{ t: 100, x: 50, y: 50 }]), { x: 0, y: 0 });
  assert.deepEqual(flingVelocity([]), { x: 0, y: 0 });

  const linear = flingVelocity([
    { t: 0, x: 0, y: 0 },
    { t: 50, x: 50, y: -25 },
    { t: 100, x: 100, y: -50 },
  ]);
  assert.equal(Math.round(linear.x), 1000);
  assert.equal(Math.round(linear.y), -500);

  const fast = flingVelocity([
    { t: 0, x: 0, y: 0 },
    { t: 10, x: 500, y: 0 },
  ]);
  assert.equal(Math.round(Math.hypot(fast.x, fast.y)), 2400);
  assert.equal(PHYS.GRAVITY, 2200);
});

test('flingVelocity zeroes stale paused releases and handles duplicate timestamps', () => {
  const paused = flingVelocity(
    [
      { t: 100, x: 0, y: 0 },
      { t: 150, x: 100, y: 0 },
    ],
    100,
    2400,
    500
  );
  assert.deepEqual(paused, { x: 0, y: 0 });

  const dup = flingVelocity([
    { t: 100, x: 10, y: 20 },
    { t: 100, x: 50, y: 60 },
  ]);
  assert.deepEqual(dup, { x: 0, y: 0 });

  // Window trims old samples before cutoff
  const trimmed = flingVelocity(
    [
      { t: 0, x: 0, y: 0 },
      { t: 200, x: 10, y: 0 },
      { t: 250, x: 60, y: 0 },
    ],
    100,
    2400,
    260
  );
  assert.equal(Math.round(trimmed.x), 1000);
});

test('mid-air physics preserves facing instead of flipping toward moveX', () => {
  const surfaces = windowSurfaces(1280, 800);
  const body = { pos: { x: 500, y: 300 }, vel: { x: 400, y: -200 }, mode: 'air', surfaceId: null, facing: 1 };
  const next = physicsStep(body, surfaces, { ...IDLE_INPUT, moveX: -1 }, 1 / 120);
  assert.equal(next.facing, 1);
});

test('ledges catch falling body, release drops through, and resize resnaps ceiling and held', () => {
  const base = windowSurfaces(1280, 800);
  const withLedge = addLedges(base, [{ id: 'panel', x: 300, y: 500, w: 300, h: 40 }]);
  let body = { pos: { x: 450, y: 490 }, vel: { x: 0, y: 300 }, mode: 'air', surfaceId: null, facing: 1 };
  for (let i = 0; i < 60 && body.mode === 'air'; i++) {
    body = physicsStep(body, withLedge, IDLE_INPUT, 1 / 120);
  }
  assert.equal(body.mode, 'ground');
  assert.equal(body.surfaceId, 'ledge:panel');
  assert.equal(body.pos.y, 500);

  const dropped = physicsStep(body, withLedge, { ...IDLE_INPUT, release: true }, 1 / 120);
  assert.equal(dropped.mode, 'air');

  const small = windowSurfaces(400, 300);
  const ceilBody = { pos: { x: 1100, y: 32 }, vel: { x: 0, y: 0 }, mode: 'ceiling', surfaceId: 'ceiling', facing: -1 };
  const resnappedCeil = physicsStep(ceilBody, small, IDLE_INPUT, 1 / 120);
  assert.ok(resnappedCeil.pos.x <= small.find((s) => s.kind === 'ceiling').b.x);

  const heldBody = { pos: { x: 1100, y: 700 }, vel: { x: 0, y: 0 }, mode: 'held', surfaceId: null, facing: 1 };
  const clampedHeld = physicsStep(heldBody, small, IDLE_INPUT, 1 / 120);
  assert.ok(clampedHeld.pos.x <= 400 && clampedHeld.pos.y <= 300);
});

test('air wall bounce, ceiling bonk, and hard landing report impact speed', () => {
  const s = windowSurfaces(800, 600);
  const wall = physicsStep(
    { pos: { x: 750, y: 300 }, vel: { x: 1500, y: 0 }, mode: 'air', surfaceId: null, facing: 1 },
    s,
    IDLE_INPUT,
    1 / 60
  );
  assert.equal(wall.impact?.surface, 'wall');
  assert.ok(wall.impact.speed >= 1400);

  const ceilY = s.find((x) => x.kind === 'ceiling').a.y;
  const ceil = physicsStep(
    { pos: { x: 400, y: ceilY + 2 }, vel: { x: 0, y: -1200 }, mode: 'air', surfaceId: null, facing: 1 },
    s,
    IDLE_INPUT,
    1 / 60
  );
  assert.equal(ceil.impact?.surface, 'ceiling');
  assert.ok(ceil.impact.speed >= 1000);

  const floorY = s.find((x) => x.kind === 'floor').a.y;
  const land = physicsStep(
    { pos: { x: 300, y: floorY - 5 }, vel: { x: 0, y: 600 }, mode: 'air', surfaceId: null, facing: 1 },
    s,
    IDLE_INPUT,
    1 / 60
  );
  assert.equal(land.impact?.surface, 'floor');
  assert.ok(land.impact.speed >= 600);

  const walk = physicsStep(land, s, { ...IDLE_INPUT, moveX: 1 }, 1 / 60);
  assert.equal(walk.impact, undefined);
});

test('speedMul scales ground walk speed and clamps to [0.5, 2]', () => {
  const s = windowSurfaces(800, 600);
  const floorY = s.find((x) => x.kind === 'floor').a.y;
  const base = { pos: { x: 300, y: floorY }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  const fast = physicsStep(base, s, { ...IDLE_INPUT, moveX: 1, speedMul: 1.8 }, 1);
  assert.ok(Math.abs(fast.vel.x - PHYS.WALK * 1.8) < 0.01);
  const capped = physicsStep(base, s, { ...IDLE_INPUT, moveX: 1, speedMul: 9 }, 1);
  assert.ok(Math.abs(capped.vel.x - PHYS.WALK * 2) < 0.01);
  const slow = physicsStep(base, s, { ...IDLE_INPUT, moveX: 1, speedMul: 0.1 }, 1);
  assert.ok(Math.abs(slow.vel.x - PHYS.WALK * 0.5) < 0.01);
});

test('variable jumpV, wall-slide, wall-jump, and ledge mantle behave realistically', () => {
  const base = windowSurfaces(1280, 800);
  const surfaces = addLedges(base, [{ id: 'shelf', x: 300, y: 560, w: 220, h: 16 }]);
  const floorY = base.find((x) => x.kind === 'floor').a.y;

  // Variable jumpV controls launch speed cleanly
  const lowJump = physicsStep(
    { pos: { x: 400, y: floorY }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 },
    surfaces,
    { ...IDLE_INPUT, jump: true, jumpV: 420 },
    1 / 120
  );
  assert.equal(lowJump.mode, 'air');
  assert.equal(lowJump.vel.y, -420);

  // Wall-slide descends at PHYS.WALL_SLIDE (125 px/s)
  const rightWallX = base.find((x) => x.kind === 'wall-right').a.x;
  const sliding = physicsStep(
    { pos: { x: rightWallX, y: 300 }, vel: { x: 0, y: 0 }, mode: 'wall', surfaceId: 'wall-right', facing: 1 },
    surfaces,
    { ...IDLE_INPUT, wallSlide: true },
    1 / 10
  );
  assert.equal(sliding.mode, 'wall');
  assert.ok(Math.abs(sliding.pos.y - (300 + PHYS.WALL_SLIDE * 0.1)) < 0.5);

  // Wall-jump kicks diagonally away from wall-right
  const kicked = physicsStep(
    { pos: { x: rightWallX, y: 300 }, vel: { x: 0, y: 0 }, mode: 'wall', surfaceId: 'wall-right', facing: 1 },
    surfaces,
    { ...IDLE_INPUT, jump: true },
    1 / 120
  );
  assert.equal(kicked.mode, 'air');
  assert.equal(kicked.facing, -1);
  assert.ok(kicked.vel.x < -200);
  assert.ok(kicked.vel.y <= -500);

  // Ledge mantle catches body moving into a ledge lip within MANTLE_TOL below its top
  const mantled = physicsStep(
    { pos: { x: 294, y: 576 }, vel: { x: 180, y: 40 }, mode: 'air', surfaceId: null, facing: 1 },
    surfaces,
    { ...IDLE_INPUT, moveX: 1, run: true },
    1 / 60
  );
  assert.equal(mantled.mode, 'ground');
  assert.equal(mantled.surfaceId, 'ledge:shelf');
  assert.equal(mantled.pos.y, 560);
});

test('solveBallisticJump lands cleanly from ground, roof, and blue-crawl onto chatbox with softLand', () => {
  const base = windowSurfaces(1440, 900);
  const chatRimY = 762;
  const surfaces = addLedges(base, [{ id: 'chat-rim', x: 960, y: chatRimY, w: 400, h: 12 }]);
  const floorY = base.find((s) => s.kind === 'floor').a.y;
  const ceilY = base.find((s) => s.kind === 'ceiling').a.y;

  // 1) Ground -> Chatbox big jump lands cleanly on ledge:chat-rim
  const fromGround = { x: 420, y: floorY };
  const toChat = { x: 1120, y: chatRimY };
  const arcUp = solveBallisticJump(fromGround, toChat, { ceilingY: ceilY });
  let body = { pos: { ...fromGround }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  body = physicsStep(body, surfaces, { ...IDLE_INPUT, launchVel: arcUp.vel, softLand: true }, 1 / 120);
  assert.equal(body.mode, 'air');
  for (let i = 0; i < 240 && body.mode === 'air'; i++) {
    body = physicsStep(body, surfaces, { ...IDLE_INPUT, softLand: true }, 1 / 120);
  }
  assert.equal(body.mode, 'ground');
  assert.equal(body.surfaceId, 'ledge:chat-rim');
  assert.ok(Math.abs(body.pos.x - toChat.x) < 16, `expected landing near ${toChat.x}, got ${body.pos.x}`);

  // 2) Roof (ceiling) -> Chatbox big jump sticks cushioned landing without violent bounce
  const fromRoof = { x: 300, y: ceilY };
  const arcRoof = solveBallisticJump(fromRoof, toChat, { ceilingY: ceilY, clearance: 42 });
  let roofBody = { pos: { ...fromRoof }, vel: { x: 0, y: 0 }, mode: 'ceiling', surfaceId: 'ceiling', facing: 1 };
  roofBody = physicsStep(roofBody, surfaces, { ...IDLE_INPUT, launchVel: arcRoof.vel, softLand: true }, 1 / 120);
  for (let i = 0; i < 240 && roofBody.mode === 'air'; i++) {
    roofBody = physicsStep(roofBody, surfaces, { ...IDLE_INPUT, softLand: true }, 1 / 120);
  }
  assert.equal(roofBody.mode, 'ground');
  assert.equal(roofBody.surfaceId, 'ledge:chat-rim');

  // 3) Blue-zone crawl steers smoothly in 2D without gravity and launches cleanly via launchVel
  let crawlBody = { pos: { x: 400, y: floorY }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  crawlBody = physicsStep(
    crawlBody,
    surfaces,
    { ...IDLE_INPUT, attachCrawl: true, crawlVel: { x: 80, y: -70 } },
    1 / 60
  );
  assert.equal(crawlBody.mode, 'crawl');
  const startY = crawlBody.pos.y;
  for (let i = 0; i < 30; i++) {
    crawlBody = physicsStep(crawlBody, surfaces, { ...IDLE_INPUT, crawlVel: { x: 80, y: -70 } }, 1 / 60);
  }
  assert.equal(crawlBody.mode, 'crawl');
  assert.ok(crawlBody.pos.y < startY - 10, 'crawl must move freely upward on blue zone without falling');
  assert.ok(crawlBody.pos.x > 410, 'crawl must steer smoothly in X');

  // 4) Stepping off the left edge of a ledge must fall cleanly to floor without re-snagging the lip
  let edgeBody = { pos: { x: 964, y: chatRimY }, vel: { x: -54, y: 0 }, mode: 'ground', surfaceId: 'ledge:chat-rim', facing: -1 };
  for (let i = 0; i < 180; i++) {
    edgeBody = physicsStep(edgeBody, surfaces, { ...IDLE_INPUT, moveX: -1 }, 1 / 120);
  }
  assert.equal(edgeBody.mode, 'ground');
  assert.equal(edgeBody.surfaceId, 'floor', `stepping off ledge lip must reach floor, stuck on ${edgeBody.surfaceId} at x=${edgeBody.pos.x}`);
  assert.ok(edgeBody.pos.x < 940, `expected to move cleanly past left edge, got x=${edgeBody.pos.x}`);

  // 5) Jumping down from the far-right side of chat-rim to floor left with dropThroughLedges lands on floor
  const farRightOnChat = { x: 1320, y: chatRimY };
  const floorLeft = { x: 840, y: floorY };
  const downArc = solveBallisticJump(farRightOnChat, floorLeft, { ceilingY: ceilY, clearance: 64 });
  let downBody = { pos: { ...farRightOnChat }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'ledge:chat-rim', facing: -1 };
  downBody = physicsStep(downBody, surfaces, { ...IDLE_INPUT, launchVel: downArc.vel, softLand: true, dropThroughLedges: true }, 1 / 120);
  for (let i = 0; i < 240 && downBody.mode === 'air'; i++) {
    downBody = physicsStep(downBody, surfaces, { ...IDLE_INPUT, softLand: true, dropThroughLedges: true }, 1 / 120);
  }
  assert.equal(downBody.mode, 'ground');
  assert.equal(downBody.surfaceId, 'floor', `jump down from far side of chatbox must reach floor, hit ${downBody.surfaceId}`);
});


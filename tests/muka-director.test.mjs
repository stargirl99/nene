import test from 'node:test';
import assert from 'node:assert/strict';
import { createMukaDirector } from '../overlay/actor/muka-director.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

function makeCtx(overrides = {}) {
  const surfaces = windowSurfaces(1280, 800);
  const floor = surfaces.find((s) => s.kind === 'floor');
  return {
    now: 0,
    snap: {
      now: 0,
      state: 'idle',
      lockedIn: false,
      detail: '',
      reasoning: '',
      tool: '',
      reaction: null,
      stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
    },
    body: { pos: { x: 500, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 },
    surfaces,
    bounds: { w: 1280, h: 800 },
    cursor: null,
    cursorMovedMs: 9999,
    hoverMs: 0,
    anchor: null,
    rng: () => 0.1,
    ...overrides,
  };
}

test('spin preempts chase and expires after 900ms', () => {
  const dir = createMukaDirector(() => 0.5);
  const nene = { pose: 'stand', behavior: 'wander', pos: { x: 500, y: 776 } };
  const head = { x: 460, y: 772 };

  const chaseCtx = makeCtx({
    cursor: { x: 700, y: 740 },
    muka: { cardRect: null, cardId: null, shake: true, leafAt: null },
  });
  const c1 = dir.step(chaseCtx, nene, head, 1000);
  assert.equal(c1.reason, 'chase');
  assert.equal(c1.mode, 'target');

  dir.requestSpin(1100);
  const s1 = dir.step(chaseCtx, nene, head, 1200);
  assert.equal(s1.reason, 'spin');
  assert.equal(s1.mode, 'spin');
  assert.deepEqual(s1.target, head);

  // After 900ms (at 2100ms), spin expires and chase resumes
  const after = dir.step(chaseCtx, nene, head, 2100);
  assert.equal(after.reason, 'chase');
});

test('chase only triggers near the floor and clamps target y', () => {
  const dir = createMukaDirector(() => 0.5);
  const nene = { pose: 'stand', behavior: 'wander', pos: { x: 500, y: 776 } };
  const head = { x: 460, y: 772 };
  const floorY = windowSurfaces(1280, 800).find((s) => s.kind === 'floor').a.y;

  // High cursor -> ignored
  const high = dir.step(
    makeCtx({ cursor: { x: 700, y: 200 }, muka: { cardRect: null, cardId: null, shake: true, leafAt: null } }),
    nene,
    head,
    1000
  );
  assert.equal(high.reason, 'default');

  // Near floor -> clamps y into [floorY - 60, floorY - 4]
  const low = dir.step(
    makeCtx({ cursor: { x: 700, y: floorY - 120 }, muka: { cardRect: null, cardId: null, shake: true, leafAt: null } }),
    nene,
    head,
    1100
  );
  assert.equal(low.reason, 'chase');
  assert.equal(low.target.x, 700);
  assert.ok(low.target.y >= floorY - 60 && low.target.y <= floorY - 4);
});

test('munch emits muka-munched exactly once after reaching the leaf', () => {
  const dir = createMukaDirector(() => 0.5);
  const nene = { pose: 'stand', behavior: 'wander', pos: { x: 500, y: 776 } };
  const leafAt = { x: 580, y: 770 };
  const ctx = makeCtx({ muka: { cardRect: null, cardId: null, shake: false, leafAt } });

  // Approaching leaf
  const r1 = dir.step(ctx, nene, { x: 520, y: 770 }, 1000);
  assert.equal(r1.reason, 'munch');
  assert.deepEqual(r1.target, leafAt);
  assert.deepEqual(dir.drainEvents(), []);

  // Reaches within 10px at t=2000
  dir.step(ctx, nene, { x: 575, y: 770 }, 2000);
  assert.deepEqual(dir.drainEvents(), []);

  // Still holding at 3500ms (< 2000ms)
  dir.step(ctx, nene, { x: 579, y: 770 }, 3500);
  assert.deepEqual(dir.drainEvents(), []);

  // At 4050ms (>= 2000ms) emits once
  dir.step(ctx, nene, { x: 580, y: 770 }, 4050);
  assert.deepEqual(dir.drainEvents(), [{ kind: 'muka-munched' }]);

  // Subsequent ticks do not re-emit for the same leaf
  dir.step(ctx, nene, { x: 580, y: 770 }, 5000);
  assert.deepEqual(dir.drainEvents(), []);
});

test('nudge requires >= 60s of nap and emits muka-nudge', () => {
  const dir = createMukaDirector(() => 0.1);
  const ctx = makeCtx({ snap: { ...makeCtx().snap, state: 'sleeping' } });
  const nene = { pose: 'sleep', behavior: 'nap', pos: { x: 500, y: 776 } };
  const head = { x: 460, y: 772 };

  const early = dir.step(ctx, nene, head, 1000);
  assert.equal(early.reason, 'default');
  const mid = dir.step(ctx, nene, head, 50000);
  assert.equal(mid.reason, 'default');

  const nudged = dir.step(ctx, nene, head, 62000);
  assert.equal(nudged.reason, 'nudge');
  assert.equal(nudged.mode, 'nudge');
  assert.deepEqual(dir.drainEvents(), [{ kind: 'muka-nudge' }]);

  // Expires after 2400ms
  const done = dir.step(ctx, nene, head, 65000);
  assert.equal(done.reason, 'default');
});

test('inspect and nap-card abort when nene starts walking', () => {
  // Inspect test
  const dir1 = createMukaDirector(() => 0.1);
  const cardRect = { x: 900, y: 120, width: 280, height: 100 };
  const lockedCtx = makeCtx({
    snap: { ...makeCtx().snap, state: 'coding', lockedIn: true },
    muka: { cardRect, cardId: 'c1', shake: false, leafAt: null },
  });
  const insp = dir1.step(lockedCtx, { pose: 'type', behavior: 'lock-in', pos: { x: 500, y: 776 } }, { x: 460, y: 772 }, 1000);
  assert.equal(insp.reason, 'inspect');
  assert.equal(insp.mode, 'target');
  assert.deepEqual(insp.target, { x: cardRect.x + 24, y: cardRect.y - 11 });

  const abortedInsp = dir1.step(lockedCtx, { pose: 'walk', behavior: 'lock-in', pos: { x: 520, y: 776 } }, { x: 460, y: 772 }, 1500);
  assert.equal(abortedInsp.reason, 'default');

  // Nap-card test (roll 0.1 < 0.25 after 20s typing)
  const dir2 = createMukaDirector(() => 0.1);
  // First step consumes inspect on c2; let inspect expire by t=5000, then at t=21000 nap-card triggers
  dir2.step(lockedCtx, { pose: 'type', behavior: 'lock-in', pos: { x: 500, y: 776 } }, { x: 460, y: 772 }, 1000);
  const napCard = dir2.step(lockedCtx, { pose: 'type', behavior: 'lock-in', pos: { x: 500, y: 776 } }, { x: 460, y: 772 }, 22000);
  assert.equal(napCard.reason, 'nap-card');
  assert.equal(napCard.mode, 'curl');
  assert.deepEqual(napCard.target, { x: cardRect.x + cardRect.width / 2, y: cardRect.y - 11 });

  const abortedNap = dir2.step(lockedCtx, { pose: 'run', behavior: 'lock-in', pos: { x: 520, y: 776 } }, { x: 460, y: 772 }, 23000);
  assert.equal(abortedNap.reason, 'default');
});

test('default follows mukaModeForState', () => {
  const dir = createMukaDirector(() => 0.9);
  const head = { x: 460, y: 772 };
  const thinking = dir.step(
    makeCtx({ snap: { ...makeCtx().snap, state: 'thinking', lockedIn: true } }),
    { pose: 'think', behavior: 'lock-in', pos: { x: 500, y: 776 } },
    head,
    1000
  );
  assert.deepEqual(thinking, { mode: 'head', target: null, reason: 'default' });
});

test('toy chase triggers bat reflex with cooldown and is preempted immediately by lockedIn', () => {
  const dir = createMukaDirector(() => 0.5);
  const nene = { pose: 'stand', behavior: 'wander', pos: { x: 500, y: 776 } };
  const toyAt = { x: 600, y: 760 };

  // Chasing distant toy -> reason: 'toy', no bat event yet
  const far = dir.step(
    makeCtx({ muka: { cardRect: null, cardId: null, shake: false, leafAt: null, toyAt } }),
    nene,
    { x: 520, y: 760 },
    1000
  );
  assert.equal(far.reason, 'toy');
  assert.equal(far.mode, 'target');
  assert.deepEqual(dir.drainEvents(), []);

  // Reaches within 20px -> emits muka-toy-bat once, respects 450ms cooldown
  dir.step(
    makeCtx({ muka: { cardRect: null, cardId: null, shake: false, leafAt: null, toyAt } }),
    nene,
    { x: 590, y: 760 },
    1100
  );
  assert.deepEqual(dir.drainEvents(), [{ kind: 'muka-toy-bat' }]);

  dir.step(
    makeCtx({ muka: { cardRect: null, cardId: null, shake: false, leafAt: null, toyAt } }),
    nene,
    { x: 590, y: 760 },
    1300
  );
  assert.deepEqual(dir.drainEvents(), []);

  // LockedIn immediately preempts toy chase
  const locked = dir.step(
    makeCtx({
      snap: { ...makeCtx().snap, state: 'coding', lockedIn: true },
      muka: { cardRect: null, cardId: null, shake: false, leafAt: null, toyAt },
    }),
    { pose: 'type', behavior: 'lock-in', pos: { x: 500, y: 776 } },
    { x: 590, y: 760 },
    1600
  );
  assert.equal(locked.reason, 'default');
  assert.deepEqual(dir.drainEvents(), []);
});

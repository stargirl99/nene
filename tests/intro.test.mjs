import test from 'node:test';
import assert from 'node:assert/strict';

import { createBrain } from '../overlay/actor/brain.ts';
import { INTRO_GREET_LINES, INTRO_PEEK_LINES } from '../overlay/actor/intro.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

function makeSnap(overrides = {}) {
  return {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'hanging out',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 75, energy: 85, xp: 10, level: 2, nextLevelXp: 100 },
    ...overrides,
  };
}

test('session intro progresses peek -> vault -> land -> greet and hands off grounded clear of chatInput', () => {
  const rng = mulberry32(42);
  const brain = createBrain(rng);
  const bounds = { w: 1440, h: 900 };
  const surfaces = windowSurfaces(bounds.w, bounds.h);
  const avoidRects = [{ x: 1000, y: 740, width: 440, height: 160 }];
  const snap = makeSnap();

  brain.startIntro();
  assert.equal(brain.isIntroActive(), true);

  const phases = [];
  let minPeekX = Infinity;
  let maxVaultRise = Infinity;
  let landPos = null;
  let firstHandoffPos = null;
  let simMs = 0;

  for (let i = 0; i < 360; i++) {
    const dt = 1 / 60;
    simMs += dt * 1000;
    const frame = brain.tick(
      {
        now: simMs,
        snap,
        body: brain.getBody(),
        surfaces,
        bounds,
        cursor: null,
        cursorMovedMs: 10_000,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        rng,
      },
      dt
    );

    if (frame.introPhase) {
      if (phases[phases.length - 1] !== frame.introPhase) {
        phases.push(frame.introPhase);
      }
      if (frame.introPhase === 'peek') {
        minPeekX = Math.min(minPeekX, frame.pos.x);
      }
      if (frame.introPhase === 'vault') {
        maxVaultRise = Math.min(maxVaultRise, frame.pos.y);
      }
      if (frame.introPhase === 'land') {
        landPos = { ...frame.pos };
      }
    } else if (!firstHandoffPos) {
      firstHandoffPos = { ...frame.pos };
      break;
    }
  }

  assert.deepEqual(phases, ['peek', 'vault', 'land', 'greet']);
  assert.equal(brain.isIntroActive(), false);
  assert.ok(minPeekX < 40, `expected peek to start tucked at left edge, got x=${minPeekX}`);
  assert.ok(maxVaultRise < 350, `expected vault to arc from upper wall, got y=${maxVaultRise}`);
  const floor = surfaces.find((s) => s.kind === 'floor');
  assert.ok(landPos, 'expected landing frame');
  assert.ok(landPos.x < 940, `expected landing clear of chatInput, got x=${landPos.x}`);
  assert.equal(Math.round(landPos.y), Math.round(floor.a.y));
  assert.ok(firstHandoffPos, 'expected smooth handoff to normal brain');
  assert.ok(
    Math.hypot(firstHandoffPos.x - landPos.x, firstHandoffPos.y - landPos.y) < 12,
    'handoff must not teleport from landing spot'
  );
  assert.equal(brain.getBody().mode, 'ground');
});

test('intro fast-paths when lockedIn and cancels immediately on grab', () => {
  const rng = mulberry32(7);
  const brain = createBrain(rng);
  const bounds = { w: 1280, h: 800 };
  const surfaces = windowSurfaces(bounds.w, bounds.h);
  const lockedSnap = makeSnap({ state: 'thinking', lockedIn: true });

  brain.startIntro({ fast: true });
  const phases = [];
  let simMs = 0;
  for (let i = 0; i < 160; i++) {
    const dt = 1 / 60;
    simMs += dt * 1000;
    const frame = brain.tick(
      {
        now: simMs,
        snap: lockedSnap,
        body: brain.getBody(),
        surfaces,
        bounds,
        cursor: null,
        cursorMovedMs: 10_000,
        hoverMs: 0,
        anchor: { x: 800, y: bounds.h - 2 },
        rng,
      },
      dt
    );
    if (frame.introPhase && phases[phases.length - 1] !== frame.introPhase) {
      phases.push(frame.introPhase);
    }
    if (!brain.isIntroActive()) break;
  }

  assert.deepEqual(phases, ['peek', 'vault', 'land'], 'lockedIn intro should skip idle greet');
  assert.equal(brain.isIntroActive(), false);

  // Grabbing mid-intro cancels immediately
  brain.startIntro();
  assert.equal(brain.isIntroActive(), true);
  brain.setHeld({ x: 300, y: 300 });
  assert.equal(brain.isIntroActive(), false);
});

test('intro copy lines stay lowercase and concise', () => {
  for (const line of [...INTRO_PEEK_LINES, ...INTRO_GREET_LINES]) {
    assert.equal(line, line.toLowerCase());
    assert.ok(line.length > 0 && line.length <= 36);
  }
});

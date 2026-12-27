import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import {
  chooseAnchor,
  computeCrawlZone,
  createLayoutMemory,
  extractObstacles,
  namedToSurfaces,
  resolveEffectiveLayout,
} from '../overlay/actor/layout.ts';
import { physicsStep } from '../overlay/actor/physics.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

const sampleNamed = {
  chatInput: { x: 1400, y: 910, width: 490, height: 42 },
  sidePane: { x: 1386, y: 35, width: 534, height: 975 },
  terminal: { x: 416, y: 730, width: 960, height: 280 },
  editorTabs: [
    { label: 'package.json', rect: { x: 416, y: 35, width: 136, height: 30 } },
    { label: 'Diff: animator.ts (Resolved) (animator.ts), preview', rect: { x: 552, y: 35, width: 210, height: 30 } },
  ],
  approval: false,
};

test('namedToSurfaces adds ledges for terminal and editorTabs, wall for sidePane, and keeps chatInput clear', () => {
  const base = windowSurfaces(1920, 1032);
  const all = namedToSurfaces(sampleNamed, base);

  const ids = all.map((s) => s.id);
  assert.ok(!ids.includes('ledge:chatInput'), 'chatInput must stay clear of ledges so Nene does not block typing');
  assert.ok(ids.includes('ledge:terminal'));
  assert.ok(ids.includes('ledge:tab:package.json'));
  assert.ok(ids.includes('wall:sidePane'));

  // Outer window wall-right remains first wall-right so physics window bounds stay intact
  const firstRight = all.find((s) => s.kind === 'wall-right');
  assert.equal(firstRight.id, 'wall-right');
});

test('chooseAnchor picks contextual anchor for running, coding, post-stop idle, and thinking', () => {
  // running -> top of terminal at 70% width
  const runAnchor = chooseAnchor('running', sampleNamed, null);
  assert.deepEqual(runAnchor, { x: 416 + 960 * 0.7, y: 730 });

  // coding with lastWork.file -> matching editorTab basename
  const codeAnchor = chooseAnchor('coding', sampleNamed, { file: 'overlay/render/three/animator.ts' });
  assert.deepEqual(codeAnchor, { x: 552 + 105, y: 35 });

  // idle within 60s of stop -> stands politely beside chatInput (left of x=1400) rather than blocking it
  const idleRecent = chooseAnchor('idle', sampleNamed, null, { sinceStopMs: 12_000 });
  assert.ok(idleRecent && idleRecent.x < 1400 && idleRecent.x >= 80);

  // idle after 60s -> null
  assert.equal(chooseAnchor('idle', sampleNamed, null, { sinceStopMs: 90_000 }), null);

  // thinking -> politely beside sidePane when room on left
  const thinkAnchor = chooseAnchor('thinking', sampleNamed, null);
  assert.ok(thinkAnchor && thinkAnchor.x < 1386 && thinkAnchor.x >= 80 && thinkAnchor.y >= 35);

  // reading / unknown -> null
  assert.equal(chooseAnchor('reading', sampleNamed, null), null);
});

test('createLayoutMemory drops ledges missing for 2 consecutive scans and clears approval immediately', () => {
  const mem = createLayoutMemory();

  const s1 = mem({ ...sampleNamed, approval: true });
  assert.ok(s1.terminal);
  assert.equal(s1.approval, true);

  // Missing for 1 scan -> terminal still retained, approval immediately false
  const s2 = mem({ ...sampleNamed, terminal: undefined, approval: false });
  assert.ok(s2.terminal, 'should retain region missing for only 1 scan');
  assert.equal(s2.approval, false, 'approval must not linger when absent');

  // Missing for 2 consecutive scans -> terminal dropped
  const s3 = mem({ ...sampleNamed, terminal: undefined, approval: false });
  assert.equal(s3.terminal, undefined, 'must drop region missing for 2 consecutive scans');
});

test('chooseAnchor matches calibrated editor fallback and avoids substring collisions like types.ts vs renderer-types.ts', () => {
  const calibrated = {
    editorTabs: [{ label: 'editor', rect: { x: 300, y: 36, width: 600, height: 30 } }],
    approval: false,
  };
  const calAnchor = chooseAnchor('coding', calibrated, { file: 'overlay/shimeji.ts' });
  assert.deepEqual(calAnchor, { x: 600, y: 36 });

  const collisionTabs = {
    editorTabs: [
      { label: 'renderer-types.ts', rect: { x: 300, y: 36, width: 160, height: 30 } },
      { label: 'types.ts', rect: { x: 460, y: 36, width: 130, height: 30 } },
    ],
    approval: false,
  };
  const exact = chooseAnchor('coding', collisionTabs, { file: 'overlay/actor/types.ts' });
  assert.deepEqual(exact, { x: 460 + 65, y: 36 });
});

test('createLayoutMemory keeps duplicate tab filenames distinct and resets miss count on reappearance', () => {
  const mem = createLayoutMemory();
  const dupTabs = [
    { label: 'progress.md', rect: { x: 400, y: 35, width: 150, height: 30 } },
    { label: 'progress.md', rect: { x: 600, y: 35, width: 150, height: 30 } },
  ];
  const s1 = mem({ editorTabs: dupTabs, approval: false });
  assert.equal(s1.editorTabs.length, 2);

  // Miss 1 scan then reappear -> must still keep both
  mem({ editorTabs: [], approval: false });
  const s3 = mem({ editorTabs: dupTabs, approval: false });
  assert.equal(s3.editorTabs.length, 2);
});

test('resolveEffectiveLayout falls back after 10s of visible silence and fills missing regions', () => {
  const win = { x: 0, y: 0, width: 1000, height: 800 };
  const calib = {
    chatInput: { x: 0.7, y: 0.9, w: 0.25, h: 0.05 },
    terminal: { x: 0.2, y: 0.7, w: 0.5, h: 0.25 },
  };
  // Only 3s since visible, no UIA yet -> null (give UIA time to scan)
  assert.equal(
    resolveEffectiveLayout({
      uiaLayout: null,
      calibratedLayout: calib,
      win,
      now: 13_000,
      lastUiaMatchAt: 0,
      firstVisibleAt: 10_000,
    }),
    null
  );
  // 11s since visible, still no UIA -> calibrated fallback engages
  const fb = resolveEffectiveLayout({
    uiaLayout: null,
    calibratedLayout: calib,
    win,
    now: 21_000,
    lastUiaMatchAt: 0,
    firstVisibleAt: 10_000,
  });
  assert.ok(fb?.chatInput && fb?.terminal);

  // Partial UIA match (only sidePane) after 11s -> merges calibrated terminal/chatInput
  const merged = resolveEffectiveLayout({
    uiaLayout: { sidePane: { x: 720, y: 32, width: 280, height: 740 }, editorTabs: [], approval: false },
    calibratedLayout: calib,
    win,
    now: 21_000,
    lastUiaMatchAt: 20_500,
    firstVisibleAt: 10_000,
  });
  assert.ok(merged?.sidePane && merged?.chatInput && merged?.terminal);
});

test('physics allows climbing interior wall:sidePane and brain reaches high terminal ledge anchor', () => {
  const base = windowSurfaces(1280, 800);
  const named = {
    chatInput: { x: 920, y: 710, width: 320, height: 40 },
    sidePane: { x: 900, y: 32, width: 380, height: 744 },
    terminal: { x: 200, y: 580, width: 680, height: 196 },
    editorTabs: [],
    approval: false,
  };
  const surfaces = namedToSurfaces(named, base);

  // Can attach and climb interior wall:sidePane
  const atSidePane = { pos: { x: 900, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  const climbed = physicsStep(atSidePane, surfaces, { moveX: 1, run: false, climb: 1, jump: false, release: false }, 1 / 120);
  assert.equal(climbed.mode, 'wall');
  assert.equal(climbed.surfaceId, 'wall:sidePane');

  // Brain lock-in reaches elevated terminal ledge (y = 580) from floor (y = 776)
  const rng = mulberry32(7);
  const brain = createBrain(rng);
  let body = { pos: { x: 750, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  const anchor = chooseAnchor('running', named, null);
  const snap = {
    now: 0,
    state: 'running',
    lockedIn: true,
    detail: 'running tests',
    reasoning: '',
    tool: 'run_command',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };
  for (let i = 0; i < 120 * 10; i++) {
    brain.tick(
      {
        now: i * (1000 / 120),
        snap,
        body,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor,
        rng,
      },
      1 / 120
    );
    body = brain.getBody();
  }
  assert.equal(body.mode, 'ground');
  assert.equal(body.surfaceId, 'ledge:terminal', `expected to reach ledge:terminal, ended on ${body.surfaceId} at (${body.pos.x}, ${body.pos.y})`);

  // Idle Nene standing over chatInput politely sidesteps clear of the prompt area
  const idleSnap = { ...snap, state: 'idle', lockedIn: false };
  const brain2 = createBrain(mulberry32(9));
  let body2 = { pos: { x: 1080, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  const avoidRects = [{ x: 904, y: 694, width: 352, height: 88 }];
  for (let i = 0; i < 120 * 5; i++) {
    brain2.tick(
      {
        now: i * (1000 / 120),
        snap: idleSnap,
        body: body2,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        rng,
      },
      1 / 120
    );
    body2 = brain2.getBody();
  }
  assert.ok(body2.pos.x < 904, `expected Nene to sidestep clear of chatInput (< 904), ended at ${body2.pos.x}`);

  // Sleeping Nene starting inside chatInput steps clear once and stays calmly asleep without oscillating
  const sleepSnap = { ...snap, state: 'sleeping', lockedIn: false };
  const brain3 = createBrain(mulberry32(13));
  let body3 = { pos: { x: 1120, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  let sleepFlips = 0;
  let lastSleepFacing = body3.facing;
  let lastSleepFrame;
  for (let i = 0; i < 120 * 10; i++) {
    lastSleepFrame = brain3.tick(
      {
        now: i * (1000 / 120),
        snap: sleepSnap,
        body: body3,
        surfaces,
        bounds: { w: 1280, h: 800 },
        cursor: { x: body3.pos.x, y: body3.pos.y - 40 },
        cursorMovedMs: 5000,
        hoverMs: 3000,
        anchor: null,
        avoidRects,
        rng,
      },
      1 / 120
    );
    body3 = brain3.getBody();
    if (body3.facing !== lastSleepFacing) {
      sleepFlips++;
      lastSleepFacing = body3.facing;
    }
  }
  assert.ok(body3.pos.x < 904, `expected sleeping Nene clear of chatInput (< 904), got ${body3.pos.x}`);
  assert.equal(lastSleepFrame.pose, 'sleep');
  assert.ok(sleepFlips <= 2, `expected calm sleep without oscillation, got ${sleepFlips} flips`);
});

test('brain does not oscillate left-right when sidePane has a floor gap or mid-air thinking anchor', () => {
  const base = windowSurfaces(1280, 800);
  const gapNamed = {
    chatInput: { x: 920, y: 710, width: 320, height: 40 },
    sidePane: { x: 900, y: 35, width: 380, height: 720 }, // 21px above floor (776)
    terminal: { x: 200, y: 580, width: 680, height: 175 },
    editorTabs: [],
    approval: false,
  };
  const surfaces = namedToSurfaces(gapNamed, base);
  const baseSnap = {
    now: 0,
    detail: '',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };

  for (const state of ['thinking', 'running']) {
    const rng = mulberry32(7);
    const brain = createBrain(rng);
    let body = { pos: { x: 700, y: 776 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: -1 };
    let flips = 0;
    let lastFacing = body.facing;
    const snap = { ...baseSnap, state, lockedIn: true };
    const anchor = chooseAnchor(state, gapNamed, null);

    for (let i = 0; i < 120 * 8; i++) {
      brain.tick(
        {
          now: i * (1000 / 120),
          snap,
          body,
          surfaces,
          bounds: { w: 1280, h: 800 },
          cursor: null,
          cursorMovedMs: 9999,
          hoverMs: 0,
          anchor,
          rng,
        },
        1 / 120
      );
      body = brain.getBody();
      if (body.facing !== lastFacing) {
        flips++;
        lastFacing = body.facing;
      }
    }
    assert.ok(flips <= 4, `expected <= 4 direction flips for ${state}, got ${flips}`);
  }
});

test('peek-input stands outside the chat box, leaning toward it', () => {
  const surfaces = windowSurfaces(1440, 900);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const avoidRects = [{ x: 1000, y: 740, width: 440, height: 160 }];
  const rng = mulberry32(7);
  const brain = createBrain(rng);
  let body = { pos: { x: 820, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: -1 };
  const snap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'idle',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };

  let sawPeekLean = false;
  let sawFocused = false;
  let sawHappy = false;
  for (let i = 0; i < 60 * 20; i++) {
    const frame = brain.tick(
      {
        now: i * (1000 / 60),
        snap,
        body,
        surfaces,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        typingHint: true,
        rng,
      },
      1 / 60
    );
    body = brain.getBody();
    // Feet must never enter avoidRects
    assert.ok(body.pos.x < 1000, `feet entered chat box avoidRect at x=${body.pos.x}`);
    if (frame.behavior === 'peek-input' && frame.pose === 'lean') {
      sawPeekLean = true;
      assert.equal(frame.facing, 1, 'expected Nene to face right toward the chat box while leaning');
      if (frame.expr === 'focused') sawFocused = true;
      if (frame.expr === 'happy') sawHappy = true;
    }
  }
  assert.ok(sawPeekLean, 'expected peek-input with lean pose');
  assert.ok(sawFocused && sawHappy, 'expected focused for first 3s then happy');
});

test('peek-input ends within 1.5s after typingHint drops and yields to lock-in', () => {
  const surfaces = windowSurfaces(1440, 900);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const avoidRects = [{ x: 1000, y: 740, width: 440, height: 160 }];
  const rng = mulberry32(7);
  const brain = createBrain(rng);
  let body = { pos: { x: 880, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };
  const idleSnap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'idle',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };

  // Trigger peek-input
  let t = 0;
  let entered = false;
  for (let i = 0; i < 60 * 12; i++) {
    t = i * (1000 / 60);
    const f = brain.tick(
      {
        now: t,
        snap: idleSnap,
        body,
        surfaces,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        typingHint: true,
        rng,
      },
      1 / 60
    );
    body = brain.getBody();
    if (f.behavior === 'peek-input' && f.pose === 'lean') {
      entered = true;
      break;
    }
  }
  assert.ok(entered, 'expected to enter peek-input lean');

  // Drop typingHint -> must leave peek-input within 1.5s (<= 95 frames at 60Hz)
  let exited = false;
  for (let i = 1; i <= 100; i++) {
    t += 1000 / 60;
    const f = brain.tick(
      {
        now: t,
        snap: idleSnap,
        body,
        surfaces,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        typingHint: false,
        rng,
      },
      1 / 60
    );
    body = brain.getBody();
    if (f.behavior !== 'peek-input') {
      exited = true;
      break;
    }
  }
  assert.ok(exited, 'expected peek-input to end within 1.5s after typingHint drops');

  // Re-enter via forceBehavior and verify lock-in preempts immediately
  const brain2 = createBrain(mulberry32(7));
  let body2 = { pos: { x: 910, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: 1 };
  let inPeek = false;
  for (let i = 0; i < 60 * 10; i++) {
    const f = brain2.tick(
      {
        now: i * (1000 / 60),
        snap: idleSnap,
        body: body2,
        surfaces,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        typingHint: true,
        rng: mulberry32(7),
      },
      1 / 60
    );
    body2 = brain2.getBody();
    if (f.behavior === 'peek-input') {
      inPeek = true;
      break;
    }
  }
  assert.ok(inPeek);
  let locked = false;
  for (let i = 0; i < 60; i++) {
    const f = brain2.tick(
      {
        now: 12000 + i * (1000 / 60),
        snap: { ...idleSnap, state: 'coding', lockedIn: true },
        body: body2,
        surfaces,
        bounds: { w: 1440, h: 900 },
        cursor: null,
        cursorMovedMs: 9999,
        hoverMs: 0,
        anchor: null,
        avoidRects,
        typingHint: true,
        rng: mulberry32(7),
      },
      1 / 60
    );
    body2 = brain2.getBody();
    if (f.behavior === 'lock-in') {
      locked = true;
      break;
    }
  }
  assert.ok(locked, 'expected lock-in to preempt peek-input within 1s');
});

test('chooseAnchor handles repeated lookups and regex-special filenames consistently', () => {
  const named = {
    editorTabs: [
      { label: 'Diff: app+v2[1].ts (app+v2[1].ts)', rect: { x: 200, y: 36, width: 180, height: 30 } },
      { label: 'other.ts', rect: { x: 400, y: 36, width: 100, height: 30 } },
    ],
    approval: false,
  };
  const first = chooseAnchor('coding', named, { file: 'src/app+v2[1].ts' });
  const second = chooseAnchor('coding', named, { file: 'src/app+v2[1].ts' });
  assert.deepEqual(first, { x: 290, y: 36 });
  assert.deepEqual(second, first);
});

test('namedToSurfaces and computeCrawlZone auto-detect solid perimeter + chatbox and blue interior crawl zone', () => {
  const base = windowSurfaces(1920, 1032);
  const rich = {
    sidebar: { x: 48, y: 35, width: 230, height: 970 },
    editorPane: { x: 278, y: 35, width: 880, height: 970 },
    sidePane: { x: 1158, y: 35, width: 760, height: 970 },
    chatInput: { x: 1180, y: 890, width: 680, height: 64 },
    editorTabs: [],
    approval: false,
  };
  const all = namedToSurfaces(rich, base);
  const ids = all.map((s) => s.id);

  assert.ok(!ids.includes('ledge:chatInput'), 'must keep chatInput text box unobstructed');
  assert.ok(ids.includes('ledge:chat-rim'), 'must expose safe solid top rim above chat box');
  assert.ok(ids.includes('wall:sidePane'), 'must keep sidePane wall for contextual lock-in');
  assert.ok(!ids.includes('ledge:shelf-L1'), 'interior blue crawl zone must not be cluttered with fake shelves');

  const obs = extractObstacles(rich, [{ x: 400, y: 820, width: 220, height: 96 }]);
  assert.equal(obs.length, 2);
  assert.equal(obs[0].kind, 'chat');
  assert.equal(obs[1].kind, 'card');

  const zone = computeCrawlZone(all, obs, { w: 1920, h: 1032 });
  assert.ok(zone.bounds.width > 1200 && zone.bounds.height > 700, 'blue crawl zone spans open interior');
  assert.ok(zone.jumpBox, 'must auto-detect solid chatbox jump target');
  assert.equal(zone.jumpBox.surfaceId, 'ledge:chat-rim');
  assert.equal(zone.jumpBox.topY, 890 - 18);
  assert.equal(zone.cutouts.length, 1);

  // Fallback auto-detection: even when chatInput is missing, sidePane infers ledge:chat-rim cleanly
  const sidePaneOnly = namedToSurfaces(
    { sidePane: { x: 1158, y: 35, width: 700, height: 960 }, editorTabs: [], approval: false },
    base
  );
  assert.ok(sidePaneOnly.some((s) => s.id === 'ledge:chat-rim'));
});


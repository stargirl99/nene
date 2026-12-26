import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignBabyStations,
  createBabyActor,
  hitTestBabyList,
  isBabyFinished,
  rehatchBaby,
  roleBadgeFor,
  stepBaby,
  transferBabiesToWindow,
  truncateBabyLabel,
  visibleBabies,
} from '../overlay/actor/babies.ts';

const nene = {
  pos: { x: 640, y: 776 },
  facing: -1,
  pose: 'stand',
  poseT: 0,
  expr: 'default',
  prop: null,
  rotation: 0,
  bubbleAnchor: { x: 640, y: 644 },
  muka: { points: [], mode: 'follow', facing: -1 },
  behavior: 'sip',
};
const bounds = { w: 1280, h: 800 };

test('stepBaby progresses hatch -> out -> away -> returning -> home cleanly', () => {
  let b = createBabyActor('c1', 'Codebase Researcher Extra Long', { x: 640, y: 776 });
  assert.equal(b.phase, 'hatch');
  assert.ok(b.label.length <= 18);

  // Hatch completes after 400ms
  for (let i = 0; i < 30; i++) b = stepBaby(b, nene, bounds, 1 / 60);
  assert.equal(b.phase, 'out');

  // Scurries to nearest side edge -> away
  for (let i = 0; i < 600 && b.phase === 'out'; i++) b = stepBaby(b, nene, bounds, 1 / 60);
  assert.equal(b.phase, 'away');

  // Trigger return -> scurries back carrying scroll -> home
  b = { ...b, phase: 'returning' };
  for (let i = 0; i < 600 && b.phase === 'returning'; i++) b = stepBaby(b, nene, bounds, 1 / 60);
  assert.equal(b.phase, 'home');
});

test('visibleBabies caps rendered babies at 6 and reports +N overflow', () => {
  const list = Array.from({ length: 9 }, (_, i) => createBabyActor(`c${i}`, `Agent ${i}`, { x: 400, y: 700 }));
  const res = visibleBabies(list, 6);
  assert.equal(res.visible.length, 6);
  assert.equal(res.overflow, 3);
  assert.equal(truncateBabyLabel('12345678901234567890', 18), '12345678901234567…');
});

test('visibleBabies prioritizes on-screen babies over away babies and createBabyActor accepts initial state', () => {
  const away = Array.from({ length: 6 }, (_, i) => ({
    ...createBabyActor(`a${i}`, `Away ${i}`, { x: 400, y: 700 }, 'reading'),
    phase: 'away',
  }));
  assert.equal(away[0].state, 'reading');
  const returning = {
    ...createBabyActor('ret', 'Returning', { x: 400, y: 700 }, 'celebrating'),
    phase: 'returning',
  };
  const res = visibleBabies([...away, returning], 6);
  assert.ok(
    res.visible.some((b) => b.id === 'ret'),
    'on-screen returning baby must not be hidden behind 6 away babies'
  );
  assert.equal(res.overflow, 1);
});

test('roleBadgeFor ignores generic worker roles and derives meaningful badges from worker label', () => {
  assert.equal(roleBadgeFor('core-arch', 'worker'), 'arch');
  assert.equal(roleBadgeFor('ui-ux', 'worker'), 'ui');
  assert.equal(roleBadgeFor('visual-rig', 'worker'), 'rig');
  assert.equal(roleBadgeFor('overlay-sys', 'subagent'), 'sys');
  assert.equal(roleBadgeFor('verifier', 'agent'), 'qa');
  assert.equal(roleBadgeFor('monitor', 'helper'), 'mon');
  assert.equal(roleBadgeFor('custom-1', 'researcher'), 'res');
  assert.equal(roleBadgeFor('copy', 'copy'), '');
  assert.equal(roleBadgeFor('copy 2', 'copy'), '');
  assert.equal(roleBadgeFor('copywriter', 'worker'), 'doc');
});

test('hitTestBabyList hits baby sprite, body, and pill within generous radius and prefers closest', () => {
  const b1 = {
    ...createBabyActor('w1', 'core-arch', { x: 300, y: 760 }, 'coding', { kind: 'swarm' }),
    phase: 'working',
    pos: { x: 300, y: 760 },
    points: Array.from({ length: 7 }, (_, i) => ({ x: 300 - i * 6, y: 760 })),
  };
  const b2 = {
    ...createBabyActor('w2', 'visual-rig', { x: 325, y: 760 }, 'running', { kind: 'swarm' }),
    phase: 'working',
    pos: { x: 325, y: 760 },
    points: Array.from({ length: 7 }, (_, i) => ({ x: 325 + i * 6, y: 760 })),
  };
  const away = {
    ...createBabyActor('w3', 'away-bot', { x: 120, y: 760 }, 'reading', { kind: 'subagent' }),
    phase: 'away',
    pos: { x: 120, y: 760 },
    points: [{ x: 120, y: 760 }],
  };
  const done = {
    ...createBabyActor('w4', 'done-bot', { x: 500, y: 760 }, 'idle', { kind: 'swarm' }),
    phase: 'done',
    pos: { x: 500, y: 760 },
    points: [{ x: 500, y: 760 }],
  };

  const list = [b1, b2, away, done];
  // Generous >=26px radius around head
  assert.equal(hitTestBabyList(list, 275, 760), 'w1');
  // Closest wins when overlapping
  assert.equal(hitTestBabyList(list, 320, 760), 'w2');
  // Floating pill above head hits cleanly
  assert.equal(hitTestBabyList(list, 300, 732), 'w1');
  // Away and done babies are never hit
  assert.equal(hitTestBabyList(list, 120, 760), null);
  assert.equal(hitTestBabyList(list, 500, 760), null);
  // Empty space returns null
  assert.equal(hitTestBabyList(list, 900, 200), null);
});

test('recalled subagent re-hatches beside Nene, stays on-screen working, and departs cleanly after handoff', () => {
  const base = createBabyActor('s1', 'researcher', { x: 640, y: 776 }, 'reading', {
    kind: 'subagent',
    recalled: true,
  });
  assert.equal(base.phase, 'hatch');
  assert.equal(base.recalled, true);

  assignBabyStations([base], nene.pos, bounds);
  assert.ok(Number.isFinite(base.stationX), 'recalled subagent must receive a desk station');

  // After hatch completes, recalled subagent enters working (not off-screen 'out')
  let cur = base;
  for (let i = 0; i < 30; i++) cur = stepBaby(cur, nene, bounds, 1 / 60);
  assert.equal(cur.phase, 'working');

  // Auto-leave return -> handoff hop (~0.45s) -> finished/pruned
  cur = { ...cur, phase: 'returning', phaseT: 0, resultStatus: 'ok' };
  let sawHandoff = false;
  for (let i = 0; i < 240 && !isBabyFinished(cur); i++) {
    cur = stepBaby(cur, nene, bounds, 1 / 60);
    if (cur.phase === 'handoff') {
      sawHandoff = true;
      assert.equal(cur.carryingScroll, true);
    }
  }
  assert.equal(sawHandoff, true);
  assert.equal(isBabyFinished(cur), true);
  assert.equal(visibleBabies([cur]).visible.length, 0);

  // Re-hatching a finished baby brings it cleanly back beside Nene
  const back = rehatchBaby(cur, nene.pos);
  assert.equal(back.phase, 'hatch');
  assert.equal(back.carryingScroll, false);
  assert.equal(back.recalled, true);
});

test('dragging Nene vertically or horizontally does NOT levitate or pull working/hatching Baby Mukas', () => {
  let bDragged = createBabyActor('auto-1', 'core-arch', { x: 400, y: 776 }, 'coding', { kind: 'swarm' });
  let bControl = createBabyActor('auto-1', 'core-arch', { x: 400, y: 776 }, 'coding', { kind: 'swarm' });
  assignBabyStations([bDragged], { x: 640, y: 776 }, bounds);
  assignBabyStations([bControl], { x: 640, y: 776 }, bounds);
  const initialStation = bDragged.stationX;

  // Step through hatch -> working while Nene is dragged wildly across the ceiling vs standing far away
  const controlNene = { ...nene, pos: { x: 1000, y: 776 }, pose: 'stand', speedX: 0 };
  const heldTopLeft = { ...nene, pos: { x: 120, y: 95 }, pose: 'held', speedX: 0 };
  for (let i = 0; i < 40; i++) {
    bDragged = stepBaby(bDragged, heldTopLeft, bounds, 1 / 60);
    bControl = stepBaby(bControl, controlNene, bounds, 1 / 60);
  }
  assert.equal(bDragged.phase, 'working');
  assert.equal(bDragged.stationX, initialStation);
  assert.equal(bDragged.pos.x, bControl.pos.x, 'hatch X must not track dragged Nene');
  assert.equal(bDragged.pos.y, bControl.pos.y, 'hatch Y must not track dragged Nene');

  // Drag Nene wildly across the top-right -> baby stays bit-for-bit identical to autonomous control on desk floor
  const heldTopRight = { ...nene, pos: { x: 1180, y: 70 }, pose: 'held', speedX: 0 };
  for (let i = 0; i < 120; i++) {
    bDragged = stepBaby(bDragged, heldTopRight, bounds, 1 / 60);
    bControl = stepBaby(bControl, controlNene, bounds, 1 / 60);
    assert.ok(bDragged.pos.y >= bounds.h - 40, `baby levitated during drag at step ${i}: y=${bDragged.pos.y}`);
    assert.equal(bDragged.pos.x, bControl.pos.x, `working X diverged during Nene drag at step ${i}`);
    assert.equal(bDragged.pos.y, bControl.pos.y, `working Y diverged during Nene drag at step ${i}`);
  }
});

test('assignBabyStations is sticky for settled babies and spreads newcomers across the desk', () => {
  const b1 = createBabyActor('s-1', 'core-arch', { x: 300, y: 776 }, 'coding', { kind: 'swarm' });
  assignBabyStations([b1], { x: 640, y: 776 }, bounds);
  const fixedX = b1.stationX;
  assert.ok(Number.isFinite(fixedX));

  // New sibling joins while Nene is at a totally different X -> b1 keeps its exact stationX
  const b2 = createBabyActor('s-2', 'visual-rig', { x: 900, y: 776 }, 'reading', { kind: 'swarm' });
  const b3 = createBabyActor('s-3', 'verifier', { x: 900, y: 776 }, 'running', { kind: 'swarm' });
  assignBabyStations([b1, b2, b3], { x: 180, y: 776 }, bounds);

  assert.equal(b1.stationX, fixedX, 'settled baby stationX must remain sticky');
  assert.ok(Math.abs(b2.stationX - b1.stationX) >= 60);
  assert.ok(Math.abs(b3.stationX - b2.stationX) >= 60);
});

test('working babies cycle autonomous micro-behaviors and step aside only when static Nene overlaps them', () => {
  let b = {
    ...createBabyActor('micro-1', 'ui-ux', { x: 400, y: 776 }, 'reading', { kind: 'swarm' }),
    phase: 'working',
    pos: { x: 400, y: 776 },
    stationX: 400,
    wanderTargetX: 400,
  };
  const modes = new Set();
  const farNene = { ...nene, pos: { x: 1000, y: 776 }, pose: 'stand', speedX: 0 };
  for (let i = 0; i < 600; i++) {
    b = stepBaby(b, farNene, bounds, 1 / 30);
    if (b.microMode) modes.add(b.microMode);
  }
  assert.ok(modes.size >= 2, `expected autonomous micro-behavior variety, got ${[...modes].join(',')}`);

  // When Nene stands statically right on top of the baby, it politely steers aside
  const overlapNene = { ...nene, pos: { x: b.pos.x + 5, y: 776 }, pose: 'stand', speedX: 0 };
  b = stepBaby(b, overlapNene, bounds, 1 / 30);
  assert.ok(
    Math.abs((b.wanderTargetX ?? b.pos.x) - overlapNene.pos.x) >= 50,
    'baby should politely pick a nearby step-aside target when stationary Nene overlaps it'
  );
});

test('transferBabiesToWindow moves active babies onto new window floor with staggered hops', () => {
  const b1 = {
    ...createBabyActor('t1', 'core-arch', { x: 300, y: 776 }, 'coding', { kind: 'swarm', accentColor: '#7EA88C' }),
    phase: 'working',
    stationX: 300,
  };
  const b2 = {
    ...createBabyActor('t2', 'verifier', { x: 800, y: 776 }, 'running', { kind: 'swarm', accentColor: '#89A3C7' }),
    phase: 'working',
    stationX: 800,
  };
  const nextBounds = { w: 960, h: 640 };
  const transferred = transferBabiesToWindow([b1, b2], nextBounds, -1);

  assert.equal(transferred.length, 2);
  assert.equal(transferred[0].id, 't1');
  assert.equal(transferred[0].accentColor, '#7EA88C');
  assert.equal(transferred[0].phase, 'hatch');
  assert.equal(transferred[0].staggerDelay, 0);
  assert.ok(transferred[1].staggerDelay > 0, 'second baby should hop in with a slight stagger');
  assert.ok(transferred[0].stationX >= 42 && transferred[0].stationX <= nextBounds.w - 42);
  assert.ok(transferred[1].stationX >= 42 && transferred[1].stationX <= nextBounds.w - 42);
});


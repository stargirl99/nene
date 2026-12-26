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


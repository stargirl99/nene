import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBabyActor,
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


import test from 'node:test';
import assert from 'node:assert/strict';
import { createShakeDetector } from '../overlay/actor/shake.ts';

test('detects 4 horizontal reversals over >= 60px within 600ms', () => {
  const det = createShakeDetector();
  const pts = [
    [100, 0],
    [180, 80],
    [100, 160],
    [180, 240],
    [100, 320],
    [180, 400],
  ];
  let triggered = false;
  for (const [x, t] of pts) {
    if (det.push({ x, y: 700 }, t)) triggered = true;
  }
  assert.equal(triggered, true);

  det.reset();
  assert.equal(det.push({ x: 100, y: 700 }, 500), false);
});

test('slow or tiny wiggles do not trigger', () => {
  const det = createShakeDetector();
  // Tiny span (< 60px)
  const tiny = [
    [100, 0],
    [120, 60],
    [100, 120],
    [120, 180],
    [100, 240],
    [120, 300],
  ];
  for (const [x, t] of tiny) {
    assert.equal(det.push({ x, y: 700 }, t), false);
  }

  det.reset();
  // Too slow (> 600ms between reversals)
  const slow = [
    [100, 0],
    [200, 300],
    [100, 650],
    [200, 1000],
    [100, 1350],
    [200, 1700],
  ];
  for (const [x, t] of slow) {
    assert.equal(det.push({ x, y: 700 }, t), false);
  }
});

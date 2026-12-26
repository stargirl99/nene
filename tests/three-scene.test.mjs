import test from 'node:test';
import assert from 'node:assert/strict';
import { targetFps, toWorld } from '../overlay/render/three/scene.ts';

test('toWorld flips screen y downward into orthographic world coordinates', () => {
  assert.deepEqual(toWorld({ x: 320, y: 480 }), { x: 320, y: -480 });
  assert.deepEqual(toWorld({ x: 0, y: 0 }), { x: 0, y: 0 });
});

test('targetFps returns 0 hidden, 60 interacting/moving, 30 lockedIn/settling, and 12 idle', () => {
  assert.equal(targetFps({ visible: false, lockedIn: true, interacting: true, moving: true }), 0);
  assert.equal(targetFps({ visible: true, lockedIn: true, interacting: false, moving: false }), 30);
  assert.equal(targetFps({ visible: true, lockedIn: false, interacting: true, moving: false }), 60);
  assert.equal(targetFps({ visible: true, lockedIn: false, interacting: false, moving: true }), 60);
  assert.equal(targetFps({ visible: true, lockedIn: false, interacting: false, moving: false, settling: true }), 30);
  assert.equal(targetFps({ visible: true, lockedIn: false, interacting: false, moving: false, settling: false }), 12);
  assert.equal(targetFps({ visible: true, lockedIn: false, interacting: false, moving: false }), 12);
});

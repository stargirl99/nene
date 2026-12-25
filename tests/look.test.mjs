import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_POSES, headLook } from '../overlay/render/look.ts';

test('headLook turns toward a nearby target with yaw, tilt, and vertical pitch, and ignores far or locomotion poses', () => {
  const f = { pos: { x: 400, y: 700 }, pose: 'stand' };
  const near = headLook(f, { x: 520, y: 600 });
  assert.ok(near.yaw > 10 && near.yaw <= 22, `expected yaw in (10, 22], got ${near.yaw}`);
  assert.ok(near.tilt < 0, `expected negative tilt for target to right, got ${near.tilt}`);
  assert.equal(near.pitch, 0, 'target level with head (y = 600) should have 0 pitch');

  const below = headLook(f, { x: 420, y: 720 });
  assert.ok(below.pitch > 5 && below.pitch <= 16, `expected positive downward pitch in (5, 16], got ${below.pitch}`);

  const above = headLook(f, { x: 420, y: 460 });
  assert.ok(above.pitch < -5 && above.pitch >= -16, `expected negative upward pitch in [-16, -5), got ${above.pitch}`);

  const mid = headLook(f, { x: 640, y: 600 });
  assert.ok(mid.yaw > 0 && mid.yaw <= 22);
  assert.ok(Math.abs(mid.tilt) <= 5, `expected damped tilt for dist >= 160, got ${mid.tilt}`);

  assert.deepEqual(headLook(f, { x: 1200, y: 100 }), { yaw: 0, tilt: 0, pitch: 0 });
  assert.deepEqual(headLook(f, null), { yaw: 0, tilt: 0, pitch: 0 });
  assert.deepEqual(headLook({ ...f, pose: 'walk' }, { x: 520, y: 600 }), { yaw: 0, tilt: 0, pitch: 0 });
  assert.deepEqual(headLook({ ...f, pose: 'run' }, { x: 520, y: 600 }), { yaw: 0, tilt: 0, pitch: 0 });
  assert.equal(LOOK_POSES.has('lean'), true);
  assert.equal(LOOK_POSES.has('walk'), false);
});

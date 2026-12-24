import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_POSES, headLook } from '../overlay/render/look.ts';

test('headLook turns toward a nearby target and ignores far or locomotion poses', () => {
  const f = { pos: { x: 400, y: 700 }, pose: 'stand' };
  const near = headLook(f, { x: 520, y: 600 });
  assert.ok(near.yaw > 10 && near.yaw <= 22, `expected yaw in (10, 22], got ${near.yaw}`);
  assert.ok(near.tilt < 0, `expected negative tilt for target to right, got ${near.tilt}`);

  const mid = headLook(f, { x: 640, y: 600 });
  assert.ok(mid.yaw > 0 && mid.yaw <= 22);
  assert.ok(Math.abs(mid.tilt) <= 5, `expected damped tilt for dist >= 160, got ${mid.tilt}`);

  assert.deepEqual(headLook(f, { x: 1200, y: 100 }), { yaw: 0, tilt: 0 });
  assert.deepEqual(headLook(f, null), { yaw: 0, tilt: 0 });
  assert.deepEqual(headLook({ ...f, pose: 'walk' }, { x: 520, y: 600 }), { yaw: 0, tilt: 0 });
  assert.deepEqual(headLook({ ...f, pose: 'run' }, { x: 520, y: 600 }), { yaw: 0, tilt: 0 });
  assert.equal(LOOK_POSES.has('lean'), true);
  assert.equal(LOOK_POSES.has('walk'), false);
});

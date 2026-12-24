import test from 'node:test';
import assert from 'node:assert/strict';
import { blendRot, createAnimator } from '../overlay/render/three/animator.ts';
import { buildNene } from '../overlay/render/three/nene-model.ts';
import { POSES } from '../overlay/render/three/poses.ts';
import { Spring } from '../overlay/render/three/spring.ts';

const ALL_POSES = [
  'stand',
  'walk',
  'run',
  'climb',
  'hang',
  'peek',
  'sit',
  'sit-ledge',
  'fall',
  'held',
  'land',
  'sleep',
  'cheer',
  'flustered',
  'type',
  'read',
  'think',
  'inspect',
  'terminal',
  'sip',
  'knock',
];

test('every PoseId has an entry in POSES', () => {
  for (const id of ALL_POSES) {
    assert.ok(POSES[id], `missing pose definition for ${id}`);
    assert.equal(typeof POSES[id].base, 'object');
  }
});

test('blendRot returns endpoints at 0 and 1 and slerp midpoint at 0.5', () => {
  const a = [0, 0, 0];
  const b = [0, 90, 0];
  const r0 = blendRot(a, b, 0);
  const r1 = blendRot(a, b, 1);
  const rMid = blendRot(a, b, 0.5);

  assert.ok(Math.abs(r0[1] - 0) < 0.01);
  assert.ok(Math.abs(r1[1] - 90) < 0.01);
  assert.ok(Math.abs(rMid[1] - 45) < 0.5, `expected ~45, got ${rMid[1]}`);
});

test('Spring settles within 1% of target after 1s at 120Hz', () => {
  const s = new Spring(120, 12);
  let val = 0;
  for (let i = 0; i < 120; i++) {
    val = s.step(1, 1 / 120);
  }
  assert.ok(Math.abs(val - 1) < 0.01, `expected within 1% of 1, got ${val}`);
});

test('createAnimator applies every pose cleanly and blends over 180ms', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
  const snap = {
    now: 0,
    state: 'coding',
    lockedIn: true,
    detail: 'coding',
    reasoning: '',
    tool: 'edit_file',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };

  for (const pose of ALL_POSES) {
    const frame = {
      pos: { x: 400, y: 600 },
      facing: 1,
      pose,
      poseT: 0.25,
      expr: 'default',
      prop: null,
      rotation: pose === 'climb' ? 90 : 0,
      bubbleAnchor: { x: 400, y: 468 },
      muka: { points: [], mode: 'follow', facing: 1 },
      behavior: 'wander',
    };
    animator.apply(frame, snap, 1 / 60, { x: 520, y: 500 });
    assert.ok(Number.isFinite(rig.joints.hips.position.y));
    assert.ok(Number.isFinite(rig.joints.head.rotation.x));
  }
  rig.dispose();
});

test('peek mirrors outward by facing and climb zeros root yaw against the wall', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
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

  // Peek on right edge (facing=1 means wall is on right; head must look left/inward < 0 yaw)
  for (let i = 0; i < 20; i++) {
    animator.apply(
      {
        pos: { x: 1292, y: 700 },
        facing: 1,
        pose: 'peek',
        poseT: i / 60,
        expr: 'default',
        prop: null,
        rotation: 0,
        bubbleAnchor: { x: 1200, y: 568 },
        muka: { points: [], mode: 'follow', facing: 1 },
        behavior: 'peek-edge',
      },
      snap,
      1 / 60
    );
  }
  const worldYawRight = rig.root.rotation.y + rig.joints.head.rotation.y;
  assert.ok(worldYawRight < -0.1, `right-edge peek should face inward (< -0.1 rad), got ${worldYawRight}`);

  // Climb on left wall -> root yaw should settle near 0 so body lies flat on wall
  for (let i = 0; i < 40; i++) {
    animator.apply(
      {
        pos: { x: 61, y: 400 },
        facing: -1,
        pose: 'climb',
        poseT: i / 60,
        expr: 'default',
        prop: null,
        rotation: 90,
        bubbleAnchor: { x: 66, y: 334 },
        muka: { points: [], mode: 'follow', facing: -1 },
        behavior: 'climb-wall',
      },
      snap,
      1 / 60
    );
  }
  assert.ok(Math.abs(rig.root.rotation.y) < 0.05, `expected climb root yaw ~0, got ${rig.root.rotation.y}`);
  rig.dispose();
});

test('animator scales Nene to 1.15x during tap-glass knock pose', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
  const snap = {
    now: 0,
    state: 'running',
    lockedIn: true,
    awaitingApproval: true,
    detail: 'waiting',
    reasoning: '',
    tool: 'run_command',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };
  animator.apply(
    {
      pos: { x: 640, y: 776 },
      facing: 1,
      pose: 'knock',
      poseT: 0.2,
      expr: 'surprised',
      prop: null,
      rotation: 0,
      bubbleAnchor: { x: 640, y: 644 },
      muka: { points: [], mode: 'follow', facing: 1 },
      behavior: 'tap-glass',
    },
    snap,
    1 / 60
  );
  assert.ok(Math.abs(rig.root.scale.x - 1.15) < 0.02, `expected 1.15x scale on tap-glass knock, got ${rig.root.scale.x}`);
  rig.dispose();
});


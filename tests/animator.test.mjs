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
  'crawl',
  'hang',
  'peek',
  'sit',
  'sit-ledge',
  'jump',
  'vault',
  'wall-slide',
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
  'stretch',
  'lean',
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

test('walk and run strides bend knees anatomically, peak hips at passing stance, and use 3/4 walk yaw', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
  const snap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'wandering',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };

  let minShinL = Infinity;
  let minShinR = Infinity;
  let maxShinL = -Infinity;
  let hipsAtPassing = 0;
  let hipsAtStride = 0;
  let maxThighAbs = 0;
  let minThighAbs = Infinity;

  // Step through 2 full walk cycles at 30fps
  for (let i = 0; i < 60; i++) {
    animator.apply(
      {
        pos: { x: 200 + i * 2, y: 700 },
        facing: 1,
        pose: 'walk',
        poseT: i / 30,
        expr: 'default',
        prop: null,
        rotation: 0,
        bubbleAnchor: { x: 200 + i * 2, y: 568 },
        muka: { points: [], mode: 'follow', facing: 1 },
        behavior: 'wander',
      },
      snap,
      1 / 30
    );
    if (i > 12) {
      minShinL = Math.min(minShinL, rig.joints.shinL.rotation.x);
      minShinR = Math.min(minShinR, rig.joints.shinR.rotation.x);
      maxShinL = Math.max(maxShinL, rig.joints.shinL.rotation.x);
      const tAbs = Math.abs(rig.joints.thighL.rotation.x);
      if (tAbs > maxThighAbs) {
        maxThighAbs = tAbs;
        hipsAtStride = rig.joints.hips.position.y;
      }
      if (tAbs < minThighAbs) {
        minThighAbs = tAbs;
        hipsAtPassing = rig.joints.hips.position.y;
      }
    }
  }

  assert.ok(minShinL >= -0.01 && minShinR >= -0.01, `knees must never hyperextend (< 0), got ${minShinL}, ${minShinR}`);
  assert.ok(maxShinL > 0.4, `walk knee bend should lift shin (> 0.4 rad), got ${maxShinL}`);
  assert.ok(hipsAtPassing > hipsAtStride + 1.5, `hips should peak at passing stance (${hipsAtPassing}) above full stride (${hipsAtStride})`);
  assert.ok(rig.root.rotation.y > 0.7, `walk should turn into ~52deg 3/4 yaw (> 0.7 rad), got ${rig.root.rotation.y}`);
  rig.dispose();
});

test('mid-blend pose interruption does not pop and stationary climb-hold pauses pedaling', () => {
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
  const makeF = (pose, y = 700, poseT = 0) => ({
    pos: { x: 400, y },
    facing: 1,
    pose,
    poseT,
    expr: 'default',
    prop: null,
    rotation: pose === 'climb' ? -90 : 0,
    bubbleAnchor: { x: 400, y: y - 132 },
    muka: { points: [], mode: 'follow', facing: 1 },
    behavior: 'wander',
  });

  // Start blending stand -> sit (halfway through blend, switch to cheer)
  for (let i = 0; i < 4; i++) animator.apply(makeF('sit', 700, i / 60), snap, 1 / 60);
  const hipsBeforeSwitch = rig.joints.hips.position.y;
  const armBeforeSwitch = rig.joints.upperArmL.rotation.x;
  animator.apply(makeF('cheer', 700, 0), snap, 1 / 60);
  assert.ok(
    Math.abs(rig.joints.hips.position.y - hipsBeforeSwitch) < 1.5,
    `hips popped on mid-blend pose switch: ${hipsBeforeSwitch} -> ${rig.joints.hips.position.y}`
  );
  assert.ok(
    Math.abs(rig.joints.upperArmL.rotation.x - armBeforeSwitch) < 0.2,
    `upperArmL popped on mid-blend pose switch: ${armBeforeSwitch} -> ${rig.joints.upperArmL.rotation.x}`
  );

  // Climb hold (stationary y): after blend finishes, limbs should rest steadily instead of pedaling
  for (let i = 0; i < 20; i++) animator.apply(makeF('climb', 400, i / 30), snap, 1 / 30);
  const holdArmA = rig.joints.upperArmL.rotation.x;
  for (let i = 0; i < 10; i++) animator.apply(makeF('climb', 400, (20 + i) / 30), snap, 1 / 30);
  const holdArmB = rig.joints.upperArmL.rotation.x;
  assert.ok(Math.abs(holdArmB - holdArmA) < 0.01, `stationary climb hold should not pedal: ${holdArmA} vs ${holdArmB}`);

  // Spring stays stable at 12fps (dt = 1/12)
  const s = new Spring(140, 12);
  let val = 0;
  for (let i = 0; i < 18; i++) val = s.step(1, 1 / 12);
  assert.ok(Math.abs(val - 1) < 0.02, `Spring must settle cleanly at 12fps, got ${val}`);

  rig.dispose();
});

test('setForcedHeadphones keeps headphones on even during idle stand/sit poses', () => {
  const rig = buildNene();
  let lastHp = null;
  const origSetHp = rig.setHeadphones.bind(rig);
  rig.setHeadphones = (on) => {
    lastHp = on;
    origSetHp(on);
  };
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
  const frame = {
    pos: { x: 400, y: 700 },
    facing: 1,
    pose: 'sit',
    poseT: 0.2,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x: 400, y: 568 },
    muka: { points: [], mode: 'follow', facing: 1 },
    behavior: 'park',
  };

  animator.apply(frame, snap, 1 / 60);
  assert.equal(lastHp, false);

  animator.setForcedHeadphones(true);
  animator.apply(frame, snap, 1 / 60);
  assert.equal(lastHp, true);

  animator.setForcedHeadphones(false);
  animator.apply(frame, snap, 1 / 60);
  assert.equal(lastHp, false);
  rig.dispose();
});

test('hang stretches upperArm only (1.22x), keeps forearm unstretched, and keeps hands round', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
  const snap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'hanging',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };
  for (let i = 0; i < 20; i++) {
    animator.apply(
      {
        pos: { x: 500, y: 32 },
        facing: 1,
        pose: 'hang',
        poseT: i / 30,
        expr: 'default',
        prop: null,
        rotation: 0,
        bubbleAnchor: { x: 500, y: 32 },
        muka: { points: [], mode: 'follow', facing: 1 },
        behavior: 'climb-ceiling',
      },
      snap,
      1 / 30
    );
  }
  assert.ok(Math.abs(rig.joints.upperArmL.scale.y - 1.22) < 0.02, `expected upperArmL.scale.y ~1.22, got ${rig.joints.upperArmL.scale.y}`);
  assert.equal(rig.joints.forearmL.scale.y, 1, 'forearmL must not compound-stretch');
  assert.equal(rig.joints.forearmR.scale.y, 1, 'forearmR must not compound-stretch');
  const netHandScaleY = rig.joints.upperArmL.scale.y * rig.joints.forearmL.scale.y * rig.joints.handL.scale.y;
  assert.ok(Math.abs(netHandScaleY - 1) < 0.01, `net hand Y scale must remain round (~1), got ${netHandScaleY}`);
  rig.dispose();
});

test('walk <-> run preserves cyclePhase and lean mirrors arm by facing', () => {
  const rig = buildNene();
  const animator = createAnimator(rig);
  const snap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'moving',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
  };
  const mk = (pose, facing = 1, x = 400) => ({
    pos: { x, y: 700 },
    facing,
    pose,
    poseT: 0.2,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x, y: 568 },
    muka: { points: [], mode: 'follow', facing },
    behavior: 'wander',
  });

  for (let i = 0; i < 15; i++) animator.apply(mk('walk', 1, 400 + i * 2), snap, 1 / 30);
  const phaseBeforeRun = animator.getCyclePhase();
  assert.ok(phaseBeforeRun > 1.0, `expected accumulated walk phase, got ${phaseBeforeRun}`);

  animator.apply(mk('run', 1, 434), snap, 1 / 30);
  const phaseAfterRun = animator.getCyclePhase();
  assert.ok(phaseAfterRun > phaseBeforeRun, `expected walk->run to preserve cyclePhase (${phaseBeforeRun} -> ${phaseAfterRun})`);

  // Lean mirroring: facing=1 raises right arm; facing=-1 mirrors to raise left arm
  for (let i = 0; i < 15; i++) animator.apply(mk('lean', 1, 500), snap, 1 / 30);
  const leanRightArmR = rig.joints.upperArmR.rotation.x;
  const leanRightArmL = rig.joints.upperArmL.rotation.x;
  assert.ok(leanRightArmR < leanRightArmL - 0.5, 'facing=1 lean should raise upperArmR');

  for (let i = 0; i < 15; i++) animator.apply(mk('lean', -1, 500), snap, 1 / 30);
  const leanLeftArmL = rig.joints.upperArmL.rotation.x;
  const leanLeftArmR = rig.joints.upperArmR.rotation.x;
  assert.ok(leanLeftArmL < leanLeftArmR - 0.5, 'facing=-1 lean should mirror to raise upperArmL');
  rig.dispose();
});

test('headLook pitch tilts head.rotation.x and triggerSquish wakes isSettling()', () => {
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
  const frame = {
    pos: { x: 400, y: 700 },
    facing: 1,
    pose: 'stand',
    poseT: 0.2,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x: 400, y: 568 },
    muka: { points: [], mode: 'follow', facing: 1 },
    behavior: 'wander',
  };

  for (let i = 0; i < 20; i++) animator.apply(frame, snap, 1 / 30, { x: 400, y: 720 });
  const pitchDown = rig.joints.head.rotation.x;
  for (let i = 0; i < 20; i++) animator.apply(frame, snap, 1 / 30, { x: 400, y: 480 });
  const pitchUp = rig.joints.head.rotation.x;
  assert.ok(pitchDown > 0.05 && pitchUp < -0.05, `expected head pitch down (${pitchDown}) > 0 and up (${pitchUp}) < 0`);

  animator.triggerSquish(0.18);
  assert.equal(animator.isSettling(), true);
  rig.dispose();
});

test('Phase 8B: stretch/hang shrug shoulders clear of hair, knock raises arm high, sleep lifts pitch, and setSpeaking wakes isSettling', () => {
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
  const mk = (pose) => ({
    pos: { x: 500, y: 650 },
    facing: 1,
    pose,
    poseT: 0.25,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x: 500, y: 518 },
    muka: { points: [], mode: 'follow', facing: 1 },
    behavior: 'wander',
  });

  // Stretch: shoulders shrugged up (~9), upperArm stretched ~1.32x, arms splayed outward, hands stay round
  for (let i = 0; i < 20; i++) animator.apply(mk('stretch'), snap, 1 / 30);
  assert.ok(rig.joints.shoulderL.position.y >= 8.5, `stretch must shrug shoulderL up, got ${rig.joints.shoulderL.position.y}`);
  assert.ok(Math.abs(rig.joints.upperArmL.scale.y - 1.32) < 0.03, `expected stretch upperArmL ~1.32x, got ${rig.joints.upperArmL.scale.y}`);
  assert.ok(Math.abs(rig.joints.upperArmL.scale.y * rig.joints.handL.scale.y - 1) < 0.01, 'stretch hand must remain round');
  assert.ok(rig.joints.upperArmL.rotation.z < -0.5, `stretch arm must splay clear of hair, got z=${rig.joints.upperArmL.rotation.z}`);

  // Knock: raised to chest/face glass-tap height
  for (let i = 0; i < 20; i++) animator.apply(mk('knock'), snap, 1 / 30);
  assert.ok(rig.joints.upperArmR.rotation.x < -1.5, `knock upperArmR should raise to glass-tap height, got ${rig.joints.upperArmR.rotation.x}`);

  // Sleep: lifted head pitch keeps face readable (< 0.35 rad instead of buried at 0.45 rad)
  for (let i = 0; i < 20; i++) animator.apply(mk('sleep'), snap, 1 / 30);
  assert.ok(rig.joints.head.rotation.x < 0.35, `sleep head pitch should stay readable, got ${rig.joints.head.rotation.x}`);

  // Speaking wakes isSettling even when otherwise settled
  for (let i = 0; i < 60; i++) animator.apply(mk('stand'), snap, 1 / 30);
  animator.setSpeaking(true);
  assert.equal(animator.isSettling(), true, 'setSpeaking(true) must wake isSettling() for lip-sync');
  animator.setSpeaking(false);

  // Jump, vault, and wall-slide blend cleanly with expected orientation & stretch
  for (let i = 0; i < 12; i++) {
    animator.apply({ ...mk('vault'), velY: -500, speedX: 190 }, snap, 1 / 30);
  }
  assert.ok(rig.root.scale.y > 1.0, `expected vertical stretch during vault launch, got ${rig.root.scale.y}`);
  for (let i = 0; i < 15; i++) {
    animator.apply({ ...mk('wall-slide'), rotation: -90, velY: 125 }, snap, 1 / 30);
  }
  assert.ok(Math.abs(rig.root.rotation.y) < 0.25, `wall-slide should align squarely with wall (yaw ~0), got ${rig.root.rotation.y}`);

  // Crawl aligns flat to glass (yaw ~0) and wraps smoothly across +/-180 deg boundary without spinning backwards
  for (let i = 0; i < 12; i++) {
    animator.apply({ ...mk('crawl'), rotation: 175, speedX: 20, velY: 90 }, snap, 1 / 30);
  }
  const rotBeforeWrap = rig.root.rotation.z;
  animator.apply({ ...mk('crawl'), rotation: -175, speedX: -20, velY: 90 }, snap, 1 / 30);
  const rotAfterWrap = rig.root.rotation.z;
  const wrappedStep = Math.abs(Math.atan2(Math.sin(rotAfterWrap - rotBeforeWrap), Math.cos(rotAfterWrap - rotBeforeWrap)));
  assert.ok(wrappedStep < 0.3, `crawl rotation should take shortest arc across +/-180deg, stepped ${wrappedStep} rad`);
  assert.ok(Math.abs(rig.root.rotation.y) < 0.25, `crawl should align flat to window (yaw ~0), got ${rig.root.rotation.y}`);
  rig.dispose();
});



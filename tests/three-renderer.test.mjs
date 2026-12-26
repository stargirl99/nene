import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ThreeRenderer } from '../overlay/render/three-renderer.ts';

function makeFakeHost() {
  const listeners = new Map();
  let createdSpans = 0;
  const canvas = {
    className: '',
    style: {},
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
    dispatch(type, evt) {
      listeners.get(type)?.(evt);
    },
  };
  const labelsDiv = {
    className: '',
    textContent: '',
    children: [],
    style: {},
    ownerDocument: null,
    appendChild(child) {
      this.children.push(child);
      return child;
    },
  };
  const ownerDocument = {
    createElement(tag) {
      if (tag === 'canvas') return canvas;
      if (tag === 'div') return labelsDiv;
      createdSpans++;
      const span = {
        tagName: tag,
        className: '',
        textContent: '',
        style: {},
        remove() {
          const idx = labelsDiv.children.indexOf(span);
          if (idx >= 0) labelsDiv.children.splice(idx, 1);
        },
      };
      return span;
    },
  };
  labelsDiv.ownerDocument = ownerDocument;
  const host = {
    innerHTML: '',
    style: {},
    children: [],
    append(...nodes) {
      this.children.push(...nodes);
    },
    ownerDocument,
  };
  return { host, canvas, labelsDiv, getCreatedSpans: () => createdSpans };
}

function makeFakeSceneFactory() {
  let renderCalls = 0;
  let disposed = false;
  let lastScissor = null;
  const createSceneFn = (_canvas, size) => {
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, size.w, 0, -size.h, -1000, 1000);
    camera.position.set(0, 0, 500);
    camera.lookAt(0, 0, 0);
    return {
      renderer: {},
      scene,
      camera,
      resize(w, h) {
        camera.right = w;
        camera.bottom = -h;
        camera.updateProjectionMatrix();
      },
      render(scissor) {
        renderCalls++;
        lastScissor = scissor ?? null;
      },
      dispose() {
        disposed = true;
      },
    };
  };
  return {
    createSceneFn,
    getRenderCalls: () => renderCalls,
    getLastScissor: () => lastScissor,
    isDisposed: () => disposed,
  };
}

function makeFrame(x = 400, y = 600) {
  return {
    pos: { x, y },
    facing: 1,
    pose: 'stand',
    poseT: 0,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x, y: y - 132 },
    muka: {
      points: Array.from({ length: 7 }, (_, i) => ({ x: x + 90 + i * 11, y: y - 4 })),
      mode: 'follow',
      facing: 1,
    },
    behavior: 'sip',
  };
}

function makeSnap(overrides = {}) {
  return {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'chilling',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 },
    ...overrides,
  };
}

test('falls back on webglcontextlost and on WebGL initialization error', () => {
  const { host, canvas } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const reasons = [];

  const r = new ThreeRenderer({
    createSceneFn: fake.createSceneFn,
    onFallback: (reason) => reasons.push(reason),
  });
  r.mount(host);
  r.resize(800, 600);

  let prevented = false;
  canvas.dispatch('webglcontextlost', {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(reasons, ['webglcontextlost']);
  r.destroy();

  const { host: host2 } = makeFakeHost();
  const errReasons = [];
  const r2 = new ThreeRenderer({
    createSceneFn: () => {
      throw new Error('no webgl');
    },
    onFallback: (reason) => errReasons.push(reason),
  });
  r2.mount(host2);
  assert.equal(errReasons.length, 1);
  assert.match(errReasons[0], /no webgl/);
  r2.destroy();
});

test('hit-test maps capsule hit to nene, sphere hit to muka, and empty space to null', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  const frame = makeFrame(500, 650);
  r.draw(frame, makeSnap(), 1 / 30);

  // Center of Nene's body (feet at 650, torso around y=584)
  assert.equal(r.hitTest({ x: 500, y: 584 }), 'nene');
  // Muka's head at (590, 646)
  assert.equal(r.hitTest({ x: 590, y: 646 }), 'muka');
  // Empty corner far away
  assert.equal(r.hitTest({ x: 40, y: 40 }), null);

  r.destroy();
  assert.equal(fake.isDisposed(), true);
});

test('governor renders 0 frames when hidden and throttles idle vs active fps', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);

  // Hidden: 0 frames rendered
  r.setVisible(false);
  for (let i = 0; i < 60; i++) {
    r.draw(makeFrame(), makeSnap({ lockedIn: true }), 1 / 60);
  }
  assert.equal(fake.getRenderCalls(), 0);

  // Visible + idle (~12 fps over 1s -> ~12-13 renders)
  r.setVisible(true);
  for (let i = 0; i < 60; i++) {
    r.draw(makeFrame(), makeSnap({ lockedIn: false }), 1 / 60);
  }
  const idleRenders = fake.getRenderCalls();
  assert.ok(idleRenders >= 10 && idleRenders <= 15, `expected ~12 idle renders, got ${idleRenders}`);

  // Active (~30 fps over 1s -> ~30 additional renders)
  for (let i = 0; i < 60; i++) {
    r.draw(makeFrame(), makeSnap({ lockedIn: true }), 1 / 60);
  }
  const activeRenders = fake.getRenderCalls() - idleRenders;
  assert.ok(activeRenders >= 26 && activeRenders <= 34, `expected ~30 active renders, got ${activeRenders}`);

  r.destroy();
});

test('hitTest ignores ghost Muka spheres before points exist and hits Nene during climb/hang/peek/sit', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  // Before any draw with valid points, (0, 0) must NOT falsely hit 'muka'
  assert.equal(r.hitTest({ x: 0, y: 0 }), null);

  // Climb on left wall
  const climbFrame = {
    ...makeFrame(61, 400),
    pose: 'climb',
    rotation: 90,
    facing: -1,
    muka: { points: [], mode: 'follow', facing: -1 },
  };
  r.draw(climbFrame, makeSnap(), 1 / 30);
  assert.equal(r.hitTest({ x: 66, y: 400 }), 'nene');
  assert.equal(r.hitTest({ x: 0, y: 0 }), null);

  // Hang on ceiling
  const hangFrame = { ...makeFrame(500, 32), pose: 'hang' };
  r.draw(hangFrame, makeSnap(), 1 / 30);
  assert.equal(r.hitTest({ x: 500, y: 90 }), 'nene');

  // Sit on floor
  const sitFrame = { ...makeFrame(500, 650), pose: 'sit' };
  r.draw(sitFrame, makeSnap(), 1 / 30);
  assert.equal(r.hitTest({ x: 500, y: 590 }), 'nene');

  r.destroy();
});

test('flustered pose renders at 30fps and hidden draw does not advance rig', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(false);

  // Hidden draw must exit before updating Muka points or rendering
  r.draw(makeFrame(500, 650), makeSnap({ state: 'error' }), 1 / 60);
  assert.equal(fake.getRenderCalls(), 0);
  assert.equal(r.hitTest({ x: 590, y: 646 }), null);

  // Flustered (error state, lockedIn: false) must render at 30 fps
  r.setVisible(true);
  const flustFrame = { ...makeFrame(500, 650), pose: 'flustered', expr: 'error' };
  for (let i = 0; i < 60; i++) {
    r.draw(flustFrame, makeSnap({ state: 'error', lockedIn: false }), 1 / 60);
  }
  assert.ok(fake.getRenderCalls() >= 26, `expected >= 26 renders for flustered 30fps, got ${fake.getRenderCalls()}`);
  r.destroy();
});

test('ThreeRenderer pools baby label DOM spans without per-frame recreation and wakes 30fps on squish', () => {
  const { host, getCreatedSpans } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  const baby = {
    id: 'b1',
    label: 'helper-1',
    phase: 'out',
    state: 'coding',
    phaseT: 0.2,
    exitSide: 1,
    pos: { x: 450, y: 600 },
    facing: 1,
    points: Array.from({ length: 7 }, (_, i) => ({ x: 450 - i * 6, y: 600 })),
    carryingScroll: false,
  };
  r.setBabies([baby], 2);

  for (let i = 0; i < 30; i++) {
    baby.pos.x += 1;
    r.draw(makeFrame(400, 600), makeSnap({ lockedIn: false }), 1 / 30);
  }
  // 1 pill for b1 + 1 overflow pill, reused across all 30 frames
  assert.equal(getCreatedSpans(), 2, `expected pooled baby spans (2 total), created ${getCreatedSpans()}`);

  // Clear babies, settle to idle, then triggerSquish -> should wake 30fps while settling
  r.setBabies([], 0);
  for (let i = 0; i < 15; i++) r.draw(makeFrame(400, 600), makeSnap({ lockedIn: false }), 1 / 30);
  const beforeSquish = fake.getRenderCalls();
  r.triggerSquish(0.18);
  for (let i = 0; i < 20; i++) r.draw(makeFrame(400, 600), makeSnap({ lockedIn: false }), 1 / 60);
  const squishRenders = fake.getRenderCalls() - beforeSquish;
  assert.ok(squishRenders >= 8, `expected 30fps spring wake during squish (>= 8 renders in 0.33s), got ${squishRenders}`);
  r.destroy();
});

test('ThreeRenderer dirty scissor covers hanging Nene visual offset without clipping feet', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  const hangFrame = {
    ...makeFrame(500, 32),
    pose: 'hang',
    muka: {
      points: Array.from({ length: 7 }, (_, i) => ({ x: 500 + i * 8, y: 36 })),
      facing: 1,
      mode: 'follow',
    },
  };
  // Settle multiple frames so prevScissor converges onto steady-state hang bounds
  for (let i = 0; i < 40; i++) {
    r.draw(hangFrame, makeSnap({ lockedIn: true }), 1 / 30);
  }
  const sc = fake.getLastScissor();
  assert.ok(sc, 'expected steady-state scissor rect after initial full clear');
  // Ceiling at y=32 plus smoothOffsetY=-122 places visual feet around y=154; scissor must reach >= 180
  assert.ok(sc.y + sc.h >= 180, `expected hang scissor bottom >= 180, got ${sc.y + sc.h}`);
  r.destroy();
});

test('ThreeRenderer.hitTestBaby hits visible babies within generous radius without breaking hitTest', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  const b1 = {
    id: 'worker-1',
    label: 'core-arch',
    roleBadge: 'arch',
    kind: 'swarm',
    accentColor: '#7EA88C',
    phase: 'working',
    state: 'coding',
    workerStatus: 'working',
    phaseT: 1,
    exitSide: 1,
    pos: { x: 260, y: 740 },
    facing: 1,
    points: Array.from({ length: 7 }, (_, i) => ({ x: 260 - i * 6, y: 740 })),
    carryingScroll: false,
    slotIndex: 0,
  };
  r.setBabies([b1], 0);
  r.draw(makeFrame(640, 760), makeSnap({ lockedIn: false }), 1 / 30);

  assert.equal(r.hitTestBaby(260, 740), 'worker-1');
  assert.equal(r.hitTestBaby(284, 740), 'worker-1');
  assert.equal(r.hitTestBaby(260, 712), 'worker-1');
  assert.equal(r.hitTestBaby(900, 100), null);

  // Hidden renderer ignores baby hit tests
  r.setVisible(false);
  assert.equal(r.hitTestBaby(260, 740), null);

  r.setVisible(true);
  r.destroy();
  assert.equal(r.hitTestBaby(260, 740), null);
});

test('Phase 8B: ThreeRenderer supports setScale (0.75/1/1.25) and setSpeaking (30fps lip-sync wake)', () => {
  const { host } = makeFakeHost();
  const fake = makeFakeSceneFactory();
  const r = new ThreeRenderer({ createSceneFn: fake.createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  r.setScale(0.75);
  r.draw(makeFrame(500, 650), makeSnap(), 1 / 30);
  assert.equal(r.hitTest({ x: 500, y: 605 }), 'nene');
  assert.equal(r.hitTest({ x: 590, y: 646 }), 'muka');

  r.setScale(1.25);
  r.draw(makeFrame(500, 650), makeSnap(), 1 / 30);
  assert.equal(r.hitTest({ x: 500, y: 560 }), 'nene');
  assert.equal(r.hitTest({ x: 590, y: 646 }), 'muka');

  // Settle idle, then setSpeaking(true) -> wakes 30fps lip-sync
  for (let i = 0; i < 20; i++) r.draw(makeFrame(500, 650), makeSnap({ lockedIn: false }), 1 / 30);
  const beforeSpeak = fake.getRenderCalls();
  r.setSpeaking(true);
  for (let i = 0; i < 30; i++) r.draw(makeFrame(500, 650), makeSnap({ lockedIn: false }), 1 / 60);
  assert.ok(fake.getRenderCalls() - beforeSpeak >= 12, 'setSpeaking(true) should drive 30fps lip-sync');

  r.setSpeaking(false);
  r.destroy();
});



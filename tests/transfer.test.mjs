import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBrain } from '../overlay/actor/brain.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';
import { resolveEntryEdge } from '../overlay/actor/transfer.ts';
import { ThreeRenderer } from '../overlay/render/three-renderer.ts';

function makeBrainSetup(w = 1280, h = 800, seed = 7) {
  const rng = mulberry32(seed);
  const surfaces = windowSurfaces(w, h);
  const floor = surfaces.find((s) => s.kind === 'floor');
  const brain = createBrain(rng);
  const snap = {
    now: 0,
    state: 'idle',
    lockedIn: false,
    detail: 'hanging out',
    reasoning: '',
    tool: '',
    reaction: null,
    stats: { affection: 75, energy: 85, xp: 0, level: 2, nextLevelXp: 150 },
  };
  let now = 1000;
  const step = (dt = 1 / 60, extra = {}) => {
    now += dt * 1000;
    return brain.tick(
      {
        now,
        snap,
        body: brain.getBody(),
        surfaces,
        bounds: { w, h },
        cursor: null,
        cursorMovedMs: 99999,
        hoverMs: 0,
        anchor: null,
        avoidRects: extra.avoidRects,
        rng,
      },
      dt
    );
  };
  // Initialize grounded on floor
  brain.tick(
    {
      now,
      snap,
      body: {
        pos: { x: Math.round(w * 0.5), y: floor.a.y },
        vel: { x: 0, y: 0 },
        mode: 'ground',
        surfaceId: floor.id,
        facing: 1,
      },
      surfaces,
      bounds: { w, h },
      cursor: null,
      cursorMovedMs: 99999,
      hoverMs: 0,
      anchor: null,
      rng,
    },
    1 / 60
  );
  return { brain, step, floor, snap };
}

test('resolveEntryEdge mirrors all 4 transfer directions and respects explicit entryEdge', () => {
  assert.equal(resolveEntryEdge({ direction: 'right' }), 'left');
  assert.equal(resolveEntryEdge({ direction: 'left' }), 'right');
  assert.equal(resolveEntryEdge({ direction: 'up' }), 'bottom');
  assert.equal(resolveEntryEdge({ direction: 'down' }), 'top');
  assert.equal(resolveEntryEdge({ direction: 'right', entryEdge: 'top' }), 'top');
});

test('window transfer depart -> arrive lifecycle runs squat, leap, parabolic flight, and landing events', () => {
  const { brain, step, floor } = makeBrainSetup(1280, 800, 11);

  brain.startTransferDepart({ direction: 'right', durationMs: 180 });
  assert.equal(brain.isTransferActive(), true);

  const departPoses = new Set();
  let lastDepartFrame = null;
  let departDoneEv = null;
  for (let i = 0; i < 30 && brain.isTransferActive(); i++) {
    lastDepartFrame = step(1 / 60);
    assert.equal(lastDepartFrame.behavior, 'transfer');
    departPoses.add(lastDepartFrame.pose);
    for (const ev of brain.drainEvents()) {
      if (ev.kind === 'transfer-depart-done') departDoneEv = ev;
    }
  }
  assert.equal(brain.isTransferActive(), false);
  assert.ok(departPoses.has('land'), 'expected brief squat anticipation on depart');
  assert.ok(departPoses.has('fall'), 'expected leap phase on depart');
  assert.ok(departDoneEv && departDoneEv.direction === 'right');
  assert.ok(lastDepartFrame.pos.x > 1280, `expected Nene off right edge, got x=${lastDepartFrame.pos.x}`);

  // Arrival on destination window (with an avoidRect right near the default left landing zone)
  const avoidRects = [{ x: 180, y: floor.a.y - 110, width: 160, height: 110 }];
  brain.startTransferArrive({ direction: 'right', durationMs: 380, entryFracY: 0.6 });
  assert.equal(brain.isTransferActive(), true);

  const firstArrive = step(1 / 60, { avoidRects });
  assert.equal(firstArrive.behavior, 'transfer');
  assert.ok(firstArrive.pos.x < 120, `expected arrival starting from left edge, got x=${firstArrive.pos.x}`);
  // Muka must reset near entry edge instead of snapping from far right
  assert.ok(firstArrive.muka.points[0].x < 160, `expected Muka seeded at entry edge, got x=${firstArrive.muka.points[0].x}`);

  let landEv = null;
  let lastArrive = firstArrive;
  for (let i = 0; i < 60 && brain.isTransferActive(); i++) {
    lastArrive = step(1 / 60, { avoidRects });
    for (const ev of brain.drainEvents()) {
      if (ev.kind === 'transfer-land') landEv = ev;
    }
  }
  assert.equal(brain.isTransferActive(), false);
  assert.ok(landEv, 'expected transfer-land event on arrival');
  assert.equal(lastArrive.pos.y, floor.a.y);
  // Landing X must avoid the avoidRect [180..340]
  assert.ok(
    landEv.x < 180 - 40 || landEv.x > 340 + 40,
    `expected landing X clear of avoidRect [180..340], got ${landEv.x}`
  );
});

test('window transfer honors reducedMotion with 0ms depart and instant grounded arrival', () => {
  const { brain, step, floor } = makeBrainSetup(1024, 720, 19);

  brain.startTransferDepart({ direction: 'left', reducedMotion: true });
  step(1 / 60);
  assert.equal(brain.isTransferActive(), false);
  const depEvs = brain.drainEvents();
  assert.ok(depEvs.some((e) => e.kind === 'transfer-depart-done' && e.direction === 'left'));

  brain.startTransferArrive({ direction: 'left', reducedMotion: true });
  const arrFrame = step(1 / 60);
  assert.equal(brain.isTransferActive(), false);
  assert.equal(arrFrame.pose, 'stand');
  assert.equal(arrFrame.pos.y, floor.a.y);
  const arrEvs = brain.drainEvents();
  assert.ok(arrEvs.some((e) => e.kind === 'transfer-land' && e.direction === 'left'));
});

test('setHeld cancels active window transfer immediately', () => {
  const { brain, step } = makeBrainSetup(1280, 800, 23);
  brain.startTransferArrive({ direction: 'up', durationMs: 380 });
  assert.equal(brain.isTransferActive(), true);
  brain.setHeld({ x: 500, y: 300 });
  assert.equal(brain.isTransferActive(), false);
  const f = step(1 / 60);
  assert.equal(f.pose, 'held');
});

test('window transfer runs cleanly and never leaks zombie state while forceBehavior("sip") is active', () => {
  const { brain, step, floor } = makeBrainSetup(1280, 800, 29);
  brain.forceBehavior('sip');
  step(1 / 60);

  brain.startTransferDepart({ direction: 'right', durationMs: 180 });
  assert.equal(brain.isTransferActive(), true);
  // Repeated syncBrainForce while transfer is active must not cancel or stall transfer
  brain.forceBehavior('sip');
  let departDone = false;
  for (let i = 0; i < 30 && brain.isTransferActive(); i++) {
    const f = step(1 / 60);
    assert.equal(f.behavior, 'transfer');
    if (brain.drainEvents().some((e) => e.kind === 'transfer-depart-done')) departDone = true;
  }
  assert.equal(departDone, true);
  assert.equal(brain.isTransferActive(), false);

  brain.startTransferArrive({ direction: 'right', durationMs: 360 });
  let landed = false;
  for (let i = 0; i < 60 && brain.isTransferActive(); i++) {
    const f = step(1 / 60);
    assert.equal(f.behavior, 'transfer');
    if (brain.drainEvents().some((e) => e.kind === 'transfer-land')) landed = true;
  }
  assert.equal(landed, true);
  assert.equal(brain.isTransferActive(), false);

  // Resumes forced 'sip' cleanly on the destination floor, and unlocking never fires a stale zombie transfer
  const afterLand = step(1 / 60);
  assert.equal(afterLand.behavior, 'sip');
  assert.equal(afterLand.pos.y, floor.a.y);

  brain.forceBehavior(null);
  const afterUnlock = step(1 / 60);
  assert.notEqual(afterUnlock.behavior, 'transfer');
});

test('ThreeRenderer forces full clear and bypasses peek X lag on transfer frames', () => {
  const canvas = {
    className: '',
    style: {},
    addEventListener() {},
    removeEventListener() {},
  };
  const labelsDiv = { className: '', children: [], style: {}, ownerDocument: null, appendChild(c) { this.children.push(c); return c; } };
  const ownerDocument = {
    createElement(tag) {
      if (tag === 'canvas') return canvas;
      if (tag === 'div') return labelsDiv;
      return { tagName: tag, className: '', textContent: '', style: {}, remove() {} };
    },
  };
  labelsDiv.ownerDocument = ownerDocument;
  const host = { innerHTML: '', style: {}, children: [], append(...n) { this.children.push(...n); }, ownerDocument };

  const scissors = [];
  const createSceneFn = (_c, size) => {
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, size.w, 0, -size.h, -1000, 1000);
    camera.position.set(0, 0, 500);
    camera.lookAt(0, 0, 0);
    return {
      renderer: {},
      scene,
      camera,
      resize() {},
      render(scissor) {
        scissors.push(scissor ?? null);
      },
      dispose() {},
    };
  };

  const r = new ThreeRenderer({ createSceneFn });
  r.mount(host);
  r.resize(1280, 800);
  r.setVisible(true);

  const mukaPts = Array.from({ length: 7 }, (_, i) => ({ x: 500 + i * 8, y: 760 }));
  const baseSnap = { state: 'idle', lockedIn: false };
  // Draw several steady-state frames so scissor becomes non-null
  for (let i = 0; i < 5; i++) {
    r.draw(
      { pos: { x: 500, y: 760 }, facing: 1, pose: 'stand', poseT: 0.2, expr: 'default', prop: null, rotation: 0, behavior: 'wander', muka: { points: mukaPts, mode: 'follow', facing: 1 } },
      baseSnap,
      1 / 12
    );
  }
  assert.ok(scissors[scissors.length - 1] !== null, 'steady state should use dirty scissor');

  // Entering transfer must trigger a full clear (scissor === null) so no stale pixels remain
  r.draw(
    { pos: { x: -20, y: 420 }, facing: 1, pose: 'fall', poseT: 0.02, expr: 'surprised', prop: null, rotation: 10, behavior: 'transfer', muka: { points: mukaPts, mode: 'scurry', facing: 1 } },
    baseSnap,
    1 / 60
  );
  assert.equal(scissors[scissors.length - 1], null, 'entering transfer must trigger full clear');
  r.destroy();
});

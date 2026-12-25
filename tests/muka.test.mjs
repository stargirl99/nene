import test from 'node:test';
import assert from 'node:assert/strict';
import { chainFollow, mukaModeForState, mukaStep } from '../overlay/actor/muka.ts';

test('chainFollow preserves exact segment spacing across 7 points', () => {
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 100 + i * 11, y: 500 }));
  for (let step = 1; step <= 40; step++) {
    pts = chainFollow(pts, { x: 100 + step * 5, y: 500 + Math.sin(step * 0.3) * 14 }, 11);
  }
  assert.equal(pts.length, 7);
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    assert.ok(Math.abs(d - 11) <= 0.5, `segment ${i} spacing ${d} drifted from 11`);
  }
});

test('mukaStep curl mode stays compact within 14px radius', () => {
  const nene = { pos: { x: 400, y: 600 }, facing: 1, pose: 'flustered', rotation: 0 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 350 + i * 11, y: 600 }));
  for (let i = 0; i < 120; i++) {
    pts = mukaStep(pts, nene, 'curl', i / 60, 1 / 60);
  }
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  for (const p of pts) {
    const r = Math.hypot(p.x - cx, p.y - cy);
    assert.ok(r <= 14, `curled segment radius ${r} exceeded 14px`);
  }
  // Archimedean coil: outer head sits farther from curl center than inner tail
  const center = { x: nene.pos.x + nene.facing * 44, y: nene.pos.y - 8 };
  const headR = Math.hypot(pts[0].x - center.x, (pts[0].y - center.y) / 0.76);
  const tailR = Math.hypot(pts[6].x - center.x, (pts[6].y - center.y) / 0.76);
  assert.ok(headR > tailR + 5, `expected Archimedean spiral (headR ${headR} > tailR ${tailR} + 5)`);
});

test('mukaModeForState maps states and behaviors accurately', () => {
  assert.equal(mukaModeForState('thinking', 'lock-in'), 'head');
  assert.equal(mukaModeForState('coding', 'lock-in'), 'beside');
  assert.equal(mukaModeForState('error', 'flustered'), 'curl');
  assert.equal(mukaModeForState('sleeping', 'nap'), 'curl');
  assert.equal(mukaModeForState('idle', 'play-muka'), 'scurry');
  assert.equal(mukaModeForState('idle', 'wander'), 'follow');
  // Walking/running always uncurls Muka into follow mode regardless of state
  assert.equal(mukaModeForState('error', 'lock-in', 'walk'), 'follow');
  assert.equal(mukaModeForState('sleeping', 'nap', 'walk'), 'follow');
  assert.equal(mukaModeForState('thinking', 'lock-in', 'run'), 'follow');
});

test('mukaStep unrolls cleanly from curl into a stretched trail when Nene walks', () => {
  const bounds = { w: 1280, h: 800 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 600 + i * 11, y: 776 }));
  for (let i = 0; i < 120; i++) {
    pts = mukaStep(pts, { pos: { x: 600, y: 776 }, facing: -1, pose: 'sleep', rotation: 0 }, 'curl', i / 60, 1 / 60, bounds);
  }
  // Nene walks left for 1.5s
  for (let i = 0; i < 90; i++) {
    const nx = 600 - i * 0.9;
    pts = mukaStep(pts, { pos: { x: nx, y: 776 }, facing: -1, pose: 'walk', rotation: 0 }, 'follow', (120 + i) / 60, 1 / 60, bounds);
  }
  const spanX = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  const spanY = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
  assert.ok(spanX >= 55, `expected Muka to unroll horizontally (>= 55px), got ${spanX}`);
  assert.ok(spanY <= 10, `expected Muka to settle near floor (<= 10px), got ${spanY}`);
});

test('mukaStep clamps head within window bounds across climb/beside/head/scurry while keeping spacing', () => {
  const bounds = { w: 400, h: 300 };
  const cases = [
    { pos: { x: 61, y: 276 }, facing: -1, pose: 'climb', rotation: 90, mode: 'follow' },
    { pos: { x: 61, y: 32 }, facing: -1, pose: 'hang', rotation: 0, mode: 'head' },
    { pos: { x: 61, y: 276 }, facing: -1, pose: 'type', rotation: 0, mode: 'beside' },
    { pos: { x: 339, y: 276 }, facing: 1, pose: 'stand', rotation: 0, mode: 'scurry' },
  ];

  for (const c of cases) {
    let pts = Array.from({ length: 7 }, (_, i) => ({ x: c.pos.x + i * 11, y: c.pos.y }));
    for (let step = 0; step < 90; step++) {
      pts = mukaStep(pts, c, c.mode, step / 60, 1 / 60, bounds);
    }
    assert.ok(pts[0].x >= 12 && pts[0].x <= bounds.w - 12, `head x out of bounds for ${c.mode}: ${pts[0].x}`);
    assert.ok(pts[0].y >= 12 && pts[0].y <= bounds.h - 12, `head y out of bounds for ${c.mode}: ${pts[0].y}`);
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      assert.ok(Math.abs(d - 11) <= 0.5, `spacing drifted in ${c.mode}: ${d}`);
    }
  }
});

test('target mode walks Muka head to a floor target', () => {
  const bounds = { w: 1280, h: 800 };
  const nene = { pos: { x: 400, y: 776 }, facing: 1, pose: 'stand', rotation: 0 };
  const target = { x: 620, y: 772 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 420 + i * 11, y: 772 }));
  for (let i = 0; i < 120; i++) {
    pts = mukaStep(pts, nene, 'target', i / 60, 1 / 60, bounds, target);
  }
  const dist = Math.hypot(pts[0].x - target.x, pts[0].y - target.y);
  assert.ok(dist <= 6, `expected Muka head within 6px of target, got ${dist}`);
});

test('spin mode keeps head within 18px of its center', () => {
  const bounds = { w: 1280, h: 800 };
  const nene = { pos: { x: 400, y: 776 }, facing: 1, pose: 'stand', rotation: 0 };
  const center = { x: 460, y: 760 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: center.x + i * 11, y: center.y }));
  let moved = false;
  for (let i = 0; i < 90; i++) {
    pts = mukaStep(pts, nene, 'spin', i / 60, 1 / 60, bounds, center);
    const d = Math.hypot(pts[0].x - center.x, pts[0].y - center.y);
    assert.ok(d <= 18, `spin head drifted ${d}px from center`);
    if (d > 8) moved = true;
  }
  assert.ok(moved, 'expected spin mode to orbit away from center');
});

test('curl with target centers the coil on the target', () => {
  const bounds = { w: 1280, h: 800 };
  const nene = { pos: { x: 400, y: 776 }, facing: 1, pose: 'type', rotation: 0 };
  const target = { x: 900, y: 220 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 450 + i * 11, y: 770 }));
  for (let i = 0; i < 120; i++) {
    pts = mukaStep(pts, nene, 'curl', i / 60, 1 / 60, bounds, target);
  }
  const meanX = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const meanY = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const dist = Math.hypot(meanX - target.x, meanY - target.y);
  assert.ok(dist <= 6, `expected curled coil mean within 6px of target, got ${dist}`);
});

test('target, spin, and nudge modes stay inside bounds', () => {
  const bounds = { w: 400, h: 300 };
  const nene = { pos: { x: 360, y: 276 }, facing: 1, pose: 'sleep', rotation: 0 };
  const modes = [
    { mode: 'target', target: { x: 500, y: 350 } },
    { mode: 'spin', target: { x: 10, y: 10 } },
    { mode: 'nudge', target: null },
  ];
  for (const m of modes) {
    let pts = Array.from({ length: 7 }, (_, i) => ({ x: 200 + i * 11, y: 200 }));
    for (let i = 0; i < 90; i++) {
      pts = mukaStep(pts, nene, m.mode, i / 60, 1 / 60, bounds, m.target);
    }
    assert.ok(pts[0].x >= 12 && pts[0].x <= bounds.w - 12, `${m.mode} head x out of bounds: ${pts[0].x}`);
    assert.ok(pts[0].y >= 12 && pts[0].y <= bounds.h - 12, `${m.mode} head y out of bounds: ${pts[0].y}`);
  }
});

test('returning from a high work card crawls smoothly back to Nene without jumping or snapping', () => {
  const bounds = { w: 1280, h: 800 };
  const nene = { pos: { x: 420, y: 776 }, facing: 1, pose: 'stand', rotation: 0 };
  let pts = Array.from({ length: 7 }, (_, i) => ({ x: 960 + i * 11, y: 200 }));
  let maxHeadStep = 0;
  let maxTailJump = 0;
  for (let i = 0; i < 180; i++) {
    const prevHead = pts[0];
    const prevTail = pts[6];
    pts = mukaStep(pts, nene, 'follow', i / 60, 1 / 60, bounds);
    maxHeadStep = Math.max(maxHeadStep, Math.hypot(pts[0].x - prevHead.x, pts[0].y - prevHead.y));
    maxTailJump = Math.max(maxTailJump, Math.hypot(pts[6].x - prevTail.x, pts[6].y - prevTail.y));
  }
  assert.ok(maxHeadStep <= 6, `expected capped smooth head crawl (<= 6px/frame), got ${maxHeadStep}`);
  assert.ok(maxTailJump <= 14, `expected no mid-air floor snap on tail (<= 14px/frame), got ${maxTailJump}`);
  assert.ok(
    Math.hypot(pts[0].x - (nene.pos.x - 56), pts[0].y - (nene.pos.y - 4)) <= 10,
    'expected Muka to arrive smoothly beside Nene within 3s'
  );
});


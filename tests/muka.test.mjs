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
});

test('mukaModeForState maps states and behaviors accurately', () => {
  assert.equal(mukaModeForState('thinking', 'lock-in'), 'head');
  assert.equal(mukaModeForState('coding', 'lock-in'), 'beside');
  assert.equal(mukaModeForState('error', 'flustered'), 'curl');
  assert.equal(mukaModeForState('sleeping', 'nap'), 'curl');
  assert.equal(mukaModeForState('idle', 'play-muka'), 'scurry');
  assert.equal(mukaModeForState('idle', 'wander'), 'follow');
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


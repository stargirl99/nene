import test from 'node:test';
import assert from 'node:assert/strict';

import { actorHitBox, isPointOnNene } from '../overlay/actor/hit.ts';

function makeFrame(overrides = {}) {
  return {
    pos: { x: 400, y: 700 },
    facing: 1,
    pose: 'stand',
    poseT: 0,
    expr: 'default',
    prop: null,
    rotation: 0,
    bubbleAnchor: { x: 400, y: 568 },
    muka: { points: [], mode: 'follow', facing: 1 },
    behavior: 'wander',
    ...overrides,
  };
}

test('isPointOnNene covers upright silhouette and rejects distant points', () => {
  const frame = makeFrame({ pos: { x: 400, y: 700 }, pose: 'stand' });
  assert.equal(isPointOnNene({ x: 400, y: 635 }, frame), true);
  assert.equal(isPointOnNene({ x: 345, y: 610 }, frame), true);
  assert.equal(isPointOnNene({ x: 455, y: 580 }, frame), true);
  assert.equal(isPointOnNene({ x: 250, y: 635 }, frame), false);
  assert.equal(isPointOnNene({ x: 400, y: 500 }, frame), false);
});

test('isPointOnNene tracks left/right wall climb and ceiling hang bounds', () => {
  const leftClimb = makeFrame({ pos: { x: 61, y: 400 }, pose: 'climb', rotation: 90 });
  assert.equal(isPointOnNene({ x: 105, y: 340 }, leftClimb), true);
  assert.equal(isPointOnNene({ x: 260, y: 340 }, leftClimb), false);

  const rightClimb = makeFrame({ pos: { x: 1200, y: 400 }, pose: 'climb', rotation: -90 });
  assert.equal(isPointOnNene({ x: 1155, y: 340 }, rightClimb), true);
  assert.equal(isPointOnNene({ x: 980, y: 340 }, rightClimb), false);

  const hang = makeFrame({ pos: { x: 500, y: 32 }, pose: 'hang' });
  assert.equal(isPointOnNene({ x: 500, y: 110 }, hang), true);
  assert.equal(isPointOnNene({ x: 500, y: 240 }, hang), false);
});

test('actorHitBox expands cleanly with pad and covers sleeping pose', () => {
  const sleeping = makeFrame({ pos: { x: 400, y: 700 }, pose: 'sleep' });
  assert.equal(isPointOnNene({ x: 400, y: 660 }, sleeping), true);
  const tight = actorHitBox(sleeping, 0);
  const padded = actorHitBox(sleeping, 14);
  assert.equal(padded.x, tight.x - 14);
  assert.equal(padded.y, tight.y - 14);
  assert.equal(padded.width, tight.width + 28);
  assert.equal(padded.height, tight.height + 28);
});


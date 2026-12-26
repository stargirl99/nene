import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  MUKA_FACE_SIZE,
  NENE_FACE_SIZE,
  createFaceDecal,
  createMukaFaceDecal,
  drawFace,
  drawMukaFace,
  faceCacheKey,
} from '../overlay/render/three/face.ts';

function makeMockCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return {
    clearRect: noop,
    fillRect: noop,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    ellipse: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
  };
}

test('face textures use 512x512 for Nene and 128x128 for Muka', () => {
  assert.equal(NENE_FACE_SIZE, 512);
  assert.equal(MUKA_FACE_SIZE, 128);
});

test('faceCacheKey formats expr, horizontal look, and optional vertical lookY', () => {
  assert.equal(faceCacheKey('happy', 1), 'happy:1');
  assert.equal(faceCacheKey('default', -2), 'default:-2');
  assert.equal(faceCacheKey('focused', 5), 'focused:2');
  assert.equal(faceCacheKey('default', -9), 'default:-2');
  assert.equal(faceCacheKey('default', 1, 1), 'default:1:1');
  assert.equal(faceCacheKey('default', 1, -5), 'default:1:-1');
  assert.equal(faceCacheKey('blink-half', 0), 'blink-half:0');
});

test('createFaceDecal lazily caches textures across 1000 set calls cycling 3 expressions', () => {
  let created = 0;
  const decal = createFaceDecal({
    createTexture: () => {
      created++;
      return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    },
  });

  const cycle = [
    ['default', 0],
    ['happy', 1],
    ['blink', 0],
  ];
  for (let i = 0; i < 1000; i++) {
    const [expr, look] = cycle[i % cycle.length];
    decal.set(expr, look);
  }

  assert.equal(created, 3);
  assert.equal(decal.cacheSize(), 3);
  decal.dispose();
});

test('createMukaFaceDecal caches expressions without churn', () => {
  let created = 0;
  const decal = createMukaFaceDecal({
    createTexture: () => {
      created++;
      return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    },
  });

  const exprs = ['default', 'happy', 'dizzy', 'sleep'];
  for (let i = 0; i < 400; i++) {
    decal.set(exprs[i % exprs.length]);
  }
  assert.equal(created, 4);
  assert.equal(decal.cacheSize(), 4);
  decal.dispose();
});

test('yawn and blink-half expressions draw cleanly and cache in createFaceDecal', () => {
  assert.equal(faceCacheKey('yawn', 0), 'yawn:0');
  let created = 0;
  const decal = createFaceDecal({
    createTexture: () => {
      created++;
      return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    },
  });
  decal.set('yawn', 0);
  decal.set('yawn', 0);
  decal.set('blink-half', 0);
  decal.set('default', 1, -1);
  assert.equal(created, 4); // default:0 + yawn:0 + blink-half:0 + default:1:-1
  assert.equal(decal.cacheSize(), 4);
  decal.dispose();

  const ctx = makeMockCtx();
  for (const expr of ['default', 'focused', 'surprised', 'blink', 'blink-half', 'happy', 'error', 'sleep', 'yawn']) {
    drawFace(ctx, expr, 1, -1);
  }
  for (const mExpr of ['default', 'happy', 'dizzy', 'sleep']) {
    drawMukaFace(ctx, mExpr);
  }
});

test('SpeechMouthMode formats cache key, keeps normal key unchanged, and draws talk-a / talk-o cleanly', () => {
  assert.equal(faceCacheKey('default', 0, 0, 'normal'), 'default:0');
  assert.equal(faceCacheKey('default', 1, 0, 'talk-a'), 'default:1:talk-a');
  assert.equal(faceCacheKey('happy', -1, 1, 'talk-o'), 'happy:-1:1:talk-o');

  let created = 0;
  const decal = createFaceDecal({
    createTexture: () => {
      created++;
      return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    },
  });
  decal.set('default', 0, 0, 'normal');
  decal.set('default', 0, 0, 'talk-a');
  decal.set('default', 0, 0, 'talk-o');
  decal.set('default', 0, 0, 'talk-a');
  assert.equal(created, 3);
  decal.dispose();

  const ctx = makeMockCtx();
  drawFace(ctx, 'default', 0, 0, 'talk-a');
  drawFace(ctx, 'focused', 1, -1, 'talk-o');
});

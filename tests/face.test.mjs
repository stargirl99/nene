import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFaceDecal, createMukaFaceDecal, faceCacheKey } from '../overlay/render/three/face.ts';

test('faceCacheKey formats expr and clamped integer look value', () => {
  assert.equal(faceCacheKey('happy', 1), 'happy:1');
  assert.equal(faceCacheKey('default', -2), 'default:-2');
  assert.equal(faceCacheKey('focused', 5), 'focused:2');
  assert.equal(faceCacheKey('default', -9), 'default:-2');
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

test('yawn expression formats cache key and caches in createFaceDecal', () => {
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
  assert.equal(created, 2); // default:0 + yawn:0
  assert.equal(decal.cacheSize(), 2);
  decal.dispose();
});


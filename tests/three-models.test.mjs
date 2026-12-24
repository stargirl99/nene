import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildMuka } from '../overlay/render/three/muka-model.ts';
import { buildNene } from '../overlay/render/three/nene-model.ts';
import { buildProps } from '../overlay/render/three/props.ts';

function averageRadialNormalDot(geo) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-3) continue;
    const nx = norm.getX(i);
    const nz = norm.getZ(i);
    sum += (x / r) * nx + (z / r) * nz;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

test('LatheGeometry meshes (hoodie, winterCoat, blanket) have outward-facing normals', () => {
  const nene = buildNene();
  const latheMeshes = [];
  nene.root.traverse((obj) => {
    if (obj.isMesh && obj.geometry?.type === 'LatheGeometry' && !obj.name.endsWith('_outline')) {
      latheMeshes.push(obj);
    }
  });
  assert.ok(latheMeshes.length >= 3, `expected >= 3 lathe meshes, found ${latheMeshes.length}`);
  for (const m of latheMeshes) {
    const dot = averageRadialNormalDot(m.geometry);
    assert.ok(dot > 0.5, `expected outward normals (> 0.5) on ${m.name || 'lathe'}, got ${dot.toFixed(3)}`);
  }
  nene.dispose();
});

test('Muka sits in front of Nene depth envelope (z >= 40) so it never clips inside head or torso', () => {
  const muka = buildMuka(1);
  assert.equal(muka.hasPoints(), false);

  const pts = Array.from({ length: 7 }, (_, i) => ({ x: 400 + i * 11, y: 500 }));
  muka.update(pts, { speed: 40, t: 0.1 }, 'default', { wrench: false, scoreboard: null, bowtie: false });
  assert.equal(muka.hasPoints(), true);

  let minZ = Infinity;
  for (const s of muka.hitSpheres) {
    const wp = new THREE.Vector3();
    s.getWorldPosition(wp);
    if (wp.z < minZ) minZ = wp.z;
  }
  assert.ok(minZ >= 40, `expected Muka world z >= 40 in front of Nene, got ${minZ}`);
  muka.dispose();
});

test('props and muka dispose InstancedMesh and non-cached materials cleanly', () => {
  const props = buildProps();
  let keyDisposed = false;
  let matDisposed = 0;
  props.group.traverse((obj) => {
    if (obj.isInstancedMesh) {
      const orig = obj.dispose.bind(obj);
      obj.dispose = () => {
        keyDisposed = true;
        orig();
      };
    }
    if (obj.isMesh && obj.material?.side === THREE.DoubleSide && obj.material?.isMeshToonMaterial) {
      const orig = obj.material.dispose.bind(obj.material);
      obj.material.dispose = () => {
        matDisposed++;
        orig();
      };
    }
  });
  props.dispose();
  assert.equal(keyDisposed, true, 'keyboard InstancedMesh must be disposed');
  assert.ok(matDisposed >= 1, 'non-cached DoubleSide toon material must be disposed');

  const muka = buildMuka(1);
  let instDisposed = 0;
  muka.root.traverse((obj) => {
    if (obj.isInstancedMesh) {
      const orig = obj.dispose.bind(obj);
      obj.dispose = () => {
        instDisposed++;
        orig();
      };
    }
  });
  muka.dispose();
  assert.equal(instDisposed, 2, 'Muka thigh and shin InstancedMeshes must be disposed');
});


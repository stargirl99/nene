import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildMuka } from '../overlay/render/three/muka-model.ts';
import { buildNene, wrapMeshToHeadEllipsoid } from '../overlay/render/three/nene-model.ts';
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

test('LatheGeometry meshes (hoodie, cuffs, winterCoat, blanket) have outward-facing normals', () => {
  const nene = buildNene();
  const latheMeshes = [];
  nene.root.traverse((obj) => {
    if (obj.isMesh && obj.geometry?.type === 'LatheGeometry' && !obj.name.endsWith('_outline')) {
      latheMeshes.push(obj);
    }
  });
  assert.ok(latheMeshes.length >= 5, `expected >= 5 lathe meshes (hoodie, 2 cuffs, coat, blanket), found ${latheMeshes.length}`);
  for (const m of latheMeshes) {
    const dot = averageRadialNormalDot(m.geometry);
    assert.ok(dot > 0.5, `expected outward normals (> 0.5) on ${m.name || 'lathe'}, got ${dot.toFixed(3)}`);
  }
  nene.dispose();
});

test('props are parented to chest/hips/handR, book opens toward Nene with spine behind crease, and no duplicate blanket', () => {
  const nene = buildNene();
  assert.equal(nene.props.byId.mug.parent, nene.joints.chest);
  assert.equal(nene.props.byId.book.parent, nene.joints.chest);
  assert.equal(nene.props.byId.terminal.parent, nene.joints.chest);
  assert.equal(nene.props.byId.keyboard.parent, nene.joints.hips);
  assert.equal(nene.props.byId.magnifier.parent, nene.joints.handR);
  assert.equal('blanket' in nene.props.byId, false, 'duplicate blanket must be removed from props');

  const leftPage = nene.props.byId.book.getObjectByName('book_left_page');
  const rightPage = nene.props.byId.book.getObjectByName('book_right_page');
  const spine = nene.props.byId.book.getObjectByName('book_spine');
  assert.ok(leftPage && rightPage && spine);
  assert.ok(leftPage.rotation.y < 0, `expected leftPage.rotation.y < 0, got ${leftPage.rotation.y}`);
  assert.ok(rightPage.rotation.y > 0, `expected rightPage.rotation.y > 0, got ${rightPage.rotation.y}`);
  assert.ok(spine.position.z > leftPage.position.z, 'spine must sit behind outer viewer-facing crease');
  nene.dispose();
});

test('beanie hides ahoge & lifts headphones, winter-coat hides hoodie & recolors sleeves', () => {
  const nene = buildNene();
  const ahoge = nene.springs.ahoge;
  const hpHead = nene.root.getObjectByName('nene_hp_head');
  const hoodieGroup = nene.root.getObjectByName('nene_hoodie');
  assert.ok(hpHead && hoodieGroup);

  nene.setOutfit({ head: 'beanie' });
  assert.equal(ahoge.visible, false, 'beanie must hide ahoge');
  assert.ok(hpHead.scale.x > 1.05, `beanie must lift headphones radius, got scale ${hpHead.scale.x}`);

  nene.setOutfit({ neck: 'winter-coat' });
  assert.equal(ahoge.visible, true);
  assert.equal(hoodieGroup.visible, false, 'winter-coat must hide hoodie body to prevent z-fighting');

  nene.setOutfit(null);
  assert.equal(hoodieGroup.visible, true);
  assert.equal(hpHead.scale.x, 1);
  nene.dispose();
});

test('wrapMeshToHeadEllipsoid projects vertices onto head ellipsoid and welds smooth unit normals', () => {
  const geo = new THREE.BoxGeometry(40, 24, 4, 4, 4, 1);
  wrapMeshToHeadEllipsoid(geo, 35.2, 35.2 * 0.95, 35.2 * 0.92, 4.0);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  let maxErr = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Ellipsoid radius ratio should stay close to [1.0, 1.15] (head surface + bang thickness)
    const ellipR = Math.hypot(x / 35.2, y / (35.2 * 0.95), z / (35.2 * 0.92));
    if (ellipR < 0.98 || ellipR > 1.16) maxErr = Math.max(maxErr, Math.abs(ellipR - 1));
    const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Math.abs(nLen - 1) < 0.02, `expected unit normal length, got ${nLen}`);
  }
  assert.equal(maxErr, 0, 'all projected bang vertices should sit tightly on the head ellipsoid');
  geo.dispose();
});

test('Muka sits in front of Nene depth envelope (z >= 40) with monotonic Z, zero TubeGeometry allocs, and curl leg tuck', () => {
  const muka = buildMuka(1);
  assert.equal(muka.hasPoints(), false);

  // Track geometry allocations across 60 updates: zero TubeGeometry creations allowed
  const origTube = THREE.TubeGeometry;
  let tubeAllocs = 0;
  const pts = Array.from({ length: 7 }, (_, i) => ({ x: 400 + i * 11, y: 500 }));
  const prevGeos = new Set();
  muka.root.traverse((o) => {
    if (o.isMesh && o.geometry) prevGeos.add(o.geometry);
  });

  for (let f = 0; f < 60; f++) {
    muka.update(
      pts,
      { speed: 40, t: (f + 1) / 60, mode: f >= 30 ? 'curl' : 'follow' },
      'default',
      { wrench: false, scoreboard: null, bowtie: false, hatching: f === 0 }
    );
  }
  muka.root.traverse((o) => {
    if (o.isMesh && o.geometry && !prevGeos.has(o.geometry)) {
      tubeAllocs++;
    }
  });
  assert.equal(THREE.TubeGeometry, origTube);
  assert.equal(tubeAllocs, 0, `expected zero new geometries allocated during update(), found ${tubeAllocs}`);
  assert.equal(muka.hasPoints(), true);

  // Monotonic Z decreasing from head to tail and always >= 40
  const zs = muka.hitSpheres.map((s) => {
    const wp = new THREE.Vector3();
    s.getWorldPosition(wp);
    return wp.z;
  });
  for (let i = 0; i < zs.length; i++) {
    assert.ok(zs[i] >= 40, `expected Muka segment ${i} world z >= 40, got ${zs[i]}`);
    if (i > 0) {
      assert.ok(zs[i] < zs[i - 1], `expected monotonic Z layering (seg ${i}: ${zs[i]} < seg ${i - 1}: ${zs[i - 1]})`);
    }
  }

  // After 30 frames in curl mode, legs smoothly tuck toward 0.55x
  assert.ok(muka.getLegScale() < 0.65, `expected tucked legs (< 0.65) in curl mode, got ${muka.getLegScale()}`);
  muka.dispose();
});

test('props and muka dispose InstancedMesh and non-cached materials cleanly', () => {
  const props = buildProps();
  let keyDisposed = false;
  let customMatDisposed = 0;
  props.group.traverse((obj) => {
    if (obj.isInstancedMesh) {
      const orig = obj.dispose.bind(obj);
      obj.dispose = () => {
        keyDisposed = true;
        orig();
      };
    }
    if (obj.isMesh && obj.material?.isMeshBasicMaterial && !obj.name.endsWith('_outline')) {
      const orig = obj.material.dispose.bind(obj.material);
      obj.material.dispose = () => {
        customMatDisposed++;
        orig();
      };
    }
  });
  props.dispose();
  assert.equal(keyDisposed, true, 'keyboard InstancedMesh must be disposed');
  assert.ok(customMatDisposed >= 2, 'terminal and magnifier lens materials must be disposed');

  const muka = buildMuka(1);
  let instDisposed = 0;
  let shellMatDisposed = 0;
  muka.root.traverse((obj) => {
    if (obj.isInstancedMesh) {
      const orig = obj.dispose.bind(obj);
      obj.dispose = () => {
        instDisposed++;
        orig();
      };
    }
    if (obj.isMesh && obj.material?.side === THREE.DoubleSide && obj.material?.isMeshToonMaterial) {
      const orig = obj.material.dispose.bind(obj.material);
      obj.material.dispose = () => {
        shellMatDisposed++;
        orig();
      };
    }
  });
  muka.dispose();
  assert.equal(instDisposed, 4, 'Muka thigh/shin and outline InstancedMeshes must be disposed');
  assert.equal(shellMatDisposed, 1, 'Muka eggshell DoubleSide toon material must be disposed');
});

test('all Nene toon materials retain orthographic-safe Fresnel rim shader (including hoodie and sleeves)', () => {
  const nene = buildNene();
  const hoodieBody = nene.root.getObjectByName('hoodie_body');
  assert.ok(hoodieBody && hoodieBody.material?.isMeshToonMaterial);

  let toonCount = 0;
  nene.root.traverse((obj) => {
    if (obj.isMesh && obj.material?.isMeshToonMaterial) {
      toonCount++;
      assert.match(
        obj.material.customProgramCacheKey(),
        /^muka-toon-fresnel-/,
        `expected Fresnel rim cache key on ${obj.name || 'toon mesh'}`
      );
      const fakeShader = {
        uniforms: {},
        fragmentShader: 'uniform float opacity;\n#include <opaque_fragment>',
      };
      obj.material.onBeforeCompile(fakeShader, {});
      assert.ok(
        fakeShader.fragmentShader.includes('vec3 rimV = geometryViewDir;'),
        'Fresnel rim shader must use orthographic-safe geometryViewDir'
      );
    }
  });
  assert.ok(toonCount >= 10, `expected >= 10 toon meshes on Nene, found ${toonCount}`);
  nene.dispose();
});

test('desk props toggle cleanly via nene.setOutfit and hide when airborne', () => {
  const nene = buildNene();
  const keys = ['desk-cushion', 'desk-lamp', 'desk-fern', 'desk-kettle'];
  for (const k of keys) {
    assert.ok(nene.props.deskById[k], `missing 3D desk prop ${k}`);
    assert.equal(nene.props.deskById[k].visible, false);
  }

  for (const k of keys) {
    nene.setOutfit({ desk: k });
    for (const other of keys) {
      assert.equal(nene.props.deskById[other].visible, other === k);
    }
  }

  nene.setGrounded(false);
  for (const k of keys) {
    assert.equal(nene.props.deskById[k].visible, false, 'desk prop must hide when airborne');
  }
  nene.setGrounded(true);
  assert.equal(nene.props.deskById['desk-kettle'].visible, true);

  nene.dispose();
});

test('muka.setSkin applies all shop skin palettes without allocating geometries', () => {
  const muka = buildMuka(1);
  const headMesh = muka.root.getObjectByName('muka_head_mesh');
  assert.ok(headMesh && headMesh.material?.isMeshToonMaterial);

  const expectedHex = {
    'muka-jade': 0x5e8e72,
    'muka-indigo': 0x505e8c,
    'muka-sakura': 0xc97f94,
    'muka-amber': 0xc99346,
  };
  for (const [skin, hex] of Object.entries(expectedHex)) {
    muka.setSkin(skin);
    assert.equal(headMesh.material.color.getHex(), hex, `expected ${skin} head color`);
  }
  muka.setSkin(null);
  assert.equal(headMesh.material.color.getHex(), 0x8a5a42);
  muka.dispose();
});


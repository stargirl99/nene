import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { PropId } from '../../actor/types.ts';
import { createFaceDecal, type FaceDecalHandle } from './face.ts';
import { NENE_HAIR_SVG } from './hair-paths.ts';
import { addOutline, PALETTE, toon } from './materials.ts';
import { buildProps, type PropsHandle } from './props.ts';

export type JointId =
  | 'root'
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'shoulderL'
  | 'upperArmL'
  | 'forearmL'
  | 'handL'
  | 'shoulderR'
  | 'upperArmR'
  | 'forearmR'
  | 'handR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

export interface OutfitConfig {
  head?: string | null;
  neck?: string | null;
  muka?: string | null;
  hoodie?: string | null;
  coat?: boolean;
  blanket?: boolean;
}

const HOODIE_SWATCHES: Record<string, { main: string; dark: string }> = {
  'hoodie-sage': { main: '#3E5549', dark: '#2E4137' },
  'hoodie-cream': { main: '#D9CEBC', dark: '#BEB19C' },
  'hoodie-berry': { main: '#59384D', dark: '#412738' },
};

export interface NeneRig {
  root: THREE.Group;
  joints: Record<JointId, THREE.Object3D>;
  face: FaceDecalHandle;
  springs: {
    ahoge: THREE.Object3D;
    hairL: THREE.Object3D;
    hairR: THREE.Object3D;
    stringL: THREE.Object3D;
    stringR: THREE.Object3D;
  };
  hitCapsule: THREE.Mesh;
  setProp(p: PropId): void;
  setOutfit(o?: OutfitConfig | null): void;
  setHeadphones(on: boolean): void;
  setGlasses(on: boolean): void;
  setGrounded(grounded: boolean): void;
  dispose(): void;
}

function extrudeHairFromSvg(
  svgMarkup: string,
  originX: number,
  originY: number,
  scale: number,
  depth: number,
  track: <T extends { dispose(): void }>(x: T) => T
): THREE.Group {
  const group = new THREE.Group();
  if (typeof DOMParser === 'undefined') {
    return group;
  }
  const loader = new SVGLoader();
  const parsed = loader.parse(svgMarkup);
  const mat = toon(PALETTE.hair);

  for (const path of parsed.paths) {
    const shapes = path.toShapes(true);
    for (const shape of shapes) {
      const geo = track(
        new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelThickness: 1.4,
          bevelSize: 1.0,
          bevelSegments: 2,
          curveSegments: 10,
        })
      );
      geo.translate(-originX, -originY, -depth / 2);
      // SVG y grows downward; flip both Y and Z (det +1) to preserve outward triangle winding.
      geo.scale(scale, -scale, -1);
      geo.computeVertexNormals();
      const mesh = addOutline(new THREE.Mesh(geo, mat), 1.3);
      group.add(mesh);
    }
  }
  return group;
}

function createStarShape(outerR: number, innerR: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

export function buildNene(): NeneRig {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const root = new THREE.Group();
  root.name = 'nene_root';

  // Joint hierarchy calibrated for ~132px chibi silhouette (feet at y = 0)
  const hips = new THREE.Group();
  hips.position.set(0, 36, 0);
  root.add(hips);

  const spine = new THREE.Group();
  spine.position.set(0, 10, 0);
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.set(0, 12, 0);
  spine.add(chest);

  const neck = new THREE.Group();
  neck.position.set(0, 8, 0);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 6, 0);
  neck.add(head);

  const headCenter = new THREE.Group();
  headCenter.position.set(0, 26, 0);
  head.add(headCenter);

  // Soft ground shadow disc under feet
  const shadowMat = track(
    new THREE.MeshBasicMaterial({ color: 0x090a10, transparent: true, opacity: 0.35, depthWrite: false })
  );
  const shadow = new THREE.Mesh(track(new THREE.CircleGeometry(26, 20)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.5, -2);
  root.add(shadow);

  // Oversized cozy hoodie dress (Lathe bell profile ordered bottom-to-top for outward normals)
  const hoodiePts = [
    new THREE.Vector2(27.5, -15),
    new THREE.Vector2(30.5, -14),
    new THREE.Vector2(28.5, -6),
    new THREE.Vector2(23.5, 10),
    new THREE.Vector2(19.5, 24),
    new THREE.Vector2(13, 28),
  ];
  // Per-rig cloned hoodie materials so colorway switches never mutate shared toon material cache.
  const hoodieMat = track(toon(PALETTE.hoodie).clone());
  const hoodieDarkMat = track(toon(PALETTE.hoodieDark).clone());
  const hoodieMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(hoodiePts, 24)), hoodieMat),
    1.6
  );
  hoodieMesh.position.set(0, 4, 0);
  hips.add(hoodieMesh);

  // Hood collar + cream inner tee
  const hoodCollar = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(17.5, 4.8, 12, 24)), hoodieDarkMat),
    1.3
  );
  hoodCollar.rotation.x = Math.PI / 2 + 0.12;
  hoodCollar.position.set(0, 5, 0);
  chest.add(hoodCollar);

  const innerShirt = new THREE.Mesh(track(new THREE.CylinderGeometry(11.5, 12.5, 7, 16)), toon(PALETTE.cream));
  innerShirt.position.set(0, 6.5, 2);
  chest.add(innerShirt);

  // Hoodie drawstrings on springs
  const makeDrawstring = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 6.5, 3, 18.5);
    const cord = new THREE.Mesh(track(new THREE.CylinderGeometry(1.0, 1.0, 13, 8)), toon(PALETTE.cream));
    cord.position.set(0, -6.5, 0);
    const tip = new THREE.Mesh(track(new THREE.SphereGeometry(1.7, 8, 8)), toon(PALETTE.amber));
    tip.position.set(0, -13, 0);
    pivot.add(cord, tip);
    chest.add(pivot);
    return pivot;
  };
  const stringL = makeDrawstring(-1);
  const stringR = makeDrawstring(1);

  // Neck-resting headphones (shown when not locked in)
  const hpNeck = new THREE.Group();
  const neckBand = new THREE.Mesh(
    track(new THREE.TorusGeometry(16, 2.2, 8, 20, Math.PI)),
    toon(PALETTE.headphone)
  );
  neckBand.rotation.x = Math.PI / 2 + 0.35;
  neckBand.rotation.z = Math.PI;
  neckBand.position.set(0, 3, 2);
  const neckCupL = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(5.5, 5.5, 5.5, 14)), toon(PALETTE.headphone)),
    1.0
  );
  neckCupL.rotation.z = Math.PI / 2;
  neckCupL.position.set(-15.5, 2, 7);
  const neckCupR = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(5.5, 5.5, 5.5, 14)), toon(PALETTE.headphone)),
    1.0
  );
  neckCupR.rotation.z = Math.PI / 2;
  neckCupR.position.set(15.5, 2, 7);
  hpNeck.add(neckBand, neckCupL, neckCupR);
  chest.add(hpNeck);

  // Arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 20, 4, 0);
    chest.add(shoulder);

    const upperArm = new THREE.Group();
    shoulder.add(upperArm);
    const upperMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(5.6, 8, 6, 12)), hoodieMat),
      1.4
    );
    upperMesh.position.set(0, -7, 0);
    upperArm.add(upperMesh);

    const forearm = new THREE.Group();
    forearm.position.set(0, -14, 0);
    upperArm.add(forearm);
    const foreMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(5.8, 7, 6, 12)), hoodieMat),
      1.4
    );
    foreMesh.position.set(0, -6, 0);
    const cuff = addOutline(
      new THREE.Mesh(track(new THREE.TorusGeometry(5.8, 1.9, 8, 16)), toon(PALETTE.cuffs)),
      1.0
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, -11.5, 0);
    forearm.add(foreMesh, cuff);

    const hand = new THREE.Group();
    hand.position.set(0, -13, 0);
    forearm.add(hand);
    const handMesh = addOutline(
      new THREE.Mesh(track(new THREE.SphereGeometry(5.2, 12, 10)), toon(PALETTE.skin)),
      1.1
    );
    hand.add(handMesh);

    return { shoulder, upperArm, forearm, hand };
  };

  const armL = buildArm(-1);
  const armR = buildArm(1);

  // Legs (cozy knit socks + terracotta slippers)
  const buildLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 9, -4, 0);
    hips.add(thigh);
    const thighMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(5.2, 8, 6, 12)), toon(PALETTE.cream)),
      1.3
    );
    thighMesh.position.set(0, -6.5, 0);
    thigh.add(thighMesh);

    const shin = new THREE.Group();
    shin.position.set(0, -13, 0);
    thigh.add(shin);
    const shinMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(4.9, 7, 6, 12)), toon(PALETTE.cream)),
      1.3
    );
    shinMesh.position.set(0, -6, 0);
    shin.add(shinMesh);

    const foot = new THREE.Group();
    foot.position.set(0, -12.5, 1.5);
    shin.add(foot);
    const slipper = addOutline(
      new THREE.Mesh(track(new THREE.SphereGeometry(6.2, 14, 12)), toon(PALETTE.cuffs)),
      1.3
    );
    slipper.scale.set(1.05, 0.78, 1.45);
    slipper.position.set(0, -1, 2);
    foot.add(slipper);

    return { thigh, shin, foot };
  };

  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // Head sphere (r = 34, chibi ellipsoid)
  const headGeo = track(new THREE.SphereGeometry(34, 24, 20));
  const headMesh = addOutline(new THREE.Mesh(headGeo, toon(PALETTE.skin)), 1.6);
  headMesh.scale.set(1, 0.95, 0.92);
  headCenter.add(headMesh);

  // Curved canvas face decal
  const face = createFaceDecal();
  headCenter.add(face.mesh);

  // Back hair shell leaving front face open (Three.js phi=PI/2 is +Z front)
  const backHairGeo = track(
    new THREE.SphereGeometry(36.8, 24, 20, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.88)
  );
  const backHair = addOutline(new THREE.Mesh(backHairGeo, toon(PALETTE.hair)), 1.7);
  backHair.scale.set(1.05, 1.03, 1.0);
  backHair.position.set(0, 1, -2);
  headCenter.add(backHair);

  // Top hair crown dome
  const crownGeo = track(new THREE.SphereGeometry(36.2, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.36));
  const crown = addOutline(new THREE.Mesh(crownGeo, toon(PALETTE.hair)), 1.5);
  crown.scale.set(1.03, 0.99, 0.96);
  crown.position.set(0, 1.5, -0.5);
  headCenter.add(crown);

  // Extruded front bangs from 2D SVG paths
  const bangsGroup = extrudeHairFromSvg(NENE_HAIR_SVG.bangs, 75, 56, 0.94, 5.5, track);
  bangsGroup.position.set(0, 2, 27.5);
  headCenter.add(bangsGroup);

  // Subtle hair highlight arc tucked smoothly on upper bangs
  const highlight = new THREE.Mesh(
    track(new THREE.TorusGeometry(24, 1.4, 8, 20, Math.PI * 0.34)),
    toon(PALETTE.hairHighlight)
  );
  highlight.rotation.z = Math.PI * 0.36;
  highlight.rotation.x = -0.35;
  highlight.position.set(-4, 7, 29.5);
  headCenter.add(highlight);

  // Brass + terracotta hairpins on upper-right bang
  const hairpinGroup = new THREE.Group();
  const pin1 = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(10, 2.4, 2.2)), toon(PALETTE.amber)),
    0.8
  );
  const pin2 = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(8.5, 2.0, 2.2)), toon(PALETTE.terracotta)),
    0.8
  );
  pin2.position.set(0.6, -3.4, 0);
  hairpinGroup.add(pin1, pin2);
  hairpinGroup.position.set(18, 13, 30.5);
  hairpinGroup.rotation.z = 0.24;
  hairpinGroup.rotation.y = 0.45;
  headCenter.add(hairpinGroup);

  // Side hair locks on springs
  const hairL = new THREE.Group();
  hairL.position.set(-28, 6, 14);
  const lockL = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockLeft, 43, 50, 0.95, 5.0, track);
  hairL.add(lockL);
  headCenter.add(hairL);

  const hairR = new THREE.Group();
  hairR.position.set(28, 6, 14);
  const lockR = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockRight, 107, 50, 0.95, 5.0, track);
  hairR.add(lockR);
  headCenter.add(hairR);

  // Bouncy ahoge tube on spring
  const ahoge = new THREE.Group();
  ahoge.position.set(0, 34, 2);
  const ahogeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-2, 9, 2),
    new THREE.Vector3(8, 12, 3),
    new THREE.Vector3(12, 7, 2),
  ]);
  const ahogeMesh = addOutline(
    new THREE.Mesh(track(new THREE.TubeGeometry(ahogeCurve, 14, 2.3, 8, false)), toon(PALETTE.hair)),
    1.1
  );
  ahoge.add(ahogeMesh);
  headCenter.add(ahoge);

  // Over-ear headphones (shown when locked in)
  const hpHead = new THREE.Group();
  const hpArc = addOutline(
    new THREE.Mesh(
      track(new THREE.TorusGeometry(37.5, 2.7, 10, 28, Math.PI * 1.12)),
      toon(PALETTE.headphone)
    ),
    1.2
  );
  hpArc.rotation.z = -Math.PI * 0.06;
  hpArc.position.set(0, 2, 0);
  const makeEarCup = (side: -1 | 1) => {
    const g = new THREE.Group();
    const cup = addOutline(
      new THREE.Mesh(track(new THREE.CylinderGeometry(9.5, 9.5, 7.5, 18)), toon(PALETTE.headphone)),
      1.2
    );
    cup.rotation.z = Math.PI / 2;
    const accent = new THREE.Mesh(
      track(new THREE.CylinderGeometry(4.8, 4.8, 8.2, 14)),
      toon(PALETTE.amber)
    );
    accent.rotation.z = Math.PI / 2;
    g.add(cup, accent);
    g.position.set(side * 37.5, -2, 0);
    return g;
  };
  hpHead.add(hpArc, makeEarCup(-1), makeEarCup(1));
  hpHead.visible = false;
  headCenter.add(hpHead);

  // Brass reading glasses
  const glasses = new THREE.Group();
  const rimL = new THREE.Mesh(track(new THREE.TorusGeometry(9.2, 1.1, 8, 22)), toon(PALETTE.brass));
  rimL.position.set(-12.5, -1, 33.2);
  rimL.rotation.y = -0.22;
  const rimR = new THREE.Mesh(track(new THREE.TorusGeometry(9.2, 1.1, 8, 22)), toon(PALETTE.brass));
  rimR.position.set(12.5, -1, 33.2);
  rimR.rotation.y = 0.22;
  const bridge = new THREE.Mesh(track(new THREE.CylinderGeometry(0.9, 0.9, 7, 8)), toon(PALETTE.brass));
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0, 34.4);
  glasses.add(rimL, rimR, bridge);
  glasses.visible = false;
  headCenter.add(glasses);

  // Outfit accessories (P6 wardrobe, hidden by default)
  const scarf = new THREE.Group();
  const scarfRing = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(17.5, 5.2, 10, 22)), toon(PALETTE.amber)),
    1.2
  );
  scarfRing.rotation.x = Math.PI / 2;
  const scarfTail = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(9, 20, 4)), toon(PALETTE.amber)),
    1.1
  );
  scarfTail.position.set(10, -10, 16);
  scarfTail.rotation.z = 0.18;
  scarf.add(scarfRing, scarfTail);
  scarf.visible = false;
  neck.add(scarf);

  const catEars = new THREE.Group();
  const makeCatEar = (side: -1 | 1) => {
    const g = new THREE.Group();
    const outer = addOutline(
      new THREE.Mesh(track(new THREE.ConeGeometry(8, 15, 4)), toon(PALETTE.headphone)),
      1.1
    );
    const inner = new THREE.Mesh(track(new THREE.ConeGeometry(4.5, 10, 4)), toon(PALETTE.amber));
    inner.position.set(0, -1, 2.2);
    g.add(outer, inner);
    g.position.set(side * 22, 37, 0);
    g.rotation.z = -side * 0.38;
    return g;
  };
  catEars.add(makeCatEar(-1), makeCatEar(1));
  catEars.visible = false;
  headCenter.add(catEars);

  const beanie = new THREE.Group();
  const beanieDome = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(37.5, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45)), toon(PALETTE.terracotta)),
    1.4
  );
  const beanieBrim = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(35.5, 5.2, 10, 24)), toon(PALETTE.amber)),
    1.2
  );
  beanieBrim.rotation.x = Math.PI / 2;
  beanieBrim.position.y = 6;
  beanie.add(beanieDome, beanieBrim);
  beanie.position.set(0, 6, -1);
  beanie.visible = false;
  headCenter.add(beanie);

  const starClipGeo = track(
    new THREE.ExtrudeGeometry(createStarShape(7.5, 3.4), {
      depth: 2.2,
      bevelEnabled: true,
      bevelThickness: 0.6,
      bevelSize: 0.5,
      bevelSegments: 1,
    })
  );
  const starClip = addOutline(new THREE.Mesh(starClipGeo, toon(PALETTE.amber)), 0.9);
  starClip.position.set(19, 14, 31.5);
  starClip.rotation.y = 0.45;
  starClip.visible = false;
  headCenter.add(starClip);

  const winterCoat = new THREE.Group();
  const coatPts = [
    new THREE.Vector2(34, -15),
    new THREE.Vector2(30, 0),
    new THREE.Vector2(23, 22),
    new THREE.Vector2(15, 28),
  ];
  const coatMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(coatPts, 22)), toon('#4B3A3F')),
    1.5
  );
  const coatTrim = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(33, 3.2, 8, 22)), toon(PALETTE.cream)),
    1.1
  );
  coatTrim.rotation.x = Math.PI / 2;
  coatTrim.position.y = -14;
  winterCoat.add(coatMesh, coatTrim);
  winterCoat.position.set(0, 4, 0);
  winterCoat.visible = false;
  hips.add(winterCoat);

  // Night-owl cozy shoulder blanket (local hours 01:00..04:59)
  const blanket = new THREE.Group();
  const blanketPts = [
    new THREE.Vector2(35.5, -10),
    new THREE.Vector2(33, 6),
    new THREE.Vector2(27, 22),
    new THREE.Vector2(18, 29),
  ];
  const blanketMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(blanketPts, 20)), toon('#3C445C')),
    1.4
  );
  const blanketHem = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(34.5, 2.4, 8, 20)), toon(PALETTE.amber)),
    0.9
  );
  blanketHem.rotation.x = Math.PI / 2;
  blanketHem.position.y = -9;
  blanket.add(blanketMesh, blanketHem);
  blanket.position.set(0, 6, 0);
  blanket.visible = false;
  hips.add(blanket);

  // Task props attached to root so poses can hold them cleanly
  const props: PropsHandle = buildProps();
  root.add(props.group);

  // Invisible raycastable hit capsule covering Nene's 122x132 silhouette
  const hitMat = track(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  const hitCapsule = new THREE.Mesh(track(new THREE.CapsuleGeometry(38, 70, 4, 10)), hitMat);
  hitCapsule.name = 'nene_hit_capsule';
  hitCapsule.position.set(0, 66, 0);
  root.add(hitCapsule);

  const joints: Record<JointId, THREE.Object3D> = {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    shoulderL: armL.shoulder,
    upperArmL: armL.upperArm,
    forearmL: armL.forearm,
    handL: armL.hand,
    shoulderR: armR.shoulder,
    upperArmR: armR.upperArm,
    forearmR: armR.forearm,
    handR: armR.hand,
    thighL: legL.thigh,
    shinL: legL.shin,
    footL: legL.foot,
    thighR: legR.thigh,
    shinR: legR.shin,
    footR: legR.foot,
  };

  return {
    root,
    joints,
    face,
    springs: { ahoge, hairL, hairR, stringL, stringR },
    hitCapsule,
    setProp(p: PropId) {
      props.setProp(p);
    },
    setOutfit(o?: OutfitConfig | null) {
      scarf.visible = o?.neck === 'scarf';
      catEars.visible = o?.head === 'cat-ears';
      beanie.visible = o?.head === 'beanie';
      const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
      starClip.visible = hasStarPin;
      hairpinGroup.visible = !hasStarPin;
      winterCoat.visible = Boolean(o?.coat || o?.neck === 'winter-coat');
      blanket.visible = Boolean(o?.blanket);
      const swatch = o?.hoodie && o.hoodie in HOODIE_SWATCHES ? HOODIE_SWATCHES[o.hoodie] : null;
      hoodieMat.color.set(swatch ? swatch.main : PALETTE.hoodie);
      hoodieDarkMat.color.set(swatch ? swatch.dark : PALETTE.hoodieDark);
    },
    setHeadphones(on: boolean) {
      hpHead.visible = on;
      hpNeck.visible = !on;
    },
    setGlasses(on: boolean) {
      glasses.visible = on;
    },
    setGrounded(grounded: boolean) {
      shadow.visible = grounded;
    },
    dispose() {
      face.dispose();
      props.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

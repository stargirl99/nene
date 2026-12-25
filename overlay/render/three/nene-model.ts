import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import {
  resolveHoodiePalette,
  WARDROBE_PALETTES,
} from '../../../ui-shared/wardrobe-palettes.mjs';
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
  desk?: string | null;
  mukaSkin?: string | null;
  coat?: boolean;
  blanket?: boolean;
}

export interface NeneRig {
  root: THREE.Group;
  joints: Record<JointId, THREE.Object3D>;
  face: FaceDecalHandle;
  props: PropsHandle;
  springs: {
    ahoge: THREE.Object3D;
    hairL: THREE.Object3D;
    hairR: THREE.Object3D;
    backHair: THREE.Object3D;
    stringL: THREE.Object3D;
    stringR: THREE.Object3D;
    scarfTail: THREE.Object3D;
  };
  hitCapsule: THREE.Mesh;
  setProp(p: PropId): void;
  setOutfit(o?: OutfitConfig | null): void;
  setHeadphones(on: boolean): void;
  setGlasses(on: boolean): void;
  setGrounded(grounded: boolean): void;
  setSitHem(amount: number): void;
  dispose(): void;
}

/**
 * Projects a flat extruded hair geometry onto the head ellipsoid (rx, ry, rz)
 * and welds averaged smooth normals across shared vertices so BackSide outlines
 * extrude seamlessly without shard cracking.
 */
export function wrapMeshToHeadEllipsoid(
  geo: THREE.BufferGeometry,
  rx: number,
  ry: number,
  rz: number,
  radialDepth = 4.2
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  if (!pos || pos.count === 0) return geo;

  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const y = pos.getY(i);
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const zSpan = Math.max(1e-4, maxZ - minZ);
  const ySpan = Math.max(1e-4, maxY - minY);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const depthFrac = (z - minZ) / zSpan;
    const heightFrac = (y - minY) / ySpan;
    const tipTaper = 0.45 + 0.55 * Math.min(1, heightFrac * 1.4);
    const radialOffset = depthFrac * radialDepth * tipTaper;

    const theta = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, x / rx));
    const phi = Math.max(-Math.PI * 0.44, Math.min(Math.PI * 0.46, y / ry));

    const cosPhi = Math.cos(phi);
    const vx = (rx + radialOffset) * cosPhi * Math.sin(theta);
    const vy = (ry + radialOffset) * Math.sin(phi);
    const vz = (rz + radialOffset) * cosPhi * Math.cos(theta);
    pos.setXYZ(i, vx, vy, vz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  // Weld averaged normals across coincident vertices so outline extrusion never cracks at seams.
  const norm = geo.attributes.normal;
  if (norm) {
    const buckets = new Map<string, [number, number, number]>();
    const keys: string[] = new Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const k = `${Math.round(pos.getX(i) * 20)},${Math.round(pos.getY(i) * 20)},${Math.round(pos.getZ(i) * 20)}`;
      keys[i] = k;
      const acc = buckets.get(k);
      if (acc) {
        acc[0] += norm.getX(i);
        acc[1] += norm.getY(i);
        acc[2] += norm.getZ(i);
      } else {
        buckets.set(k, [norm.getX(i), norm.getY(i), norm.getZ(i)]);
      }
    }
    for (let i = 0; i < pos.count; i++) {
      const acc = buckets.get(keys[i])!;
      const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
      norm.setXYZ(i, acc[0] / len, acc[1] / len, acc[2] / len);
    }
    norm.needsUpdate = true;
  }

  return geo;
}

function placeOnHeadEllipsoid(
  obj: THREE.Object3D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rz: number,
  standoff = 0.8
): void {
  const theta = Math.max(-Math.PI * 0.45, Math.min(Math.PI * 0.45, x / rx));
  const phi = Math.max(-Math.PI * 0.42, Math.min(Math.PI * 0.44, y / ry));
  const cosPhi = Math.cos(phi);
  const px = (rx + standoff) * cosPhi * Math.sin(theta);
  const py = (ry + standoff) * Math.sin(phi);
  const pz = (rz + standoff) * cosPhi * Math.cos(theta);
  obj.position.set(px, py, pz);

  const normal = new THREE.Vector3(px / (rx * rx), py / (ry * ry), pz / (rz * rz)).normalize();
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
}

function extrudeHairFromSvg(
  svgMarkup: string,
  originX: number,
  originY: number,
  scale: number,
  depth: number,
  track: <T extends { dispose(): void }>(x: T) => T,
  wrapEllipsoid?: { rx: number; ry: number; rz: number; radialDepth: number }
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
          bevelThickness: 1.2,
          bevelSize: 0.9,
          bevelSegments: 2,
          curveSegments: 14,
          steps: 2,
        })
      );
      geo.translate(-originX, -originY, -depth / 2);
      // SVG y grows downward; flip both Y and Z (det +1) to preserve outward triangle winding.
      geo.scale(scale, -scale, -1);
      if (wrapEllipsoid) {
        wrapMeshToHeadEllipsoid(
          geo,
          wrapEllipsoid.rx,
          wrapEllipsoid.ry,
          wrapEllipsoid.rz,
          wrapEllipsoid.radialDepth
        );
      } else {
        geo.computeVertexNormals();
      }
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
  // Uncached per-rig toon materials preserve Fresnel rim shader without mutating shared cache.
  const hoodieMat = track(toon(PALETTE.hoodie, {}));
  const hoodieDarkMat = track(toon(PALETTE.hoodieDark, {}));
  const sleeveMat = track(toon(PALETTE.hoodie, {}));

  const hoodieGroup = new THREE.Group();
  hoodieGroup.name = 'nene_hoodie';
  const hoodieMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(hoodiePts, 24)), hoodieMat),
    1.6
  );
  hoodieMesh.name = 'hoodie_body';
  hoodieGroup.add(hoodieMesh);

  // Subtle kangaroo pocket ridge on lower front hoodie
  const pocketMesh = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(22, 10.5, 4.5)), hoodieDarkMat),
    0.8
  );
  pocketMesh.position.set(0, -6.5, 25.2);
  pocketMesh.rotation.x = -0.18;
  hoodieGroup.add(pocketMesh);

  hoodieGroup.position.set(0, 4, 0);
  hips.add(hoodieGroup);

  // Hood collar + rear hood fold + cream inner tee
  const hoodCollar = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(17.5, 4.6, 12, 24)), hoodieDarkMat),
    1.3
  );
  hoodCollar.rotation.x = Math.PI / 2 + 0.12;
  hoodCollar.position.set(0, 5, 0);
  chest.add(hoodCollar);

  const rearHoodFold = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(14.5, 5.2, 10, 20, Math.PI * 1.15)), hoodieDarkMat),
    1.2
  );
  rearHoodFold.rotation.x = Math.PI / 2 + 0.45;
  rearHoodFold.rotation.z = -Math.PI * 0.075;
  rearHoodFold.position.set(0, 3.5, -10.5);
  chest.add(rearHoodFold);

  const innerShirt = new THREE.Mesh(track(new THREE.CylinderGeometry(11.5, 12.5, 7, 16)), toon(PALETTE.cream));
  innerShirt.position.set(0, 6.5, 2);
  chest.add(innerShirt);

  // Hoodie drawstrings on independent springs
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

  // Rolled terracotta cuff profile (ordered bottom-to-top for outward normals)
  const cuffPts = [
    new THREE.Vector2(5.4, -2.4),
    new THREE.Vector2(6.9, -1.7),
    new THREE.Vector2(7.3, 0),
    new THREE.Vector2(6.6, 1.6),
    new THREE.Vector2(5.6, 2.3),
  ];
  const cuffGeo = track(new THREE.LatheGeometry(cuffPts, 18));

  // Arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 20, 4, 0);
    chest.add(shoulder);

    const upperArm = new THREE.Group();
    shoulder.add(upperArm);
    const upperMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(5.6, 8, 6, 12)), sleeveMat),
      1.4
    );
    upperMesh.position.set(0, -7, 0);
    upperArm.add(upperMesh);

    const forearm = new THREE.Group();
    forearm.position.set(0, -14, 0);
    upperArm.add(forearm);
    const foreMesh = addOutline(
      new THREE.Mesh(track(new THREE.CapsuleGeometry(5.8, 7, 6, 12)), sleeveMat),
      1.4
    );
    foreMesh.position.set(0, -6, 0);
    const cuff = addOutline(new THREE.Mesh(cuffGeo, toon(PALETTE.cuffs)), 1.0);
    cuff.name = side < 0 ? 'cuff_l' : 'cuff_r';
    cuff.position.set(0, -11.2, 0);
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

  // Closed bob back-hair cap + 5 tapered spring wisps (no open-shell BackSide outline gaps)
  const backHair = new THREE.Group();
  backHair.name = 'nene_back_hair';
  backHair.position.set(0, 1, -2);
  const backCapGeo = track(new THREE.SphereGeometry(36.6, 24, 20));
  const backCap = addOutline(new THREE.Mesh(backCapGeo, toon(PALETTE.hair)), 1.6);
  backCap.scale.set(1.04, 1.02, 0.92);
  backCap.position.set(0, 0.5, -3.2);
  backHair.add(backCap);

  const wispAngles = [-0.62, -0.31, 0, 0.31, 0.62];
  for (let i = 0; i < wispAngles.length; i++) {
    const a = wispAngles[i];
    const sideX = Math.sin(a) * 34;
    const backZ = -Math.cos(a) * 28 - 4;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sideX * 0.88, 6, backZ + 2),
      new THREE.Vector3(sideX * 1.02, -16, backZ - 2.5),
      new THREE.Vector3(sideX * 0.94, -34 + Math.abs(a) * 5, backZ - 0.5),
    ]);
    const wispGeo = track(new THREE.TubeGeometry(curve, 10, 4.4 - Math.abs(a) * 1.1, 8, false));
    const wisp = addOutline(new THREE.Mesh(wispGeo, toon(PALETTE.hair)), 1.2);
    backHair.add(wisp);
  }
  headCenter.add(backHair);

  // Top hair crown dome
  const crownGeo = track(new THREE.SphereGeometry(36.2, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.36));
  const crown = addOutline(new THREE.Mesh(crownGeo, toon(PALETTE.hair)), 1.5);
  crown.scale.set(1.03, 0.99, 0.96);
  crown.position.set(0, 1.5, -0.5);
  headCenter.add(crown);

  // Curved ellipsoid-wrapped front bangs from 2D SVG paths
  const bangEllipsoid = { rx: 35.2, ry: 35.2 * 0.95, rz: 35.2 * 0.92, radialDepth: 4.0 };
  const bangsGroup = extrudeHairFromSvg(NENE_HAIR_SVG.bangs, 75, 56, 0.94, 4.2, track, bangEllipsoid);
  bangsGroup.name = 'nene_bangs';
  bangsGroup.position.set(0, 1.5, 0);
  headCenter.add(bangsGroup);

  // Crown hair-sheen highlight tightly conformed to crown ellipsoid curve
  const highlightCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-22, 16, 25.5),
    new THREE.Vector3(-8, 22, 28.5),
    new THREE.Vector3(8, 21.5, 28.5),
    new THREE.Vector3(20, 15.5, 25.5),
  ]);
  const highlight = new THREE.Mesh(
    track(new THREE.TubeGeometry(highlightCurve, 16, 1.25, 8, false)),
    toon(PALETTE.hairHighlight)
  );
  headCenter.add(highlight);

  // Brass + terracotta hairpins anchored onto head ellipsoid surface normal
  const hairpinGroup = new THREE.Group();
  hairpinGroup.name = 'nene_hairpin';
  const pin1 = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(10, 2.4, 2.0)), toon(PALETTE.amber)),
    0.8
  );
  const pin2 = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(8.5, 2.0, 2.0)), toon(PALETTE.terracotta)),
    0.8
  );
  pin2.position.set(0.6, -3.4, 0);
  hairpinGroup.add(pin1, pin2);
  placeOnHeadEllipsoid(hairpinGroup, 19, 13, 36.2, 36.2 * 0.95, 36.2 * 0.92, 1.6);
  hairpinGroup.rotateZ(0.22);
  headCenter.add(hairpinGroup);

  // Side hair locks on springs
  const hairL = new THREE.Group();
  hairL.position.set(-28, 6, 14);
  const lockL = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockLeft, 43, 50, 0.95, 4.5, track);
  hairL.add(lockL);
  headCenter.add(hairL);

  const hairR = new THREE.Group();
  hairR.position.set(28, 6, 14);
  const lockR = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockRight, 107, 50, 0.95, 4.5, track);
  hairR.add(lockR);
  headCenter.add(hairR);

  // Bouncy ahoge tube on spring
  const ahoge = new THREE.Group();
  ahoge.name = 'nene_ahoge';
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

  // Over-ear headphones (shown when locked in; lifted +2.5px when beanie is equipped)
  const hpHead = new THREE.Group();
  hpHead.name = 'nene_hp_head';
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

  // Brass reading glasses with curved temple arms
  const glasses = new THREE.Group();
  glasses.name = 'nene_glasses';
  const brassMat = toon(PALETTE.brass);
  const rimL = new THREE.Mesh(track(new THREE.TorusGeometry(9.2, 1.1, 8, 22)), brassMat);
  rimL.position.set(-12.5, -1, 33.2);
  rimL.rotation.y = -0.22;
  const rimR = new THREE.Mesh(track(new THREE.TorusGeometry(9.2, 1.1, 8, 22)), brassMat);
  rimR.position.set(12.5, -1, 33.2);
  rimR.rotation.y = 0.22;
  const bridge = new THREE.Mesh(track(new THREE.CylinderGeometry(0.9, 0.9, 7, 8)), brassMat);
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0, 34.4);
  const makeTemple = (side: -1 | 1) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 21.5, -0.5, 31.2),
      new THREE.Vector3(side * 33.2, 0.5, 18),
      new THREE.Vector3(side * 35.4, 2.2, 3),
      new THREE.Vector3(side * 34.8, -1.5, -4),
    ]);
    return new THREE.Mesh(track(new THREE.TubeGeometry(curve, 12, 0.85, 6, false)), brassMat);
  };
  glasses.add(rimL, rimR, bridge, makeTemple(-1), makeTemple(1));
  glasses.visible = false;
  headCenter.add(glasses);

  // Outfit accessories (wardrobe, hidden by default)
  const scarf = new THREE.Group();
  scarf.name = 'outfit_scarf';
  const scarfRing = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(19.8, 4.8, 10, 22)), toon(PALETTE.amber)),
    1.2
  );
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 2, 0);
  const scarfTail = new THREE.Group();
  scarfTail.name = 'scarf_tail_pivot';
  scarfTail.position.set(10, 0, 21);
  scarfTail.rotation.x = -0.14;
  const scarfTailMesh = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(8.8, 19, 3.6)), toon(PALETTE.amber)),
    1.1
  );
  scarfTailMesh.position.set(0, -10, 0);
  scarfTailMesh.rotation.z = 0.14;
  scarfTail.add(scarfTailMesh);
  scarf.add(scarfRing, scarfTail);
  scarf.visible = false;
  neck.add(scarf);

  const catEars = new THREE.Group();
  catEars.name = 'outfit_cat_ears';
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
  beanie.name = 'outfit_beanie';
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
      depth: 2.0,
      bevelEnabled: true,
      bevelThickness: 0.6,
      bevelSize: 0.5,
      bevelSegments: 1,
    })
  );
  const starClip = addOutline(new THREE.Mesh(starClipGeo, toon(PALETTE.amber)), 0.9);
  starClip.name = 'outfit_star_clip';
  placeOnHeadEllipsoid(starClip, 19.5, 14, 36.2, 36.2 * 0.95, 36.2 * 0.92, 1.6);
  starClip.visible = false;
  headCenter.add(starClip);

  const winterCoat = new THREE.Group();
  winterCoat.name = 'outfit_winter_coat';
  const coatPts = [
    new THREE.Vector2(33.5, -15),
    new THREE.Vector2(31, -4),
    new THREE.Vector2(24.5, 14),
    new THREE.Vector2(19.5, 24),
    new THREE.Vector2(14, 28),
  ];
  const coatMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(coatPts, 22)), toon(WARDROBE_PALETTES['winter-coat'].main)),
    1.5
  );
  coatMesh.name = 'winter_coat_body';
  const coatTrim = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(32.5, 3.0, 8, 22)), toon(PALETTE.cream)),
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
  blanket.name = 'outfit_blanket';
  const blanketPts = [
    new THREE.Vector2(35.5, -10),
    new THREE.Vector2(33.5, 4),
    new THREE.Vector2(28, 19),
    new THREE.Vector2(22, 26),
    new THREE.Vector2(16.5, 29.5),
  ];
  const blanketMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(blanketPts, 20)), toon('#3C445C')),
    1.4
  );
  blanketMesh.name = 'blanket_body';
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

  // Task props parented to chest / hips / handR and desk props parented to root
  const props: PropsHandle = buildProps({ root, chest, hips, handR: armR.hand });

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

  let blanketCoatScale = 1;

  return {
    root,
    joints,
    face,
    props,
    springs: { ahoge, hairL, hairR, backHair, stringL, stringR, scarfTail },
    hitCapsule,
    setProp(p: PropId) {
      props.setProp(p);
    },
    setOutfit(o?: OutfitConfig | null) {
      scarf.visible = o?.neck === 'scarf';
      catEars.visible = o?.head === 'cat-ears';
      const beanieOn = o?.head === 'beanie';
      beanie.visible = beanieOn;
      // Prevent ahoge poke-through and beanie/headphone z-fighting.
      ahoge.visible = !beanieOn;
      hpHead.scale.setScalar(beanieOn ? 40 / 37.5 : 1);

      const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
      starClip.visible = hasStarPin;
      hairpinGroup.visible = !hasStarPin;

      const coatOn = Boolean(o?.coat || o?.neck === 'winter-coat');
      winterCoat.visible = coatOn;
      hoodieGroup.visible = !coatOn;
      blanket.visible = Boolean(o?.blanket);
      blanketCoatScale = coatOn && o?.blanket ? 1.06 : 1;
      blanket.scale.set(blanketCoatScale, 1, blanketCoatScale);

      const pal = resolveHoodiePalette(o);
      hoodieMat.color.set(pal.main);
      hoodieDarkMat.color.set(pal.dark);
      sleeveMat.color.set(coatOn ? WARDROBE_PALETTES['winter-coat'].main : pal.main);
      props.setDeskProp(o?.desk ?? null);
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
      props.setDeskGrounded(grounded);
    },
    setSitHem(amount: number) {
      const a = Math.max(0, Math.min(1, amount));
      const zScale = 1 + 0.14 * a;
      const pitchX = -0.1 * a;
      hoodieGroup.scale.set(1, 1, zScale);
      hoodieGroup.rotation.x = pitchX;
      winterCoat.scale.set(1, 1, zScale);
      winterCoat.rotation.x = pitchX;
      blanket.scale.set(blanketCoatScale, 1, blanketCoatScale * zScale);
      blanket.rotation.x = pitchX;
    },
    dispose() {
      face.dispose();
      props.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

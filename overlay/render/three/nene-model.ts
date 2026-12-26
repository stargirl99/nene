import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import {
  ACCESSORY_PALETTES,
  resolveCollarColor,
  resolveCuffColor,
  resolveFaceAccessory,
  resolveHoodiePalette,
  resolveOuterwear,
  resolveSleeveColor,
  WARDROBE_PALETTES,
} from '../../../ui-shared/wardrobe-palettes.mjs';
import type { PropId } from '../../actor/types.ts';
import { createFaceDecal, type FaceDecalHandle } from './face.ts';
import { NENE_HAIR_SVG } from './hair-paths.ts';
import { addOutline, PALETTE, skinToon, toon, weldOutlineNormals } from './materials.ts';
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
  face?: string | null;
  neck?: string | null;
  outerwear?: string | null;
  muka?: string | null;
  hoodie?: string | null;
  desk?: string | null;
  mukaSkin?: string | null;
  coat?: boolean;
  blanket?: boolean;
  headphones?: boolean;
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
  setHemSway(sway: number): void;
  dispose(): void;
}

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
  return weldOutlineNormals(geo);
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
        weldOutlineNormals(geo);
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

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

function createCatEarShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w, 0);
  s.quadraticCurveTo(-w * 0.72, h * 0.68, 0, h);
  s.quadraticCurveTo(w * 0.72, h * 0.68, w, 0);
  s.quadraticCurveTo(0, -1.6, -w, 0);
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

  const shadowMat = track(
    new THREE.MeshBasicMaterial({ color: 0x090a10, transparent: true, opacity: 0.35, depthWrite: false })
  );
  const shadow = new THREE.Mesh(track(new THREE.CircleGeometry(26, 20)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.5, -2);
  root.add(shadow);

  // Oversized cozy hoodie dress (oval Z = 0.86 for soft anime 3/4 profile)
  const TORSO_Z = 0.86;
  const hoodiePts = [
    new THREE.Vector2(27.5, -15),
    new THREE.Vector2(30.5, -14),
    new THREE.Vector2(28.5, -6),
    new THREE.Vector2(23.5, 10),
    new THREE.Vector2(19.5, 24),
    new THREE.Vector2(13, 28),
  ];
  const hoodieMat = track(toon(PALETTE.hoodie, {}));
  const hoodieDarkMat = track(toon(PALETTE.hoodieDark, {}));
  const sleeveMat = track(toon(PALETTE.hoodie, {}));
  const innerTeeMat = track(toon(PALETTE.cream, {}));
  const drawstringMat = track(toon(WARDROBE_PALETTES.default.drawstring, {}));
  const drawstringTipMat = track(toon(WARDROBE_PALETTES.default.tip, {}));
  const glassesMat = track(toon(PALETTE.brass, {}));

  const hoodieGroup = new THREE.Group();
  hoodieGroup.name = 'nene_hoodie';
  const hoodieMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(hoodiePts, 24)), hoodieMat),
    1.6
  );
  hoodieMesh.name = 'hoodie_body';
  const hoodieOutline = hoodieMesh.getObjectByName('hoodie_body_outline') ?? hoodieMesh.children[0] ?? null;
  hoodieGroup.add(hoodieMesh);

  // Soft beveled kangaroo pocket
  const pocketGeo = weldOutlineNormals(
    track(
      new THREE.ExtrudeGeometry(createRoundedRectShape(21, 10, 3.2), {
        depth: 2.6,
        bevelEnabled: true,
        bevelThickness: 0.8,
        bevelSize: 0.8,
        bevelSegments: 2,
      })
    )
  );
  const pocketMesh = addOutline(new THREE.Mesh(pocketGeo, hoodieDarkMat), 0.75);
  pocketMesh.position.set(0, -6.5, 24.4);
  pocketMesh.rotation.x = -0.18;
  hoodieGroup.add(pocketMesh);

  hoodieGroup.position.set(0, 4, 0);
  hoodieGroup.scale.set(1, 1, TORSO_Z);
  hips.add(hoodieGroup);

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

  const innerShirt = new THREE.Mesh(track(new THREE.CylinderGeometry(11.5, 12.5, 7, 16)), innerTeeMat);
  innerShirt.position.set(0, 6.5, 2);
  chest.add(innerShirt);

  const makeDrawstring = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 5.2, 3, 16.5);
    const cord = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 0.95, 12.5, 8)), drawstringMat);
    cord.position.set(0, -6.2, 0);
    const tip = new THREE.Mesh(track(new THREE.SphereGeometry(1.55, 8, 8)), drawstringTipMat);
    tip.position.set(0, -12.5, 0);
    pivot.add(cord, tip);
    chest.add(pivot);
    return pivot;
  };
  const stringL = makeDrawstring(-1);
  const stringR = makeDrawstring(1);

  const hpNeck = new THREE.Group();
  hpNeck.name = 'nene_hp_neck';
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

  const cuffPts = [
    new THREE.Vector2(5.4, -2.4),
    new THREE.Vector2(6.9, -1.7),
    new THREE.Vector2(7.3, 0),
    new THREE.Vector2(6.6, 1.6),
    new THREE.Vector2(5.6, 2.3),
  ];
  const cuffGeo = track(new THREE.LatheGeometry(cuffPts, 18));
  const cuffMat = track(toon(PALETTE.cuffs, {}));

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
    const cuff = addOutline(new THREE.Mesh(cuffGeo, cuffMat), 1.0);
    cuff.name = side < 0 ? 'cuff_l' : 'cuff_r';
    cuff.position.set(0, -11.2, 0);
    forearm.add(foreMesh, cuff);

    const hand = new THREE.Group();
    hand.position.set(0, -13, 0);
    forearm.add(hand);
    const handMesh = addOutline(
      new THREE.Mesh(track(new THREE.SphereGeometry(5.2, 12, 10)), skinToon(PALETTE.skin)),
      1.1
    );
    hand.add(handMesh);

    return { shoulder, upperArm, forearm, hand };
  };

  const armL = buildArm(-1);
  const armR = buildArm(1);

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

  // Head sphere with warm peach skin ramp
  const headGeo = track(new THREE.SphereGeometry(34, 24, 20));
  const headMesh = addOutline(new THREE.Mesh(headGeo, skinToon(PALETTE.skin)), 1.6);
  headMesh.scale.set(1, 0.95, 0.92);
  headCenter.add(headMesh);

  const face = createFaceDecal();
  headCenter.add(face.mesh);

  const backHair = new THREE.Group();
  backHair.name = 'nene_back_hair';
  backHair.position.set(0, 1, -2);
  const backCapGeo = track(new THREE.SphereGeometry(36.6, 24, 20));
  const backCap = addOutline(new THREE.Mesh(backCapGeo, toon(PALETTE.hair)), 1.6);
  backCap.scale.set(1.04, 1.02, 0.92);
  backCap.position.set(0, 0.5, -3.2);
  backHair.add(backCap);

  // Tapered back-hair strands follow the rear hair silhouette to soft pointed tips.
  const wispAngles = [-0.62, -0.31, 0, 0.31, 0.62];
  for (let i = 0; i < wispAngles.length; i++) {
    const a = wispAngles[i];
    const sideX = Math.sin(a) * 33;
    const backZ = -Math.cos(a) * 27 - 3.5;
    const wispLen = 40 - Math.abs(a) * 5;
    const topR = 4.6 - Math.abs(a) * 0.9;
    const wispPivot = new THREE.Group();
    wispPivot.position.set(sideX * 0.9, 6, backZ + 1.5);
    wispPivot.rotation.z = Math.sin(a) * 0.14;
    wispPivot.rotation.x = 0.08;

    const upperLen = wispLen * 0.56;
    const lowerLen = wispLen * 0.44;
    const midR = topR * 0.72;
    const upperWisp = addOutline(
      new THREE.Mesh(track(new THREE.CylinderGeometry(topR, midR, upperLen, 8)), toon(PALETTE.hair)),
      1.15
    );
    upperWisp.position.set(0, -upperLen * 0.5, 0);
    const tipWisp = addOutline(
      new THREE.Mesh(track(new THREE.CylinderGeometry(midR, 0.9, lowerLen, 8)), toon(PALETTE.hair)),
      1.0
    );
    tipWisp.position.set(0, -upperLen - lowerLen * 0.48, 0.8);
    tipWisp.rotation.x = -0.14;
    wispPivot.add(upperWisp, tipWisp);
    backHair.add(wispPivot);
  }
  headCenter.add(backHair);

  const crownGeo = track(new THREE.SphereGeometry(36.2, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.36));
  // Omit open-equator outline on crown cap; backCap and bangs provide the full silhouette contour without a mid-hair seam.
  const crown = new THREE.Mesh(crownGeo, toon(PALETTE.hair));
  crown.scale.set(1.03, 0.99, 0.96);
  crown.position.set(0, 1.5, -0.5);
  headCenter.add(crown);

  const bangEllipsoid = { rx: 35.2, ry: 35.2 * 0.95, rz: 35.2 * 0.92, radialDepth: 4.0 };
  const bangsGroup = extrudeHairFromSvg(NENE_HAIR_SVG.bangs, 75, 56, 0.94, 4.2, track, bangEllipsoid);
  bangsGroup.name = 'nene_bangs';
  bangsGroup.position.set(0, 1.5, 0);
  headCenter.add(bangsGroup);

  // Subtle broken anime hair sheen tucked onto bangs surface (hidden under beanie/beret).
  const hairHighlightGroup = new THREE.Group();
  hairHighlightGroup.name = 'nene_hair_highlight';
  const hairSheenMat = track(toon('#454C66', { rimStrength: 0.06 }));
  const hlCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-19.5, 16.2, 25.0),
    new THREE.Vector3(-11.5, 19.6, 27.2),
    new THREE.Vector3(-3.5, 19.8, 28.1),
  ]);
  const hlCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(4.2, 19.6, 28.0),
    new THREE.Vector3(12.2, 19.0, 26.8),
    new THREE.Vector3(18.5, 15.6, 24.8),
  ]);
  hairHighlightGroup.add(
    new THREE.Mesh(track(new THREE.TubeGeometry(hlCurveL, 12, 0.58, 8, false)), hairSheenMat),
    new THREE.Mesh(track(new THREE.TubeGeometry(hlCurveR, 12, 0.54, 8, false)), hairSheenMat)
  );
  headCenter.add(hairHighlightGroup);

  const hairpinGroup = new THREE.Group();
  hairpinGroup.name = 'nene_hairpin';
  const pin1 = addOutline(
    new THREE.Mesh(weldOutlineNormals(track(new THREE.BoxGeometry(10, 2.4, 2.0))), toon(PALETTE.amber)),
    0.8
  );
  const pin2 = addOutline(
    new THREE.Mesh(weldOutlineNormals(track(new THREE.BoxGeometry(8.5, 2.0, 2.0))), toon(PALETTE.terracotta)),
    0.8
  );
  pin2.position.set(0.6, -3.4, 0);
  hairpinGroup.add(pin1, pin2);
  placeOnHeadEllipsoid(hairpinGroup, 19, 13, 36.2, 36.2 * 0.95, 36.2 * 0.92, 1.6);
  hairpinGroup.rotateZ(0.22);
  headCenter.add(hairpinGroup);

  // Side hair locks angled gently inward so 3/4 views wrap softly around cheeks
  const hairL = new THREE.Group();
  hairL.position.set(-28, 6, 14);
  const lockL = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockLeft, 43, 50, 0.95, 4.2, track);
  lockL.rotation.y = 0.24;
  hairL.add(lockL);
  headCenter.add(hairL);

  const hairR = new THREE.Group();
  hairR.position.set(28, 6, 14);
  const lockR = extrudeHairFromSvg(NENE_HAIR_SVG.sideLockRight, 107, 50, 0.95, 4.2, track);
  lockR.rotation.y = -0.24;
  hairR.add(lockR);
  headCenter.add(hairR);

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

  // Over-ear headphones (earcups counter-scaled when lifted over beanie so they stay true size)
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
  const earCupL = makeEarCup(-1);
  const earCupR = makeEarCup(1);
  hpHead.add(hpArc, earCupL, earCupR);
  hpHead.visible = false;
  headCenter.add(hpHead);

  // Shared temple + bridge curves aligned precisely to lens centers (±11.6, -1.2, 31.8), yaw ±0.20, radius 8.3.
  const makeTemple = (side: -1 | 1, mat: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 19.7, -0.4, 30.1),
      new THREE.Vector3(side * 26.8, 0.3, 22.0),
      new THREE.Vector3(side * 31.4, 1.0, 10.5),
      new THREE.Vector3(side * 32.0, -1.2, -2.0),
    ]);
    return new THREE.Mesh(track(new THREE.TubeGeometry(curve, 12, 0.72, 6, false)), mat);
  };
  const bridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.5, -0.6, 33.4),
    new THREE.Vector3(0, 0.1, 33.9),
    new THREE.Vector3(3.5, -0.6, 33.4),
  ]);
  const bridgeGeo = track(new THREE.TubeGeometry(bridgeCurve, 8, 0.75, 6, false));

  // Reading / equippable round glasses
  const glasses = new THREE.Group();
  glasses.name = 'nene_glasses';
  const roundRimGeo = track(new THREE.TorusGeometry(8.3, 1.0, 8, 22));
  const rimL = new THREE.Mesh(roundRimGeo, glassesMat);
  rimL.position.set(-11.6, -1.2, 31.8);
  rimL.rotation.y = -0.20;
  const rimR = new THREE.Mesh(roundRimGeo, glassesMat);
  rimR.position.set(11.6, -1.2, 31.8);
  rimR.rotation.y = 0.20;
  const bridge = new THREE.Mesh(bridgeGeo, glassesMat);
  glasses.add(rimL, rimR, bridge, makeTemple(-1, glassesMat), makeTemple(1, glassesMat));
  glasses.visible = false;
  headCenter.add(glasses);

  // Half-rim browline glasses (face slot): coplanar parent lens groups prevent XYZ Euler yaw flip on lower wire.
  const glassesHalf = new THREE.Group();
  glassesHalf.name = 'nene_glasses_half';
  const halfFrameMat = toon(ACCESSORY_PALETTES['glasses-half'].frame);
  const halfAccentMat = toon(ACCESSORY_PALETTES['glasses-half'].bridge);
  const browGeo = track(new THREE.TorusGeometry(8.3, 1.15, 8, 20, Math.PI * 0.96));
  const halfWireGeo = track(new THREE.TorusGeometry(8.3, 0.34, 6, 18, Math.PI * 0.92));
  const makeHalfLens = (side: -1 | 1) => {
    const lens = new THREE.Group();
    lens.name = side < 0 ? 'glasses_half_lens_l' : 'glasses_half_lens_r';
    lens.position.set(side * 11.6, -1.2, 31.8);
    lens.rotation.y = side * 0.20;
    const brow = new THREE.Mesh(browGeo, halfFrameMat);
    brow.rotation.z = Math.PI * 0.02;
    const wire = new THREE.Mesh(halfWireGeo, halfAccentMat);
    wire.rotation.z = Math.PI + Math.PI * 0.04;
    lens.add(brow, wire);
    return lens;
  };
  const halfBridge = new THREE.Mesh(bridgeGeo, halfAccentMat);
  glassesHalf.add(
    makeHalfLens(-1),
    makeHalfLens(1),
    halfBridge,
    makeTemple(-1, halfFrameMat),
    makeTemple(1, halfFrameMat)
  );
  glassesHalf.visible = false;
  headCenter.add(glassesHalf);

  // Cheek bandaid (face slot)
  const blushBandaid = new THREE.Group();
  blushBandaid.name = 'nene_blush_bandaid';
  const bandaidGeo = weldOutlineNormals(
    track(
      new THREE.ExtrudeGeometry(createRoundedRectShape(11.2, 4.3, 1.7), {
        depth: 0.85,
        bevelEnabled: true,
        bevelThickness: 0.25,
        bevelSize: 0.2,
        bevelSegments: 1,
      })
    )
  );
  const bandaidBase = addOutline(
    new THREE.Mesh(bandaidGeo, toon(ACCESSORY_PALETTES['blush-bandaid'].base)),
    0.45
  );
  bandaidBase.position.z = -0.35;
  const bandaidPad = new THREE.Mesh(
    track(new THREE.BoxGeometry(4.4, 3.5, 1.05)),
    toon(ACCESSORY_PALETTES['blush-bandaid'].pad)
  );
  bandaidPad.position.z = 0.25;
  const dotGeo = track(new THREE.SphereGeometry(0.36, 6, 6));
  const dotMat = toon(ACCESSORY_PALETTES['blush-bandaid'].dot);
  for (const [dx, dy] of [
    [-3.8, 0.7],
    [-3.8, -0.7],
    [3.8, 0.7],
    [3.8, -0.7],
  ]) {
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.set(dx, dy, 0.72);
    blushBandaid.add(dot);
  }
  blushBandaid.add(bandaidBase, bandaidPad);
  placeOnHeadEllipsoid(blushBandaid, 17.5, -9.5, 34.4, 34.4 * 0.95, 34.4 * 0.92, 0.75);
  blushBandaid.rotateZ(-0.22);
  blushBandaid.visible = false;
  headCenter.add(blushBandaid);

  // Scarf with curved draped knit tail, stripe, and fringe (stacks cleanly with outerwear)
  const scarf = new THREE.Group();
  scarf.name = 'outfit_scarf';
  const scarfRing = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(19.8, 4.9, 10, 24)), toon(ACCESSORY_PALETTES.scarf.main)),
    1.2
  );
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 2, 0);
  const scarfTail = new THREE.Group();
  scarfTail.name = 'scarf_tail_pivot';
  scarfTail.position.set(10, 0, 20.5);
  scarfTail.rotation.x = -0.14;
  const tailGeo = weldOutlineNormals(
    track(
      new THREE.ExtrudeGeometry(createRoundedRectShape(8.8, 19, 2.2), {
        depth: 2.8,
        bevelEnabled: true,
        bevelThickness: 0.6,
        bevelSize: 0.5,
        bevelSegments: 2,
      })
    )
  );
  const scarfTailMesh = addOutline(new THREE.Mesh(tailGeo, toon(ACCESSORY_PALETTES.scarf.dark)), 1.0);
  scarfTailMesh.position.set(0, -10, -1.4);
  scarfTailMesh.rotation.z = 0.14;
  const scarfStripe = new THREE.Mesh(
    track(new THREE.BoxGeometry(8.9, 2.6, 3.8)),
    toon(ACCESSORY_PALETTES.scarf.stripe)
  );
  scarfStripe.position.set(0.6, -14.5, 0);
  scarfStripe.rotation.z = 0.14;
  const scarfFringe = new THREE.Mesh(
    track(new THREE.BoxGeometry(8.4, 2.2, 3.0)),
    toon(ACCESSORY_PALETTES.scarf.fringe)
  );
  scarfFringe.position.set(1.2, -20.2, 0);
  scarfFringe.rotation.z = 0.14;
  scarfTail.add(scarfTailMesh, scarfStripe, scarfFringe);
  scarf.add(scarfRing, scarfTail);
  scarf.visible = false;
  neck.add(scarf);

  // Sculpted smooth cat ears offset behind headphone band so hpArc never slices them
  const catEars = new THREE.Group();
  catEars.name = 'outfit_cat_ears';
  const catOuterGeo = weldOutlineNormals(
    track(
      new THREE.ExtrudeGeometry(createCatEarShape(8.2, 16), {
        depth: 3.6,
        bevelEnabled: true,
        bevelThickness: 1.0,
        bevelSize: 0.8,
        bevelSegments: 2,
      })
    )
  );
  const catInnerGeo = track(
    new THREE.ExtrudeGeometry(createCatEarShape(4.6, 10.5), {
      depth: 1.2,
      bevelEnabled: false,
    })
  );
  const makeCatEar = (side: -1 | 1) => {
    const g = new THREE.Group();
    const outer = addOutline(new THREE.Mesh(catOuterGeo, toon(ACCESSORY_PALETTES['cat-ears'].outer)), 1.1);
    outer.position.set(0, 0, -1.8);
    const inner = new THREE.Mesh(catInnerGeo, toon(ACCESSORY_PALETTES['cat-ears'].inner));
    inner.position.set(0, 1.5, 1.8);
    g.add(outer, inner);
    g.position.set(side * 21, 30, -5.5);
    g.rotation.z = -side * 0.36;
    g.rotation.y = side * 0.14;
    return g;
  };
  catEars.add(makeCatEar(-1), makeCatEar(1));
  catEars.visible = false;
  headCenter.add(catEars);

  // Knit beanie sized cleanly outside crown & bangs so hair never pokes through
  const beanie = new THREE.Group();
  beanie.name = 'outfit_beanie';
  const beanieDome = addOutline(
    new THREE.Mesh(
      track(new THREE.SphereGeometry(38.6, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.43)),
      toon(ACCESSORY_PALETTES.beanie.dome)
    ),
    1.35
  );
  const beanieBrim = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(37.2, 3.8, 10, 24)), toon(ACCESSORY_PALETTES.beanie.brim)),
    1.15
  );
  beanieBrim.rotation.x = Math.PI / 2;
  beanieBrim.position.y = 3.8;
  const beaniePom = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(6.0, 12, 10)), toon(ACCESSORY_PALETTES.beanie.pom)),
    1.0
  );
  beaniePom.position.set(0, 40.4, -1);
  beanie.add(beanieDome, beanieBrim, beaniePom);
  beanie.position.set(0, 5.2, -0.8);
  beanie.visible = false;
  headCenter.add(beanie);

  // Tilted wool painter beret seated flush on the crown
  const beret = new THREE.Group();
  beret.name = 'outfit_beret';
  const beretTop = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(31.5, 22, 14)), toon(ACCESSORY_PALETTES.beret.main)),
    1.3
  );
  beretTop.scale.set(1.14, 0.34, 1.06);
  beretTop.position.set(0, 5.5, 0);
  const beretBand = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(28.0, 2.8, 8, 22)), toon(ACCESSORY_PALETTES.beret.dark)),
    1.0
  );
  beretBand.rotation.x = Math.PI / 2;
  beretBand.position.set(0, -1.5, 0);
  const beretStem = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(1.4, 2.0, 6.0, 8)), toon(ACCESSORY_PALETTES.beret.stem)),
    0.7
  );
  beretStem.position.set(1.2, 17.5, 0);
  beretStem.rotation.z = -0.24;
  beret.add(beretTop, beretBand, beretStem);
  beret.position.set(-3.5, 25.5, -1.5);
  beret.rotation.z = 0.22;
  beret.rotation.x = -0.10;
  beret.visible = false;
  headCenter.add(beret);

  const starClipGeo = weldOutlineNormals(
    track(
      new THREE.ExtrudeGeometry(createStarShape(7.5, 3.4), {
        depth: 2.0,
        bevelEnabled: true,
        bevelThickness: 0.6,
        bevelSize: 0.5,
        bevelSegments: 1,
      })
    )
  );
  const starClip = addOutline(new THREE.Mesh(starClipGeo, toon(ACCESSORY_PALETTES['star-pin'].main)), 0.9);
  starClip.name = 'outfit_star_clip';
  placeOnHeadEllipsoid(starClip, 19.5, 14, 36.2, 36.2 * 0.95, 36.2 * 0.92, 1.6);
  starClip.visible = false;
  headCenter.add(starClip);

  // Twin-loop hair ribbon bow (new head item)
  const hairRibbon = new THREE.Group();
  hairRibbon.name = 'outfit_hair_ribbon';
  const ribLoopGeo = track(new THREE.SphereGeometry(5.6, 12, 10));
  const ribL = addOutline(new THREE.Mesh(ribLoopGeo, toon(ACCESSORY_PALETTES['hair-ribbon'].main)), 0.8);
  ribL.scale.set(1.3, 0.82, 0.55);
  ribL.position.set(-5.8, 0.4, 0);
  ribL.rotation.z = 0.25;
  const ribR = addOutline(new THREE.Mesh(ribLoopGeo, toon(ACCESSORY_PALETTES['hair-ribbon'].main)), 0.8);
  ribR.scale.set(1.3, 0.82, 0.55);
  ribR.position.set(5.8, 0.4, 0);
  ribR.rotation.z = -0.25;
  const ribKnot = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(2.8, 10, 8)), toon(ACCESSORY_PALETTES['hair-ribbon'].knot)),
    0.6
  );
  const ribTailGeo = track(new THREE.BoxGeometry(2.6, 9, 1.2));
  const ribTailL = new THREE.Mesh(ribTailGeo, toon(ACCESSORY_PALETTES['hair-ribbon'].dark));
  ribTailL.position.set(-2.5, -5.5, -0.5);
  ribTailL.rotation.z = 0.22;
  const ribTailR = new THREE.Mesh(ribTailGeo, toon(ACCESSORY_PALETTES['hair-ribbon'].dark));
  ribTailR.position.set(2.5, -5.5, -0.5);
  ribTailR.rotation.z = -0.22;
  hairRibbon.add(ribL, ribR, ribKnot, ribTailL, ribTailR);
  placeOnHeadEllipsoid(hairRibbon, 20, 14, 36.2, 36.2 * 0.95, 36.2 * 0.92, 2.0);
  hairRibbon.rotateZ(0.24);
  hairRibbon.visible = false;
  headCenter.add(hairRibbon);

  // Winter duffle coat with cream fur trim, lapels, and golden toggles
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
    new THREE.Mesh(track(new THREE.TorusGeometry(32.5, 3.0, 8, 22)), toon(WARDROBE_PALETTES['winter-coat'].trim)),
    1.1
  );
  coatTrim.rotation.x = Math.PI / 2;
  coatTrim.position.y = -14;
  const toggleGeo = track(new THREE.CapsuleGeometry(1.3, 4.2, 4, 8));
  const toggleMat = toon(WARDROBE_PALETTES['winter-coat'].toggle);
  const toggle1 = new THREE.Mesh(toggleGeo, toggleMat);
  toggle1.rotation.z = Math.PI / 2;
  toggle1.position.set(0, 11, 24.2);
  const toggle2 = new THREE.Mesh(toggleGeo, toggleMat);
  toggle2.rotation.z = Math.PI / 2;
  toggle2.position.set(0, 1, 28.4);
  const coatPlacket = new THREE.Mesh(
    track(new THREE.BoxGeometry(2.0, 38, 2.0)),
    toon(WARDROBE_PALETTES['winter-coat'].seam)
  );
  coatPlacket.position.set(0, 5, 25.5);
  coatPlacket.rotation.x = -0.18;
  winterCoat.add(coatMesh, coatTrim, coatPlacket, toggle1, toggle2);
  winterCoat.position.set(0, 4, 0);
  winterCoat.scale.set(1, 1, TORSO_Z);
  winterCoat.visible = false;
  hips.add(winterCoat);

  // Shared helpers for open-front outerwear (cardigan & flannel) so plackets, buttons, and stripes hug the exact Lathe edge.
  const OPEN_PHI_START = Math.PI * 0.14;
  const OPEN_PHI_LEN = Math.PI * 1.72;
  const openOuterPts = [
    new THREE.Vector2(33.2, -14.8),
    new THREE.Vector2(31.2, -5.0),
    new THREE.Vector2(25.8, 12.0),
    new THREE.Vector2(21.0, 23.5),
    new THREE.Vector2(15.2, 27.5),
  ];
  const sampleOuterR = (y: number): number => {
    for (let i = 0; i < openOuterPts.length - 1; i++) {
      const a = openOuterPts[i];
      const b = openOuterPts[i + 1];
      if (y >= a.y && y <= b.y) {
        const t = (y - a.y) / Math.max(1e-4, b.y - a.y);
        return a.x + (b.x - a.x) * t;
      }
    }
    return y < openOuterPts[0].y ? openOuterPts[0].x : openOuterPts[openOuterPts.length - 1].x;
  };
  const buildPlacketCurve = (side: -1 | 1, rOff = 0.25) =>
    new THREE.CatmullRomCurve3(
      openOuterPts.map(
        (p) =>
          new THREE.Vector3(
            side * (p.x + rOff) * Math.sin(OPEN_PHI_START),
            p.y,
            (p.x + rOff) * Math.cos(OPEN_PHI_START)
          )
      )
    );
  const buildLatheBand = (y: number, rOff: number, tubeR: number, mat: THREE.Material) => {
    const r = sampleOuterR(y) + rOff;
    const steps = 20;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const phi = OPEN_PHI_START + 0.02 + (OPEN_PHI_LEN - 0.04) * (i / steps);
      pts.push(new THREE.Vector3(r * Math.sin(phi), y, r * Math.cos(phi)));
    }
    return new THREE.Mesh(track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, tubeR, 6, false)), mat);
  };
  const buildVerticalStripe = (phi: number, rOff: number, tubeR: number, mat: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3(
      openOuterPts.map(
        (p) => new THREE.Vector3((p.x + rOff) * Math.sin(phi), p.y, (p.x + rOff) * Math.cos(phi))
      )
    );
    return new THREE.Mesh(track(new THREE.TubeGeometry(curve, 14, tubeR, 6, false)), mat);
  };

  // Open-front knit cardigan (layers cleanly over shrunken inner hoodie with zero z-fighting)
  const cardigan = new THREE.Group();
  cardigan.name = 'outfit_cardigan_knit';
  const cardGeo = track(new THREE.LatheGeometry(openOuterPts, 22, OPEN_PHI_START, OPEN_PHI_LEN));
  const cardMat = track(toon(WARDROBE_PALETTES['cardigan-knit'].main, { side: THREE.DoubleSide }));
  const cardMesh = addOutline(new THREE.Mesh(cardGeo, cardMat), 1.3);
  cardMesh.name = 'cardigan_body';
  const cardTrimMat = toon(WARDROBE_PALETTES['cardigan-knit'].trim);
  const trimL = new THREE.Mesh(track(new THREE.TubeGeometry(buildPlacketCurve(-1), 16, 1.45, 8, false)), cardTrimMat);
  const trimR = new THREE.Mesh(track(new THREE.TubeGeometry(buildPlacketCurve(1), 16, 1.45, 8, false)), cardTrimMat);
  const cardHem = buildLatheBand(-14.6, 0.25, 1.25, cardTrimMat);
  const btnGeo = track(new THREE.SphereGeometry(1.55, 8, 8));
  const btnMat = toon(WARDROBE_PALETTES['cardigan-knit'].button);
  for (const by of [12, 2.5, -7]) {
    const r = sampleOuterR(by) + 0.9;
    const phi = OPEN_PHI_START + 0.08;
    const b = new THREE.Mesh(btnGeo, btnMat);
    b.position.set(-r * Math.sin(phi), by, r * Math.cos(phi));
    cardigan.add(b);
  }
  cardigan.add(cardMesh, trimL, trimR, cardHem);
  cardigan.position.set(0, 4, 0);
  cardigan.scale.set(1, 1, TORSO_Z);
  cardigan.visible = false;
  hips.add(cardigan);

  // Open-front rust/navy/amber plaid flannel overshirt (outerwear slot)
  const flannel = new THREE.Group();
  flannel.name = 'outfit_flannel_plaid';
  const flanPal = WARDROBE_PALETTES['flannel-plaid'];
  const flanGeo = track(new THREE.LatheGeometry(openOuterPts, 22, OPEN_PHI_START, OPEN_PHI_LEN));
  const flanMat = track(toon(flanPal.main, { side: THREE.DoubleSide }));
  const flanMesh = addOutline(new THREE.Mesh(flanGeo, flanMat), 1.3);
  flanMesh.name = 'flannel_body';

  const flanStripeMat = toon(flanPal.stripe);
  const flanTrimMat = toon(flanPal.trim);
  const flanDarkMat = toon(flanPal.dark);
  const flanBand1 = buildLatheBand(4.5, 0.35, 0.72, flanStripeMat);
  const flanBand2 = buildLatheBand(-6.5, 0.35, 0.85, flanTrimMat);
  const flanHem = buildLatheBand(-14.6, 0.25, 1.05, flanDarkMat);
  const flanVStripeL = buildVerticalStripe(-Math.PI * 0.36, 0.32, 0.62, flanTrimMat);
  const flanVStripeR = buildVerticalStripe(Math.PI * 0.36, 0.32, 0.62, flanTrimMat);

  const flanLapelL = new THREE.Mesh(
    track(new THREE.TubeGeometry(buildPlacketCurve(-1), 16, 1.4, 8, false)),
    flanDarkMat
  );
  const flanLapelR = new THREE.Mesh(
    track(new THREE.TubeGeometry(buildPlacketCurve(1), 16, 1.4, 8, false)),
    flanDarkMat
  );

  const flanBtnGeo = track(new THREE.SphereGeometry(1.4, 8, 8));
  const flanBtnMat = toon(flanPal.button);
  for (const by of [12, 2.5, -7]) {
    const r = sampleOuterR(by) + 0.9;
    const phi = OPEN_PHI_START + 0.08;
    const b = new THREE.Mesh(flanBtnGeo, flanBtnMat);
    b.position.set(-r * Math.sin(phi), by, r * Math.cos(phi));
    flannel.add(b);
  }
  flannel.add(
    flanMesh,
    flanBand1,
    flanBand2,
    flanHem,
    flanVStripeL,
    flanVStripeR,
    flanLapelL,
    flanLapelR
  );
  flannel.position.set(0, 4, 0);
  flannel.scale.set(1, 1, TORSO_Z);
  flannel.visible = false;
  hips.add(flannel);

  // Night-owl cozy shoulder blanket shawl with softened drape hugging shoulders
  const blanket = new THREE.Group();
  blanket.name = 'outfit_blanket';
  const blanketPts = [
    new THREE.Vector2(32.5, 1),
    new THREE.Vector2(31.2, 9),
    new THREE.Vector2(26.8, 19),
    new THREE.Vector2(21.5, 26),
    new THREE.Vector2(15.8, 29.5),
  ];
  const blanketMesh = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(blanketPts, 20)), toon('#3C445C')),
    1.35
  );
  blanketMesh.name = 'blanket_body';
  const blanketHem = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(31.8, 1.9, 8, 20)), toon(PALETTE.amber)),
    0.85
  );
  blanketHem.rotation.x = Math.PI / 2;
  blanketHem.position.y = 1.6;
  blanket.add(blanketMesh, blanketHem);
  blanket.position.set(0, 6, 0);
  blanket.scale.set(1, 1, TORSO_Z);
  blanket.visible = false;
  hips.add(blanket);

  const props: PropsHandle = buildProps({ root, chest, hips, handR: armR.hand });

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
  let hoodieScaleX = 1;
  let hoodieScaleY = 1;
  let hoodieScaleZ = 1;
  let lastSitAmount = 0;
  let hasScarf = false;
  let hasOuterwearOrBlanket = false;
  let hpActive = false;
  let poseGlasses = false;
  let outfitGlassesRound = false;
  let outfitGlassesHalf = false;

  function syncHeadphones() {
    hpHead.visible = hpActive;
    // Hide neck-resting headphones whenever a scarf or outerwear/blanket covers the collar area.
    hpNeck.visible = !hpActive && !hasScarf && !hasOuterwearOrBlanket;
  }

  function applySitHem(amount: number) {
    const a = Math.max(0, Math.min(1, amount));
    lastSitAmount = a;
    const zScale = TORSO_Z * (1 + 0.14 * a);
    const pitchX = -0.1 * a;
    const yLift = 4 + 4.5 * a;
    hoodieGroup.position.y = yLift;
    hoodieGroup.scale.set(hoodieScaleX, hoodieScaleY, hoodieScaleZ * zScale);
    hoodieGroup.rotation.x = pitchX;
    winterCoat.position.y = yLift;
    winterCoat.scale.set(1, 1, zScale);
    winterCoat.rotation.x = pitchX;
    cardigan.position.y = yLift;
    cardigan.scale.set(1, 1, zScale);
    cardigan.rotation.x = pitchX;
    flannel.position.y = yLift;
    flannel.scale.set(1, 1, zScale);
    flannel.rotation.x = pitchX;
    blanket.position.y = 6 + 3.5 * a;
    blanket.scale.set(blanketCoatScale, 1, blanketCoatScale * zScale);
    blanket.rotation.x = pitchX;
  }

  function syncGlasses() {
    if (outfitGlassesHalf) {
      glassesHalf.visible = true;
      glasses.visible = false;
    } else {
      glassesHalf.visible = false;
      glasses.visible = poseGlasses || outfitGlassesRound;
      glassesMat.color.set(
        outfitGlassesRound ? ACCESSORY_PALETTES['glasses-round'].frame : PALETTE.brass
      );
    }
  }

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
      hasScarf = o?.neck === 'scarf';
      scarf.visible = hasScarf;

      const beanieOn = o?.head === 'beanie';
      const beretOn = o?.head === 'beret';
      const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
      const hasRibbon = o?.head === 'hair-ribbon';

      const faceItem = resolveFaceAccessory(o);
      outfitGlassesRound = faceItem === 'glasses-round';
      outfitGlassesHalf = faceItem === 'glasses-half';
      blushBandaid.visible = faceItem === 'blush-bandaid';

      catEars.visible = o?.head === 'cat-ears';
      beanie.visible = beanieOn;
      beret.visible = beretOn;
      crown.visible = !beanieOn;
      ahoge.visible = !beanieOn && !beretOn;
      hairHighlightGroup.visible = !beanieOn && !beretOn;

      // Lift headphone headband radius over beanie or beret while keeping earcups true to size.
      const hpScale = beanieOn ? 41.5 / 37.5 : beretOn ? 39.4 / 37.5 : 1;
      hpHead.scale.setScalar(hpScale);
      const cupInv = 1 / hpScale;
      earCupL.scale.setScalar(cupInv);
      earCupR.scale.setScalar(cupInv);

      starClip.visible = hasStarPin && !beanieOn;
      hairRibbon.visible = hasRibbon && !beanieOn;
      hairpinGroup.visible = !hasStarPin && !hasRibbon && !beanieOn && !beretOn;

      const outer = resolveOuterwear(o);
      const coatOn = outer === 'winter-coat';
      const cardiganOn = outer === 'cardigan-knit';
      const flannelOn = outer === 'flannel-plaid';
      const openOuterOn = cardiganOn || flannelOn;
      const blanketOn = Boolean(o?.blanket);
      hasOuterwearOrBlanket = coatOn || openOuterOn || blanketOn;

      winterCoat.visible = coatOn;
      cardigan.visible = cardiganOn;
      flannel.visible = flannelOn;
      hoodieGroup.visible = !coatOn;
      blanket.visible = blanketOn;
      blanketCoatScale = (coatOn || openOuterOn) && blanketOn ? 1.07 : 1;

      // Shrink inner hoodie + hide pocket/outline/rear fold under open-front outerwear to prevent z-fighting.
      hoodieScaleX = openOuterOn ? 0.90 : 1;
      hoodieScaleY = openOuterOn ? 0.97 : 1;
      hoodieScaleZ = openOuterOn ? 0.90 : 1;
      pocketMesh.visible = !openOuterOn;
      if (hoodieOutline) hoodieOutline.visible = !openOuterOn;
      rearHoodFold.visible = !coatOn && !openOuterOn;
      hoodCollar.scale.set(
        flannelOn ? 0.86 : 1,
        flannelOn ? 0.72 : 1,
        flannelOn ? 0.86 : 1
      );

      // Hide hoodie drawstrings under winter coat, flannel, or blanket so they never poke through.
      stringL.visible = !coatOn && !blanketOn && !flannelOn;
      stringR.visible = !coatOn && !blanketOn && !flannelOn;

      const pal = resolveHoodiePalette(o);
      hoodieMat.color.set(pal.main);
      hoodieDarkMat.color.set(resolveCollarColor(o));
      sleeveMat.color.set(resolveSleeveColor(o));
      cuffMat.color.set(resolveCuffColor(o));
      innerTeeMat.color.set(pal.innerTee || PALETTE.cream);
      drawstringMat.color.set(pal.drawstring || PALETTE.cream);
      drawstringTipMat.color.set(pal.tip || PALETTE.amber);

      if (typeof o?.headphones === 'boolean') {
        hpActive = o.headphones;
      }
      applySitHem(lastSitAmount);
      syncHeadphones();
      syncGlasses();
      props.setDeskProp(o?.desk ?? null);
    },
    setHeadphones(on: boolean) {
      hpActive = Boolean(on);
      syncHeadphones();
    },
    setGlasses(on: boolean) {
      poseGlasses = Boolean(on);
      syncGlasses();
    },
    setGrounded(grounded: boolean) {
      shadow.visible = grounded;
      props.setDeskGrounded(grounded);
    },
    setSitHem(amount: number) {
      applySitHem(amount);
    },
    setHemSway(sway: number) {
      const zRot = Math.max(-0.14, Math.min(0.14, sway));
      hoodieGroup.rotation.z = zRot;
      winterCoat.rotation.z = zRot;
      cardigan.rotation.z = zRot;
      flannel.rotation.z = zRot;
      blanket.rotation.z = zRot * 0.85;
    },
    dispose() {
      face.dispose();
      props.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

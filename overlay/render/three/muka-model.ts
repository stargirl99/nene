import * as THREE from 'three';
import { ACCESSORY_PALETTES } from '../../../ui-shared/wardrobe-palettes.mjs';
import type { MukaMode, Vec } from '../../actor/types.ts';
import { resolveMukaSkinPalette } from '../types.ts';
import { createMukaFaceDecal, type MukaFaceExpr } from './face.ts';
import { addOutline, PALETTE, toon } from './materials.ts';
import { Spring } from './spring.ts';

export interface MukaExtras {
  wrench: boolean;
  scoreboard: string | null;
  bowtie: boolean;
  scarf?: boolean;
  hat?: 'crown' | 'beanie' | null;
  accentColor?: string | null;
  hatching?: boolean;
}

export interface MukaGait {
  speed: number;
  t: number;
  mode?: MukaMode;
}

export interface MukaRig {
  root: THREE.Group;
  hitSpheres: THREE.Mesh[];
  hasPoints(): boolean;
  getLegScale(): number;
  setSkin(skinId?: string | null): void;
  update(
    points: Vec[],
    gait: MukaGait,
    expr: MukaFaceExpr,
    extras: MukaExtras
  ): void;
  dispose(): void;
}

const DEG2RAD = Math.PI / 180;
const BODY_COUNT = 6;
const LEG_INSTANCES = BODY_COUNT * 2;
// Foreground layer sits in front of Nene's ~[-38, +38] z-envelope so Muka never clips into her.
const MUKA_Z_BASE = 46;

// Ref-counted shared immutable geometries per scale so spawning 6 Baby Mukas allocates zero duplicate buffers.
interface MukaSharedGeos {
  refs: number;
  shadow: THREE.CircleGeometry;
  gloss: THREE.CircleGeometry;
  head: THREE.SphereGeometry;
  headHit: THREE.SphereGeometry;
  segHit: THREE.SphereGeometry;
  antBase: THREE.CapsuleGeometry;
  antTip: THREE.CapsuleGeometry;
  antBobble: THREE.SphereGeometry;
  thigh: THREE.CapsuleGeometry;
  shin: THREE.CapsuleGeometry;
  segs: THREE.SphereGeometry[];
  stripes: THREE.TorusGeometry[];
  cercus: THREE.CapsuleGeometry;
  bandana: THREE.TorusGeometry;
  shell: THREE.SphereGeometry;
  shellRim: THREE.TorusGeometry;
  all: THREE.BufferGeometry[];
}

const sharedGeoPool = new Map<string, MukaSharedGeos>();

function acquireSharedGeos(scale: number): { key: string; geos: MukaSharedGeos } {
  const key = scale.toFixed(3);
  const existing = sharedGeoPool.get(key);
  if (existing) {
    existing.refs++;
    return { key, geos: existing };
  }
  const all: THREE.BufferGeometry[] = [];
  const reg = <T extends THREE.BufferGeometry>(g: T): T => {
    all.push(g);
    return g;
  };
  const segs: THREE.SphereGeometry[] = [];
  const stripes: THREE.TorusGeometry[] = [];
  for (let i = 0; i < BODY_COUNT; i++) {
    const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
    segs.push(reg(new THREE.SphereGeometry(r, 14, 12)));
    // Dorsal saddle arc (1.05*PI across top carapace instead of full belly ring)
    stripes.push(reg(new THREE.TorusGeometry(r * 0.96, 0.95 * scale, 6, 14, Math.PI * 1.05)));
  }
  const geos: MukaSharedGeos = {
    refs: 1,
    shadow: reg(new THREE.CircleGeometry(15 * scale, 16)),
    gloss: reg(new THREE.CircleGeometry(2.1 * scale, 10)),
    head: reg(new THREE.SphereGeometry(9.2 * scale, 16, 14)),
    headHit: reg(new THREE.SphereGeometry(14 * scale, 8, 8)),
    segHit: reg(new THREE.SphereGeometry(12 * scale, 8, 8)),
    antBase: reg(new THREE.CapsuleGeometry(0.95 * scale, 4.4 * scale, 4, 8)),
    antTip: reg(new THREE.CapsuleGeometry(0.72 * scale, 3.8 * scale, 4, 8)),
    antBobble: reg(new THREE.SphereGeometry(1.9 * scale, 8, 8)),
    thigh: reg(new THREE.CapsuleGeometry(1.05 * scale, 4.0 * scale, 4, 8)),
    shin: reg(new THREE.CapsuleGeometry(0.9 * scale, 3.4 * scale, 4, 8)),
    segs,
    stripes,
    cercus: reg(new THREE.CapsuleGeometry(0.65 * scale, 3.8 * scale, 4, 6)),
    bandana: reg(new THREE.TorusGeometry(8.1 * scale, 1.35 * scale, 6, 16)),
    shell: reg(new THREE.SphereGeometry(12.2 * scale, 14, 10, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52)),
    shellRim: reg(new THREE.TorusGeometry(12.0 * scale, 1.1 * scale, 6, 16)),
    all,
  };
  sharedGeoPool.set(key, geos);
  return { key, geos };
}

function releaseSharedGeos(key: string): void {
  const entry = sharedGeoPool.get(key);
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    for (const g of entry.all) g.dispose();
    sharedGeoPool.delete(key);
  }
}

function makeScoreboardTexture(text: string): THREE.Texture {
  if (typeof document === 'undefined') {
    return new THREE.DataTexture(new Uint8Array([20, 22, 30, 255]), 1, 1);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#181A24';
    ctx.fillRect(0, 0, 160, 64);
    ctx.strokeStyle = '#D9A45B';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 154, 58);
    ctx.fillStyle = '#EFE9DF';
    ctx.font = 'bold 24px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 14), 80, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildMuka(scale = 1): MukaRig {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const { key: sharedKey, geos } = acquireSharedGeos(scale);

  const root = new THREE.Group();
  root.name = 'muka_root';

  const hitMat = track(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  const hitSpheres: THREE.Mesh[] = [];

  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x090a10,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(geos.shadow, shadowMat);
  contactShadow.scale.set(1.5, 0.45, 1);
  contactShadow.position.set(0, 0, MUKA_Z_BASE - 6);
  contactShadow.visible = false;
  root.add(contactShadow);

  const glossMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfff4de,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );

  // Per-rig uncached toon materials so setSkin() recolors cleanly without mutating shared cache.
  const headMat = track(toon(PALETTE.mukaHead, {}));
  const bodyEvenMat = track(toon(PALETTE.mukaBody, {}));
  const bodyOddMat = track(toon(PALETTE.mukaDark, {}));
  const stripeMat = track(toon(PALETTE.amber, {}));
  const legMat = track(toon(PALETTE.mukaLegs, {}));
  const antBobbleMat = track(toon(PALETTE.amber, {}));
  const bandanaMat = track(toon(PALETTE.sage, {}));

  const headGroup = new THREE.Group();
  headGroup.name = 'muka_head_group';
  const headMesh = addOutline(new THREE.Mesh(geos.head, headMat), 1.2 * scale);
  headMesh.name = 'muka_head_mesh';
  headMesh.scale.set(1.06, 0.95, 0.96);
  headGroup.add(headMesh);

  const headGloss = new THREE.Mesh(geos.gloss, glossMat);
  headGloss.scale.set(1.3, 0.72, 1);
  headGloss.position.set(-2.4 * scale, 5.4 * scale, 7.6 * scale);
  headGroup.add(headGloss);

  const face = createMukaFaceDecal();
  face.mesh.scale.setScalar(scale);
  headGroup.add(face.mesh);

  const headHit = new THREE.Mesh(geos.headHit, hitMat);
  headHit.name = 'muka_hit_0';
  headGroup.add(headHit);
  hitSpheres.push(headHit);

  // Worker bandana collar (distinct accent color per swarm Baby Muka)
  const bandana = addOutline(new THREE.Mesh(geos.bandana, bandanaMat), 0.55 * scale);
  bandana.name = 'muka_bandana';
  bandana.rotation.x = Math.PI / 2;
  bandana.position.set(0, -6.5 * scale, 0);
  bandana.visible = false;
  headGroup.add(bandana);

  // Zero-alloc 2-joint tapered capsule antennae
  const buildAntenna = (side: -1 | 1) => {
    const basePivot = new THREE.Group();
    basePivot.position.set(side * 3.4 * scale, 7.2 * scale, 1.8 * scale);
    basePivot.rotation.z = -side * 0.36;

    const baseSeg = addOutline(new THREE.Mesh(geos.antBase, legMat), 0.45 * scale);
    baseSeg.position.set(0, 3.0 * scale, 0);
    basePivot.add(baseSeg);

    const tipPivot = new THREE.Group();
    tipPivot.position.set(0, 5.6 * scale, 0.6 * scale);
    tipPivot.rotation.z = -side * 0.28;
    const tipSeg = addOutline(new THREE.Mesh(geos.antTip, legMat), 0.38 * scale);
    tipSeg.position.set(0, 2.5 * scale, 0);
    const bobble = new THREE.Mesh(geos.antBobble, antBobbleMat);
    bobble.position.set(0, 5.0 * scale, 0.4 * scale);
    tipPivot.add(tipSeg, bobble);
    basePivot.add(tipPivot);

    headGroup.add(basePivot);
    return { basePivot, tipPivot };
  };

  const antRigL = buildAntenna(-1);
  const antRigR = buildAntenna(1);

  const wrench = new THREE.Group();
  const wShaft = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(10 * scale, 2.6 * scale, 2.2 * scale)), toon(PALETTE.amber)),
    0.7 * scale
  );
  const wHead = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(3.2 * scale, 1.1 * scale, 6, 12, Math.PI * 1.5)), toon(PALETTE.amber)),
    0.7 * scale
  );
  wHead.position.x = -5.5 * scale;
  wrench.add(wShaft, wHead);
  wrench.position.set(-10 * scale, -1 * scale, 4 * scale);
  wrench.rotation.z = -0.45;
  wrench.visible = false;
  headGroup.add(wrench);

  // Bowtie with golden amber center knot
  const bowtie = new THREE.Group();
  bowtie.name = 'muka_bowtie';
  const bowWingGeo = track(new THREE.ConeGeometry(3.4 * scale, 5.4 * scale, 8));
  const bowL = addOutline(new THREE.Mesh(bowWingGeo, toon(ACCESSORY_PALETTES['muka-bowtie'].main)), 0.55 * scale);
  bowL.rotation.z = -Math.PI / 2;
  bowL.position.x = -2.9 * scale;
  const bowR = addOutline(new THREE.Mesh(bowWingGeo, toon(ACCESSORY_PALETTES['muka-bowtie'].main)), 0.55 * scale);
  bowR.rotation.z = Math.PI / 2;
  bowR.position.x = 2.9 * scale;
  const bowKnot = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(2.0 * scale, 10, 8)), toon(ACCESSORY_PALETTES['muka-bowtie'].knot)),
    0.45 * scale
  );
  bowtie.add(bowL, bowR, bowKnot);
  bowtie.position.set(0, -8.5 * scale, 5.2 * scale);
  bowtie.visible = false;
  headGroup.add(bowtie);

  // Tiny brass crown (new Muka item)
  const crown = new THREE.Group();
  crown.name = 'muka_crown';
  const crownBand = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(5.0 * scale, 4.6 * scale, 3.2 * scale, 12)), toon(ACCESSORY_PALETTES['muka-crown'].main)),
    0.55 * scale
  );
  const crownPeakGeo = track(new THREE.ConeGeometry(1.5 * scale, 3.2 * scale, 6));
  const crownMat = toon(ACCESSORY_PALETTES['muka-crown'].main);
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    const peak = new THREE.Mesh(crownPeakGeo, crownMat);
    peak.position.set(Math.cos(a) * 4.2 * scale, 2.8 * scale, Math.sin(a) * 4.2 * scale);
    crown.add(peak);
  }
  const crownGem = new THREE.Mesh(
    track(new THREE.SphereGeometry(1.2 * scale, 8, 8)),
    toon(ACCESSORY_PALETTES['muka-crown'].gem)
  );
  crownGem.position.set(0, 0.2 * scale, 4.9 * scale);
  crown.add(crownBand, crownGem);
  crown.position.set(0, 9.6 * scale, 0.5 * scale);
  crown.visible = false;
  headGroup.add(crown);

  // Tiny knit beanie (new Muka item)
  const miniBeanie = new THREE.Group();
  miniBeanie.name = 'muka_beanie';
  const mbDome = addOutline(
    new THREE.Mesh(
      track(new THREE.SphereGeometry(8.8 * scale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48)),
      toon(ACCESSORY_PALETTES['muka-beanie'].dome)
    ),
    0.7 * scale
  );
  const mbBrim = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(8.4 * scale, 1.7 * scale, 8, 16)), toon(ACCESSORY_PALETTES['muka-beanie'].brim)),
    0.55 * scale
  );
  mbBrim.rotation.x = Math.PI / 2;
  mbBrim.position.y = 0.6 * scale;
  const mbPom = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(2.5 * scale, 8, 8)), toon(ACCESSORY_PALETTES['muka-beanie'].pom)),
    0.5 * scale
  );
  mbPom.position.y = 9.4 * scale;
  miniBeanie.add(mbDome, mbBrim, mbPom);
  miniBeanie.position.set(0, 3.2 * scale, -0.5 * scale);
  miniBeanie.visible = false;
  headGroup.add(miniBeanie);

  // Tiny knit scarf tucked around neck behind chin with striped trailing tail
  const mukaScarf = new THREE.Group();
  mukaScarf.name = 'muka_scarf';
  const scarfPal = ACCESSORY_PALETTES['muka-scarf'];
  const msRing = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(7.2 * scale, 1.45 * scale, 8, 18)), toon(scarfPal.main)),
    0.45 * scale
  );
  msRing.rotation.x = Math.PI / 2 + 0.24;
  msRing.position.set(0, -6.4 * scale, -1.6 * scale);
  const msTail = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(3.0 * scale, 6.8 * scale, 1.4 * scale)), toon(scarfPal.dark)),
    0.4 * scale
  );
  msTail.position.set(4.8 * scale, -9.2 * scale, 2.2 * scale);
  msTail.rotation.z = 0.26;
  const msStripe = new THREE.Mesh(
    track(new THREE.BoxGeometry(3.15 * scale, 1.3 * scale, 1.65 * scale)),
    toon(scarfPal.stripe)
  );
  msStripe.position.set(5.2 * scale, -10.6 * scale, 2.3 * scale);
  msStripe.rotation.z = 0.26;
  const msFringe = new THREE.Mesh(
    track(new THREE.BoxGeometry(2.8 * scale, 1.1 * scale, 1.3 * scale)),
    toon(scarfPal.fringe)
  );
  msFringe.position.set(5.6 * scale, -12.6 * scale, 2.2 * scale);
  msFringe.rotation.z = 0.26;
  mukaScarf.add(msRing, msTail, msStripe, msFringe);
  mukaScarf.visible = false;
  headGroup.add(mukaScarf);

  const eggshell = new THREE.Group();
  eggshell.name = 'muka_eggshell';
  const shellMat = track(toon(PALETTE.cream, { side: THREE.DoubleSide }));
  const shellMesh = addOutline(new THREE.Mesh(geos.shell, shellMat), 0.8 * scale);
  const rimMesh = new THREE.Mesh(geos.shellRim, toon(PALETTE.terracotta));
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.y = 0.4 * scale;
  eggshell.add(shellMesh, rimMesh);
  eggshell.position.set(0, -1.5 * scale, 1.5 * scale);
  eggshell.visible = false;
  headGroup.add(eggshell);

  const scoreMat = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const scorePlane = new THREE.Mesh(track(new THREE.PlaneGeometry(38 * scale, 15 * scale)), scoreMat);
  scorePlane.position.set(0, 22 * scale, 4 * scale);
  scorePlane.visible = false;
  headGroup.add(scorePlane);
  let lastScoreText: string | null = null;
  let scoreTex: THREE.Texture | null = null;

  root.add(headGroup);

  const segGroups: THREE.Group[] = [];
  for (let i = 0; i < BODY_COUNT; i++) {
    const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
    const g = new THREE.Group();
    const segMat = i % 2 === 0 ? bodyEvenMat : bodyOddMat;
    const sphere = addOutline(new THREE.Mesh(geos.segs[i], segMat), 1.1 * scale);
    sphere.scale.set(1.08, 0.92, 0.96);

    // Dorsal saddle stripe curving across top carapace
    const stripe = new THREE.Mesh(geos.stripes[i], stripeMat);
    stripe.rotation.y = Math.PI / 2;
    stripe.rotation.x = -Math.PI * 0.025;
    stripe.scale.set(1, 0.92, 1);

    const spec = new THREE.Mesh(geos.gloss, glossMat);
    const sRatio = 0.85 - i * 0.06;
    spec.scale.set(sRatio * 1.1, sRatio * 0.65, 1);
    spec.position.set(0, r * 0.48, r * 0.78);

    g.add(sphere, stripe, spec);

    // Cute twin tail cerci on the last segment
    if (i === BODY_COUNT - 1) {
      const cercL = addOutline(new THREE.Mesh(geos.cercus, legMat), 0.35 * scale);
      cercL.position.set(-r * 0.95, 2.2 * scale, 0);
      cercL.rotation.z = 1.15;
      const cercR = addOutline(new THREE.Mesh(geos.cercus, legMat), 0.35 * scale);
      cercR.position.set(-r * 0.95, -2.2 * scale, 0);
      cercR.rotation.z = 1.98;
      g.add(cercL, cercR);
    }

    const segHit = new THREE.Mesh(geos.segHit, hitMat);
    segHit.name = `muka_hit_${i + 1}`;
    g.add(segHit);
    hitSpheres.push(segHit);

    segGroups.push(g);
    root.add(g);
  }

  const legOutlineMat = track(new THREE.MeshBasicMaterial({ color: new THREE.Color('#2B1D16') }));
  const thighMesh = track(new THREE.InstancedMesh(geos.thigh, legMat, LEG_INSTANCES));
  const shinMesh = track(new THREE.InstancedMesh(geos.shin, legMat, LEG_INSTANCES));
  const thighShadeMesh = track(new THREE.InstancedMesh(geos.thigh, legOutlineMat, LEG_INSTANCES));
  const shinShadeMesh = track(new THREE.InstancedMesh(geos.shin, legOutlineMat, LEG_INSTANCES));
  root.add(thighShadeMesh, shinShadeMesh, thighMesh, shinMesh);

  const springL = new Spring(135, 10);
  const springR = new Spring(135, 10);
  const tipSpringL = new Spring(95, 9);
  const tipSpringR = new Spring(95, 9);
  const dummy = new THREE.Object3D();
  const shadeDummy = new THREE.Object3D();
  let lastT = 0;
  let legPhase = 0;
  let smoothAmp = 6;
  let legLenScale = 1;
  let smoothHeadYaw = 0;
  let smoothHeadBank = 0;
  let prevHeadWorldX = 0;
  let prevHeadWorldY = 0;
  let hasPrevHead = false;
  let prevVx = 0;
  let validPoints = false;
  let lastBandanaColor = '';

  return {
    root,
    hitSpheres,
    hasPoints: () => validPoints,
    getLegScale: () => legLenScale,
    setSkin(skinId?: string | null) {
      const pal = resolveMukaSkinPalette({ mukaSkin: skinId ?? null });
      headMat.color.set(pal.head);
      bodyEvenMat.color.set(pal.body);
      bodyOddMat.color.set(pal.dark);
      stripeMat.color.set(pal.stripe);
      legMat.color.set(pal.legs);
      antBobbleMat.color.set(pal.tip);
      legOutlineMat.color.set(pal.legOutline || '#2B1D16');
    },

    update(points, gait, expr, extras) {
      if (!points || points.length < 7) return;
      validPoints = true;
      const dt = Math.min(0.1, Math.max(0.001, gait.t - lastT || 1 / 60));
      lastT = gait.t;

      // Inline toWorld math avoids 15+ temporary { x, y } allocations per frame.
      const wHeadX = points[0].x;
      const wHeadY = points[0].y === 0 ? 0 : -points[0].y;
      const wSeg1X = points[1].x;
      const dx = hasPrevHead ? wHeadX - prevHeadWorldX : 0;
      const dy = hasPrevHead ? wHeadY - prevHeadWorldY : 0;
      const ds = Math.hypot(dx, dy);
      const vx = hasPrevHead ? dx / dt : 0;
      const ax = (vx - prevVx) / dt;
      prevHeadWorldX = wHeadX;
      prevHeadWorldY = wHeadY;
      hasPrevHead = true;
      prevVx = vx;

      const moveDirX = Math.abs(vx) > 6 ? Math.sign(vx) : Math.sign(wHeadX - wSeg1X) || 1;
      const velFactor = Math.min(1, Math.abs(vx) / 140);
      const maxYaw = 18 * DEG2RAD;
      const targetYaw = moveDirX * (0.35 + 0.65 * velFactor) * maxYaw;
      const targetBank =
        Math.max(-maxYaw, Math.min(maxYaw, -vx * 0.0012)) + Math.sin(gait.t * 3) * 4.5 * DEG2RAD;
      const headLerp = Math.min(1, dt * 10);
      smoothHeadYaw += (targetYaw - smoothHeadYaw) * headLerp;
      smoothHeadBank += (targetBank - smoothHeadBank) * headLerp;

      headGroup.position.set(wHeadX, wHeadY, MUKA_Z_BASE + 1.5);
      headGroup.rotation.set(0, smoothHeadYaw, smoothHeadBank);
      face.set(expr);

      let sumX = wHeadX;
      let minY = wHeadY;
      for (let i = 1; i < 7; i++) {
        const py = points[i].y === 0 ? 0 : -points[i].y;
        sumX += points[i].x;
        if (py < minY) minY = py;
      }
      contactShadow.visible = true;
      contactShadow.position.set(sumX / 7, minY - 7 * scale, MUKA_Z_BASE - 6);

      wrench.visible = Boolean(extras.wrench);
      bowtie.visible = Boolean(extras.bowtie);
      mukaScarf.visible = Boolean(extras.scarf);
      crown.visible = extras.hat === 'crown';
      miniBeanie.visible = extras.hat === 'beanie';
      eggshell.visible = Boolean(extras.hatching);

      if (extras.accentColor) {
        bandana.visible = true;
        if (extras.accentColor !== lastBandanaColor) {
          lastBandanaColor = extras.accentColor;
          bandanaMat.color.set(extras.accentColor);
        }
      } else {
        bandana.visible = false;
      }

      if (extras.scoreboard) {
        scorePlane.visible = true;
        if (extras.scoreboard !== lastScoreText) {
          lastScoreText = extras.scoreboard;
          if (scoreTex) scoreTex.dispose();
          scoreTex = makeScoreboardTexture(extras.scoreboard);
          scoreMat.map = scoreTex;
          scoreMat.needsUpdate = true;
        }
      } else {
        scorePlane.visible = false;
      }

      const accelTilt = Math.max(-0.35, Math.min(0.35, -ax * 0.00035 - vx * 0.0009));
      const isSleepy = expr === 'sleep' || gait.mode === 'curl';
      const isHappy = expr === 'happy';
      const isDizzy = expr === 'dizzy';
      const curiosity = isSleepy ? 0.08 : isHappy ? 0.34 : 0.24;
      const antFreq = isHappy ? 7.2 : isDizzy ? 9.0 : 4.5;
      const swayL = springL.step(accelTilt + Math.sin(gait.t * antFreq) * curiosity, dt);
      const swayR = springR.step(accelTilt - Math.sin(gait.t * antFreq + (isDizzy ? 1.8 : 0.5)) * curiosity, dt);
      const tipL = tipSpringL.step(swayL * 1.15, dt);
      const tipR = tipSpringR.step(swayR * 1.15, dt);

      const baseSpread = isSleepy ? 0.20 : isHappy ? 0.44 : 0.36;
      const tipCurl = isSleepy ? 0.56 : isHappy ? 0.16 : 0.28;
      antRigL.basePivot.rotation.z = baseSpread + swayL;
      antRigL.tipPivot.rotation.z = tipCurl + tipL * 0.65;
      antRigR.basePivot.rotation.z = -baseSpread + swayR;
      antRigR.tipPivot.rotation.z = -tipCurl + tipR * 0.65;

      const targetLegScale = gait.mode === 'curl' ? 0.55 : 1.0;
      legLenScale += (targetLegScale - legLenScale) * Math.min(1, dt * 10);

      const speedNorm = Math.max(0, Math.min(1, (gait.speed - 4) / 70));
      const targetAmp = gait.mode === 'curl' ? 3 : 5 + speedNorm * 19;
      smoothAmp += (targetAmp - smoothAmp) * Math.min(1, dt * 10);
      // Lock wave gait to actual ground displacement when moving; fall back to gait.speed when stationary.
      if (gait.mode === 'curl') {
        legPhase += dt * 1.5;
      } else if (ds > 0.12) {
        legPhase += ds / (5.8 * scale);
      } else if (gait.speed > 6) {
        legPhase += dt * (3.2 + speedNorm * 11.0);
      } else {
        legPhase += dt * 1.8;
      }

      for (let i = 0; i < BODY_COUNT; i++) {
        const ptIdx = i + 1;
        const wCurX = points[ptIdx].x;
        const wCurY = points[ptIdx].y === 0 ? 0 : -points[ptIdx].y;
        const wPrevX = points[ptIdx - 1].x;
        const wPrevY = points[ptIdx - 1].y === 0 ? 0 : -points[ptIdx - 1].y;
        const z = MUKA_Z_BASE - ptIdx * 0.75;
        const g = segGroups[i];
        g.position.set(wCurX, wCurY, z);

        const ang = Math.atan2(wPrevY - wCurY, wPrevX - wCurX);
        g.rotation.z = ang;

        const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);

        const thighLen = 3 * scale * legLenScale;
        const kneeDist = 5.6 * scale * legLenScale;
        const shinLen = 2.4 * scale * legLenScale;

        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
          const side = sideIdx === 0 ? 1 : -1;
          const instIdx = i * 2 + sideIdx;
          const wave = legPhase - ptIdx * 0.72 + sideIdx * Math.PI;
          const swingDeg = 34 + Math.sin(wave) * smoothAmp;
          const lift =
            gait.mode === 'curl'
              ? 0
              : Math.max(0, Math.cos(wave)) * (1.1 + speedNorm * 1.35) * scale * legLenScale;
          const legAngle = ang + side * (Math.PI / 2 - swingDeg * DEG2RAD);
          const cosL = Math.cos(legAngle);
          const sinL = Math.sin(legAngle);

          const hipX = wCurX + perpX * side * r * 0.7;
          const hipY = wCurY + perpY * side * r * 0.7;

          const tx = hipX + cosL * thighLen;
          const ty = hipY + sinL * thighLen + lift * 0.45;
          dummy.position.set(tx, ty, z - 0.8);
          dummy.rotation.set(0, 0, legAngle - Math.PI / 2);
          dummy.scale.set(1, legLenScale, 1);
          dummy.updateMatrix();
          thighMesh.setMatrixAt(instIdx, dummy.matrix);

          shadeDummy.position.set(tx, ty - 0.35 * scale, z - 1.35);
          shadeDummy.rotation.set(0, 0, legAngle - Math.PI / 2);
          shadeDummy.scale.set(1.32, legLenScale * 1.12, 1.1);
          shadeDummy.updateMatrix();
          thighShadeMesh.setMatrixAt(instIdx, shadeDummy.matrix);

          const kneeX = hipX + cosL * kneeDist;
          const kneeY = hipY + sinL * kneeDist + lift * 0.65;
          const shinAngle = legAngle - side * 0.45;
          const sx = kneeX + Math.cos(shinAngle) * shinLen;
          const sy = kneeY + Math.sin(shinAngle) * shinLen + lift * 0.55;
          dummy.position.set(sx, sy, z - 0.8);
          dummy.rotation.set(0, 0, shinAngle - Math.PI / 2);
          dummy.scale.set(1, legLenScale, 1);
          dummy.updateMatrix();
          shinMesh.setMatrixAt(instIdx, dummy.matrix);

          shadeDummy.position.set(sx, sy - 0.35 * scale, z - 1.35);
          shadeDummy.rotation.set(0, 0, shinAngle - Math.PI / 2);
          shadeDummy.scale.set(1.32, legLenScale * 1.12, 1.1);
          shadeDummy.updateMatrix();
          shinShadeMesh.setMatrixAt(instIdx, shadeDummy.matrix);
        }
      }

      thighMesh.instanceMatrix.needsUpdate = true;
      shinMesh.instanceMatrix.needsUpdate = true;
      thighShadeMesh.instanceMatrix.needsUpdate = true;
      shinShadeMesh.instanceMatrix.needsUpdate = true;
    },

    dispose() {
      face.dispose();
      if (scoreTex) scoreTex.dispose();
      for (const d of disposables) d.dispose();
      releaseSharedGeos(sharedKey);
    },
  };
}

import * as THREE from 'three';
import type { MukaMode, Vec } from '../../actor/types.ts';
import { resolveMukaSkinPalette } from '../types.ts';
import { createMukaFaceDecal, type MukaFaceExpr } from './face.ts';
import { addOutline, PALETTE, toon } from './materials.ts';
import { toWorld } from './scene.ts';
import { Spring } from './spring.ts';

export interface MukaExtras {
  wrench: boolean;
  scoreboard: string | null;
  bowtie: boolean;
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

  // Subtle ground contact shadow blob beneath Muka
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x090a10,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(track(new THREE.CircleGeometry(15 * scale, 16)), shadowMat);
  contactShadow.scale.set(1.5, 0.45, 1);
  contactShadow.position.set(0, 0, MUKA_Z_BASE - 6);
  contactShadow.visible = false;
  root.add(contactShadow);

  // Glossy dorsal specular dot material
  const glossMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfff4de,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  const glossGeo = track(new THREE.CircleGeometry(2.1 * scale, 10));

  // Per-rig uncached toon materials so setSkin() recolors cleanly without mutating shared cache.
  const headMat = track(toon(PALETTE.mukaHead, {}));
  const bodyEvenMat = track(toon(PALETTE.mukaBody, {}));
  const bodyOddMat = track(toon(PALETTE.mukaDark, {}));
  const stripeMat = track(toon(PALETTE.amber, {}));
  const legMat = track(toon(PALETTE.mukaLegs, {}));
  const antBobbleMat = track(toon(PALETTE.amber, {}));

  // Head segment (r = 9.2 * scale)
  const headGroup = new THREE.Group();
  headGroup.name = 'muka_head_group';
  const headMesh = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(9.2 * scale, 16, 14)), headMat),
    1.2 * scale
  );
  headMesh.name = 'muka_head_mesh';
  headMesh.scale.set(1.06, 0.95, 0.96);
  headGroup.add(headMesh);

  const headGloss = new THREE.Mesh(glossGeo, glossMat);
  headGloss.scale.set(1.3, 0.72, 1);
  headGloss.position.set(-2.4 * scale, 5.4 * scale, 7.6 * scale);
  headGroup.add(headGloss);

  const face = createMukaFaceDecal();
  face.mesh.scale.setScalar(scale);
  headGroup.add(face.mesh);

  const headHit = new THREE.Mesh(track(new THREE.SphereGeometry(14 * scale, 8, 8)), hitMat);
  headHit.name = 'muka_hit_0';
  headGroup.add(headHit);
  hitSpheres.push(headHit);

  // Zero-alloc 2-joint tapered capsule antennae (base -> tip pivot + bobble)
  const antBaseGeo = track(new THREE.CapsuleGeometry(0.95 * scale, 4.4 * scale, 4, 8));
  const antTipGeo = track(new THREE.CapsuleGeometry(0.72 * scale, 3.8 * scale, 4, 8));
  const antBobbleGeo = track(new THREE.SphereGeometry(1.9 * scale, 8, 8));

  const buildAntenna = (side: -1 | 1) => {
    const basePivot = new THREE.Group();
    basePivot.position.set(side * 3.4 * scale, 7.2 * scale, 1.8 * scale);
    basePivot.rotation.z = -side * 0.36;

    const baseSeg = addOutline(new THREE.Mesh(antBaseGeo, legMat), 0.45 * scale);
    baseSeg.position.set(0, 3.0 * scale, 0);
    basePivot.add(baseSeg);

    const tipPivot = new THREE.Group();
    tipPivot.position.set(0, 5.6 * scale, 0.6 * scale);
    tipPivot.rotation.z = -side * 0.28;
    const tipSeg = addOutline(new THREE.Mesh(antTipGeo, legMat), 0.38 * scale);
    tipSeg.position.set(0, 2.5 * scale, 0);
    const bobble = new THREE.Mesh(antBobbleGeo, antBobbleMat);
    bobble.position.set(0, 5.0 * scale, 0.4 * scale);
    tipPivot.add(tipSeg, bobble);
    basePivot.add(tipPivot);

    headGroup.add(basePivot);
    return { basePivot, tipPivot };
  };

  const antRigL = buildAntenna(-1);
  const antRigR = buildAntenna(1);

  // Wrench prop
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

  // Bowtie (wardrobe)
  const bowtie = new THREE.Group();
  const bowL = addOutline(
    new THREE.Mesh(track(new THREE.ConeGeometry(3.6 * scale, 5.5 * scale, 4)), toon(PALETTE.terracotta)),
    0.6 * scale
  );
  bowL.rotation.z = -Math.PI / 2;
  bowL.position.x = -2.6 * scale;
  const bowR = addOutline(
    new THREE.Mesh(track(new THREE.ConeGeometry(3.6 * scale, 5.5 * scale, 4)), toon(PALETTE.terracotta)),
    0.6 * scale
  );
  bowR.rotation.z = Math.PI / 2;
  bowR.position.x = 2.6 * scale;
  bowtie.add(bowL, bowR);
  bowtie.position.set(0, -8.5 * scale, 5 * scale);
  bowtie.visible = false;
  headGroup.add(bowtie);

  // Half-sphere eggshell prop for hatching baby Mukas
  const eggshell = new THREE.Group();
  eggshell.name = 'muka_eggshell';
  const shellGeo = track(
    new THREE.SphereGeometry(12.2 * scale, 14, 10, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52)
  );
  const shellMat = track(toon(PALETTE.cream, { side: THREE.DoubleSide }));
  const shellMesh = addOutline(new THREE.Mesh(shellGeo, shellMat), 0.8 * scale);
  const rimGeo = track(new THREE.TorusGeometry(12.0 * scale, 1.1 * scale, 6, 16));
  const rimMesh = new THREE.Mesh(rimGeo, toon(PALETTE.terracotta));
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.y = 0.4 * scale;
  eggshell.add(shellMesh, rimMesh);
  eggshell.position.set(0, -1.5 * scale, 1.5 * scale);
  eggshell.visible = false;
  headGroup.add(eggshell);

  // Mini scoreboard held above head
  const scoreMat = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const scorePlane = new THREE.Mesh(track(new THREE.PlaneGeometry(38 * scale, 15 * scale)), scoreMat);
  scorePlane.position.set(0, 22 * scale, 4 * scale);
  scorePlane.visible = false;
  headGroup.add(scorePlane);
  let lastScoreText: string | null = null;
  let scoreTex: THREE.Texture | null = null;

  root.add(headGroup);

  // 6 oblate pill body segments tapering 8.2 -> 6.0 with torus stripes + glossy dorsal dot
  const segGroups: THREE.Group[] = [];
  for (let i = 0; i < BODY_COUNT; i++) {
    const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
    const g = new THREE.Group();
    const segMat = i % 2 === 0 ? bodyEvenMat : bodyOddMat;
    const sphere = addOutline(
      new THREE.Mesh(track(new THREE.SphereGeometry(r, 14, 12)), segMat),
      1.1 * scale
    );
    sphere.scale.set(1.08, 0.92, 0.96);

    const stripe = new THREE.Mesh(
      track(new THREE.TorusGeometry(r * 0.95, 0.95 * scale, 6, 16)),
      stripeMat
    );
    stripe.rotation.y = Math.PI / 2;
    stripe.scale.set(1, 0.92, 1);

    const spec = new THREE.Mesh(glossGeo, glossMat);
    const sRatio = 0.85 - i * 0.06;
    spec.scale.set(sRatio * 1.1, sRatio * 0.65, 1);
    spec.position.set(0, r * 0.48, r * 0.78);

    g.add(sphere, stripe, spec);

    const segHit = new THREE.Mesh(track(new THREE.SphereGeometry(12 * scale, 8, 8)), hitMat);
    segHit.name = `muka_hit_${i + 1}`;
    g.add(segHit);
    hitSpheres.push(segHit);

    segGroups.push(g);
    root.add(g);
  }

  // Instanced capsule legs (12 thighs + 12 shins + shaded underside outline passes)
  const thighGeo = track(new THREE.CapsuleGeometry(1.05 * scale, 4.0 * scale, 4, 8));
  const shinGeo = track(new THREE.CapsuleGeometry(0.9 * scale, 3.4 * scale, 4, 8));
  const legOutlineMat = track(
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#2B1D16') })
  );
  const thighMesh = track(new THREE.InstancedMesh(thighGeo, legMat, LEG_INSTANCES));
  const shinMesh = track(new THREE.InstancedMesh(shinGeo, legMat, LEG_INSTANCES));
  const thighShadeMesh = track(new THREE.InstancedMesh(thighGeo, legOutlineMat, LEG_INSTANCES));
  const shinShadeMesh = track(new THREE.InstancedMesh(shinGeo, legOutlineMat, LEG_INSTANCES));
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
  let prevHeadWorld: { x: number; y: number } | null = null;
  let prevVx = 0;
  let validPoints = false;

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
    },

    update(points, gait, expr, extras) {
      if (!points || points.length < 7) return;
      validPoints = true;
      const dt = Math.min(0.1, Math.max(0.001, gait.t - lastT || 1 / 60));
      lastT = gait.t;

      // Head position, velocity-driven yaw/bank (+-18 deg), and acceleration-driven antennae
      const wHead = toWorld(points[0]);
      const wSeg1 = toWorld(points[1]);
      const vx = prevHeadWorld ? (wHead.x - prevHeadWorld.x) / dt : 0;
      const ax = (vx - prevVx) / dt;
      prevHeadWorld = { x: wHead.x, y: wHead.y };
      prevVx = vx;

      const moveDirX = Math.abs(vx) > 6 ? Math.sign(vx) : Math.sign(wHead.x - wSeg1.x) || 1;
      const velFactor = Math.min(1, Math.abs(vx) / 140);
      const maxYaw = 18 * DEG2RAD;
      const targetYaw = moveDirX * (0.35 + 0.65 * velFactor) * maxYaw;
      const targetBank = Math.max(-maxYaw, Math.min(maxYaw, -vx * 0.0012)) + Math.sin(gait.t * 3) * 4.5 * DEG2RAD;
      const headLerp = Math.min(1, dt * 10);
      smoothHeadYaw += (targetYaw - smoothHeadYaw) * headLerp;
      smoothHeadBank += (targetBank - smoothHeadBank) * headLerp;

      headGroup.position.set(wHead.x, wHead.y, MUKA_Z_BASE + 1.5);
      headGroup.rotation.set(0, smoothHeadYaw, smoothHeadBank);
      face.set(expr);

      // Update contact shadow under body center
      let sumX = wHead.x;
      let minY = wHead.y;
      for (let i = 1; i < 7; i++) {
        const wp = toWorld(points[i]);
        sumX += wp.x;
        if (wp.y < minY) minY = wp.y;
      }
      contactShadow.visible = true;
      contactShadow.position.set(sumX / 7, minY - 7 * scale, MUKA_Z_BASE - 6);

      wrench.visible = Boolean(extras.wrench);
      bowtie.visible = Boolean(extras.bowtie);
      eggshell.visible = Boolean(extras.hatching);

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

      // Zero-alloc articulated spring antennae driven by head acceleration + curiosity wave
      const accelTilt = Math.max(-0.35, Math.min(0.35, -ax * 0.00035 - vx * 0.0009));
      const curiosity = gait.mode === 'curl' ? 0.1 : 0.24;
      const swayL = springL.step(accelTilt + Math.sin(gait.t * 4.5) * curiosity, dt);
      const swayR = springR.step(accelTilt - Math.sin(gait.t * 4.5 + 0.5) * curiosity, dt);
      const tipL = tipSpringL.step(swayL * 1.15, dt);
      const tipR = tipSpringR.step(swayR * 1.15, dt);

      antRigL.basePivot.rotation.z = 0.36 + swayL;
      antRigL.tipPivot.rotation.z = 0.28 + tipL * 0.65;
      antRigR.basePivot.rotation.z = -0.36 + swayR;
      antRigR.tipPivot.rotation.z = -0.28 + tipR * 0.65;

      // Smooth leg tuck to 0.55x in curl mode
      const targetLegScale = gait.mode === 'curl' ? 0.55 : 1.0;
      legLenScale += (targetLegScale - legLenScale) * Math.min(1, dt * 10);

      // Integrate leg phase smoothly by speed so legs never teleport when starting or stopping.
      const speedNorm = Math.max(0, Math.min(1, (gait.speed - 4) / 70));
      const legHz = gait.mode === 'curl' ? 1.8 : 3.2 + speedNorm * 11.5;
      const targetAmp = gait.mode === 'curl' ? 3 : 5 + speedNorm * 18;
      smoothAmp += (targetAmp - smoothAmp) * Math.min(1, dt * 10);
      legPhase += dt * legHz;

      // Body segments (monotonic Z layering eliminates curl z-fighting) + instanced capsule legs
      for (let i = 0; i < BODY_COUNT; i++) {
        const ptIdx = i + 1;
        const wCur = toWorld(points[ptIdx]);
        const wPrev = toWorld(points[ptIdx - 1]);
        const z = MUKA_Z_BASE - ptIdx * 0.75;
        const g = segGroups[i];
        g.position.set(wCur.x, wCur.y, z);

        const ang = Math.atan2(wPrev.y - wCur.y, wPrev.x - wCur.x);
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
          const swingDeg = 35 + Math.sin(legPhase - ptIdx * 0.9 + sideIdx * Math.PI) * smoothAmp;
          const legAngle = ang + side * (Math.PI / 2 - swingDeg * DEG2RAD);

          const hipX = wCur.x + perpX * side * r * 0.7;
          const hipY = wCur.y + perpY * side * r * 0.7;

          const tx = hipX + Math.cos(legAngle) * thighLen;
          const ty = hipY + Math.sin(legAngle) * thighLen;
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

          const kneeX = hipX + Math.cos(legAngle) * kneeDist;
          const kneeY = hipY + Math.sin(legAngle) * kneeDist;
          const shinAngle = legAngle - side * 0.45;
          const sx = kneeX + Math.cos(shinAngle) * shinLen;
          const sy = kneeY + Math.sin(shinAngle) * shinLen;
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
    },
  };
}

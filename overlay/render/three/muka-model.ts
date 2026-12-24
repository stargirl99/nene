import * as THREE from 'three';
import type { Vec } from '../../actor/types.ts';
import { createMukaFaceDecal, type MukaFaceExpr } from './face.ts';
import { addOutline, PALETTE, toon } from './materials.ts';
import { toWorld } from './scene.ts';
import { Spring } from './spring.ts';

export interface MukaExtras {
  wrench: boolean;
  scoreboard: string | null;
  bowtie: boolean;
}

export interface MukaRig {
  root: THREE.Group;
  hitSpheres: THREE.Mesh[];
  hasPoints(): boolean;
  update(
    points: Vec[],
    gait: { speed: number; t: number },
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

function makeAntennaCurve(side: -1 | 1, sway: number, scale: number): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 3.2 * scale, 7.5 * scale, 1.5 * scale),
    new THREE.Vector3((side * 7 + sway * 1.4) * scale, 13.5 * scale, 3 * scale),
    new THREE.Vector3((side * 10.5 + sway * 2.5) * scale, 15 * scale, 4 * scale),
  ]);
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

  // Head segment (r = 9.2 * scale)
  const headGroup = new THREE.Group();
  const headMesh = addOutline(
    new THREE.Mesh(track(new THREE.SphereGeometry(9.2 * scale, 16, 14)), toon(PALETTE.mukaHead)),
    1.2 * scale
  );
  headGroup.add(headMesh);

  const face = createMukaFaceDecal();
  face.mesh.scale.setScalar(scale);
  headGroup.add(face.mesh);

  const headHit = new THREE.Mesh(track(new THREE.SphereGeometry(14 * scale, 8, 8)), hitMat);
  headHit.name = 'muka_hit_0';
  headGroup.add(headHit);
  hitSpheres.push(headHit);

  // Antennae (rebuilt at most once every 2 frames from spring values)
  const antMat = toon(PALETTE.mukaLegs);
  const initCurveL = makeAntennaCurve(-1, 0, scale);
  const initCurveR = makeAntennaCurve(1, 0, scale);
  const antL = new THREE.Mesh(new THREE.TubeGeometry(initCurveL, 8, 1.0 * scale, 6, false), antMat);
  const antR = new THREE.Mesh(new THREE.TubeGeometry(initCurveR, 8, 1.0 * scale, 6, false), antMat);
  const tipL = new THREE.Mesh(track(new THREE.SphereGeometry(1.9 * scale, 8, 8)), toon(PALETTE.amber));
  const tipR = new THREE.Mesh(track(new THREE.SphereGeometry(1.9 * scale, 8, 8)), toon(PALETTE.amber));
  tipL.position.copy(initCurveL.getPoint(1));
  tipR.position.copy(initCurveR.getPoint(1));
  headGroup.add(antL, antR, tipL, tipR);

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

  // Bowtie (P6 wardrobe)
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

  // Mini scoreboard held above head (P6 streak/error counter)
  const scoreMat = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const scorePlane = new THREE.Mesh(track(new THREE.PlaneGeometry(38 * scale, 15 * scale)), scoreMat);
  scorePlane.position.set(0, 22 * scale, 4 * scale);
  scorePlane.visible = false;
  headGroup.add(scorePlane);
  let lastScoreText: string | null = null;
  let scoreTex: THREE.Texture | null = null;

  root.add(headGroup);

  // 6 body segments tapering 8.2 -> 6.0 with amber torus stripes
  const segGroups: THREE.Group[] = [];
  for (let i = 0; i < BODY_COUNT; i++) {
    const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
    const g = new THREE.Group();
    const color = i % 2 === 0 ? PALETTE.mukaBody : PALETTE.mukaDark;
    const sphere = addOutline(
      new THREE.Mesh(track(new THREE.SphereGeometry(r, 14, 12)), toon(color)),
      1.1 * scale
    );
    const stripe = new THREE.Mesh(
      track(new THREE.TorusGeometry(r * 0.96, 1.0 * scale, 6, 16)),
      toon(PALETTE.amber)
    );
    stripe.rotation.y = Math.PI / 2;
    g.add(sphere, stripe);

    const segHit = new THREE.Mesh(track(new THREE.SphereGeometry(12 * scale, 8, 8)), hitMat);
    segHit.name = `muka_hit_${i + 1}`;
    g.add(segHit);
    hitSpheres.push(segHit);

    segGroups.push(g);
    root.add(g);
  }

  // Instanced legs (12 thighs + 12 shins)
  const thighGeo = track(new THREE.CylinderGeometry(1.1 * scale, 1.0 * scale, 6 * scale, 6));
  const shinGeo = track(new THREE.CylinderGeometry(1.0 * scale, 0.8 * scale, 5 * scale, 6));
  const legMat = toon(PALETTE.mukaLegs);
  const thighMesh = track(new THREE.InstancedMesh(thighGeo, legMat, LEG_INSTANCES));
  const shinMesh = track(new THREE.InstancedMesh(shinGeo, legMat, LEG_INSTANCES));
  root.add(thighMesh, shinMesh);

  const springL = new Spring(130, 10);
  const springR = new Spring(130, 10);
  const dummy = new THREE.Object3D();
  let frameCounter = 0;
  let lastT = 0;
  let legPhase = 0;
  let smoothAmp = 6;
  let validPoints = false;

  return {
    root,
    hitSpheres,
    hasPoints: () => validPoints,

    update(points, gait, expr, extras) {
      if (!points || points.length < 7) return;
      validPoints = true;
      const dt = Math.min(0.1, Math.max(0.001, gait.t - lastT || 1 / 60));
      lastT = gait.t;
      frameCounter++;

      // Head position & subtle orientation
      const wHead = toWorld(points[0]);
      headGroup.position.set(wHead.x, wHead.y, MUKA_Z_BASE + 2);
      headGroup.rotation.z = Math.sin(gait.t * 3) * 5 * DEG2RAD;
      face.set(expr);

      wrench.visible = Boolean(extras.wrench);
      bowtie.visible = Boolean(extras.bowtie);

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

      // Antennae springs rebuilt at most once every 2 frames
      const swayL = springL.step(Math.sin(gait.t * 4.5) * 1.4, dt);
      const swayR = springR.step(-Math.sin(gait.t * 4.5 + 0.5) * 1.4, dt);
      if (frameCounter % 2 === 0) {
        const cL = makeAntennaCurve(-1, swayL, scale);
        const cR = makeAntennaCurve(1, swayR, scale);
        antL.geometry.dispose();
        antL.geometry = new THREE.TubeGeometry(cL, 8, 1.0 * scale, 6, false);
        antR.geometry.dispose();
        antR.geometry = new THREE.TubeGeometry(cR, 8, 1.0 * scale, 6, false);
        const endL = cL.getPoint(1);
        const endR = cR.getPoint(1);
        tipL.position.copy(endL);
        tipR.position.copy(endR);
      }

      // Integrate leg phase smoothly by speed so legs never teleport when starting or stopping.
      const speedNorm = Math.max(0, Math.min(1, (gait.speed - 4) / 70));
      const legHz = 3.2 + speedNorm * 11.5;
      const targetAmp = 5 + speedNorm * 18;
      smoothAmp += (targetAmp - smoothAmp) * Math.min(1, dt * 10);
      legPhase += dt * legHz;

      // Body segments + instanced legs
      for (let i = 0; i < BODY_COUNT; i++) {
        const ptIdx = i + 1;
        const wCur = toWorld(points[ptIdx]);
        const wPrev = toWorld(points[ptIdx - 1]);
        const z = MUKA_Z_BASE + Math.sin(ptIdx * 0.6) * 2;
        const g = segGroups[i];
        g.position.set(wCur.x, wCur.y, z);

        const ang = Math.atan2(wPrev.y - wCur.y, wPrev.x - wCur.x);
        g.rotation.z = ang;

        const r = (8.2 - (i * 2.2) / (BODY_COUNT - 1)) * scale;
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);

        for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
          const side = sideIdx === 0 ? 1 : -1;
          const instIdx = i * 2 + sideIdx;
          const swingDeg = 35 + Math.sin(legPhase - ptIdx * 0.9 + sideIdx * Math.PI) * smoothAmp;
          const legAngle = ang + side * (Math.PI / 2 - swingDeg * DEG2RAD);

          const hipX = wCur.x + perpX * side * r * 0.72;
          const hipY = wCur.y + perpY * side * r * 0.72;

          dummy.position.set(
            hipX + Math.cos(legAngle) * 3 * scale,
            hipY + Math.sin(legAngle) * 3 * scale,
            z - 1
          );
          dummy.rotation.set(0, 0, legAngle - Math.PI / 2);
          dummy.updateMatrix();
          thighMesh.setMatrixAt(instIdx, dummy.matrix);

          const kneeX = hipX + Math.cos(legAngle) * 6 * scale;
          const kneeY = hipY + Math.sin(legAngle) * 6 * scale;
          const shinAngle = legAngle - side * 0.45;
          dummy.position.set(
            kneeX + Math.cos(shinAngle) * 2.5 * scale,
            kneeY + Math.sin(shinAngle) * 2.5 * scale,
            z - 1
          );
          dummy.rotation.set(0, 0, shinAngle - Math.PI / 2);
          dummy.updateMatrix();
          shinMesh.setMatrixAt(instIdx, dummy.matrix);
        }
      }

      thighMesh.instanceMatrix.needsUpdate = true;
      shinMesh.instanceMatrix.needsUpdate = true;
    },

    dispose() {
      face.dispose();
      antL.geometry.dispose();
      antR.geometry.dispose();
      if (scoreTex) scoreTex.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}


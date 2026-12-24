import * as THREE from 'three';
import type { ActorFrame, ExprId, PetSnapshot, PoseId, Vec } from '../../actor/types.ts';
import { headLook, LOOK_POSES } from '../look.ts';
import type { JointId, NeneRig } from './nene-model.ts';
import { POSES, type PoseDef, type Rot } from './poses.ts';
import { Spring } from './spring.ts';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const BLEND_SEC = 0.18;
const BASE_HIPS_Y = 36;

const ANIMATED_JOINTS: JointId[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'shoulderL',
  'upperArmL',
  'forearmL',
  'handL',
  'shoulderR',
  'upperArmR',
  'forearmR',
  'handR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
];

const _eA = new THREE.Euler();
const _eB = new THREE.Euler();
const _eOut = new THREE.Euler();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qOut = new THREE.Quaternion();

export function blendRot(a: Rot, b: Rot, t: number): Rot {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return [a[0], a[1], a[2]];
  if (clamped >= 1) return [b[0], b[1], b[2]];

  _eA.set(a[0] * DEG2RAD, a[1] * DEG2RAD, a[2] * DEG2RAD, 'XYZ');
  _eB.set(b[0] * DEG2RAD, b[1] * DEG2RAD, b[2] * DEG2RAD, 'XYZ');
  _qA.setFromEuler(_eA);
  _qB.setFromEuler(_eB);
  _qOut.slerpQuaternions(_qA, _qB, clamped);
  _eOut.setFromQuaternion(_qOut, 'XYZ');
  return [_eOut.x * RAD2DEG, _eOut.y * RAD2DEG, _eOut.z * RAD2DEG];
}

function samplePose(def: PoseDef, phase: number, runCycle = true): Record<JointId, Rot> {
  const out = {} as Record<JointId, Rot>;
  const dyn = runCycle && def.cycle ? def.cycle(phase) : null;
  for (const j of ANIMATED_JOINTS) {
    out[j] = dyn?.[j] ?? def.base[j] ?? [0, 0, 0];
  }
  return out;
}

function zeroRots(): Record<JointId, Rot> {
  const out = {} as Record<JointId, Rot>;
  for (const j of ANIMATED_JOINTS) out[j] = [0, 0, 0];
  return out;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export interface AnimatorHandle {
  apply(frame: ActorFrame, snap: PetSnapshot, dt: number, cursor?: Vec | null): void;
  triggerSquish(amount: number): void;
  setForcedHeadphones(on: boolean): void;
}

export function createAnimator(rig: NeneRig): AnimatorHandle {
  let elapsed = 0;
  let cyclePhase = 0;
  let currentPose: PoseId = 'stand';
  let blendT = 1;
  let blendFromRots: Record<JointId, Rot> = zeroRots();
  let lastAppliedRots: Record<JointId, Rot> = samplePose(POSES.stand, 0);
  let blendFromHipsY = BASE_HIPS_Y;
  let lastAppliedHipsY = BASE_HIPS_Y;
  let blendFromArmStretch = 1;
  let lastArmStretch = 1;

  let nextBlinkAt = 2.6;
  let blinkUntil = 0;
  let prevPosX: number | null = null;
  let prevPosY: number | null = null;
  let forcedHeadphones = false;

  const ahogeSpring = new Spring(140, 10);
  const hairLSpring = new Spring(110, 11);
  const hairRSpring = new Spring(110, 11);
  const stringSpring = new Spring(120, 10);
  const squishSpring = new Spring(140, 12);
  const lookYawSpring = new Spring(110, 14);
  const lookTiltSpring = new Spring(110, 14);

  return {
    triggerSquish(amount: number) {
      squishSpring.value = amount;
      squishSpring.vel = 0;
    },

    setForcedHeadphones(on: boolean) {
      forcedHeadphones = Boolean(on);
    },

    apply(frame: ActorFrame, _snap: PetSnapshot, dt: number, cursor?: Vec | null) {
      const safeDt = Math.min(0.1, Math.max(0, dt));
      elapsed += safeDt;

      // Secondary velocity estimate (computed before phase update so climb hold knows if moving).
      const vx = prevPosX !== null && safeDt > 1e-4 ? (frame.pos.x - prevPosX) / safeDt : 0;
      const vy = prevPosY !== null && safeDt > 1e-4 ? (frame.pos.y - prevPosY) / safeDt : 0;
      prevPosX = frame.pos.x;
      prevPosY = frame.pos.y;

      if (frame.pose !== currentPose) {
        // Snapshot the currently visible blended posture so mid-blend transitions never pop.
        blendFromRots = {} as Record<JointId, Rot>;
        for (const j of ANIMATED_JOINTS) {
          const prev = lastAppliedRots[j];
          blendFromRots[j] = [prev[0], prev[1], prev[2]];
        }
        blendFromHipsY = lastAppliedHipsY;
        blendFromArmStretch = lastArmStretch;
        currentPose = frame.pose;
        blendT = 0;
        if (currentPose === 'walk' || currentPose === 'run' || currentPose === 'climb') {
          cyclePhase = 0;
        }
      } else if (blendT < 1) {
        blendT = Math.min(1, blendT + safeDt / BLEND_SEC);
      }

      const curDef = POSES[currentPose] || POSES.stand;
      const climbMoving = currentPose !== 'climb' || Math.abs(vy) > 4;
      if (climbMoving) {
        const dir = currentPose === 'climb' && vy > 4 ? -1 : 1;
        const gait = currentPose === 'walk' ? Math.max(0.5, Math.min(2, frame.gait ?? 1)) : 1;
        cyclePhase += safeDt * Math.PI * 2 * (curDef.hz ?? 1) * gait * dir;
      }

      const targetRots = samplePose(curDef, cyclePhase, climbMoving);
      // Mirror peek outward away from the gripped side edge (facing=1 means wall on right).
      if (currentPose === 'peek' && frame.facing === 1) {
        const h = targetRots.head;
        targetRots.head = [h[0], -h[1], -h[2]];
        const uL = targetRots.upperArmL;
        const uR = targetRots.upperArmR;
        targetRots.upperArmL = [uR[0], -uR[1], -uR[2]];
        targetRots.upperArmR = [uL[0], -uL[1], -uL[2]];
        const fL = targetRots.forearmL;
        const fR = targetRots.forearmR;
        targetRots.forearmL = [fR[0], -fR[1], -fR[2]];
        targetRots.forearmR = [fL[0], -fL[1], -fL[2]];
      }
      // Counter-turn head slightly toward the viewer during 3/4 walk/run so her face stays readable.
      if (currentPose === 'walk' || currentPose === 'run') {
        const h = targetRots.head;
        targetRots.head = [h[0], h[1] - frame.facing * 14, h[2]];
      }

      const rawLook = headLook(frame, cursor ?? null);
      const smoothYaw = lookYawSpring.step(rawLook.yaw, safeDt);
      const smoothTilt = lookTiltSpring.step(rawLook.tilt, safeDt);
      if (LOOK_POSES.has(currentPose)) {
        const h = targetRots.head;
        targetRots.head = [h[0], h[1] + smoothYaw, h[2] + smoothTilt];
      }

      const easeT = smoothstep(blendT);
      for (const j of ANIMATED_JOINTS) {
        const r = easeT < 1 ? blendRot(blendFromRots[j], targetRots[j], easeT) : targetRots[j];
        lastAppliedRots[j] = r;
        const joint = rig.joints[j];
        joint.rotation.set(r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD);
      }

      // Smoothly stretch arms during ceiling hang so raised hands grip cleanly above the chibi head.
      const targetArmStretch = frame.pose === 'hang' ? 1.35 : 1;
      const armStretch = blendFromArmStretch + (targetArmStretch - blendFromArmStretch) * easeT;
      lastArmStretch = armStretch;
      rig.joints.upperArmL.scale.set(1, armStretch, 1);
      rig.joints.upperArmR.scale.set(1, armStretch, 1);
      rig.joints.forearmL.scale.set(1, armStretch, 1);
      rig.joints.forearmR.scale.set(1, armStretch, 1);

      // Hips height + phase-accurate walk/cheer bob, smoothly blended across transitions.
      const bobAmp = curDef.hipsBob ?? 0;
      const bob =
        bobAmp > 0
          ? curDef.bobMode === 'stride'
            ? Math.abs(Math.cos(cyclePhase)) * bobAmp
            : Math.abs(Math.sin(cyclePhase)) * bobAmp
          : 0;
      const targetHipsY = BASE_HIPS_Y + (curDef.hipsY ?? 0) + bob;
      const hipsY = blendFromHipsY + (targetHipsY - blendFromHipsY) * easeT;
      lastAppliedHipsY = hipsY;
      rig.joints.hips.position.y = hipsY;

      const breath = 1 + Math.sin(elapsed * Math.PI * 2 * 0.35) * 0.015;
      rig.joints.chest.scale.set(breath, breath, breath);

      // Landing + pet squish (multiplied by 1.15x during approval glass-knock)
      const landSquish = frame.pose === 'land' ? 0.18 * Math.max(0, 1 - frame.poseT / 0.3) : 0;
      const sq = squishSpring.step(0, safeDt) + landSquish;
      const tapScale = frame.behavior === 'tap-glass' && frame.pose === 'knock' ? 1.15 : 1;
      rig.root.scale.set(
        (1 + sq) * tapScale,
        Math.max(0.75, 1 - sq * 0.85) * tapScale,
        (1 + sq * 0.5) * tapScale
      );

      // Facing yaw: deeper 3/4 profile while walking/running so orthographic stride reads clearly.
      const targetYaw =
        frame.pose === 'climb'
          ? 0
          : frame.pose === 'peek'
            ? -frame.facing * 22 * DEG2RAD
            : frame.pose === 'walk' || frame.pose === 'run'
              ? frame.facing * 52 * DEG2RAD
              : frame.facing * 25 * DEG2RAD;
      rig.root.rotation.y += (targetYaw - rig.root.rotation.y) * Math.min(1, safeDt * 14);
      // Three.js +Z points out of screen, so clockwise CSS wall rotation is negative Z.
      rig.root.rotation.z = -frame.rotation * DEG2RAD;

      // Ground shadow hidden when off the floor/ledge
      rig.setGrounded(!['climb', 'hang', 'fall', 'held'].includes(frame.pose));

      // Secondary springs driven by movement velocity & gravity
      const fallLift = frame.pose === 'fall' ? 0.45 : Math.max(-0.25, Math.min(0.35, vy * 0.0005));
      const sway = Math.max(-0.35, Math.min(0.35, -vx * 0.0012));

      const ahogeVal = ahogeSpring.step(sway * 1.4 + Math.sin(elapsed * 2.1) * 0.08 + fallLift * 0.8, safeDt);
      rig.springs.ahoge.rotation.z = ahogeVal;

      const hL = hairLSpring.step(sway + fallLift, safeDt);
      const hR = hairRSpring.step(sway - fallLift, safeDt);
      rig.springs.hairL.rotation.z = hL;
      rig.springs.hairR.rotation.z = hR;

      const strVal = stringSpring.step(sway * 1.2 + Math.sin(elapsed * 2.8) * 0.05, safeDt);
      rig.springs.stringL.rotation.z = strVal;
      rig.springs.stringR.rotation.z = strVal * 0.9;

      // Props, headphones, glasses
      const prop = frame.prop ?? curDef.prop ?? null;
      rig.setProp(prop);
      rig.setHeadphones(forcedHeadphones || Boolean(curDef.headphones));
      rig.setGlasses(Boolean(curDef.glasses));

      // Blink scheduler
      if (elapsed >= nextBlinkAt) {
        blinkUntil = elapsed + 0.13;
        nextBlinkAt = elapsed + 2.6 + ((Math.sin(elapsed * 12.9898) * 43758.5453) % 1 + 1) * 1.4;
      }

      const rawExpr: ExprId = frame.expr !== 'default' ? frame.expr : curDef.expr ?? 'default';
      const isBlinking = elapsed < blinkUntil && (rawExpr === 'default' || rawExpr === 'focused');
      const finalExpr: ExprId = isBlinking ? 'blink' : rawExpr;

      // Quantize eye look (-2..2) from cursor horizontal offset relative to head
      let look = 0;
      if (cursor) {
        const dx = cursor.x - frame.pos.x;
        look = Math.max(-2, Math.min(2, Math.round(dx / 120)));
      }
      rig.face.set(finalExpr, look);
    },
  };
}


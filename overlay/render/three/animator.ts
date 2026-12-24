import * as THREE from 'three';
import type { ActorFrame, ExprId, PetSnapshot, PoseId, Vec } from '../../actor/types.ts';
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

function samplePose(def: PoseDef, elapsed: number): Record<JointId, Rot> {
  const out = {} as Record<JointId, Rot>;
  const phase = elapsed * Math.PI * 2 * (def.hz ?? 1);
  const dyn = def.cycle ? def.cycle(phase) : null;
  for (const j of ANIMATED_JOINTS) {
    out[j] = dyn?.[j] ?? def.base[j] ?? [0, 0, 0];
  }
  return out;
}

export interface AnimatorHandle {
  apply(frame: ActorFrame, snap: PetSnapshot, dt: number, cursor?: Vec | null): void;
  triggerSquish(amount: number): void;
}

export function createAnimator(rig: NeneRig): AnimatorHandle {
  let elapsed = 0;
  let currentPose: PoseId = 'stand';
  let prevPose: PoseId = 'stand';
  let blendT = 1;

  let nextBlinkAt = 2.6;
  let blinkUntil = 0;
  let prevPosX: number | null = null;
  let prevPosY: number | null = null;

  const ahogeSpring = new Spring(140, 10);
  const hairLSpring = new Spring(110, 11);
  const hairRSpring = new Spring(110, 11);
  const stringSpring = new Spring(120, 10);
  const squishSpring = new Spring(140, 12);

  return {
    triggerSquish(amount: number) {
      squishSpring.value = amount;
      squishSpring.vel = 0;
    },

    apply(frame: ActorFrame, _snap: PetSnapshot, dt: number, cursor?: Vec | null) {
      const safeDt = Math.min(0.05, Math.max(0, dt));
      elapsed += safeDt;

      if (frame.pose !== currentPose) {
        prevPose = currentPose;
        currentPose = frame.pose;
        blendT = 0;
      } else if (blendT < 1) {
        blendT = Math.min(1, blendT + safeDt / BLEND_SEC);
      }

      const curDef = POSES[currentPose] || POSES.stand;
      const prevDef = POSES[prevPose] || POSES.stand;
      const curRots = samplePose(curDef, elapsed);
      const prevRots = blendT < 1 ? samplePose(prevDef, elapsed) : curRots;

      for (const j of ANIMATED_JOINTS) {
        let r = blendT < 1 ? blendRot(prevRots[j], curRots[j], blendT) : curRots[j];
        // Mirror peek outward away from the gripped side edge (facing=1 means wall on right).
        if (currentPose === 'peek' && frame.facing === 1) {
          if (j === 'head') {
            r = [r[0], -r[1], -r[2]];
          } else if (j === 'upperArmL' || j === 'upperArmR' || j === 'forearmL' || j === 'forearmR') {
            const partner: JointId =
              j === 'upperArmL'
                ? 'upperArmR'
                : j === 'upperArmR'
                  ? 'upperArmL'
                  : j === 'forearmL'
                    ? 'forearmR'
                    : 'forearmL';
            const pr = blendT < 1 ? blendRot(prevRots[partner], curRots[partner], blendT) : curRots[partner];
            r = [pr[0], -pr[1], -pr[2]];
          }
        }
        const joint = rig.joints[j];
        joint.rotation.set(r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD);
      }

      // Gently lengthen arms during hang so raised hands reach above the chibi head to grip the ceiling.
      const armStretch = frame.pose === 'hang' ? 1.35 : 1;
      rig.joints.upperArmL.scale.set(1, armStretch, 1);
      rig.joints.upperArmR.scale.set(1, armStretch, 1);
      rig.joints.forearmL.scale.set(1, armStretch, 1);
      rig.joints.forearmR.scale.set(1, armStretch, 1);

      // Hips height + walk/cheer bob + subtle breathing
      const curHipsY = curDef.hipsY ?? 0;
      const prevHipsY = prevDef.hipsY ?? 0;
      const hipsOffset = prevHipsY + (curHipsY - prevHipsY) * blendT;
      const bobAmp = curDef.hipsBob ?? 0;
      const bob = bobAmp > 0 ? Math.abs(Math.sin(elapsed * Math.PI * 2 * (curDef.hz ?? 1))) * bobAmp : 0;
      rig.joints.hips.position.y = BASE_HIPS_Y + hipsOffset + bob;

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

      // Facing 3/4 view (zeroed on wall climb so body sits flat; inverted inward on peek)
      const targetYaw =
        frame.pose === 'climb'
          ? 0
          : frame.pose === 'peek'
            ? -frame.facing * 22 * DEG2RAD
            : frame.facing * 25 * DEG2RAD;
      rig.root.rotation.y += (targetYaw - rig.root.rotation.y) * Math.min(1, safeDt * 14);
      // Three.js +Z points out of screen, so clockwise CSS wall rotation is negative Z.
      rig.root.rotation.z = -frame.rotation * DEG2RAD;

      // Secondary springs driven by movement velocity & gravity
      const vx = prevPosX !== null && safeDt > 1e-4 ? (frame.pos.x - prevPosX) / safeDt : 0;
      const vy = prevPosY !== null && safeDt > 1e-4 ? (frame.pos.y - prevPosY) / safeDt : 0;
      prevPosX = frame.pos.x;
      prevPosY = frame.pos.y;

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
      rig.setHeadphones(Boolean(curDef.headphones));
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


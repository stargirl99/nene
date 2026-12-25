import * as THREE from 'three';
import type { ActorFrame, ExprId, PetSnapshot, PoseId, Vec } from '../../actor/types.ts';
import { headLook, LOOK_POSES } from '../look.ts';
import type { FaceExprId } from './face.ts';
import type { JointId, NeneRig } from './nene-model.ts';
import { POSES, type PoseDef, type Rot } from './poses.ts';
import { Spring } from './spring.ts';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const BLEND_SEC = 0.18;
const BASE_HIPS_Y = 36;
const BLINK_HALF_SEC = 0.045;
const BLINK_HOLD_SEC = 0.07;
const BLINK_TOTAL_SEC = BLINK_HALF_SEC * 2 + BLINK_HOLD_SEC;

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

function mirrorArmsAndHead(targetRots: Record<JointId, Rot>): void {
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

export interface AnimatorHandle {
  apply(frame: ActorFrame, snap: PetSnapshot, dt: number, cursor?: Vec | null): void;
  triggerSquish(amount: number): void;
  setForcedHeadphones(on: boolean): void;
  isSettling(): boolean;
  getCyclePhase(): number;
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
  let blendFromSitHem = 0;
  let lastSitHem = 0;

  let nextBlinkAt = 2.6;
  let blinkStartAt = -1;
  let blinkUntil = 0;
  let prevPosX: number | null = null;
  let prevPosY: number | null = null;
  let forcedHeadphones = false;
  let hasApplied = false;
  let lastLookTargetYaw = 0;
  let lastLookTargetPitch = 0;
  let lastTargetRotZ = 0;

  const ahogeSpring = new Spring(140, 10);
  const hairLSpring = new Spring(110, 11);
  const hairRSpring = new Spring(110, 11);
  const backHairSpring = new Spring(95, 11);
  const stringLSpring = new Spring(120, 10);
  const stringRSpring = new Spring(120, 10);
  const scarfTailSpring = new Spring(105, 10);
  const squishSpring = new Spring(140, 12);
  const lookYawSpring = new Spring(110, 14);
  const lookTiltSpring = new Spring(110, 14);
  const lookPitchSpring = new Spring(110, 14);

  return {
    triggerSquish(amount: number) {
      squishSpring.value = amount;
      squishSpring.vel = 0;
    },

    setForcedHeadphones(on: boolean) {
      forcedHeadphones = Boolean(on);
    },

    getCyclePhase() {
      return cyclePhase;
    },

    isSettling() {
      if (blendT < 1) return true;
      if (Math.abs(squishSpring.value) > 0.008 || Math.abs(squishSpring.vel) > 0.04) return true;
      if (
        Math.abs(lookYawSpring.value - lastLookTargetYaw) > 0.4 ||
        Math.abs(lookYawSpring.vel) > 1.5 ||
        Math.abs(lookPitchSpring.value - lastLookTargetPitch) > 0.4 ||
        Math.abs(lookPitchSpring.vel) > 1.5
      ) {
        return true;
      }
      if (Math.abs(rig.root.rotation.z - lastTargetRotZ) > 0.015) return true;
      if (
        Math.abs(ahogeSpring.vel) > 0.45 ||
        Math.abs(hairLSpring.vel) > 0.35 ||
        Math.abs(hairRSpring.vel) > 0.35 ||
        Math.abs(backHairSpring.vel) > 0.35
      ) {
        return true;
      }
      return false;
    },

    apply(frame: ActorFrame, _snap: PetSnapshot, dt: number, cursor?: Vec | null) {
      const safeDt = Math.min(0.1, Math.max(0, dt));
      elapsed += safeDt;

      // Secondary velocity estimate (computed before phase update so climb hold knows if moving).
      const movedDist =
        prevPosX !== null && prevPosY !== null
          ? Math.hypot(frame.pos.x - prevPosX, frame.pos.y - prevPosY)
          : 0;
      const vx = prevPosX !== null && safeDt > 1e-4 ? (frame.pos.x - prevPosX) / safeDt : 0;
      const vy = prevPosY !== null && safeDt > 1e-4 ? (frame.pos.y - prevPosY) / safeDt : 0;
      prevPosX = frame.pos.x;
      prevPosY = frame.pos.y;

      if (frame.pose !== currentPose) {
        const prevPose = currentPose;
        // Snapshot the currently visible blended posture so mid-blend transitions never pop.
        blendFromRots = {} as Record<JointId, Rot>;
        for (const j of ANIMATED_JOINTS) {
          const prev = lastAppliedRots[j];
          blendFromRots[j] = [prev[0], prev[1], prev[2]];
        }
        blendFromHipsY = lastAppliedHipsY;
        blendFromArmStretch = lastArmStretch;
        blendFromSitHem = lastSitHem;
        currentPose = frame.pose;
        blendT = 0;

        // Preserve cyclePhase across walk <-> run transitions so feet never hitch.
        const wasWalkRun = prevPose === 'walk' || prevPose === 'run';
        const isWalkRun = currentPose === 'walk' || currentPose === 'run';
        if ((isWalkRun && !wasWalkRun) || currentPose === 'climb') {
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
      // Mirror peek outward away from gripped wall (facing=1 means wall on right).
      if (currentPose === 'peek' && frame.facing === 1) {
        mirrorArmsAndHead(targetRots);
      }
      // Mirror lean arm/head so she always leans toward her facing side.
      if (currentPose === 'lean' && frame.facing === -1) {
        mirrorArmsAndHead(targetRots);
      }
      // Counter-turn head slightly toward the viewer during 3/4 walk/run so her face stays readable.
      if (currentPose === 'walk' || currentPose === 'run') {
        const h = targetRots.head;
        targetRots.head = [h[0], h[1] - frame.facing * 14, h[2]];
      }

      const rawLook = headLook(frame, cursor ?? null);
      lastLookTargetYaw = rawLook.yaw;
      lastLookTargetPitch = rawLook.pitch;
      const smoothYaw = lookYawSpring.step(rawLook.yaw, safeDt);
      const smoothTilt = lookTiltSpring.step(rawLook.tilt, safeDt);
      const smoothPitch = lookPitchSpring.step(rawLook.pitch, safeDt);
      if (LOOK_POSES.has(currentPose)) {
        const h = targetRots.head;
        targetRots.head = [h[0] + smoothPitch, h[1] + smoothYaw, h[2] + smoothTilt];
      }

      const easeT = smoothstep(blendT);
      for (const j of ANIMATED_JOINTS) {
        const r = easeT < 1 ? blendRot(blendFromRots[j], targetRots[j], easeT) : targetRots[j];
        lastAppliedRots[j] = r;
        const joint = rig.joints[j];
        joint.rotation.set(r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD);
      }

      // Stretch upperArm only during ceiling hang (1.22x) and counter-scale hands so hands stay round.
      const targetArmStretch = frame.pose === 'hang' ? 1.22 : 1;
      const armStretch = blendFromArmStretch + (targetArmStretch - blendFromArmStretch) * easeT;
      lastArmStretch = armStretch;
      const invHandY = 1 / armStretch;
      rig.joints.upperArmL.scale.set(1, armStretch, 1);
      rig.joints.upperArmR.scale.set(1, armStretch, 1);
      rig.joints.forearmL.scale.set(1, 1, 1);
      rig.joints.forearmR.scale.set(1, 1, 1);
      rig.joints.handL.scale.set(1, invHandY, 1);
      rig.joints.handR.scale.set(1, invHandY, 1);

      // Gently flare hoodie/coat hem during seated poses so forward-rotated thighs tuck underneath.
      const targetSitHem =
        frame.pose === 'sit' || frame.pose === 'sit-ledge' || frame.pose === 'sleep' ? 1 : 0;
      const sitHem = blendFromSitHem + (targetSitHem - blendFromSitHem) * easeT;
      lastSitHem = sitHem;
      rig.setSitHem(sitHem);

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

      // Smooth root.rotation.z transition (~0.14s settle) instead of 1-frame snap; snap on first frame or teleport.
      const targetRotZ = -frame.rotation * DEG2RAD;
      lastTargetRotZ = targetRotZ;
      if (!hasApplied || movedDist > 80) {
        rig.root.rotation.z = targetRotZ;
      } else {
        const rotLerp = 1 - Math.exp(-safeDt / 0.045);
        rig.root.rotation.z += (targetRotZ - rig.root.rotation.z) * rotLerp;
      }
      hasApplied = true;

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

      const backVal = backHairSpring.step(sway * 0.9 + fallLift * 0.55, safeDt);
      rig.springs.backHair.rotation.z = backVal;
      rig.springs.backHair.rotation.x = Math.max(-0.18, Math.min(0.28, fallLift * 0.6));

      // Phase-offset drawstrings + torso lean pitch
      const torsoPitchRad = (lastAppliedRots.spine[0] + lastAppliedRots.chest[0]) * DEG2RAD;
      const strL = stringLSpring.step(sway * 1.2 + Math.sin(elapsed * 2.8) * 0.055, safeDt);
      const strR = stringRSpring.step(sway * 1.15 + Math.sin(elapsed * 2.8 + 0.4) * 0.055, safeDt);
      rig.springs.stringL.rotation.set(-torsoPitchRad * 0.6, 0, strL);
      rig.springs.stringR.rotation.set(-torsoPitchRad * 0.6, 0, strR);

      const scarfVal = scarfTailSpring.step(sway * 1.35 + Math.sin(elapsed * 2.3 + 0.6) * 0.06, safeDt);
      rig.springs.scarfTail.rotation.z = scarfVal;

      // Props, headphones, glasses
      const prop = frame.prop ?? curDef.prop ?? null;
      rig.setProp(prop);
      rig.setHeadphones(forcedHeadphones || Boolean(curDef.headphones));
      rig.setGlasses(Boolean(curDef.glasses));

      // Blink scheduler with 45ms half-blink transition frames on entry and exit
      if (elapsed >= nextBlinkAt) {
        blinkStartAt = elapsed;
        blinkUntil = elapsed + BLINK_TOTAL_SEC;
        nextBlinkAt = elapsed + 2.6 + ((Math.sin(elapsed * 12.9898) * 43758.5453) % 1 + 1) * 1.4;
      }

      const rawExpr: ExprId = frame.expr !== 'default' ? frame.expr : curDef.expr ?? 'default';
      let finalExpr: FaceExprId = rawExpr;
      if (elapsed < blinkUntil && (rawExpr === 'default' || rawExpr === 'focused')) {
        const intoBlink = elapsed - blinkStartAt;
        const leftInBlink = blinkUntil - elapsed;
        finalExpr =
          intoBlink < BLINK_HALF_SEC || leftInBlink < BLINK_HALF_SEC ? 'blink-half' : 'blink';
      }

      // Contextual pose glances + 2D cursor gaze (15-step: -2..2 X, -1..1 Y)
      let lookX = 0;
      let lookY = 0;
      if (currentPose === 'read') {
        lookX = Math.round(Math.sin(elapsed * 2.4) * 2);
        lookY = 1;
      } else if (currentPose === 'think') {
        lookX = 1;
        lookY = -1;
      } else if (cursor) {
        const dx = cursor.x - frame.pos.x;
        const dy = cursor.y - (frame.pos.y - 95);
        lookX = Math.max(-2, Math.min(2, Math.round(dx / 110)));
        lookY = Math.max(-1, Math.min(1, Math.round(dy / 110)));
      }
      rig.face.set(finalExpr, lookX, lookY);
    },
  };
}

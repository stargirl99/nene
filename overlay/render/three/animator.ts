import * as THREE from 'three';
import type { ActorFrame, ExprId, PetSnapshot, PoseId, Vec } from '../../actor/types.ts';
import { headLook, LOOK_POSES } from '../look.ts';
import type { FaceExprId, SpeechMouthMode } from './face.ts';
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

function blendRotInto(a: Rot, b: Rot, t: number, out: Rot): void {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0 || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2])) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return;
  }
  if (clamped >= 1) {
    out[0] = b[0];
    out[1] = b[1];
    out[2] = b[2];
    return;
  }

  _eA.set(a[0] * DEG2RAD, a[1] * DEG2RAD, a[2] * DEG2RAD, 'XYZ');
  _eB.set(b[0] * DEG2RAD, b[1] * DEG2RAD, b[2] * DEG2RAD, 'XYZ');
  _qA.setFromEuler(_eA);
  _qB.setFromEuler(_eB);
  _qOut.slerpQuaternions(_qA, _qB, clamped);
  _eOut.setFromQuaternion(_qOut, 'XYZ');
  out[0] = _eOut.x * RAD2DEG;
  out[1] = _eOut.y * RAD2DEG;
  out[2] = _eOut.z * RAD2DEG;
}

export function blendRot(a: Rot, b: Rot, t: number): Rot {
  const out: Rot = [0, 0, 0];
  blendRotInto(a, b, t, out);
  return out;
}

function makeRotMap(): Record<JointId, Rot> {
  const out = {} as Record<JointId, Rot>;
  for (const j of ANIMATED_JOINTS) out[j] = [0, 0, 0];
  return out;
}

function samplePoseInto(
  def: PoseDef,
  phase: number,
  runCycle: boolean,
  out: Record<JointId, Rot>
): void {
  const dyn = runCycle && def.cycle ? def.cycle(phase) : null;
  for (let i = 0; i < ANIMATED_JOINTS.length; i++) {
    const j = ANIMATED_JOINTS[i];
    const src = dyn?.[j] ?? def.base[j];
    const dst = out[j];
    if (src) {
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
    } else {
      dst[0] = 0;
      dst[1] = 0;
      dst[2] = 0;
    }
  }
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function wrapRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

function mirrorArmsAndHead(targetRots: Record<JointId, Rot>): void {
  const h = targetRots.head;
  h[1] = -h[1];
  h[2] = -h[2];

  const uL = targetRots.upperArmL;
  const uR = targetRots.upperArmR;
  const uLx = uL[0];
  const uLy = uL[1];
  const uLz = uL[2];
  uL[0] = uR[0];
  uL[1] = -uR[1];
  uL[2] = -uR[2];
  uR[0] = uLx;
  uR[1] = -uLy;
  uR[2] = -uLz;

  const fL = targetRots.forearmL;
  const fR = targetRots.forearmR;
  const fLx = fL[0];
  const fLy = fL[1];
  const fLz = fL[2];
  fL[0] = fR[0];
  fL[1] = -fR[1];
  fL[2] = -fR[2];
  fR[0] = fLx;
  fR[1] = -fLy;
  fR[2] = -fLz;
}

export interface AnimatorHandle {
  apply(frame: ActorFrame, snap: PetSnapshot, dt: number, cursor?: Vec | null): void;
  triggerSquish(amount: number): void;
  setForcedHeadphones(on: boolean): void;
  setSpeaking(speaking: boolean): void;
  setAvatarScale(scale: number): void;
  isSettling(): boolean;
  getCyclePhase(): number;
}

export function createAnimator(rig: NeneRig): AnimatorHandle {
  let elapsed = 0;
  let cyclePhase = 0;
  let currentPose: PoseId = 'stand';
  let blendT = 1;
  // Pre-allocated joint rotation buffers avoid per-frame GC churn.
  const blendFromRots = makeRotMap();
  const targetRots = makeRotMap();
  const lastAppliedRots = makeRotMap();
  samplePoseInto(POSES.stand, 0, true, lastAppliedRots);

  let blendFromHipsY = BASE_HIPS_Y;
  let lastAppliedHipsY = BASE_HIPS_Y;
  let blendFromArmStretch = 1;
  let lastArmStretch = 1;
  let blendFromShoulderY = 4;
  let lastShoulderY = 4;
  let blendFromSitHem = 0;
  let lastSitHem = 0;

  let nextBlinkAt = 2.6;
  let blinkStartAt = -1;
  let blinkUntil = 0;
  let prevPosX: number | null = null;
  let prevPosY: number | null = null;
  let forcedHeadphones = false;
  let speaking = false;
  let avatarScale = 1;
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
  const hemSpring = new Spring(100, 10);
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

    setSpeaking(on: boolean) {
      speaking = Boolean(on);
    },

    setAvatarScale(scale: number) {
      avatarScale = Number.isFinite(scale) ? Math.max(0.75, Math.min(1.25, scale)) : 1;
    },

    getCyclePhase() {
      return cyclePhase;
    },

    isSettling() {
      if (speaking) return true;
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
      if (Math.abs(wrapRad(lastTargetRotZ - rig.root.rotation.z)) > 0.015) return true;
      if (
        Math.abs(ahogeSpring.vel) > 0.45 ||
        Math.abs(hairLSpring.vel) > 0.35 ||
        Math.abs(hairRSpring.vel) > 0.35 ||
        Math.abs(backHairSpring.vel) > 0.35 ||
        Math.abs(hemSpring.vel) > 0.25
      ) {
        return true;
      }
      return false;
    },

    apply(frame: ActorFrame, _snap: PetSnapshot, dt: number, cursor?: Vec | null) {
      const safeDt = Math.min(0.1, Math.max(0, dt));
      elapsed += safeDt;

      const movedDist =
        prevPosX !== null && prevPosY !== null
          ? Math.hypot(frame.pos.x - prevPosX, frame.pos.y - prevPosY)
          : 0;
      const rawVx =
        typeof frame.speedX === 'number'
          ? frame.speedX
          : prevPosX !== null && safeDt > 1e-4
            ? (frame.pos.x - prevPosX) / safeDt
            : 0;
      // Suppress synthetic velocity spikes when entering/exiting peek edge offsets.
      const vx = movedDist > 50 && (frame.pose === 'peek' || currentPose === 'peek') ? 0 : rawVx;
      const vy =
        typeof frame.velY === 'number'
          ? frame.velY
          : prevPosY !== null && safeDt > 1e-4
            ? (frame.pos.y - prevPosY) / safeDt
            : 0;
      prevPosX = frame.pos.x;
      prevPosY = frame.pos.y;

      if (frame.pose !== currentPose) {
        const prevPose = currentPose;
        for (let i = 0; i < ANIMATED_JOINTS.length; i++) {
          const j = ANIMATED_JOINTS[i];
          const prev = lastAppliedRots[j];
          const dst = blendFromRots[j];
          dst[0] = prev[0];
          dst[1] = prev[1];
          dst[2] = prev[2];
        }
        blendFromHipsY = lastAppliedHipsY;
        blendFromArmStretch = lastArmStretch;
        blendFromShoulderY = lastShoulderY;
        blendFromSitHem = lastSitHem;
        currentPose = frame.pose;
        blendT = 0;

        // Subtle anticipation/follow-through impulse on jump launch, vault, or landing.
        if ((currentPose === 'fall' || currentPose === 'jump' || currentPose === 'vault') && vy < -180) {
          squishSpring.value = currentPose === 'vault' ? -0.13 : -0.1;
          squishSpring.vel = 0;
        }

        const wasWalkRun = prevPose === 'walk' || prevPose === 'run';
        const isWalkRun = currentPose === 'walk' || currentPose === 'run';
        if ((isWalkRun && !wasWalkRun) || currentPose === 'climb') {
          cyclePhase = 0;
        }
      } else if (blendT < 1) {
        blendT = Math.min(1, blendT + safeDt / BLEND_SEC);
      }

      const curDef = POSES[currentPose] || POSES.stand;
      const crawlSpd = currentPose === 'crawl' ? Math.hypot(vx, vy) : 0;
      const climbMoving =
        currentPose === 'climb'
          ? Math.abs(vy) > 4
          : currentPose === 'crawl'
            ? crawlSpd > 6
            : true;
      if (climbMoving) {
        const dir = currentPose === 'climb' && vy > 4 ? -1 : 1;
        let gait = 1;
        if (currentPose === 'walk') {
          gait =
            typeof frame.speedX === 'number' && Math.abs(frame.speedX) > 2
              ? Math.max(0.45, Math.min(2.0, Math.abs(frame.speedX) / 54))
              : Math.max(0.5, Math.min(2, frame.gait ?? 1));
        } else if (currentPose === 'crawl') {
          gait = Math.max(0.45, Math.min(1.6, crawlSpd / 96));
        }
        cyclePhase += safeDt * Math.PI * 2 * (curDef.hz ?? 1) * gait * dir;
      }

      samplePoseInto(curDef, cyclePhase, climbMoving, targetRots);

      if (currentPose === 'peek' && frame.facing === 1) {
        mirrorArmsAndHead(targetRots);
      }
      if (currentPose === 'lean' && frame.facing === -1) {
        mirrorArmsAndHead(targetRots);
      }
      if (currentPose === 'walk' || currentPose === 'run') {
        targetRots.head[1] -= frame.facing * 14;
      }

      const rawLook = headLook(frame, cursor ?? null, { scale: avatarScale });
      lastLookTargetYaw = rawLook.yaw;
      lastLookTargetPitch = rawLook.pitch;
      const smoothYaw = lookYawSpring.step(rawLook.yaw, safeDt);
      const smoothTilt = lookTiltSpring.step(rawLook.tilt, safeDt);
      const smoothPitch = lookPitchSpring.step(rawLook.pitch, safeDt);
      if (LOOK_POSES.has(currentPose)) {
        targetRots.head[0] += smoothPitch;
        targetRots.head[1] += smoothYaw;
        targetRots.head[2] += smoothTilt;
      }

      const easeT = smoothstep(blendT);
      for (let i = 0; i < ANIMATED_JOINTS.length; i++) {
        const j = ANIMATED_JOINTS[i];
        const dst = lastAppliedRots[j];
        if (easeT < 1) {
          blendRotInto(blendFromRots[j], targetRots[j], easeT, dst);
        } else {
          const src = targetRots[j];
          dst[0] = src[0];
          dst[1] = src[1];
          dst[2] = src[2];
        }
        rig.joints[j].rotation.set(dst[0] * DEG2RAD, dst[1] * DEG2RAD, dst[2] * DEG2RAD);
      }

      const targetArmStretch = frame.pose === 'hang' ? 1.22 : frame.pose === 'stretch' ? 1.32 : 1;
      const armStretch = blendFromArmStretch + (targetArmStretch - blendFromArmStretch) * easeT;
      lastArmStretch = armStretch;
      const invHandY = 1 / armStretch;
      rig.joints.upperArmL.scale.set(1, armStretch, 1);
      rig.joints.upperArmR.scale.set(1, armStretch, 1);
      rig.joints.forearmL.scale.set(1, 1, 1);
      rig.joints.forearmR.scale.set(1, 1, 1);
      rig.joints.handL.scale.set(1, invHandY, 1);
      rig.joints.handR.scale.set(1, invHandY, 1);

      const targetShoulderY = frame.pose === 'hang' ? 11 : frame.pose === 'stretch' ? 9 : 4;
      const shoulderY = blendFromShoulderY + (targetShoulderY - blendFromShoulderY) * easeT;
      lastShoulderY = shoulderY;
      rig.joints.shoulderL.position.y = shoulderY;
      rig.joints.shoulderR.position.y = shoulderY;

      const targetSitHem =
        frame.pose === 'sit' || frame.pose === 'sit-ledge' || frame.pose === 'sleep' ? 1 : 0;
      const sitHem = blendFromSitHem + (targetSitHem - blendFromSitHem) * easeT;
      lastSitHem = sitHem;
      rig.setSitHem(sitHem);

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

      const landSquish = frame.pose === 'land' ? 0.18 * Math.max(0, 1 - frame.poseT / 0.3) : 0;
      const airStretch =
        frame.pose === 'fall' || frame.pose === 'jump' || frame.pose === 'vault'
          ? -Math.min(0.1, Math.max(0, (Math.abs(vy) - 160) / 4000))
          : 0;
      const sq = squishSpring.step(0, safeDt) + landSquish + airStretch;
      const tapScale = frame.behavior === 'tap-glass' && frame.pose === 'knock' ? 1.15 : 1;
      rig.root.scale.set(
        (1 + sq) * tapScale,
        Math.max(0.75, 1 - sq * 0.85) * tapScale,
        (1 + sq * 0.5) * tapScale
      );

      const targetYaw =
        frame.pose === 'climb' || frame.pose === 'crawl' || frame.pose === 'wall-slide'
          ? 0
          : frame.pose === 'peek'
            ? -frame.facing * 22 * DEG2RAD
            : frame.pose === 'walk' || frame.pose === 'run' || frame.pose === 'jump' || frame.pose === 'vault'
              ? frame.facing * 52 * DEG2RAD
              : frame.facing * 25 * DEG2RAD;
      rig.root.rotation.y += (targetYaw - rig.root.rotation.y) * Math.min(1, safeDt * 14);

      const targetRotZ = wrapRad(-frame.rotation * DEG2RAD);
      lastTargetRotZ = targetRotZ;
      if (!hasApplied || movedDist > 80 || frame.behavior === 'transfer') {
        rig.root.rotation.z = targetRotZ;
      } else {
        const rotLerp = 1 - Math.exp(-safeDt / 0.045);
        rig.root.rotation.z = wrapRad(rig.root.rotation.z + wrapRad(targetRotZ - rig.root.rotation.z) * rotLerp);
      }
      hasApplied = true;

      // Desk props stay anchored on stationary grounded poses and never skate along during walk/run/crawl.
      const grounded = !['climb', 'crawl', 'wall-slide', 'hang', 'jump', 'vault', 'fall', 'held'].includes(frame.pose);
      const locomoting =
        frame.pose === 'walk' ||
        frame.pose === 'run' ||
        frame.pose === 'crawl' ||
        frame.pose === 'jump' ||
        frame.pose === 'vault' ||
        frame.pose === 'peek' ||
        frame.behavior === 'transfer';
      rig.setGrounded(grounded);
      rig.props.setDeskMoving(locomoting);
      rig.props.deskHolder.rotation.y = -rig.root.rotation.y;

      const fallLift = frame.pose === 'fall' ? 0.45 : Math.max(-0.25, Math.min(0.35, vy * 0.0005));
      const sway = Math.max(-0.35, Math.min(0.35, -vx * 0.0012));

      rig.springs.ahoge.rotation.z = ahogeSpring.step(
        sway * 1.4 + Math.sin(elapsed * 2.1) * 0.08 + fallLift * 0.8,
        safeDt
      );
      rig.springs.hairL.rotation.z = hairLSpring.step(sway + fallLift, safeDt);
      rig.springs.hairR.rotation.z = hairRSpring.step(sway - fallLift, safeDt);
      rig.springs.backHair.rotation.z = backHairSpring.step(sway * 0.9 + fallLift * 0.55, safeDt);
      rig.springs.backHair.rotation.x = Math.max(-0.18, Math.min(0.28, fallLift * 0.6));

      const torsoPitchRad = (lastAppliedRots.spine[0] + lastAppliedRots.chest[0]) * DEG2RAD;
      const strL = stringLSpring.step(sway * 1.2 + Math.sin(elapsed * 2.8) * 0.055, safeDt);
      const strR = stringRSpring.step(sway * 1.15 + Math.sin(elapsed * 2.8 + 0.4) * 0.055, safeDt);
      rig.springs.stringL.rotation.set(-torsoPitchRad * 0.6, 0, strL);
      rig.springs.stringR.rotation.set(-torsoPitchRad * 0.6, 0, strR);

      rig.springs.scarfTail.rotation.z = scarfTailSpring.step(
        sway * 1.35 + Math.sin(elapsed * 2.3 + 0.6) * 0.06,
        safeDt
      );
      rig.setHemSway(hemSpring.step(sway * 0.34, safeDt));
      rig.props.update(safeDt);

      const prop = frame.prop ?? curDef.prop ?? null;
      rig.setProp(prop);
      rig.setHeadphones(forcedHeadphones || Boolean(curDef.headphones));
      rig.setGlasses(Boolean(curDef.glasses));

      if (elapsed >= nextBlinkAt) {
        blinkStartAt = elapsed;
        blinkUntil = elapsed + BLINK_TOTAL_SEC;
        nextBlinkAt = elapsed + 2.6 + (((Math.sin(elapsed * 12.9898) * 43758.5453) % 1) + 1) * 1.4;
      }

      const rawExpr: ExprId = frame.expr !== 'default' ? frame.expr : curDef.expr ?? 'default';
      let finalExpr: FaceExprId = rawExpr;
      if (
        elapsed < blinkUntil &&
        (rawExpr === 'default' || rawExpr === 'focused' || rawExpr === 'curious' || rawExpr === 'drowsy')
      ) {
        const intoBlink = elapsed - blinkStartAt;
        const leftInBlink = blinkUntil - elapsed;
        finalExpr =
          intoBlink < BLINK_HALF_SEC || leftInBlink < BLINK_HALF_SEC ? 'blink-half' : 'blink';
      }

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
        const dy = cursor.y - (frame.pos.y - 95 * avatarScale);
        lookX = Math.max(-2, Math.min(2, Math.round(dx / 110)));
        lookY = Math.max(-1, Math.min(1, Math.round(dy / 110)));
      }

      let mouthMode: SpeechMouthMode = 'normal';
      if (speaking && finalExpr !== 'sleep' && finalExpr !== 'yawn' && finalExpr !== 'drink') {
        const talkWave = Math.sin(elapsed * 22) + 0.5 * Math.sin(elapsed * 37);
        mouthMode = talkWave > 0.35 ? 'talk-a' : talkWave < -0.25 ? 'talk-o' : 'normal';
      }
      rig.face.set(finalExpr, lookX, lookY, mouthMode);
    },
  };
}

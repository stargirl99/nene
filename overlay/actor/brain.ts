import { createBehaviors } from './behaviors.ts';
import { ZOOM_SPEED_MUL, zoomActive } from './buffs.ts';
import { createIntroSequence, type IntroHandle, type IntroOptions } from './intro.ts';
import { createInitialMuka, mukaModeForState, mukaStep } from './muka.ts';
import { createMukaDirector } from './muka-director.ts';
import { physicsStep } from './physics.ts';
import { createReflexes, resolveDrop } from './reflexes.ts';
import {
  createTransferArrive,
  createTransferDepart,
  type TransferHandle,
} from './transfer.ts';
import {
  ACTOR_BOX,
  IDLE_PHYS_INPUT,
  type ActorEvent,
  type ActorFrame,
  type Behavior,
  type Body,
  type BrainCtx,
  type ExprId,
  type Impact,
  type PoseId,
  type Surface,
  type TransferSpec,
  type Vec,
} from './types.ts';

const EVAL_INTERVAL_MS = 500;
const HIGH_PRIORITY_SCORE = 700;

export interface BrainHandle {
  tick(c: BrainCtx, dt: number): ActorFrame;
  summon(p: Vec): void;
  fling(v: Vec): void;
  getBody(): Body;
  setHeld(p: Vec): void;
  forceBehavior(id: string | null): void;
  getBehaviorIds(): string[];
  startIntro(opts?: IntroOptions): void;
  isIntroActive(): boolean;
  startTransferDepart(spec: TransferSpec): void;
  startTransferArrive(spec: TransferSpec): void;
  isTransferActive(): boolean;
  drainEvents(): ActorEvent[];
  startle(): void;
  requestMukaSpin(): void;
}

export function createBrain(rng: () => number): BrainHandle {
  const behaviors = createBehaviors();
  let active: Behavior | null = null;
  let forcedId: string | null = null;
  let lastEvalAt = -Infinity;
  let recent: string[] = [];
  const cooldownUntil = new Map<string, number>();

  let body: Body | null = null;
  let prevMode: Body['mode'] = 'ground';
  let landUntil = 0;
  let poseT = 0;
  let lastPose: PoseId = 'stand';
  let smoothCrawlRot = 0;
  let elapsedSec = 0;
  let mukaPoints: Vec[] = [];
  let mukaFacing: 1 | -1 = -1;
  let intro: IntroHandle | null = null;
  let transfer: TransferHandle | null = null;
  const reflexes = createReflexes(rng);
  const mukaDirector = createMukaDirector(rng);
  const events: ActorEvent[] = [];
  let lastSurfaces: Surface[] = [];
  let lastNow = 0;
  let prevSnapState = '';
  let prevLockedIn = false;
  let prevAwaitingApproval = false;
  let prevParked = false;

  function clonePoints(pts: Vec[]): Vec[] {
    const out: Vec[] = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      out[i] = { x: pts[i].x, y: pts[i].y };
    }
    return out;
  }

  function recordImpact(impact: Impact | undefined, now: number) {
    if (!impact) return;
    if (impact.surface === 'floor') {
      events.push({ kind: 'land', speed: impact.speed });
    } else {
      events.push({ kind: 'bonk', surface: impact.surface, speed: impact.speed });
    }
    const reflexEvs = reflexes.onImpact(impact, now);
    if (reflexEvs.length > 0) events.push(...reflexEvs);
  }

  function stripImpact(b: Body): Body {
    return {
      pos: b.pos,
      vel: b.vel,
      mode: b.mode,
      surfaceId: b.surfaceId,
      facing: b.facing,
    };
  }

  function recordRecent(id: string) {
    recent = [id, ...recent.filter((x) => x !== id)].slice(0, 3);
  }

  function pickBehavior(c: BrainCtx): Behavior {
    if (forcedId) {
      const forced = behaviors.find((b) => b.id === forcedId);
      if (forced) return forced;
    }

    // High-priority reactive behaviors (>= 700) strictly preempt by argmax.
    let topPriority: Behavior | null = null;
    let topPriorityScore = 0;
    const idleCandidates: Array<{ b: Behavior; weight: number }> = [];

    for (const b of behaviors) {
      const raw = b.score(c);
      if (raw <= 0) continue;

      const cd = cooldownUntil.get(b.id) || 0;
      if (b.cooldownMs > 0 && c.now < cd) continue;

      if (raw >= HIGH_PRIORITY_SCORE) {
        if (raw > topPriorityScore) {
          topPriorityScore = raw;
          topPriority = b;
        }
        continue;
      }

      const jitter = 0.85 + rng() * 0.3;
      const repeatPenalty = recent.includes(b.id) ? 0.3 : 1;
      const weight = raw * jitter * repeatPenalty;
      if (weight > 0) {
        idleCandidates.push({ b, weight });
      }
    }

    if (topPriority) return topPriority;
    if (idleCandidates.length === 0) {
      return behaviors.find((b) => b.id === 'wander') || behaviors[0];
    }

    const total = idleCandidates.reduce((acc, item) => acc + item.weight, 0);
    let roll = rng() * total;
    for (const item of idleCandidates) {
      roll -= item.weight;
      if (roll <= 0) return item.b;
    }
    return idleCandidates[idleCandidates.length - 1].b;
  }

  function tick(c: BrainCtx, dt: number): ActorFrame {
    elapsedSec += dt;
    lastSurfaces = c.surfaces;
    lastNow = c.now;
    if (!body) {
      body = { ...c.body, pos: { ...c.body.pos }, vel: { ...c.body.vel } };
      mukaPoints = createInitialMuka({ x: body.pos.x + 56, y: body.pos.y - 4 });
    }

    const ctx: BrainCtx = { ...c, body, rng };
    const avatarScale =
      typeof c.scale === 'number' && Number.isFinite(c.scale)
        ? Math.max(0.75, Math.min(1.25, c.scale))
        : 1;
    const scaledH = ACTOR_BOX.height * avatarScale;

    // Handle held (dragging) directly without switching behaviors mid-drag.
    if (body.mode === 'held') {
      intro = null;
      transfer = null;
      const nextBody = physicsStep(body, c.surfaces, IDLE_PHYS_INPUT, dt);
      recordImpact(nextBody.impact, c.now);
      body = stripImpact(nextBody);
      poseT += dt;
      const mode = mukaModeForState(c.snap.state, active?.id || 'held');
      const prevHeadX = mukaPoints[0]?.x ?? body.pos.x;
      mukaPoints = mukaStep(
        mukaPoints,
        { pos: body.pos, facing: body.facing, pose: 'held', rotation: 0, scale: avatarScale },
        mode,
        elapsedSec,
        dt,
        c.bounds
      );
      if (Math.abs(mukaPoints[0].x - prevHeadX) > 0.25) {
        mukaFacing = mukaPoints[0].x > prevHeadX ? 1 : -1;
      }
      return {
        pos: { ...body.pos },
        facing: body.facing,
        pose: 'held',
        poseT,
        expr: 'surprised',
        prop: null,
        rotation: 0,
        bubbleAnchor: { x: body.pos.x, y: body.pos.y - scaledH },
        muka: {
          points: clonePoints(mukaPoints),
          mode,
          facing: mukaFacing,
        },
        behavior: 'held',
        speedX: 0,
        velY: 0,
      };
    }

    // Scripted window-to-window transfer (depart leap -> arrive parabolic arc), always running even when forcedId is set.
    if (transfer) {
      const res = transfer.step(ctx, dt);
      body = res.body;
      prevMode = body.mode;
      if (res.resetMukaAt) {
        mukaPoints = createInitialMuka(res.resetMukaAt);
      }
      if (res.event) {
        events.push(res.event);
      }
      if (res.pose !== lastPose) {
        lastPose = res.pose;
        poseT = 0;
      } else {
        poseT += dt;
      }
      const prevHeadX = mukaPoints[0]?.x ?? body.pos.x;
      // Omit viewport clamping during depart so Muka ribbon-trails smoothly off the exit edge.
      const mukaBounds = res.phase === 'depart' ? undefined : c.bounds;
      mukaPoints = mukaStep(
        mukaPoints,
        { pos: res.framePos, facing: body.facing, pose: res.pose, rotation: res.rotation, scale: avatarScale },
        res.mukaMode,
        elapsedSec,
        dt,
        mukaBounds
      );
      if (Math.abs(mukaPoints[0].x - prevHeadX) > 0.25) {
        mukaFacing = mukaPoints[0].x > prevHeadX ? 1 : -1;
      }
      if (res.done) {
        transfer = null;
        active = null;
        lastEvalAt = -Infinity;
      }
      const anchorX = Math.max(66, Math.min(c.bounds.w - 66, res.framePos.x));
      return {
        pos: { ...res.framePos },
        facing: body.facing,
        pose: res.pose,
        poseT,
        expr: res.expr,
        prop: null,
        rotation: res.rotation,
        bubbleAnchor: { x: anchorX, y: Math.max(40, res.framePos.y - scaledH) },
        muka: {
          points: clonePoints(mukaPoints),
          mode: res.mukaMode,
          facing: mukaFacing,
        },
        behavior: 'transfer',
        speedX: body.vel.x,
        velY: body.vel.y,
        propHint: c.propHint ?? c.snap.context?.project?.propHint ?? null,
        projectArchetype: c.projectArchetype ?? c.snap.context?.project?.archetype ?? null,
      };
    }

    // Reflex layer (perch, wall cling, impact daze) runs before intro and behaviors.
    const reflexRes = !forcedId ? reflexes.step(ctx, dt) : null;
    if (reflexRes) {
      const nextBody = physicsStep(body, c.surfaces, reflexRes.input, dt);
      recordImpact(nextBody.impact, c.now);
      if (prevMode === 'air' && nextBody.mode === 'ground') {
        landUntil = c.now + 300;
      }
      prevMode = nextBody.mode;
      body = stripImpact(nextBody);

      if (reflexRes.done) {
        active = null;
        lastEvalAt = -Infinity;
      }

      const pose = reflexRes.pose;
      if (pose !== lastPose) {
        lastPose = pose;
        poseT = 0;
      } else {
        poseT += dt;
      }

      let rotation = 0;
      if (body.mode === 'wall' && pose === 'climb') {
        const surf = c.surfaces.find((s) => s.id === body!.surfaceId);
        rotation = surf?.kind === 'wall-left' ? 90 : -90;
      }

      const prevHeadX = mukaPoints[0]?.x ?? body.pos.x;
      const intent = mukaDirector.step(
        ctx,
        { pose, behavior: 'reflex', pos: body.pos },
        mukaPoints[0] ?? body.pos,
        c.now
      );
      const dirEvs = mukaDirector.drainEvents();
      if (dirEvs.length > 0) events.push(...dirEvs);
      mukaPoints = mukaStep(
        mukaPoints,
        { pos: body.pos, facing: body.facing, pose, rotation, scale: avatarScale },
        intent.mode,
        elapsedSec,
        dt,
        c.bounds,
        intent.target
      );
      if (Math.abs(mukaPoints[0].x - prevHeadX) > 0.25) {
        mukaFacing = mukaPoints[0].x > prevHeadX ? 1 : -1;
      }

      let bubbleAnchor: Vec;
      if (body.mode === 'wall') {
        const wallCenterX = Math.max(66, Math.min(c.bounds.w - 66, body.pos.x + (rotation > 0 ? 54 : -54)));
        bubbleAnchor = { x: wallCenterX, y: body.pos.y - 66 * avatarScale };
      } else {
        bubbleAnchor = { x: body.pos.x, y: body.pos.y - scaledH };
      }

      return {
        pos: { ...body.pos },
        facing: body.facing,
        pose,
        poseT,
        expr: reflexRes.expr,
        prop: null,
        rotation,
        bubbleAnchor,
        muka: {
          points: clonePoints(mukaPoints),
          mode: intent.mode,
          facing: mukaFacing,
        },
        behavior: 'reflex',
        speedX: body.vel.x,
        velY: body.vel.y,
      };
    }

    // Scripted session-entry infiltration sequence (interruptible by drag or lockedIn fast-path).
    if (intro && !forcedId) {
      const res = intro.step(ctx, dt);
      body = res.body;
      prevMode = body.mode;
      if (res.resetMukaAt) {
        mukaPoints = createInitialMuka(res.resetMukaAt);
      }
      if (res.pose !== lastPose) {
        lastPose = res.pose;
        poseT = 0;
      } else {
        poseT += dt;
      }
      const prevHeadX = mukaPoints[0]?.x ?? body.pos.x;
      mukaPoints = mukaStep(
        mukaPoints,
        { pos: res.framePos, facing: body.facing, pose: res.pose, rotation: 0, scale: avatarScale },
        res.mukaMode,
        elapsedSec,
        dt,
        c.bounds
      );
      if (Math.abs(mukaPoints[0].x - prevHeadX) > 0.25) {
        mukaFacing = mukaPoints[0].x > prevHeadX ? 1 : -1;
      }
      if (res.done) {
        intro = null;
        active = null;
        lastEvalAt = -Infinity;
      }
      const anchorX = Math.max(66, Math.min(c.bounds.w - 66, res.framePos.x));
      return {
        pos: { ...res.framePos },
        facing: body.facing,
        pose: res.pose,
        poseT,
        expr: res.expr,
        prop: null,
        rotation: 0,
        bubbleAnchor: { x: anchorX, y: Math.max(80, res.framePos.y - scaledH) },
        muka: {
          points: clonePoints(mukaPoints),
          mode: res.mukaMode,
          facing: mukaFacing,
        },
        behavior: 'intro',
        introPhase: res.phase,
        speedX: body.vel.x,
        velY: body.vel.y,
      };
    }

    // Re-evaluate immediately when high-priority task/approval/park state changes, else every 500ms.
    const urgentTransition =
      c.snap.state !== prevSnapState ||
      Boolean(c.snap.lockedIn) !== prevLockedIn ||
      Boolean(c.snap.awaitingApproval) !== prevAwaitingApproval ||
      Boolean(c.parked) !== prevParked;
    prevSnapState = c.snap.state;
    prevLockedIn = Boolean(c.snap.lockedIn);
    prevAwaitingApproval = Boolean(c.snap.awaitingApproval);
    prevParked = Boolean(c.parked);

    const shouldEval = !active || urgentTransition || c.now - lastEvalAt >= EVAL_INTERVAL_MS;
    if (shouldEval) {
      lastEvalAt = c.now;
      const candidate = pickBehavior(ctx);
      const candRaw = forcedId ? 2000 : candidate.score(ctx);
      const activeRaw = active ? active.score(ctx) : 0;

      if (!active || (candidate.id !== active.id && (candRaw >= HIGH_PRIORITY_SCORE || forcedId) && candRaw > activeRaw)) {
        if (active && active.cooldownMs > 0) {
          cooldownUntil.set(active.id, c.now + active.cooldownMs);
        }
        active = candidate;
        active.start(ctx);
        if (active.id === 'celebrate' || active.id === 'play-muka') {
          mukaDirector.requestSpin(c.now);
        }
        recordRecent(active.id);
      }
    }

    const zoomed = zoomActive(c.buffs, c.now);
    const stepRes = active!.tick(ctx, dt);
    const physInput =
      zoomed && stepRes.pose === 'walk'
        ? { ...stepRes.input, speedMul: ZOOM_SPEED_MUL }
        : stepRes.input;
    const prevBodyMode = body.mode;
    const nextBody = physicsStep(body, c.surfaces, physInput, dt);
    recordImpact(nextBody.impact, c.now);

    if (prevBodyMode === 'wall' && nextBody.mode === 'air' && (physInput.jump || physInput.launchVel)) {
      events.push({ kind: 'wall-jump', x: nextBody.pos.x, y: nextBody.pos.y });
    } else if (
      (prevBodyMode === 'ground' || prevBodyMode === 'ceiling' || prevBodyMode === 'crawl') &&
      nextBody.mode === 'air' &&
      (physInput.launchVel || (physInput.jump && stepRes.pose === 'vault'))
    ) {
      events.push({ kind: 'vault', x: nextBody.pos.x, y: nextBody.pos.y });
    }

    if (prevMode === 'air' && nextBody.mode === 'ground') {
      landUntil = c.now + 300;
    }
    prevMode = nextBody.mode;
    body = stripImpact(nextBody);
    if (stepRes.facing) {
      body = { ...body, facing: stepRes.facing };
    }

    if (stepRes.done) {
      if (forcedId && active) {
        active.start({ ...c, body, rng });
      } else {
        if (active && active.cooldownMs > 0) {
          cooldownUntil.set(active.id, c.now + active.cooldownMs);
        }
        const nextB = pickBehavior({ ...c, body, rng });
        active = nextB;
        active.start({ ...c, body, rng });
        if (active.id === 'celebrate' || active.id === 'play-muka') {
          mukaDirector.requestSpin(c.now);
        }
        recordRecent(active.id);
        lastEvalAt = c.now;
      }
    }

    let pose: PoseId = stepRes.pose;
    if (body.mode === 'crawl') {
      pose = 'crawl';
    } else if (body.mode === 'air' && pose !== 'cheer' && pose !== 'vault') {
      pose = body.vel.y < -60 ? 'jump' : 'fall';
    } else if (body.mode === 'wall' && pose === 'wall-slide') {
      pose = 'wall-slide';
    } else if (c.now < landUntil && body.mode === 'ground' && !c.snap.lockedIn) {
      pose = 'land';
    } else if (
      pose === 'stand' &&
      body.mode === 'ground' &&
      Math.abs(body.vel.x) > 16 &&
      active?.id !== 'lock-in'
    ) {
      pose = 'walk';
    }

    if (pose !== lastPose) {
      lastPose = pose;
      poseT = 0;
    } else {
      poseT += dt;
    }

    let rotation = 0;
    if (body.mode === 'wall' && (pose === 'climb' || pose === 'wall-slide')) {
      const surf = c.surfaces.find((s) => s.id === body!.surfaceId);
      rotation = surf?.kind === 'wall-left' ? 90 : -90;
    } else if (body.mode === 'crawl') {
      const spd = Math.hypot(body.vel.x, body.vel.y);
      if (spd > 6) {
        let targetDeg = (Math.atan2(body.vel.y, body.vel.x) * 180) / Math.PI + 90;
        while (targetDeg > 180) targetDeg -= 360;
        while (targetDeg <= -180) targetDeg += 360;
        if (prevBodyMode !== 'crawl') {
          smoothCrawlRot = targetDeg;
        } else {
          let delta = targetDeg - smoothCrawlRot;
          while (delta > 180) delta -= 360;
          while (delta <= -180) delta += 360;
          smoothCrawlRot += delta * (1 - Math.exp(-dt * 12));
          while (smoothCrawlRot > 180) smoothCrawlRot -= 360;
          while (smoothCrawlRot <= -180) smoothCrawlRot += 360;
        }
      }
      rotation = smoothCrawlRot;
    }

    let expr: ExprId =
      stepRes.expr ||
      (c.snap.state === 'error'
        ? 'error'
        : c.snap.state === 'sleeping'
          ? 'sleep'
          : c.snap.state === 'celebrating'
            ? 'happy'
            : 'default');
    if (
      expr === 'default' &&
      c.daypart === 'late' &&
      !c.snap.lockedIn &&
      (pose === 'sit' || pose === 'sit-ledge' || pose === 'sip')
    ) {
      expr = 'drowsy';
    }

    const prevHeadX = mukaPoints[0]?.x ?? body.pos.x;
    const intent = mukaDirector.step(
      ctx,
      { pose, behavior: active?.id || 'wander', pos: body.pos },
      mukaPoints[0] ?? body.pos,
      c.now
    );
    const dirEvs = mukaDirector.drainEvents();
    if (dirEvs.length > 0) events.push(...dirEvs);
    const mMode = intent.mode;
    mukaPoints = mukaStep(
      mukaPoints,
      { pos: body.pos, facing: body.facing, pose, rotation, scale: avatarScale },
      mMode,
      elapsedSec,
      dt,
      c.bounds,
      intent.target
    );
    if (Math.abs(mukaPoints[0].x - prevHeadX) > 0.25) {
      mukaFacing = mukaPoints[0].x > prevHeadX ? 1 : -1;
    }

    // Peek extends 60% of the body (~73px) past the side edge while physics body stays in bounds.
    let framePos: Vec = { ...body.pos };
    if (pose === 'peek') {
      const floor = c.surfaces.find((s) => s.kind === 'floor');
      const midX = floor ? (floor.a.x + floor.b.x) / 2 : c.bounds.w / 2;
      const isLeftEdge = body.pos.x < midX;
      const peekOffset = Math.round(ACTOR_BOX.width * 0.6);
      framePos = {
        x: isLeftEdge ? ACTOR_BOX.halfW - peekOffset : c.bounds.w - ACTOR_BOX.halfW + peekOffset,
        y: body.pos.y,
      };
    }

    let bubbleAnchor: Vec;
    if (body.mode === 'ceiling') {
      bubbleAnchor = { x: body.pos.x, y: body.pos.y + scaledH + 10 };
    } else if (body.mode === 'wall') {
      const wallCenterX = Math.max(66, Math.min(c.bounds.w - 66, body.pos.x + (rotation > 0 ? 54 : -54)));
      bubbleAnchor = { x: wallCenterX, y: body.pos.y - 66 * avatarScale };
    } else if (body.mode === 'crawl') {
      bubbleAnchor = {
        x: Math.max(72, Math.min(c.bounds.w - 72, body.pos.x)),
        y: Math.max(48, body.pos.y - 78 * avatarScale),
      };
    } else {
      bubbleAnchor = { x: body.pos.x, y: body.pos.y - scaledH };
    }

    return {
      pos: framePos,
      facing: body.facing,
      pose,
      poseT,
      expr,
      prop: stepRes.prop,
      rotation,
      bubbleAnchor,
      muka: {
        points: clonePoints(mukaPoints),
        mode: mMode,
        facing: mukaFacing,
      },
      behavior: active?.id || 'wander',
      gait: zoomed && pose === 'walk' ? ZOOM_SPEED_MUL : 1,
      speedX: body.vel.x,
      velY: body.vel.y,
      propHint: c.propHint ?? c.snap.context?.project?.propHint ?? null,
      projectArchetype: c.projectArchetype ?? c.snap.context?.project?.archetype ?? null,
    };
  }

  return {
    tick,
    summon(p: Vec) {
      if (!body) {
        body = { pos: { ...p }, vel: { x: 0, y: -220 }, mode: 'air', surfaceId: null, facing: -1 };
      } else {
        body = { pos: { ...p }, vel: { x: 0, y: -220 }, mode: 'air', surfaceId: null, facing: body.facing };
      }
      prevMode = 'air';
    },
    fling(v: Vec) {
      if (!body) return;
      const drop = resolveDrop(body.pos, v, lastSurfaces);
      if (drop.kind === 'perch') {
        body = {
          ...body,
          pos: { x: drop.x, y: drop.y },
          vel: { x: 0, y: 0 },
          mode: 'ground',
          surfaceId: drop.surfaceId,
        };
        prevMode = 'ground';
      } else if (drop.kind === 'cling') {
        const surf = lastSurfaces.find((s) => s.id === drop.surfaceId);
        const facing: 1 | -1 = surf?.kind === 'wall-left' ? -1 : 1;
        body = {
          ...body,
          pos: { x: drop.x, y: drop.y },
          vel: { x: 0, y: 0 },
          mode: 'wall',
          surfaceId: drop.surfaceId,
          facing,
        };
        prevMode = 'wall';
      } else {
        body = { ...body, vel: { x: v.x, y: v.y }, mode: 'air', surfaceId: null };
        prevMode = 'air';
      }
      const evs = reflexes.onDrop(drop, lastNow);
      if (evs.length > 0) events.push(...evs);
    },
    setHeld(p: Vec) {
      intro = null;
      transfer = null;
      reflexes.cancel();
      if (!body) {
        body = { pos: { ...p }, vel: { x: 0, y: 0 }, mode: 'held', surfaceId: null, facing: -1 };
      } else {
        body = { ...body, pos: { ...p }, vel: { x: 0, y: 0 }, mode: 'held', surfaceId: null };
      }
    },
    getBody() {
      return body
        ? { pos: { ...body.pos }, vel: { ...body.vel }, mode: body.mode, surfaceId: body.surfaceId, facing: body.facing }
        : { pos: { x: 200, y: 200 }, vel: { x: 0, y: 0 }, mode: 'air', surfaceId: null, facing: -1 };
    },
    forceBehavior(id: string | null) {
      forcedId = id;
      if (id) {
        intro = null;
        reflexes.cancel();
      }
      lastEvalAt = -Infinity;
    },
    getBehaviorIds() {
      return behaviors.map((b) => b.id);
    },
    startIntro(opts?: IntroOptions) {
      intro = createIntroSequence(opts);
      transfer = null;
      active = null;
      lastEvalAt = -Infinity;
    },
    isIntroActive() {
      return intro !== null;
    },
    startTransferDepart(spec: TransferSpec) {
      transfer = createTransferDepart(spec);
      intro = null;
      reflexes.cancel();
      active = null;
      lastEvalAt = -Infinity;
    },
    startTransferArrive(spec: TransferSpec) {
      transfer = createTransferArrive(spec);
      intro = null;
      reflexes.cancel();
      active = null;
      lastEvalAt = -Infinity;
    },
    isTransferActive() {
      return transfer !== null;
    },
    drainEvents() {
      return events.splice(0, events.length);
    },
    startle() {
      if (!body || body.mode !== 'ground') return;
      body = { ...body, vel: { x: body.vel.x, y: -360 }, mode: 'air', surfaceId: null };
      prevMode = 'air';
    },
    requestMukaSpin() {
      mukaDirector.requestSpin(lastNow);
    },
  };
}

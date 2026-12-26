import { mukaModeForState } from './muka.ts';
import type { ActorEvent, BrainCtx, MukaMode, PoseId, Vec } from './types.ts';

export type MukaIntent = {
  mode: MukaMode;
  target: Vec | null;
  reason:
    | 'spin'
    | 'toy'
    | 'chase'
    | 'munch'
    | 'nudge'
    | 'shoulder-peek'
    | 'mug-nudge'
    | 'nap-card'
    | 'inspect'
    | 'default';
};

export interface MukaDirectorHandle {
  step(
    c: BrainCtx,
    nene: { pose: PoseId; behavior: string; pos: Vec },
    mukaHead: Vec,
    now: number
  ): MukaIntent;
  requestSpin(now: number): void;
  drainEvents(): ActorEvent[];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function isLocomoting(pose: PoseId): boolean {
  return pose === 'walk' || pose === 'run' || pose === 'climb' || pose === 'hang';
}

export function createMukaDirector(rng: () => number): MukaDirectorHandle {
  const events: ActorEvent[] = [];

  let lastHead: Vec | null = null;
  let spinUntil = -Infinity;
  let spinCenter: Vec | null = null;

  let chaseUntil = -Infinity;
  let chaseTarget: Vec | null = null;
  let lastToyBatAt = -Infinity;

  let lastLeafKey: string | null = null;
  let munchReachedAt: number | null = null;
  let munchEmitted = false;

  let napSince: number | null = null;
  let lastNudgeRollAt = -Infinity;
  let nudgeUntil = -Infinity;

  let typingSince: number | null = null;
  let lastNapCardRollAt = -Infinity;
  let napCardUntil = -Infinity;
  let napCardId: string | null = null;

  let seenCardId: string | null = null;
  let seenCardAt = -Infinity;
  let inspectedCardId: string | null = null;
  let inspectUntil = -Infinity;

  let sipSince: number | null = null;
  let lastDuoRollAt = -Infinity;
  let duoUntil = -Infinity;
  let duoKind: 'shoulder-peek' | 'mug-nudge' | null = null;

  return {
    requestSpin(now: number): void {
      spinUntil = now + 900;
      spinCenter = lastHead ? { x: lastHead.x, y: lastHead.y } : null;
    },

    drainEvents(): ActorEvent[] {
      return events.splice(0, events.length);
    },

    step(
      c: BrainCtx,
      nene: { pose: PoseId; behavior: string; pos: Vec },
      mukaHead: Vec,
      now: number
    ): MukaIntent {
      lastHead = { x: mukaHead.x, y: mukaHead.y };
      const hints = c.muka;
      const floor = c.surfaces.find((s) => s.kind === 'floor');
      const floorY = floor ? floor.a.y : c.bounds.h - 2;
      const locomoting = isLocomoting(nene.pose);

      // Update continuous state timers regardless of which higher-priority intent wins.
      if (nene.behavior === 'nap') {
        if (napSince === null) napSince = now;
      } else {
        napSince = null;
        lastNudgeRollAt = -Infinity;
      }

      if (nene.pose === 'type') {
        if (typingSince === null) typingSince = now;
      } else {
        typingSince = null;
        lastNapCardRollAt = -Infinity;
      }

      if (nene.pose === 'sip') {
        if (sipSince === null) sipSince = now;
      } else {
        sipSince = null;
      }

      if (hints?.cardId && hints.cardId !== seenCardId) {
        seenCardId = hints.cardId;
        seenCardAt = now;
      }

      if (hints?.shake && c.cursor && c.cursor.y >= floorY - 160) {
        chaseUntil = now + 4000;
        chaseTarget = {
          x: c.cursor.x,
          y: clamp(c.cursor.y, floorY - 60, floorY - 4),
        };
      }

      if (!hints?.leafAt) {
        lastLeafKey = null;
        munchReachedAt = null;
        munchEmitted = false;
      } else {
        const key = `${Math.round(hints.leafAt.x)},${Math.round(hints.leafAt.y)}`;
        if (key !== lastLeafKey) {
          lastLeafKey = key;
          munchReachedAt = null;
          munchEmitted = false;
        }
      }

      // 1. spin
      if (now < spinUntil) {
        if (!spinCenter) {
          spinCenter = { x: mukaHead.x, y: mukaHead.y };
        }
        return { mode: 'spin', target: { ...spinCenter }, reason: 'spin' };
      }

      // 1b. toy chase & bat reflex (preempted immediately when lockedIn)
      if (hints?.toyAt && !c.snap.lockedIn) {
        const toy = hints.toyAt;
        const target = {
          x: clamp(toy.x, 12, c.bounds.w - 12),
          y: clamp(toy.y, floorY - 88, floorY - 4),
        };
        const dist = Math.hypot(mukaHead.x - toy.x, mukaHead.y - toy.y);
        if (dist <= 20 && now - lastToyBatAt >= 450) {
          lastToyBatAt = now;
          events.push({ kind: 'muka-toy-bat' });
        }
        return { mode: 'target', target, reason: 'toy' };
      }

      // 2. chase
      if (now < chaseUntil && chaseTarget) {
        if (c.cursor && c.cursor.y >= floorY - 160) {
          chaseTarget = {
            x: c.cursor.x,
            y: clamp(c.cursor.y, floorY - 60, floorY - 4),
          };
        }
        return { mode: 'target', target: { ...chaseTarget }, reason: 'chase' };
      }

      // 3. munch
      if (hints?.leafAt) {
        const leaf = hints.leafAt;
        const dist = Math.hypot(mukaHead.x - leaf.x, mukaHead.y - leaf.y);
        if (dist <= 10) {
          if (munchReachedAt === null) {
            munchReachedAt = now;
          } else if (!munchEmitted && now - munchReachedAt >= 2000) {
            munchEmitted = true;
            events.push({ kind: 'muka-munched' });
          }
        }
        return { mode: 'target', target: { x: leaf.x, y: leaf.y }, reason: 'munch' };
      }

      // 4. nudge
      if (now < nudgeUntil) {
        return { mode: 'nudge', target: null, reason: 'nudge' };
      }
      if (napSince !== null && now - napSince >= 60000) {
        if (lastNudgeRollAt === -Infinity || now - lastNudgeRollAt >= 90000) {
          lastNudgeRollAt = now;
          if (rng() < 0.3) {
            nudgeUntil = now + 2400;
            events.push({ kind: 'muka-nudge' });
            return { mode: 'nudge', target: null, reason: 'nudge' };
          }
        }
      }

      // 5. nap-card, shoulder-peek, mug-nudge, inspect (abort when Nene locomotes)
      if (locomoting) {
        napCardUntil = -Infinity;
        inspectUntil = -Infinity;
        duoUntil = -Infinity;
      } else {
        const s = typeof c.scale === 'number' && Number.isFinite(c.scale) ? c.scale : 1;

        if (now < napCardUntil) {
          if (hints?.cardId && hints.cardId === napCardId && hints.cardRect && hints.cardRect.y >= 40) {
            return {
              mode: 'curl',
              target: { x: hints.cardRect.x + hints.cardRect.width / 2, y: hints.cardRect.y - 11 },
              reason: 'nap-card',
            };
          }
          napCardUntil = -Infinity;
        }
        if (
          typingSince !== null &&
          now - typingSince >= 20000 &&
          hints?.cardId &&
          hints.cardRect &&
          hints.cardRect.y >= 40
        ) {
          if (lastNapCardRollAt === -Infinity || now - lastNapCardRollAt >= 30000) {
            lastNapCardRollAt = now;
            if (rng() < 0.25) {
              napCardUntil = now + 12000;
              napCardId = hints.cardId;
              return {
                mode: 'curl',
                target: { x: hints.cardRect.x + hints.cardRect.width / 2, y: hints.cardRect.y - 11 },
                reason: 'nap-card',
              };
            }
          }
        }

        if (now < duoUntil && duoKind) {
          if (duoKind === 'shoulder-peek') {
            return {
              mode: 'target',
              target: {
                x: clamp(nene.pos.x + 28 * s, 14, c.bounds.w - 14),
                y: clamp(nene.pos.y - 72 * s, 14, c.bounds.h - 14),
              },
              reason: 'shoulder-peek',
            };
          }
          return {
            mode: 'target',
            target: {
              x: clamp(nene.pos.x + 24 * s, 14, c.bounds.w - 14),
              y: clamp(nene.pos.y - 34 * s, 14, c.bounds.h - 14),
            },
            reason: 'mug-nudge',
          };
        }

        if (now - lastDuoRollAt >= 36000) {
          if (typingSince !== null && now - typingSince >= 16000) {
            lastDuoRollAt = now;
            if (rng() < 0.28) {
              duoKind = 'shoulder-peek';
              duoUntil = now + 2800;
              return {
                mode: 'target',
                target: {
                  x: clamp(nene.pos.x + 28 * s, 14, c.bounds.w - 14),
                  y: clamp(nene.pos.y - 72 * s, 14, c.bounds.h - 14),
                },
                reason: 'shoulder-peek',
              };
            }
          } else if (sipSince !== null && now - sipSince >= 5500) {
            lastDuoRollAt = now;
            if (rng() < 0.32) {
              duoKind = 'mug-nudge';
              duoUntil = now + 2400;
              return {
                mode: 'target',
                target: {
                  x: clamp(nene.pos.x + 24 * s, 14, c.bounds.w - 14),
                  y: clamp(nene.pos.y - 34 * s, 14, c.bounds.h - 14),
                },
                reason: 'mug-nudge',
              };
            }
          }
        }

        // 6. inspect (aborts when Nene locomotes)
        if (now < inspectUntil) {
          if (c.snap.lockedIn && hints?.cardRect) {
            return {
              mode: 'target',
              target: { x: hints.cardRect.x + 24, y: hints.cardRect.y - 11 },
              reason: 'inspect',
            };
          }
          inspectUntil = -Infinity;
        }
        if (
          c.snap.lockedIn &&
          hints?.cardId &&
          hints.cardRect &&
          hints.cardId !== inspectedCardId &&
          now - seenCardAt <= 6000
        ) {
          inspectedCardId = hints.cardId;
          if (rng() < 0.35) {
            inspectUntil = now + 3500;
            return {
              mode: 'target',
              target: { x: hints.cardRect.x + 24, y: hints.cardRect.y - 11 },
              reason: 'inspect',
            };
          }
        }
      }

      // 7. default
      return {
        mode: mukaModeForState(c.snap.state, nene.behavior, nene.pose),
        target: null,
        reason: 'default',
      };
    },
  };
}

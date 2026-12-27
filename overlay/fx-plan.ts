import { COMBO_LINES, PERCH_LINES, SALTY_LINES, pickLine } from './actor/lines.ts';
import type { ActorEvent, ExprId, PoseId } from './actor/types.ts';

export type FxBurst = {
  kind: 'spark' | 'heart' | 'confetti' | 'sweat';
  count: number;
  dy: number;
};

export interface FxPlan {
  oneShot?: { pose: PoseId | null; expr: ExprId | null; ms: number };
  bubble?: { text: string; ms: number };
  bursts?: FxBurst[];
  squish?: number;
  speak?: { text: string; who: 'nene' | 'muka' };
  foley?: { kind: 'thump' | 'clink' | 'keyTap'; strength?: number };
  mukaOverride?: { wrench?: boolean; scoreboard?: string | null; ms: number };
}

export interface FxGates {
  lastSaltyAt: number;
  lastPerchLineAt: number;
  lastComboAt: number;
  lastBubbleAt: number;
}

export interface FxCtx {
  now: number;
  focusMode: boolean;
  sprintActive: boolean;
  streamMode: boolean;
  bubblesOn: boolean;
  gates: FxGates;
  rng: () => number;
}

export type CompanionReaction = {
  kind: 'comeback' | 'big-diff' | 'late-push' | 'loop' | 'big-turn' | 'army' | 'mood';
  intensity: 0 | 1 | 2 | 3;
  text: string;
  streamText: string;
  pose: PoseId | null;
  expr: ExprId | null;
  mukaOverride: { wrench?: boolean; scoreboard?: string | null } | null;
  ms: number;
};

const SALTY_GAP_MS = 20_000;
const PERCH_GAP_MS = 30_000;
const COMBO_GAP_MS = 30_000;
const REACTION_BUBBLE_GAP_MS = 8_000;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function quiet(ctx: FxCtx): boolean {
  return Boolean(ctx.focusMode || ctx.sprintActive || ctx.streamMode);
}

function applyQuiet(plan: FxPlan, ctx: FxCtx): FxPlan {
  if (quiet(ctx)) {
    const out: FxPlan = { ...plan };
    delete out.bubble;
    delete out.speak;
    delete out.foley;
    return out;
  }
  if (!ctx.bubblesOn && plan.bubble) {
    const out: FxPlan = { ...plan };
    delete out.bubble;
    return out;
  }
  return plan;
}

export function planActorEventFx(ev: ActorEvent, ctx: FxCtx): { plan: FxPlan; gates: FxGates } {
  const gates: FxGates = { ...ctx.gates };
  const plan: FxPlan = {};

  switch (ev.kind) {
    case 'land': {
      plan.foley = { kind: 'thump', strength: clamp(ev.speed / 900, 0.2, 1) };
      if (ev.speed >= 460) {
        plan.squish = clamp(ev.speed / 2600, 0.14, 0.28);
        plan.bursts = [{ kind: 'spark', count: ev.speed >= 760 ? 6 : 3, dy: -6 }];
      }
      break;
    }
    case 'vault': {
      plan.foley = { kind: 'thump', strength: 0.32 };
      plan.bursts = [{ kind: 'spark', count: 5, dy: -16 }];
      break;
    }
    case 'wall-jump': {
      plan.foley = { kind: 'thump', strength: 0.38 };
      plan.bursts = [{ kind: 'spark', count: 6, dy: -46 }];
      break;
    }
    case 'bonk': {
      plan.foley = { kind: 'thump', strength: 1 };
      plan.bursts = [{ kind: 'sweat', count: 3, dy: -90 }];
      break;
    }
    case 'dazed': {
      plan.oneShot = { pose: 'flustered', expr: 'error', ms: 1600 };
      plan.bursts = [{ kind: 'spark', count: 6, dy: -100 }];
      if (ctx.now - gates.lastSaltyAt >= SALTY_GAP_MS) {
        gates.lastSaltyAt = ctx.now;
        plan.bubble = { text: pickLine(SALTY_LINES, ctx.rng), ms: 2600 };
      }
      break;
    }
    case 'perch': {
      plan.bursts = [{ kind: 'heart', count: 3, dy: -95 }];
      if (ctx.now - gates.lastPerchLineAt >= PERCH_GAP_MS && ctx.rng() < 0.3) {
        gates.lastPerchLineAt = ctx.now;
        plan.bubble = { text: pickLine(PERCH_LINES, ctx.rng), ms: 2400 };
      }
      break;
    }
    case 'cling': {
      plan.oneShot = { pose: null, expr: 'surprised', ms: 700 };
      break;
    }
    case 'muka-nudge': {
      plan.oneShot = { pose: null, expr: 'blink', ms: 700 };
      break;
    }
    case 'muka-munched': {
      plan.bursts = [{ kind: 'spark', count: 6, dy: -10 }];
      plan.speak = { text: 'munch', who: 'muka' };
      break;
    }
  }

  const finalPlan = applyQuiet(plan, ctx);
  if (finalPlan.bubble) {
    gates.lastBubbleAt = ctx.now;
  }
  return { plan: finalPlan, gates };
}

export function planPetComboFx(ctx: FxCtx): { plan: FxPlan; gates: FxGates } {
  const gates: FxGates = { ...ctx.gates };
  const plan: FxPlan = {
    bursts: [{ kind: 'heart', count: 8, dy: -95 }],
    squish: 0.22,
  };
  if (ctx.now - gates.lastComboAt >= COMBO_GAP_MS) {
    gates.lastComboAt = ctx.now;
    plan.bubble = { text: pickLine(COMBO_LINES, ctx.rng), ms: 2400 };
  }
  const finalPlan = applyQuiet(plan, ctx);
  if (finalPlan.bubble) {
    gates.lastBubbleAt = ctx.now;
  }
  return { plan: finalPlan, gates };
}

export function planReactionFx(
  r: CompanionReaction,
  ctx: FxCtx
): { plan: FxPlan; gates: FxGates } {
  const gates: FxGates = { ...ctx.gates };
  const plan: FxPlan = {};

  if (r.pose || r.expr) {
    plan.oneShot = { pose: r.pose, expr: r.expr, ms: r.ms };
  }
  if (r.mukaOverride) {
    plan.mukaOverride = { ...r.mukaOverride, ms: r.ms };
  }

  const canBubble = r.intensity === 3 || ctx.now - gates.lastBubbleAt >= REACTION_BUBBLE_GAP_MS;
  const text = ctx.streamMode ? r.streamText : r.text;

  if (r.intensity === 3) {
    plan.bursts = [
      { kind: 'confetti', count: 22, dy: -90 },
      { kind: 'spark', count: 10, dy: -80 },
    ];
    plan.squish = 0.2;
    if (text && canBubble) {
      plan.bubble = { text, ms: r.ms };
      plan.speak = { text, who: 'nene' };
    }
  } else if (r.intensity === 2) {
    plan.bursts = [{ kind: 'spark', count: 8, dy: -80 }];
    if (text && canBubble) {
      plan.bubble = { text, ms: r.ms };
      plan.speak = { text, who: 'nene' };
    }
  } else if (r.intensity === 1) {
    if (text && canBubble) {
      plan.bubble = { text, ms: r.ms };
    }
  }

  const finalPlan = applyQuiet(plan, ctx);
  if (finalPlan.bubble) {
    gates.lastBubbleAt = ctx.now;
  }
  return { plan: finalPlan, gates };
}

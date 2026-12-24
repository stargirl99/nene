import test from 'node:test';
import assert from 'node:assert/strict';
import { planActorEventFx, planPetComboFx, quiet } from '../overlay/fx-plan.ts';

function makeCtx(overrides = {}) {
  return {
    now: 50_000,
    focusMode: false,
    sprintActive: false,
    streamMode: false,
    bubblesOn: true,
    gates: {
      lastSaltyAt: -Infinity,
      lastPerchLineAt: -Infinity,
      lastComboAt: -Infinity,
      lastBubbleAt: -Infinity,
    },
    rng: () => 0.1,
    ...overrides,
  };
}

test('dazed yields salty bubble then gates it for 20s', () => {
  const ctx1 = makeCtx({ now: 50_000 });
  const r1 = planActorEventFx({ kind: 'dazed' }, ctx1);
  assert.deepEqual(r1.plan.oneShot, { pose: 'flustered', expr: 'error', ms: 1600 });
  assert.deepEqual(r1.plan.bursts, [{ kind: 'spark', count: 6, dy: -100 }]);
  assert.ok(r1.plan.bubble && r1.plan.bubble.ms === 2600 && r1.plan.bubble.text.length > 0);
  assert.equal(r1.gates.lastSaltyAt, 50_000);

  // 10s later -> gated
  const r2 = planActorEventFx({ kind: 'dazed' }, makeCtx({ now: 60_000, gates: r1.gates }));
  assert.equal(r2.plan.bubble, undefined);
  assert.deepEqual(r2.plan.oneShot, { pose: 'flustered', expr: 'error', ms: 1600 });

  // 20s later -> allowed again
  const r3 = planActorEventFx({ kind: 'dazed' }, makeCtx({ now: 70_000, gates: r2.gates }));
  assert.ok(r3.plan.bubble && r3.plan.bubble.text.length > 0);
});

test('quiet mode strips bubble, speak, and foley but keeps poses, bursts, and updates gates', () => {
  assert.equal(quiet(makeCtx()), false);
  assert.equal(quiet(makeCtx({ focusMode: true })), true);
  assert.equal(quiet(makeCtx({ sprintActive: true })), true);
  assert.equal(quiet(makeCtx({ streamMode: true })), true);

  const dazed = planActorEventFx({ kind: 'dazed' }, makeCtx({ now: 50_000, focusMode: true }));
  assert.equal(dazed.plan.bubble, undefined);
  assert.deepEqual(dazed.plan.oneShot, { pose: 'flustered', expr: 'error', ms: 1600 });
  assert.deepEqual(dazed.plan.bursts, [{ kind: 'spark', count: 6, dy: -100 }]);
  // Gate updated even while quiet so lines don't pile up on focus exit
  assert.equal(dazed.gates.lastSaltyAt, 50_000);

  const munched = planActorEventFx({ kind: 'muka-munched' }, makeCtx({ sprintActive: true }));
  assert.equal(munched.plan.speak, undefined);
  assert.deepEqual(munched.plan.bursts, [{ kind: 'spark', count: 6, dy: -10 }]);

  const land = planActorEventFx({ kind: 'land', speed: 600 }, makeCtx({ streamMode: true }));
  assert.equal(land.plan.foley, undefined);
});

test('land thump strength scales with speed and clamps to [0.2, 1]', () => {
  const soft = planActorEventFx({ kind: 'land', speed: 50 }, makeCtx());
  assert.deepEqual(soft.plan.foley, { kind: 'thump', strength: 0.2 });

  const mid = planActorEventFx({ kind: 'land', speed: 450 }, makeCtx());
  assert.deepEqual(mid.plan.foley, { kind: 'thump', strength: 0.5 });

  const hard = planActorEventFx({ kind: 'land', speed: 2000 }, makeCtx());
  assert.deepEqual(hard.plan.foley, { kind: 'thump', strength: 1 });

  const bonk = planActorEventFx({ kind: 'bonk', surface: 'wall', speed: 800 }, makeCtx());
  assert.deepEqual(bonk.plan.foley, { kind: 'thump', strength: 1 });
  assert.deepEqual(bonk.plan.bursts, [{ kind: 'sweat', count: 3, dy: -90 }]);
});

test('perch line respects 30% roll and 30s gate', () => {
  // Roll >= 0.3 -> no bubble
  const miss = planActorEventFx({ kind: 'perch', gentle: true }, makeCtx({ now: 50_000, rng: () => 0.5 }));
  assert.deepEqual(miss.plan.bursts, [{ kind: 'heart', count: 3, dy: -95 }]);
  assert.equal(miss.plan.bubble, undefined);

  // Roll < 0.3 -> bubble + 30s gate
  const hit = planActorEventFx({ kind: 'perch', gentle: true }, makeCtx({ now: 50_000, rng: () => 0.1 }));
  assert.ok(hit.plan.bubble && hit.plan.bubble.ms === 2400);
  assert.equal(hit.gates.lastPerchLineAt, 50_000);

  const gated = planActorEventFx({ kind: 'perch', gentle: true }, makeCtx({ now: 70_000, gates: hit.gates, rng: () => 0.1 }));
  assert.equal(gated.plan.bubble, undefined);

  const afterGate = planActorEventFx({ kind: 'perch', gentle: true }, makeCtx({ now: 80_000, gates: hit.gates, rng: () => 0.1 }));
  assert.ok(afterGate.plan.bubble && afterGate.plan.bubble.ms === 2400);
});

test('pet combo gate is 30s and cling/muka-nudge produce oneShots', () => {
  const c1 = planPetComboFx(makeCtx({ now: 50_000 }));
  assert.deepEqual(c1.plan.bursts, [{ kind: 'heart', count: 8, dy: -95 }]);
  assert.equal(c1.plan.squish, 0.22);
  assert.ok(c1.plan.bubble && c1.plan.bubble.ms === 2400);
  assert.equal(c1.gates.lastComboAt, 50_000);

  const c2 = planPetComboFx(makeCtx({ now: 65_000, gates: c1.gates }));
  assert.equal(c2.plan.bubble, undefined);
  assert.equal(c2.plan.squish, 0.22);

  const c3 = planPetComboFx(makeCtx({ now: 80_000, gates: c1.gates }));
  assert.ok(c3.plan.bubble);

  assert.deepEqual(planActorEventFx({ kind: 'cling' }, makeCtx()).plan.oneShot, { pose: null, expr: 'surprised', ms: 700 });
  assert.deepEqual(planActorEventFx({ kind: 'muka-nudge' }, makeCtx()).plan.oneShot, { pose: null, expr: 'blink', ms: 700 });
});

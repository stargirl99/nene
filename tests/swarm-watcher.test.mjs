import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearSwarmWatcherCache,
  countActiveWorkers,
  DEPART_GRACE_MS,
  markBabyHome,
  readAgentDetail,
  readSwarmSnapshot,
  SUBAGENT_STALE_MS,
  SWARM_STALE_MS,
} from '../server/swarm-watcher.mjs';
import { clearStateCaches, createDefaultState, deriveSnapshot, hydrateSnapshot } from '../server/state.mjs';
import { reduce } from '../server/reducer.mjs';
import { clearTranscriptCache } from '../server/transcript.mjs';

function makeBrainFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-swarm-watch-'));
  const brainRoot = path.join(root, 'brain');
  const coordId = 'coord-1111-2222-3333-444444444444';
  const sysGen = path.join(brainRoot, coordId, '.system_generated');
  fs.mkdirSync(path.join(sysGen, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(sysGen, 'swarm'), { recursive: true });
  fs.mkdirSync(path.join(sysGen, 'subagents'), { recursive: true });
  const coordTranscript = path.join(sysGen, 'logs', 'transcript.jsonl');
  fs.writeFileSync(
    coordTranscript,
    JSON.stringify({ type: 'USER_INPUT', created_at: '2026-12-26T07:38:44Z', content: '/swarm test' }) + '\n',
    'utf8'
  );
  return { root, brainRoot, coordId, sysGen, coordTranscript };
}

test('readSwarmSnapshot discovers swarm workers from members.json, board.jsonl, and worker transcripts', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const workerA = 'aaaa1111-2222-3333-4444-555555555555';
    const workerB = 'bbbb1111-2222-3333-4444-555555555555';
    const workerKilled = 'cccc1111-2222-3333-4444-555555555555';
    const subOnly = 'dddd1111-2222-3333-4444-555555555555';

    // Worker A transcript shows active edit_file tool call.
    const wALogs = path.join(fx.brainRoot, workerA, '.system_generated', 'logs');
    fs.mkdirSync(wALogs, { recursive: true });
    fs.writeFileSync(
      path.join(wALogs, 'transcript.jsonl'),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-26T07:41:00Z',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 12000,
        cache_read_tokens: 0,
        output_tokens: 300,
        tool_calls: [{ name: 'edit_file', args: { Path: 'f:/repo/server/state.mjs' } }],
      }) + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'members.json'),
      JSON.stringify({
        title: 'Nene Overhaul',
        members: {
          coordinator: {
            conversation_id: fx.coordId,
            role: 'coordinator',
            phase: 'RUNNING',
            wake_mode: 'mentions',
            killed: false,
          },
          'core-arch': {
            conversation_id: workerA,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'working',
            wait_since: 2,
            killed: false,
            applied_model: 'gemini-4-neon-xhigh',
          },
          verifier: {
            conversation_id: workerB,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'mentions',
            wait_since: 5,
            killed: false,
            applied_model: 'gemini-helium-high',
          },
          monitor: {
            conversation_id: 'ffff1111-2222-3333-4444-555555555555',
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'mentions',
            wait_since: 5,
            killed: false,
            applied_model: 'gemini-4-neon-xhigh',
          },
          'old-worker': {
            conversation_id: workerKilled,
            role: 'worker',
            phase: 'KILLED',
            wake_mode: 'working',
            killed: true,
          },
        },
      }),
      'utf8'
    );

    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'board.jsonl'),
      [
        JSON.stringify({ seq: 1, agent: 'coordinator', text: '@core-arch audit server', time: '2026-12-26 00:00:01' }),
        JSON.stringify({ seq: 5, agent: 'verifier', text: '@coordinator [done] baseline green', time: '2026-12-26 00:01:00' }),
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(fx.sysGen, 'subagents', `${subOnly}.json`),
      JSON.stringify({
        conversationId: subOnly,
        subagentDescriptor: { typeName: 'research', role: 'Doc Scout' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );

    const now = 1_766_735_000_000;
    const res = readSwarmSnapshot({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      now,
    });

    assert.equal(res.swarm.active, true);
    assert.equal(res.swarm.title, 'Nene Overhaul');
    assert.equal(res.swarm.total, 3);
    assert.equal(res.swarm.working, 1);
    assert.equal(res.swarm.waiting, 1);
    assert.equal(res.swarm.done, 1);
    assert.equal(res.swarm.boardSeq, 5);
    assert.equal(res.babies['ffff1111-2222-3333-4444-555555555555'].role, 'monitor');

    assert.equal(res.babies[fx.coordId], undefined, 'coordinator must never become a baby');
    assert.equal(res.babies[workerA].label, 'core-arch');
    assert.equal(res.babies[workerA].kind, 'swarm');
    assert.equal(res.babies[workerA].workerStatus, 'working');
    assert.equal(res.babies[workerA].state, 'coding');
    assert.match(res.babies[workerA].detail, /state\.mjs/);

    assert.equal(res.babies[workerB].label, 'verifier');
    assert.equal(res.babies[workerB].workerStatus, 'done');
    assert.equal(res.babies[workerB].phase, 'returning');
    assert.equal(res.babies[workerB].resultStatus, 'ok');

    assert.equal(res.babies[workerKilled].phase, 'returning');
    assert.equal(res.babies[workerKilled].workerStatus, 'killed');

    assert.equal(res.babies[subOnly].kind, 'subagent');
    assert.equal(res.babies[subOnly].label, 'Doc Scout');
    assert.ok(res.childIds.includes(workerA));
    assert.ok(res.childIds.includes(subOnly));
    assert.equal(res.workerTranscripts.length, 1);
    assert.ok(Array.isArray(res.knownAgents) && res.knownAgents.length >= 4);

    // After 9s grace window, both killed and [done] workers depart cleanly from active babies while staying in knownAgents.
    const later = readSwarmSnapshot({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      existingBabies: res.babies,
      now: now + DEPART_GRACE_MS + 1000,
    });
    assert.equal(later.babies[workerKilled], undefined);
    assert.equal(later.babies[workerB], undefined);
    const knownVerifier = later.knownAgents.find((a) => a.id === workerB);
    assert.ok(knownVerifier);
    assert.equal(knownVerifier.active, false);
    assert.equal(knownVerifier.workerStatus, 'done');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('hydrateSnapshot resolves swarm across custom IDE brainRoots and registers children in stateRef', () => {
  clearSwarmWatcherCache();
  const fx = makeBrainFixture();
  try {
    const workerId = 'eeee1111-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'members.json'),
      JSON.stringify({
        title: 'IDE Swarm',
        members: {
          coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
          'ui-ux': {
            conversation_id: workerId,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'working',
            killed: false,
            model: 'gemini-4-neon-xhigh',
          },
        },
      }),
      'utf8'
    );

    const state = createDefaultState(10_000);
    state.activeConv = fx.coordId;
    // Deliberately omit transcriptPath so brainRoots fallback is exercised.
    const snap = deriveSnapshot(state, 10_500);
    const hydrated = hydrateSnapshot(snap, {
      brainRoots: [fx.brainRoot],
      stateRef: state,
      rawState: state,
    });

    assert.equal(hydrated.swarm.active, true);
    assert.equal(hydrated.babies[workerId].label, 'ui-ux');
    assert.equal(state.children[workerId], fx.coordId, 'discovered worker must be registered as child of activeConv');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('swarm-watcher preserves spawnedAt/returningAt across polls without existingBabies so phases advance and killed workers expire', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const activeId = '1111aaaa-2222-3333-4444-555555555555';
    const killedId = '2222bbbb-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'members.json'),
      JSON.stringify({
        title: 'Lifecycle Test',
        members: {
          coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
          'core-arch': {
            conversation_id: activeId,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'working',
            killed: false,
          },
          'old-worker': {
            conversation_id: killedId,
            role: 'worker',
            phase: 'KILLED',
            wake_mode: 'working',
            killed: true,
          },
        },
      }),
      'utf8'
    );

    const t0 = 1_766_735_000_000;
    // Simulate stateless repeated polls (existingBabies: {}) just like state.mjs hydrateSnapshot().
    const p1 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, existingBabies: {}, now: t0 });
    assert.equal(p1.babies[activeId].phase, 'hatching');
    assert.equal(p1.babies[activeId].spawnedAt, t0);
    assert.equal(p1.babies[killedId].phase, 'returning');
    assert.equal(p1.babies[killedId].returningAt, t0);

    // 2s later: spawnedAt & returningAt remain fixed at t0; active worker advances to 'working'.
    const p2 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, existingBabies: {}, now: t0 + 2000 });
    assert.equal(p2.babies[activeId].phase, 'working');
    assert.equal(p2.babies[activeId].spawnedAt, t0, 'spawnedAt must stay stable across polls');
    assert.equal(p2.babies[killedId].phase, 'returning');
    assert.equal(p2.babies[killedId].returningAt, t0, 'returningAt must stay stable across polls');

    // 10s later (> 9s DEPART_GRACE_MS): killed worker expires completely; active worker stays working with original spawnedAt.
    const p3 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, existingBabies: {}, now: t0 + 10_000 });
    assert.equal(p3.babies[activeId].phase, 'working');
    assert.equal(p3.babies[activeId].spawnedAt, t0);
    assert.equal(p3.babies[killedId], undefined, 'killed worker must expire after 9s grace without looping');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('swarm worker re-hatches when waking for a new assignment and coordinator [done] triggers parked auto-leave', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const wId = '3333cccc-2222-3333-4444-555555555555';
    const membersPath = path.join(fx.sysGen, 'swarm', 'members.json');
    const boardPath = path.join(fx.sysGen, 'swarm', 'board.jsonl');
    const writeMembers = (wakeMode) => {
      fs.writeFileSync(
        membersPath,
        JSON.stringify({
          title: 'Phase Loop',
          members: {
            coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
            'core-arch': {
              conversation_id: wId,
              role: 'worker',
              phase: 'RUNNING',
              wake_mode: wakeMode,
              killed: false,
            },
          },
        }),
        'utf8'
      );
    };

    const t0 = 1_766_735_000_000;
    writeMembers('mentions');
    fs.writeFileSync(
      boardPath,
      JSON.stringify({ seq: 2, agent: 'core-arch', text: '@coordinator [done] phase 1', time: '2026-12-26 00:01:00' }) + '\n',
      'utf8'
    );

    const p1 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 });
    assert.equal(p1.babies[wId].phase, 'returning');

    // Departs after 9s grace.
    const p2 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 10_000 });
    assert.equal(p2.babies[wId], undefined);

    // New assignment whose body mentions "[done]" in instructions must NOT trigger coordDoneSeq!
    fs.appendFileSync(
      boardPath,
      JSON.stringify({
        seq: 3,
        agent: 'coordinator',
        text: '@core-arch start phase 2 and post @coordinator [done] when finished',
        time: '2026-12-26 00:02:00',
      }) + '\n',
      'utf8'
    );
    writeMembers('mentions');
    const p2b = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 11_000 });
    assert.equal(p2b.babies[wId].workerStatus, 'waiting', 'instructional [done] in coordinator brief must not mark worker done');

    writeMembers('working');
    const p3 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 12_000 });
    assert.equal(p3.babies[wId].phase, 'hatching');
    assert.equal(p3.babies[wId].workerStatus, 'working');
    assert.equal(p3.babies[wId].returningAt, undefined);

    // Coordinator posts swarm-wide [done] and worker parks -> auto-leaves!
    fs.appendFileSync(
      boardPath,
      JSON.stringify({ seq: 4, agent: 'coordinator', text: '[done] all phases finished', time: '2026-12-26 00:03:00' }) + '\n',
      'utf8'
    );
    writeMembers('mentions');
    const p4 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 15_000 });
    assert.equal(p4.babies[wId].phase, 'returning');
    assert.equal(p4.babies[wId].workerStatus, 'done');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('standalone subagent auto-leaves on parent childReports and hydrateSnapshot supports dismiss & recall', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const subId = '4444dddd-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'subagents', `${subId}.json`),
      JSON.stringify({
        conversationId: subId,
        subagentDescriptor: { typeName: 'research', role: 'Code Scout' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );

    const t0 = Date.parse('2026-12-26T07:40:00Z');
    const r1 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 });
    assert.equal(r1.babies[subId].phase, 'hatching');

    // Parent transcript receives child report sender=<subId> -> transitions to returning and departs after 9s.
    fs.appendFileSync(
      fx.coordTranscript,
      JSON.stringify({
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-26T07:40:05Z',
        content: `[Message] sender=${subId} content=Scout report ready`,
      }) + '\n',
      'utf8'
    );
    const r2 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 6000 });
    assert.equal(r2.babies[subId].phase, 'returning');
    assert.equal(r2.babies[subId].workerStatus, 'done');

    const r3 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 16_000 });
    assert.equal(r3.babies[subId], undefined);
    assert.equal(r3.knownAgents.find((a) => a.id === subId)?.active, false);

    // hydrateSnapshot recalledIds pins departed copy back on desk; dismissedIds hides it.
    const st = createDefaultState(t0);
    st.activeConv = fx.coordId;
    st.transcriptPath = fx.coordTranscript;
    const recalled = hydrateSnapshot(deriveSnapshot(st, t0 + 16_500), {
      recalledIds: [subId],
      rawState: st,
    });
    assert.ok(recalled.babies[subId], 'recalled copy should reappear in snap.babies');
    assert.equal(recalled.babies[subId].recalled, true);
    assert.deepEqual(recalled.recalledBabies, [subId]);

    const dismissed = hydrateSnapshot(deriveSnapshot(st, t0 + 17_000), {
      dismissedIds: [subId],
      recalledIds: [subId],
      rawState: st,
    });
    assert.equal(dismissed.babies[subId], undefined, 'dismissed copy must be hidden');
    assert.deepEqual(dismissed.dismissedBabies, [subId]);
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('readAgentDetail returns redacted steps, board posts, exact token/cost totals, and streamSafe filtering', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const wId = '5555eeee-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'members.json'),
      JSON.stringify({
        title: 'Detail Test',
        members: {
          coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
          'core-arch': {
            conversation_id: wId,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'working',
            killed: false,
            applied_model: 'gemini-4-neon-xhigh',
          },
        },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(fx.sysGen, 'swarm', 'board.jsonl'),
      JSON.stringify({
        seq: 7,
        agent: 'core-arch',
        text: '@coordinator API_KEY=topsecret123456 finished audit',
        time: '2026-12-26 07:42:00',
      }) + '\n',
      'utf8'
    );

    const wLogs = path.join(fx.brainRoot, wId, '.system_generated', 'logs');
    fs.mkdirSync(wLogs, { recursive: true });
    fs.writeFileSync(
      path.join(wLogs, 'transcript.jsonl'),
      [
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T07:41:00Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 100_000,
          cache_read_tokens: 200_000,
          output_tokens: 10_000,
          thinking: 'Inspecting config with API_KEY=leaked9999 now.',
          tool_calls: [
            { name: 'edit_file', args: { Path: '"f:\\\\repo\\\\server\\\\state.mjs"' } },
            { name: 'read_file', args: { Path: '"f:\\\\repo\\\\.env.local"' } },
          ],
        }),
        JSON.stringify({
          step_index: 2,
          type: 'GENERIC',
          created_at: '2026-12-26T07:41:05Z',
          content: 'Command exited with code 1.\n\nCommand output:\nfail',
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    const detail = readAgentDetail({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      childId: wId,
    });
    assert.ok(detail);
    assert.equal(detail.id, wId);
    assert.equal(detail.label, 'core-arch');
    assert.equal(detail.model, 'gemini-4-neon-xhigh');
    assert.equal(detail.modelLabel, 'Gemini Neon (XHigh)');
    assert.equal(detail.tokens.input, 100_000);
    assert.equal(detail.tokens.cacheRead, 200_000);
    assert.equal(detail.tokens.output, 10_000);
    assert.equal(detail.tokens.contextWindow, 1_048_576);
    // Flat Neon pricing: 0.1*3 + 0.2*0.15 + 0.01*15 = 0.30 + 0.03 + 0.15 = 0.48
    assert.equal(detail.tokens.costUsd, 0.48);

    const serialized = JSON.stringify(detail.recentSteps);
    assert.ok(!serialized.includes('leaked9999'), 'thinking secret must be redacted');
    assert.ok(!serialized.includes('topsecret123456'), 'board secret must be redacted');
    assert.ok(detail.recentSteps.some((s) => s.kind === 'thought'));
    assert.ok(detail.recentSteps.some((s) => s.kind === 'board'));
    assert.ok(detail.recentSteps.some((s) => s.kind === 'error'));
    const editStep = detail.recentSteps.find((s) => s.kind === 'tool' && s.title === 'edit_file');
    assert.equal(editStep?.filePath, 'f:\\repo\\server\\state.mjs');
    const envStep = detail.recentSteps.find((s) => s.kind === 'tool' && s.title === 'read_file');
    assert.equal(envStep?.filePath, undefined, 'sensitive file path must not be exposed');
    assert.equal(envStep?.detail, '[hidden: sensitive file]');

    const safeDetail = readAgentDetail({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      childId: wId,
      streamSafe: true,
    });
    assert.equal(safeDetail.detail, '');
    assert.ok(safeDetail.recentSteps.every((s) => !s.filePath));
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('markBabyHome stops returning baby immediately without 9s wait and re-hatches on next phase', () => {
  clearSwarmWatcherCache();
  clearStateCaches();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const wId = '6666ffff-2222-3333-4444-555555555555';
    const membersPath = path.join(fx.sysGen, 'swarm', 'members.json');
    const boardPath = path.join(fx.sysGen, 'swarm', 'board.jsonl');
    const writeMembers = (wakeMode) => {
      fs.writeFileSync(
        membersPath,
        JSON.stringify({
          title: 'Homed Test',
          members: {
            coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
            'core-arch': {
              conversation_id: wId,
              role: 'worker',
              phase: 'RUNNING',
              wake_mode: wakeMode,
              killed: false,
            },
          },
        }),
        'utf8'
      );
    };

    const t0 = 1_766_735_000_000;
    writeMembers('mentions');
    fs.writeFileSync(
      boardPath,
      JSON.stringify({ seq: 2, agent: 'core-arch', text: '@coordinator [done] phase 1', time: '2026-12-26 00:01:00' }) + '\n',
      'utf8'
    );

    const p1 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 });
    assert.equal(p1.babies[wId].phase, 'returning');
    assert.equal(p1.lastWorkerEvent?.id, wId);
    assert.equal(p1.lastWorkerEvent?.remainingWorkers, 0);

    // Calling markBabyHome departs the returning baby immediately (no 500ms baby_home spam during 9s grace).
    markBabyHome(fx.coordId, wId, t0 + 500);
    const p2 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 1000 });
    assert.equal(p2.babies[wId], undefined, 'homed baby must stop re-emitting immediately');

    // New assignment wakes the same worker -> clears homed flag and re-hatches cleanly!
    fs.appendFileSync(
      boardPath,
      JSON.stringify({ seq: 3, agent: 'coordinator', text: '@core-arch start phase 2', time: '2026-12-26 00:02:00' }) + '\n',
      'utf8'
    );
    writeMembers('working');
    const p3 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 3000 });
    assert.equal(p3.babies[wId].phase, 'hatching');
    assert.equal(p3.babies[wId].workerStatus, 'working');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('hydrateSnapshot downgrades premature celebrating while workers run, emits lastWorkerEvent, and marks all_done when team finishes', () => {
  clearSwarmWatcherCache();
  clearStateCaches();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const w1 = '7777aaaa-2222-3333-4444-555555555555';
    const w2 = '8888bbbb-2222-3333-4444-555555555555';
    const mon = '9999cccc-2222-3333-4444-555555555555';
    const membersPath = path.join(fx.sysGen, 'swarm', 'members.json');
    const boardPath = path.join(fx.sysGen, 'swarm', 'board.jsonl');
    const writeMembers = (m1, m2) => {
      fs.writeFileSync(
        membersPath,
        JSON.stringify({
          title: 'Team Completion',
          members: {
            coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
            'core-arch': { conversation_id: w1, role: 'worker', phase: 'RUNNING', wake_mode: m1, killed: false },
            'ui-ux': { conversation_id: w2, role: 'worker', phase: 'RUNNING', wake_mode: m2, killed: false },
            monitor: { conversation_id: mon, role: 'worker', phase: 'RUNNING', wake_mode: 'mentions', killed: false },
          },
        }),
        'utf8'
      );
    };

    const t0 = 1_766_735_000_000;
    writeMembers('working', 'working');
    fs.writeFileSync(
      boardPath,
      JSON.stringify({ seq: 1, agent: 'coordinator', text: '@core-arch @ui-ux go', time: '2026-12-26 00:00:10' }) + '\n',
      'utf8'
    );

    let st = createDefaultState(t0);
    st = reduce(st, {
      v: 1,
      ts: t0 + 100,
      kind: 'invoke',
      conv: fx.coordId,
      inv: 0,
      transcript: fx.coordTranscript,
      prompt: '/swarm go',
    });
    // Coordinator parks with fullyIdle: false while 2 workers + 1 waiting monitor exist.
    st = reduce(st, {
      v: 1,
      ts: t0 + 200,
      kind: 'stop',
      conv: fx.coordId,
      reason: 'TERMINAL_CUSTOM_HOOK',
      fullyIdle: false,
    });

    const snap1 = hydrateSnapshot(deriveSnapshot(st, t0 + 500), { rawState: st, stateRef: st });
    assert.equal(snap1.activeWorkersCount, 2, 'waiting monitor must not inflate activeWorkersCount');
    assert.equal(snap1.turnCompletion, 'waiting_for_team');
    assert.equal(snap1.state, 'delegating');
    assert.equal(snap1.detail, 'waiting on 2 copies');

    // Even if a legacy stop without fullyIdle set celebrating, active workers still downgrade it to waiting_for_team.
    const legacyState = reduce(st, { v: 1, ts: t0 + 600, kind: 'stop', conv: fx.coordId, reason: 'NO_TOOL_CALL' });
    const legacySnap = hydrateSnapshot(deriveSnapshot(legacyState, t0 + 700), { rawState: legacyState });
    assert.equal(legacySnap.state, 'delegating');
    assert.equal(legacySnap.turnCompletion, 'waiting_for_team');
    assert.equal(countActiveWorkers(legacySnap.babies), 2);

    // Worker 1 finishes -> lastWorkerEvent reports remainingWorkers: 1, still waiting_for_team.
    writeMembers('mentions', 'working');
    fs.appendFileSync(
      boardPath,
      JSON.stringify({ seq: 2, agent: 'core-arch', text: '@coordinator [done] arch ready', time: '2026-12-26 00:01:00' }) + '\n',
      'utf8'
    );
    const snap2 = hydrateSnapshot(deriveSnapshot(st, t0 + 1500), { rawState: st, stateRef: st });
    assert.equal(snap2.activeWorkersCount, 1);
    assert.equal(snap2.turnCompletion, 'waiting_for_team');
    assert.equal(snap2.detail, 'waiting on 1 copy');
    assert.equal(snap2.lastWorkerEvent?.label, 'core-arch');
    assert.equal(snap2.lastWorkerEvent?.status, 'done');
    assert.equal(snap2.lastWorkerEvent?.remainingWorkers, 1);

    // Worker 2 finishes -> activeWorkersCount drops to 0 -> transitions cleanly to all_done!
    writeMembers('mentions', 'mentions');
    fs.appendFileSync(
      boardPath,
      JSON.stringify({ seq: 3, agent: 'ui-ux', text: '@coordinator [done] ui ready', time: '2026-12-26 00:02:00' }) + '\n',
      'utf8'
    );
    const snap3 = hydrateSnapshot(deriveSnapshot(st, t0 + 2500), { rawState: st, stateRef: st });
    assert.equal(snap3.activeWorkersCount, 0);
    assert.equal(snap3.turnCompletion, 'all_done');
    assert.equal(snap3.state, 'celebrating');
    assert.equal(snap3.lastWorkerEvent?.label, 'ui-ux');
    assert.equal(snap3.lastWorkerEvent?.remainingWorkers, 0);
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('parentTurnWaitingTeam with 0 observed workers recovers to idle after 45s timeout instead of locking forever', () => {
  clearSwarmWatcherCache();
  clearStateCaches();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const t0 = 1_766_735_000_000;
    let st = createDefaultState(t0);
    st = reduce(st, {
      v: 1,
      ts: t0 + 100,
      kind: 'invoke',
      conv: fx.coordId,
      inv: 0,
      transcript: fx.coordTranscript,
      prompt: '/swarm empty',
    });
    st = reduce(st, {
      v: 1,
      ts: t0 + 200,
      kind: 'stop',
      conv: fx.coordId,
      reason: 'TERMINAL_CUSTOM_HOOK',
      fullyIdle: false,
    });

    // Within 45s grace: waiting_for_team holds cleanly.
    const early = hydrateSnapshot(deriveSnapshot(st, t0 + 10_000), { rawState: st, stateRef: st });
    assert.equal(early.turnCompletion, 'waiting_for_team');
    assert.equal(early.activeWorkersCount, 0);

    // Past 45s with 0 observed workers: recovers cleanly to idle (never locked forever).
    const later = hydrateSnapshot(deriveSnapshot(st, t0 + 60_000), { rawState: st, stateRef: st });
    assert.equal(later.turnCompletion, 'idle');
    assert.equal(later.state, 'idle');
    assert.equal(later.lockedIn, false);

    // At +10min with 0 workers: naturally falls asleep with lockedIn=false and turnCompletion=idle.
    const muchLater = hydrateSnapshot(deriveSnapshot(st, t0 + 600_000), { rawState: st, stateRef: st });
    assert.equal(muchLater.turnCompletion, 'idle');
    assert.equal(muchLater.state, 'sleeping');
    assert.equal(muchLater.lockedIn, false);
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('regular parent Stop followed by a long subagent (>14s) still triggers all_done and celebrating when worker finishes', () => {
  clearSwarmWatcherCache();
  clearStateCaches();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const subId = 'aaaa9999-2222-3333-4444-555555555555';
    const subFile = path.join(fx.sysGen, 'subagents', `${subId}.json`);
    fs.writeFileSync(
      subFile,
      JSON.stringify({
        conversationId: subId,
        subagentDescriptor: { typeName: 'research', role: 'Deep Audit' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );

    const t0 = 1_766_735_000_000;
    let st = createDefaultState(t0);
    st = reduce(st, {
      v: 1,
      ts: t0 + 100,
      kind: 'invoke',
      conv: fx.coordId,
      inv: 0,
      transcript: fx.coordTranscript,
      prompt: 'delegate deep audit',
    });
    // Regular Stop without fullyIdle:false (lastStopReason: 'done', parentTurnWaitingTeam: false).
    st = reduce(st, {
      v: 1,
      ts: t0 + 500,
      kind: 'stop',
      conv: fx.coordId,
      reason: 'NO_TOOL_CALL',
    });

    // At +1s while subagent runs: downgraded to waiting_for_team.
    const s1 = hydrateSnapshot(deriveSnapshot(st, t0 + 1500), { rawState: st, stateRef: st });
    assert.equal(s1.activeWorkersCount, 1);
    assert.equal(s1.turnCompletion, 'waiting_for_team');
    assert.equal(s1.state, 'delegating');

    // At +25s (> CELEBRATE_HOLD_MS = 14s): subagent finishes! Must still emit all_done + celebrating!
    fs.writeFileSync(
      subFile,
      JSON.stringify({
        conversationId: subId,
        subagentDescriptor: { typeName: 'research', role: 'Deep Audit' },
        state: 'SUBAGENT_STATE_DONE',
      }),
      'utf8'
    );
    const s2 = hydrateSnapshot(deriveSnapshot(st, t0 + 25_000), { rawState: st, stateRef: st });
    assert.equal(s2.activeWorkersCount, 0);
    assert.equal(s2.turnCompletion, 'all_done');
    assert.equal(s2.state, 'celebrating');
    assert.equal(s2.detail, 'all copies wrapped up!');

    // After CELEBRATE_HOLD_MS (14s) past completion: settles back to idle cleanly.
    const s3 = hydrateSnapshot(deriveSnapshot(st, t0 + 42_000), { rawState: st, stateRef: st });
    assert.equal(s3.turnCompletion, 'idle');
    assert.equal(s3.state, 'idle');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('historical finished SUBAGENT_STATE_ALIVE subagents do not resurrect as active or fire returning notifications', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const oldSubId = 'dead1111-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'subagents', `${oldSubId}.json`),
      JSON.stringify({
        conversationId: oldSubId,
        subagentDescriptor: { typeName: 'browser', role: 'Browser Game Debugger' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );

    const subLogs = path.join(fx.brainRoot, oldSubId, '.system_generated', 'logs');
    fs.mkdirSync(subLogs, { recursive: true });
    const subTr = path.join(subLogs, 'transcript.jsonl');
    fs.writeFileSync(
      subTr,
      [
        JSON.stringify({ type: 'SYSTEM_MESSAGE', created_at: '2026-12-15T16:25:07Z', content: 'debug game' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-15T16:25:16Z',
          tool_calls: [],
          content: 'Reported findings to calling agent.',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    const oldDate = new Date('2026-12-15T16:25:19Z');
    fs.utimesSync(subTr, oldDate, oldDate);

    // Note: parent transcript has NO sender=<oldSubId> (simulating >2MB tail truncation).
    const now = Date.parse('2026-12-26T17:10:00Z');
    const snap = readSwarmSnapshot({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      now,
    });

    assert.equal(snap.babies[oldSubId], undefined, 'finished old subagent must not spawn as active or returning');
    assert.equal(snap.activeWorkersCount, 0);
    assert.equal(snap.lastWorkerEvent, null);
    const known = snap.knownAgents.find((a) => a.id === oldSubId);
    assert.ok(known);
    assert.equal(known.active, false);
    assert.equal(known.workerStatus, 'done');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('live subagent departs on turnEnded and re-hatches cleanly when revived after an earlier parent report', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const subId = 'beef1111-2222-3333-4444-555555555555';
    fs.writeFileSync(
      path.join(fx.sysGen, 'subagents', `${subId}.json`),
      JSON.stringify({
        conversationId: subId,
        subagentDescriptor: { typeName: 'research', role: 'Audit Scout' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );

    const subLogs = path.join(fx.brainRoot, subId, '.system_generated', 'logs');
    fs.mkdirSync(subLogs, { recursive: true });
    const subTr = path.join(subLogs, 'transcript.jsonl');
    const t0 = Date.parse('2026-12-26T12:00:00Z');

    fs.writeFileSync(
      subTr,
      [
        JSON.stringify({ type: 'SYSTEM_MESSAGE', created_at: '2026-12-26T12:00:00Z', content: 'round 1' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T12:00:02Z',
          tool_calls: [{ name: 'read_file', args: { Path: 'f:/repo/a.mjs' } }],
          content: '',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    fs.utimesSync(subTr, new Date(t0 + 2000), new Date(t0 + 2000));

    // Poll 1: actively reading
    const p1 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 3000 });
    assert.equal(p1.babies[subId].workerStatus, 'working');
    assert.equal(p1.babies[subId].state, 'reading');

    // Poll 2: finishes round 1 via tool-less PLANNER_RESPONSE + parent report
    fs.appendFileSync(
      subTr,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-26T12:00:10Z',
        tool_calls: [],
        content: 'Round 1 done.',
      }) + '\n',
      'utf8'
    );
    fs.utimesSync(subTr, new Date(t0 + 10_000), new Date(t0 + 10_000));
    fs.appendFileSync(
      fx.coordTranscript,
      JSON.stringify({
        type: 'SYSTEM_MESSAGE',
        created_at: '2026-12-26T12:00:10Z',
        content: `[Message] sender=${subId} content=round 1 report`,
      }) + '\n',
      'utf8'
    );

    const p2 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: t0 + 11_000 });
    assert.equal(p2.babies[subId].phase, 'returning');
    assert.equal(p2.lastWorkerEvent?.id, subId);

    // Poll 3: departs after grace
    const p3 = readSwarmSnapshot({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      now: t0 + 11_000 + DEPART_GRACE_MS + 1000,
    });
    assert.equal(p3.babies[subId], undefined);

    // Poll 4: parent revives subagent with round 2 SYSTEM_MESSAGE -> re-hatches despite round 1 report in parent transcript!
    const tRevive = t0 + 60_000;
    fs.appendFileSync(
      subTr,
      JSON.stringify({
        type: 'SYSTEM_MESSAGE',
        created_at: new Date(tRevive).toISOString(),
        content: 'round 2 follow-up',
      }) + '\n',
      'utf8'
    );
    fs.utimesSync(subTr, new Date(tRevive), new Date(tRevive));

    const p4 = readSwarmSnapshot({ transcriptPath: fx.coordTranscript, activeConv: fx.coordId, now: tRevive + 500 });
    assert.ok(p4.babies[subId], 'revived subagent must re-hatch cleanly');
    assert.equal(p4.babies[subId].phase, 'hatching');
    assert.equal(p4.babies[subId].workerStatus, 'working');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('stale crashed subagents and abandoned historical swarms do not stay active', () => {
  clearSwarmWatcherCache();
  clearTranscriptCache();
  const fx = makeBrainFixture();
  try {
    const crashedSub = 'cafe1111-2222-3333-4444-555555555555';
    const staleWorker = 'f00d1111-2222-3333-4444-555555555555';
    const pastMs = Date.parse('2026-12-26T10:00:00Z');
    const pastDate = new Date(pastMs);

    const subJson = path.join(fx.sysGen, 'subagents', `${crashedSub}.json`);
    fs.writeFileSync(
      subJson,
      JSON.stringify({
        conversationId: crashedSub,
        subagentDescriptor: { typeName: 'research', role: 'Crashed Scout' },
        state: 'SUBAGENT_STATE_ALIVE',
      }),
      'utf8'
    );
    const subLogs = path.join(fx.brainRoot, crashedSub, '.system_generated', 'logs');
    fs.mkdirSync(subLogs, { recursive: true });
    const subTr = path.join(subLogs, 'transcript.jsonl');
    fs.writeFileSync(
      subTr,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-26T10:00:00Z',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }],
      }) + '\n',
      'utf8'
    );
    fs.utimesSync(subTr, pastDate, pastDate);
    fs.utimesSync(subJson, pastDate, pastDate);

    const membersPath = path.join(fx.sysGen, 'swarm', 'members.json');
    fs.writeFileSync(
      membersPath,
      JSON.stringify({
        title: 'Abandoned Swarm',
        members: {
          coordinator: { conversation_id: fx.coordId, role: 'coordinator', phase: 'RUNNING', killed: false },
          'core-arch': {
            conversation_id: staleWorker,
            role: 'worker',
            phase: 'RUNNING',
            wake_mode: 'working',
            killed: false,
          },
        },
      }),
      'utf8'
    );
    fs.utimesSync(membersPath, pastDate, pastDate);

    const now = pastMs + Math.max(SUBAGENT_STALE_MS, SWARM_STALE_MS) + 60_000;
    const snap = readSwarmSnapshot({
      transcriptPath: fx.coordTranscript,
      activeConv: fx.coordId,
      now,
    });

    assert.equal(snap.babies[crashedSub], undefined, 'stale crashed subagent must not stay active');
    assert.equal(snap.babies[staleWorker], undefined, 'abandoned swarm worker must not stay active');
    assert.equal(snap.swarm.active, false);
    assert.equal(snap.activeWorkersCount, 0);
    assert.equal(snap.lastWorkerEvent, null);
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearTranscriptCache,
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
  hydrateCommandsFromTranscript,
  peekWorkerTranscriptState,
} from '../server/transcript.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fixturePath = path.join(__dirname, 'fixtures', 'transcript-tail.jsonl');

test('findToolOutput finds exit code and redacted command output from fixture', () => {
  const res = findToolOutput(fixturePath, '2026-12-24T04:05:40Z');
  assert.ok(res);
  assert.equal(res.exitCode, 0);
  assert.ok(res.output.includes('FLOAT_OK'));
  assert.ok(!res.output.includes('supersecret123'));
  assert.ok(res.output.includes('API_KEY=••••'));

  // Same-second ms timestamp (04:05:45.650Z) must still match whole-second created_at (04:05:45Z)
  const sameSec = findToolOutput(fixturePath, '2026-12-24T04:05:45.650Z');
  assert.ok(sameSec);
  assert.equal(sameSec.exitCode, 0);
});

test('findToolOutput returns null when sinceIso is later than every step', () => {
  assert.equal(findToolOutput(fixturePath, '2026-12-24T05:00:00Z'), null);
});

test('findToolOutput returns null for a missing file', () => {
  assert.equal(findToolOutput(path.join(__dirname, 'fixtures', 'does-not-exist.jsonl'), '2026-01-01T00:00:00Z'), null);
});

test('extractLatestReasoningFromTranscript stops at USER_INPUT and respects sinceMs', () => {
  // Fixture has USER_INPUT at step 109 and step 110 has no thinking/content, so step 104 must not leak across turns.
  assert.equal(extractLatestReasoningFromTranscript(fixturePath), '');
  assert.equal(distillReasoning('The user wants X. Keeping it short.'), 'Keeping it short.');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-thought-'));
  try {
    const p = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(
      p,
      [
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-24T14:00:25Z',
          thinking: 'Previous turn thought that must not appear for the new prompt.',
        }),
        JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-12-24T14:00:54Z',
          content: 'new prompt',
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    const turnStartMs = Date.parse('2026-12-24T14:00:54.540Z');
    assert.equal(extractLatestReasoningFromTranscript(p, turnStartMs), '');

    // Even if USER_INPUT has not flushed yet, sinceMs rejects the older turn's PLANNER_RESPONSE.
    const pNoUser = path.join(dir, 'transcript-no-user.jsonl');
    fs.writeFileSync(
      pNoUser,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-24T14:00:25Z',
        thinking: 'Stale edit from previous turn.',
      }) + '\n',
      'utf8'
    );
    assert.equal(extractLatestReasoningFromTranscript(pNoUser, turnStartMs), '');

    // Once the model writes a PLANNER_RESPONSE in the same whole second (14:00:54Z), it is picked up.
    fs.appendFileSync(
      p,
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-24T14:00:54Z',
        thinking: 'Inspecting the new prompt and checking reducer.',
      }) + '\n',
      'utf8'
    );
    const thought = extractLatestReasoningFromTranscript(p, turnStartMs);
    assert.ok(thought.includes('Inspecting the new prompt'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('extractLatestReasoningFromTranscript redacts secrets and findToolOutput rejects missing created_at', () => {
  const tmpDir = path.join(__dirname, 'fixtures');
  const tmpFile = path.join(tmpDir, 'tmp-secret-transcript.jsonl');
  fs.writeFileSync(
    tmpFile,
    [
      JSON.stringify({ type: 'GENERIC', content: 'Command exited with code 0.\nCommand output:\nstale' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', thinking: 'Checking API_KEY=leaked987 now.' }),
    ].join('\n') + '\n',
    'utf8'
  );
  try {
    const thought = extractLatestReasoningFromTranscript(tmpFile);
    assert.ok(!thought.includes('leaked987'));
    assert.equal(findToolOutput(tmpFile, '2026-12-24T00:00:00Z'), null);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test('findSpawnedConversation extracts child UUID and role, and findChildReport detects SYSTEM_MESSAGE return', () => {
  const spawned = findSpawnedConversation(fixturePath, '2026-12-24T04:08:00Z');
  assert.deepEqual(spawned, {
    conversationId: '11112222-3333-4444-5555-666677778888',
    role: 'Code Reviewer',
  });

  assert.equal(
    findChildReport(fixturePath, '11112222-3333-4444-5555-666677778888', '2026-12-24T04:08:10Z'),
    true
  );
  assert.equal(
    findChildReport(fixturePath, '11112222-3333-4444-5555-666677778888', '2026-12-24T04:09:00Z'),
    false
  );
});

test('findSpawnedConversation ignores non-GENERIC noise and supports excludeIds for parallel spawns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-tr-'));
  try {
    const p = path.join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-24T05:00:00Z',
        tool_calls: [
          { name: 'invoke_subagent', args: { Role: 'Worker A' } },
          { name: 'invoke_subagent', args: { Role: 'Worker B' } },
        ],
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T05:00:01Z',
        content: 'Created the following subagent:\n{"conversationId": "aaaaaaaa-1111-2222-3333-444444444444"}',
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T05:00:02Z',
        content: 'Created the following subagent:\n{"conversationId": "bbbbbbbb-1111-2222-3333-444444444444"}',
      }),
      // Non-GENERIC message mentioning a conversationId should be ignored
      JSON.stringify({
        type: 'USER_MESSAGE',
        created_at: '2026-12-24T05:00:03Z',
        content: 'look at {"conversationId": "cccccccc-1111-2222-3333-444444444444"}',
      }),
      // Long command output (>15 lines) for test summary parsing
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T05:00:05Z',
        content:
          'Command exited with code 0.\n\nCommand output:\n' +
          Array.from({ length: 20 }, (_, i) => `ok   pkg/p${i}   0.01s`).join('\n'),
      }),
    ];
    fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');

    const first = findSpawnedConversation(p, '2026-12-24T04:59:59Z');
    assert.equal(first?.conversationId, 'bbbbbbbb-1111-2222-3333-444444444444');

    const second = findSpawnedConversation(p, '2026-12-24T04:59:59Z', new Set([first.conversationId]));
    assert.equal(second?.conversationId, 'aaaaaaaa-1111-2222-3333-444444444444');

    const cmdOut = findToolOutput(p, '2026-12-24T05:00:04Z');
    assert.ok(cmdOut);
    assert.equal(cmdOut.output.split('\n').length, 15, 'card output stays capped at 15 lines');
    assert.equal(
      cmdOut.summaryOutput.split('\n').length,
      20,
      'summaryOutput preserves full output for test summary parsing'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('findSpawnedConversation detects parallel swarm add workers via snake_case conversation_id and inline name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-swarm-tr-'));
  try {
    const p = path.join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T19:02:19Z',
        content:
          'Created At: 2026-12-24T19:02:19Z\n{"status":"added","name":"soul-core","conversation_id":"78020771-c338-4661-a524-fc706ecda262"}',
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T19:02:20Z',
        content:
          'Created At: 2026-12-24T19:02:20Z\n{"status":"added","name":"reviewer","conversation_id":"2e54e81f-b0cd-4045-bfbb-7218ad5c5588"}',
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T19:02:25Z',
        content: '{"status":"killed","name":"soul-core"}',
      }),
    ];
    fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');

    const first = findSpawnedConversation(p, '2026-12-24T19:02:00Z');
    assert.deepEqual(first, {
      conversationId: '2e54e81f-b0cd-4045-bfbb-7218ad5c5588',
      role: 'reviewer',
    });

    const second = findSpawnedConversation(p, '2026-12-24T19:02:00Z', new Set([first.conversationId]));
    assert.deepEqual(second, {
      conversationId: '78020771-c338-4661-a524-fc706ecda262',
      role: 'soul-core',
    });

    const third = findSpawnedConversation(
      p,
      '2026-12-24T19:02:00Z',
      new Set([first.conversationId, second.conversationId])
    );
    assert.equal(third, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hydrateCommandsFromTranscript attributes 3 sequential commands accurately and caches unchanged files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-hydrate-cmds-'));
  try {
    clearTranscriptCache();
    const p = path.join(dir, 'transcript.jsonl');
    const lines = [
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T06:00:02Z',
        content: 'Command exited with code 0.\n\nCommand output:\nfirst-output-ok',
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T06:00:06Z',
        content: 'Command exited with code 1.\n\nCommand output:\nsecond-output-fail API_KEY=secret999',
      }),
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T06:00:10Z',
        content: 'Command exited with code 0.\n\nCommand output:\nthird-output-ok',
      }),
    ];
    fs.writeFileSync(p, lines.join('\n') + '\n', 'utf8');

    // Newest-first order as stored in state.commands[conv]
    const commands = [
      {
        id: 'c3',
        ts: Date.parse('2026-12-24T06:00:09.200Z'),
        finishedAt: Date.parse('2026-12-24T06:00:10.300Z'),
        conv: 'c1',
        kind: 'command',
        command: 'echo third',
        status: 'ok',
      },
      {
        id: 'c2',
        ts: Date.parse('2026-12-24T06:00:05.100Z'),
        finishedAt: Date.parse('2026-12-24T06:00:06.200Z'),
        conv: 'c1',
        kind: 'command',
        command: 'echo second',
        status: 'error',
      },
      {
        id: 'c1',
        ts: Date.parse('2026-12-24T06:00:01.500Z'),
        finishedAt: Date.parse('2026-12-24T06:00:02.100Z'),
        conv: 'c1',
        kind: 'command',
        command: 'echo first',
        status: 'ok',
      },
    ];

    const hydrated = hydrateCommandsFromTranscript(p, commands);
    assert.equal(hydrated[0].exitCode, 0);
    assert.equal(hydrated[0].output, 'third-output-ok');
    assert.equal(hydrated[0].status, 'ok');

    assert.equal(hydrated[1].exitCode, 1);
    assert.ok(hydrated[1].output.includes('second-output-fail'));
    assert.ok(!hydrated[1].output.includes('secret999'));
    assert.equal(hydrated[1].status, 'error');

    assert.equal(hydrated[2].exitCode, 0);
    assert.equal(hydrated[2].output, 'first-output-ok');
    assert.equal(hydrated[2].status, 'ok');

    // Second call with unchanged file size/mtime skips fs.openSync (cache hit)
    let openCalls = 0;
    const origOpenSync = fs.openSync;
    fs.openSync = (...args) => {
      openCalls++;
      return origOpenSync(...args);
    };
    try {
      const hydratedAgain = hydrateCommandsFromTranscript(p, commands);
      assert.equal(openCalls, 0, 'cached transcript read should perform zero fs.openSync calls');
      assert.equal(hydratedAgain[1].output, hydrated[1].output);
    } finally {
      fs.openSync = origOpenSync;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hydrateCommandsFromTranscript reserves cached records so a newer same-second running command cannot steal them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-same-sec-'));
  try {
    clearTranscriptCache();
    const p = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(
      p,
      JSON.stringify({
        type: 'GENERIC',
        created_at: '2026-12-24T07:00:05Z',
        content: 'Command exited with code 0.\n\nCommand output:\ncmdA-output',
      }) + '\n',
      'utf8'
    );

    const cmdA = {
      id: 'cmdA',
      ts: Date.parse('2026-12-24T07:00:05.100Z'),
      finishedAt: Date.parse('2026-12-24T07:00:05.400Z'),
      conv: 'c1',
      kind: 'command',
      command: 'echo A',
      status: 'ok',
    };

    // Poll 1: cmdA resolves and populates resolvedById cache
    const poll1 = hydrateCommandsFromTranscript(p, [cmdA]);
    assert.equal(poll1[0].exitCode, 0);
    assert.equal(poll1[0].output, 'cmdA-output');

    // Poll 2: cmdB starts in the exact same wall-clock second and is still running (no exit record yet)
    const cmdB = {
      id: 'cmdB',
      ts: Date.parse('2026-12-24T07:00:05.800Z'),
      conv: 'c1',
      kind: 'command',
      command: 'sleep 5',
      status: 'running',
    };
    const poll2 = hydrateCommandsFromTranscript(p, [cmdB, cmdA]);
    assert.equal(poll2[0].id, 'cmdB');
    assert.equal(poll2[0].output, undefined, 'running cmdB must not steal cached cmdA output');
    assert.equal(poll2[0].exitCode, undefined, 'running cmdB must not steal cached cmdA exitCode');
    assert.equal(poll2[0].status, 'running');
    assert.equal(poll2[1].output, 'cmdA-output');

    // Also verify when cmdA is already hydrated in memory on poll 2
    const poll2HydratedA = hydrateCommandsFromTranscript(p, [cmdB, poll1[0]]);
    assert.equal(poll2HydratedA[0].output, undefined);
    assert.equal(poll2HydratedA[0].status, 'running');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transcript supports IDE RUN_COMMAND records and multi-UUID swarm add responses', async () => {
  const { findAllSpawnedConversations } = await import('../server/transcript.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ide-tr-'));
  try {
    clearTranscriptCache();
    const p = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(
      p,
      [
        JSON.stringify({
          type: 'RUN_COMMAND',
          created_at: '2026-12-26T08:00:02Z',
          content: 'Command exited with code 0.\n\nCommand output:\nide-cmd-ok',
        }),
        JSON.stringify({
          type: 'GENERIC',
          created_at: '2026-12-26T08:00:05Z',
          content:
            '{"status":"added","workers":[{"name":"w-1","conversation_id":"11111111-1111-1111-1111-111111111111"},{"name":"w-2","conversation_id":"22222222-2222-2222-2222-222222222222"}]}',
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    const out = findToolOutput(p, '2026-12-26T08:00:00Z');
    assert.ok(out);
    assert.equal(out.exitCode, 0);
    assert.equal(out.output, 'ide-cmd-ok');

    const spawns = findAllSpawnedConversations(p, '2026-12-26T08:00:00Z');
    assert.equal(spawns.length, 2);
    assert.deepEqual(
      spawns.map((s) => s.conversationId).sort(),
      ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222']
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('peekWorkerTranscriptState detects terminal tool-less PLANNER_RESPONSE and revived turns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-peek-'));
  try {
    clearTranscriptCache();
    const p = path.join(dir, 'transcript.jsonl');

    // Active tool call turn
    fs.writeFileSync(
      p,
      [
        JSON.stringify({ type: 'SYSTEM_MESSAGE', created_at: '2026-12-26T10:00:00Z', content: 'start task' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T10:00:05Z',
          tool_calls: [{ name: 'read_file', args: { Path: 'f:/repo/app.mjs' } }],
          content: '',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    const active = peekWorkerTranscriptState(p);
    assert.equal(active.turnEnded, false);
    assert.equal(active.state, 'reading');
    assert.equal(active.turnStartedAt, Date.parse('2026-12-26T10:00:00Z'));

    // Subagent finishes with send_message result + terminal tool-less PLANNER_RESPONSE
    fs.appendFileSync(
      p,
      [
        JSON.stringify({ type: 'GENERIC', created_at: '2026-12-26T10:00:10Z', content: 'Message sent to parent' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          created_at: '2026-12-26T10:00:11Z',
          tool_calls: [],
          content: 'Reported findings to parent.',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    const finished = peekWorkerTranscriptState(p);
    assert.equal(finished.turnEnded, true);
    assert.equal(finished.state, 'idle');
    assert.equal(finished.lastRecordAt, Date.parse('2026-12-26T10:00:11Z'));

    // Reviving the subagent via a new SYSTEM_MESSAGE clears turnEnded and advances turnStartedAt
    fs.appendFileSync(
      p,
      JSON.stringify({ type: 'SYSTEM_MESSAGE', created_at: '2026-12-26T10:15:00Z', content: 'follow-up task' }) + '\n',
      'utf8'
    );
    const revived = peekWorkerTranscriptState(p);
    assert.equal(revived.turnEnded, false);
    assert.equal(revived.state, 'thinking');
    assert.equal(revived.turnStartedAt, Date.parse('2026-12-26T10:15:00Z'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});



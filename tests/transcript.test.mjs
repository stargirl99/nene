import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  distillReasoning,
  extractLatestReasoningFromTranscript,
  findChildReport,
  findSpawnedConversation,
  findToolOutput,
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
});

test('findToolOutput returns null when sinceIso is later than every step', () => {
  assert.equal(findToolOutput(fixturePath, '2026-12-24T05:00:00Z'), null);
});

test('findToolOutput returns null for a missing file', () => {
  assert.equal(findToolOutput(path.join(__dirname, 'fixtures', 'does-not-exist.jsonl'), '2026-01-01T00:00:00Z'), null);
});

test('extractLatestReasoningFromTranscript reads newest thinking from fixture', () => {
  const thought = extractLatestReasoningFromTranscript(fixturePath);
  assert.ok(thought.includes('floating window HTTP bridge'));
  assert.equal(distillReasoning('The user wants X. Keeping it short.'), 'Keeping it short.');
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



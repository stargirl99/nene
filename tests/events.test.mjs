import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  EVENTS_FILE,
  MAX_STR,
  ROTATE_BYTES,
  appendEvent,
  toEvent,
} from '../server/events.mjs';

test('maps hook events', () => {
  assert.deepEqual(
    toEvent(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'c1',
        workspacePaths: ['C:/p'],
        toolCall: { name: 'edit_file', args: { Path: 'a.ts' } },
      },
      5
    ),
    {
      v: 1,
      ts: 5,
      kind: 'tool_pre',
      conv: 'c1',
      ws: 'C:/p',
      tool: 'edit_file',
      args: { Path: 'a.ts' },
    }
  );

  assert.deepEqual(
    toEvent(
      {
        hookEventName: 'SessionStart',
        conversationId: 'c1',
        workspacePaths: ['C:/p'],
        transcriptPath: 'C:/t.jsonl',
      },
      10
    ),
    {
      v: 1,
      ts: 10,
      kind: 'session',
      conv: 'c1',
      ws: 'C:/p',
      transcript: 'C:/t.jsonl',
    }
  );

  assert.deepEqual(
    toEvent(
      {
        hookEventName: 'PreInvocation',
        conversationId: 'c1',
        invocationNum: 2,
        lastUserInput: 'hello world',
      },
      15
    ),
    {
      v: 1,
      ts: 15,
      kind: 'invoke',
      conv: 'c1',
      inv: 2,
      prompt: 'hello world',
    }
  );

  assert.deepEqual(
    toEvent(
      {
        hookEventName: 'PostToolUse',
        conversationId: 'c1',
        toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } },
        error: 'exit status 1',
      },
      20
    ),
    {
      v: 1,
      ts: 20,
      kind: 'tool_post',
      conv: 'c1',
      tool: 'run_command',
      args: { CommandLine: 'npm test' },
      error: 'exit status 1',
    }
  );

  assert.deepEqual(
    toEvent(
      {
        hookEventName: 'Stop',
        conversationId: 'c1',
        terminationReason: 'NO_TOOL_CALL',
      },
      25
    ),
    {
      v: 1,
      ts: 25,
      kind: 'stop',
      conv: 'c1',
      reason: 'NO_TOOL_CALL',
    }
  );
});

test('returns null for unknown hookEventName', () => {
  assert.equal(toEvent({ hookEventName: 'UnknownEvent', conversationId: 'c1' }, 1), null);
  assert.equal(toEvent({}, 1), null);
});

test('truncates oversized string args recursively including Edits[]', () => {
  const big = 'x'.repeat(20000);
  const ev = toEvent(
    {
      hookEventName: 'PreToolUse',
      conversationId: 'c1',
      toolCall: {
        name: 'write_file',
        args: {
          Content: big,
          Edits: [{ Target: 'a', Replacement: big }],
        },
      },
    },
    1
  );
  const expected = 'x'.repeat(MAX_STR) + '\n…[truncated]';
  assert.equal(ev.args.Content, expected);
  assert.equal(ev.args.Edits[0].Replacement, expected);
  assert.equal(ev.args.Edits[0].Target, 'a');
});

test('appends one ndjson line per event', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-ev-'));
  try {
    appendEvent(dir, { v: 1, ts: 1, kind: 'session', conv: 'c1' });
    appendEvent(dir, { v: 1, ts: 2, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
    const lines = fs
      .readFileSync(path.join(dir, EVENTS_FILE), 'utf8')
      .trim()
      .split('\n');
    assert.equal(lines.length, 2);
    assert.deepEqual(JSON.parse(lines[0]), { v: 1, ts: 1, kind: 'session', conv: 'c1' });
    assert.deepEqual(JSON.parse(lines[1]), { v: 1, ts: 2, kind: 'stop', conv: 'c1', reason: 'NO_TOOL_CALL' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rotates past ROTATE_BYTES', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-rot-'));
  try {
    const cur = path.join(dir, EVENTS_FILE);
    const prev = path.join(dir, 'events.1.jsonl');
    fs.writeFileSync(prev, 'old-backup\n', 'utf8');
    fs.writeFileSync(cur, 'a'.repeat(ROTATE_BYTES) + '\n', 'utf8');

    appendEvent(dir, { v: 1, ts: 99, kind: 'session', conv: 'c2' });

    assert.equal(fs.statSync(prev).size, ROTATE_BYTES + 1);
    const fresh = fs.readFileSync(cur, 'utf8').trim();
    assert.deepEqual(JSON.parse(fresh), { v: 1, ts: 99, kind: 'session', conv: 'c2' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hook fails open cleanly on JSON null stdin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-null-'));
  try {
    const r = spawnSync(process.execPath, ['hooks/report-event.mjs'], {
      input: 'null',
      env: { ...process.env, PLUGIN_DATA: dir },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), '{}');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});



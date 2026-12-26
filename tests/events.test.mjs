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

test('toEvent redacts secrets and strips sensitive file contents before events.jsonl persistence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-redact-ev-'));
  try {
    const aiKey = 'AIza' + 'SyD9876543210abcdefghijklmnopqrstuv';
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoiYWxpY2UifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

    const envWrite = toEvent(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'c1',
        toolCall: {
          name: 'write_file',
          args: {
            Path: 'C:/repo/.env.local',
            Content: 'SUPER_SECRET_DB_VAL=never_write_this_to_disk',
            Overwrite: true,
          },
        },
      },
      10
    );
    assert.equal(envWrite.args.Path, 'C:/repo/.env.local');
    assert.equal('Content' in envWrite.args, false);

    const awsEdit = toEvent(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'c1',
        toolCall: {
          name: 'edit_file',
          args: {
            Path: '.aws/credentials',
            Edits: [{ Target: 'old_aws_secret', Replacement: 'new_aws_secret' }],
          },
        },
      },
      11
    );
    assert.equal('Target' in awsEdit.args.Edits[0], false);
    assert.equal('Replacement' in awsEdit.args.Edits[0], false);

    const cmdEv = toEvent(
      {
        hookEventName: 'PreToolUse',
        conversationId: 'c1',
        toolCall: {
          name: 'run_command',
          args: { CommandLine: `curl -H "Authorization: Bearer ${jwt}" "https://api.example?key=${aiKey}"` },
        },
      },
      12
    );

    const promptEv = toEvent(
      {
        hookEventName: 'PreInvocation',
        conversationId: 'c1',
        invocationNum: 0,
        lastUserInput: `use key ${aiKey} with Bearer ${jwt}`,
      },
      13
    );

    const errEv = toEvent(
      {
        hookEventName: 'PostToolUse',
        conversationId: 'c1',
        toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } },
        error: `401 unauthorized for Bearer ${jwt} and ${aiKey}`,
      },
      14
    );

    for (const ev of [envWrite, awsEdit, cmdEv, promptEv, errEv]) {
      appendEvent(dir, ev);
    }

    const onDisk = fs.readFileSync(path.join(dir, EVENTS_FILE), 'utf8');
    assert.ok(!onDisk.includes('never_write_this_to_disk'));
    assert.ok(!onDisk.includes('new_aws_secret'));
    assert.ok(!onDisk.includes(aiKey));
    assert.ok(!onDisk.includes(jwt));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('appendEvent respects active rotation lock and cleans up lock after rotation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-lock-'));
  try {
    const cur = path.join(dir, EVENTS_FILE);
    const prev = path.join(dir, 'events.1.jsonl');
    const lock = path.join(dir, 'events.rotate.lock');
    fs.writeFileSync(prev, 'precious-backup\n', 'utf8');
    fs.writeFileSync(cur, 'a'.repeat(ROTATE_BYTES) + '\n', 'utf8');
    fs.writeFileSync(lock, '', 'utf8');

    // Active lock prevents concurrent process from clobbering events.1.jsonl
    appendEvent(dir, { v: 1, ts: 1, kind: 'session', conv: 'c1' });
    assert.equal(fs.readFileSync(prev, 'utf8'), 'precious-backup\n');

    // Removing lock lets next append rotate cleanly and remove the lock file
    fs.unlinkSync(lock);
    appendEvent(dir, { v: 1, ts: 2, kind: 'session', conv: 'c2' });
    assert.ok(fs.statSync(prev).size >= ROTATE_BYTES);
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('toEvent preserves modelName (ignoring auto), toolCall.id, stepIdx, cwd, and fullyIdle', () => {
  const ev = toEvent(
    {
      hookEventName: 'PreToolUse',
      conversationId: 'c1',
      modelName: 'gemini-4-neon-xhigh',
      cwd: 'f:/repo',
      stepIdx: 12,
      toolCall: { id: 'toolu_42', name: 'run_command', args: { CommandLine: 'npm test' } },
    },
    100
  );
  assert.equal(ev.model, 'gemini-4-neon-xhigh');
  assert.equal(ev.callId, 'toolu_42');
  assert.equal(ev.stepIdx, 12);
  assert.equal(ev.cwd, 'f:/repo');

  const autoEv = toEvent(
    {
      hookEventName: 'Stop',
      conversationId: 'c1',
      modelName: 'auto',
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: true,
    },
    101
  );
  assert.equal('model' in autoEv, false);
  assert.equal(autoEv.fullyIdle, true);
});



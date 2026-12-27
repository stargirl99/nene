import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createRemoteRelay,
  formatRemoteSetupSnippet,
  MAX_REMOTE_BODY_BYTES,
  sanitizeRemoteEvent,
} from '../server/remote-relay.mjs';
import { sanitizePrefsForStream } from '../overlay/stream-sanitize.mjs';
import { pickSafePrefs } from '../server/state.mjs';

test('createRemoteRelay enforces loopback auth, body cap, redaction, and writes remote events', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-relay-'));
  const received = [];
  const relay = createRemoteRelay({
    dataDir: tmpDir,
    port: 0,
    token: 'secret-relay-token-123',
    onEvent: (ev) => received.push(ev),
  });

  try {
    const status = await relay.start();
    assert.equal(status.running, true);
    assert.equal(status.host, '127.0.0.1');
    assert.ok(status.port > 0);
    const base = `http://127.0.0.1:${status.port}`;

    // Unauthenticated requests must be rejected with 401.
    const unauth = await fetch(`${base}/health`);
    assert.equal(unauth.status, 401);

    const wrongTok = await fetch(`${base}/event`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer wrong-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind: 'invoke', conv: 'c1' }),
    });
    assert.equal(wrongTok.status, 401);

    // Health succeeds with valid bearer token.
    const health = await fetch(`${base}/health`, {
      headers: { Authorization: 'Bearer secret-relay-token-123' },
    });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    // Invalid schema returns 400.
    const bad = await fetch(`${base}/event`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-relay-token-123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind: 'care', care: { action: 'feed' } }),
    });
    assert.equal(bad.status, 400);

    // Oversized body returns 413.
    const huge = await fetch(`${base}/event`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-relay-token-123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind: 'invoke', prompt: 'x'.repeat(MAX_REMOTE_BODY_BYTES + 2048) }),
    });
    assert.equal(huge.status, 413);

    // Valid remote tool event is accepted, redacted, tagged remote, and written to events.jsonl.
    const okResp = await fetch(`${base}/event`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-relay-token-123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'tool_pre',
        conv: 'remote-conv-99',
        ws: '/home/haven/summers_haven',
        tool: 'run_command',
        remoteHost: 'haven',
        args: { CommandLine: 'API_KEY=supersecret999 npm test' },
      }),
    });
    assert.equal(okResp.status, 200);
    assert.equal(received.length, 1);
    assert.equal(received[0].remote, true);
    assert.equal(received[0].remoteSource, 'relay');
    assert.equal(received[0].remoteHost, 'haven');
    assert.ok(!JSON.stringify(received[0]).includes('supersecret999'));

    const logged = fs.readFileSync(path.join(tmpDir, 'events.jsonl'), 'utf8');
    assert.ok(logged.includes('remote-conv-99'));
    assert.ok(!logged.includes('supersecret999'));
  } finally {
    await relay.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('remoteRelayToken is never leaked into stream or side-pane safe prefs and setup snippet formats cleanly', () => {
  const snippet = formatRemoteSetupSnippet({ port: 18765, token: 'abc123' });
  assert.match(snippet, /ssh -R 18765:127\.0\.0\.1:18765/);
  assert.match(snippet, /MUKA_REMOTE_URL="http:\/\/127\.0\.0\.1:18765\/event"/);
  assert.match(snippet, /MUKA_REMOTE_TOKEN="abc123"/);

  const rawPrefs = {
    remoteRelayEnabled: true,
    remoteRelayPort: 18765,
    remoteRelayToken: 'do-not-leak-token',
    focusMode: false,
  };
  const streamSafe = sanitizePrefsForStream(rawPrefs);
  assert.equal('remoteRelayToken' in streamSafe, false);
  const paneSafe = pickSafePrefs(rawPrefs);
  assert.equal('remoteRelayToken' in paneSafe, false);

  const ev = sanitizeRemoteEvent({ hookEventName: 'PreInvocation', conversationId: 'c2', remoteHost: 'cloud-1' });
  assert.equal(ev?.kind, 'invoke');
  assert.equal(ev?.remote, true);
  assert.equal(ev?.remoteHost, 'cloud-1');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createFloatServer,
  isAllowedLoopbackRequest,
  readJsonBody,
} from '../scripts/float-window.mjs';

test('isAllowedLoopbackRequest enforces loopback Host and Origin checks', () => {
  assert.equal(isAllowedLoopbackRequest({ host: '127.0.0.1:4567', origin: 'http://127.0.0.1:4567' }, 4567), true);
  assert.equal(isAllowedLoopbackRequest({ host: 'localhost:4567', origin: 'http://localhost:4567' }, 4567), true);
  assert.equal(isAllowedLoopbackRequest({ host: '127.0.0.1:4567' }, 4567), true);
  assert.equal(isAllowedLoopbackRequest({ host: '127.0.0.1:4567', origin: 'https://evil.example' }, 4567), false);
  assert.equal(isAllowedLoopbackRequest({ host: '127.0.0.1:4567', origin: 'http://127.0.0.1:9999' }, 4567), false);
  assert.equal(isAllowedLoopbackRequest({ host: 'evil.example:4567' }, 4567), false);
  assert.equal(isAllowedLoopbackRequest({ host: '127.0.0.1:4567', 'sec-fetch-site': 'cross-site' }, 4567), false);
});

test('readJsonBody rejects oversized payloads and premature close without hanging', async () => {
  const bigReq = new EventEmitter();
  let destroyed = false;
  bigReq.destroy = () => {
    destroyed = true;
    bigReq.emit('close');
  };
  const bigPromise = readJsonBody(bigReq, 32);
  bigReq.emit('data', Buffer.alloc(64, 'a'));
  await assert.rejects(bigPromise, /body too large/);
  assert.equal(destroyed, true);

  const closedReq = new EventEmitter();
  closedReq.destroy = () => {};
  const closedPromise = readJsonBody(closedReq, 1024);
  closedReq.emit('close');
  await assert.rejects(closedPromise, /connection closed/);
});

function httpRequest(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        let out = '';
        res.on('data', (c) => {
          out += c;
        });
        res.on('end', () => resolve({ status: res.statusCode, body: out }));
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('createFloatServer rejects cross-origin POST, oversized bodies, and handles missing HTML with 500 JSON', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-float-'));
  let openedTarget = null;
  const server = createFloatServer({
    dataDir,
    htmlPath: path.join(dataDir, 'missing-app.html'),
    openFile: async (target) => {
      openedTarget = target;
      return { ok: true, filePath: target.filePath, line: 1 };
    },
    applyWin32Window: () => {},
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // Missing dist/app.html returns 500 JSON instead of unhandled exception
    const missingHtml = await httpRequest(port, 'GET', '/');
    assert.equal(missingHtml.status, 500);
    assert.equal(JSON.parse(missingHtml.body).ok, false);

    // Cross-origin POST /api/open-file is rejected with 403
    const evilPost = await httpRequest(
      port,
      'POST',
      '/api/open-file',
      {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      JSON.stringify({ filePath: 'C:\\Windows\\win.ini' })
    );
    assert.equal(evilPost.status, 403);
    assert.equal(openedTarget, null);

    // Same-origin POST /api/open-file succeeds
    const goodPost = await httpRequest(
      port,
      'POST',
      '/api/open-file',
      {
        Origin: `http://127.0.0.1:${port}`,
        'Content-Type': 'application/json',
      },
      JSON.stringify({ filePath: 'demo.ts', line: 5 })
    );
    assert.equal(goodPost.status, 200);
    assert.equal(JSON.parse(goodPost.body).ok, true);
    assert.equal(openedTarget.filePath, 'demo.ts');

    // Oversized body rejects cleanly (413 or connection reset) without hanging
    const huge = JSON.stringify({ target: 'nene', pad: 'x'.repeat(40_000) });
    let hugeStatus = 0;
    try {
      const res = await httpRequest(
        port,
        'POST',
        '/api/pet',
        {
          Origin: `http://127.0.0.1:${port}`,
          'Content-Type': 'application/json',
        },
        huge
      );
      hugeStatus = res.status;
    } catch (err) {
      assert.ok(err.code === 'ECONNRESET' || err.code === 'EPIPE');
      hugeStatus = 413;
    }
    assert.equal(hugeStatus, 413);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('createFloatServer /api/state hydrates commands from transcript and attaches saved outfit', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-float-hydrate-'));
  const transcriptPath = path.join(dataDir, 'transcript.jsonl');
  const cmdTs = Date.parse('2026-04-12T10:00:05.000Z');
  fs.writeFileSync(
    transcriptPath,
    JSON.stringify({
      type: 'GENERIC',
      created_at: '2026-04-12T10:00:06.000Z',
      content: 'Command exited with code 0.\n\nCommand output:\nhello from transcript\n',
    }) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(dataDir, 'events.jsonl'),
    [
      JSON.stringify({ v: 1, ts: cmdTs - 100, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'run check', transcript: transcriptPath }),
      JSON.stringify({ v: 1, ts: cmdTs, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'echo hi' }, transcript: transcriptPath }),
      JSON.stringify({ v: 1, ts: cmdTs + 1000, kind: 'tool_post', conv: 'c1', tool: 'run_command', transcript: transcriptPath }),
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(dataDir, 'overlay-prefs.json'),
    JSON.stringify({ outfit: { head: 'beanie', neck: 'scarf', muka: 'bowtie', hoodie: 'hoodie-sage' } }),
    'utf8'
  );

  const server = createFloatServer({
    dataDir,
    htmlPath: path.join(dataDir, 'missing.html'),
    applyWin32Window: () => {},
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await httpRequest(port, 'GET', '/api/state');
    assert.equal(res.status, 200);
    const snap = JSON.parse(res.body);
    assert.equal(snap.outfit?.head, 'beanie');
    assert.equal(snap.outfit?.hoodie, 'hoodie-sage');
    assert.equal(snap.commands?.length, 1);
    assert.equal(snap.commands[0].exitCode, 0);
    assert.equal(snap.commands[0].output, 'hello from transcript');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

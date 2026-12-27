import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createFloatServer,
  findBrowser,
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

test('createFloatServer exposes /api/prefs, /api/buy, /api/notes, diary range/recap, and command error enrichment', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-float-p4-'));
  const ws = path.join(dataDir, 'proj');
  const nowTs = new Date(2026, 11, 25, 14, 0, 0).getTime();

  fs.writeFileSync(
    path.join(dataDir, 'events.jsonl'),
    [
      JSON.stringify({ v: 1, ts: nowTs, kind: 'invoke', conv: 'c1', inv: 0, prompt: 'test', ws }),
      JSON.stringify({ v: 1, ts: nowTs + 100, kind: 'tool_pre', conv: 'c1', tool: 'run_command', args: { CommandLine: 'npm test' }, ws }),
      JSON.stringify({
        v: 1,
        ts: nowTs + 200,
        kind: 'tool_post',
        conv: 'c1',
        tool: 'run_command',
        error: `TypeError: boom\n    at run (${ws}\\src\\app.ts:18:4)`,
        ws,
      }),
    ].join('\n') + '\n',
    'utf8'
  );
  // Seed enough stars to purchase a shopOnly paper theme
  fs.writeFileSync(
    path.join(dataDir, 'pet-state.json'),
    JSON.stringify({ cursor: 0, state: { stats: { stars: 300, level: 1, ownedItems: [] } } }),
    'utf8'
  );

  const server = createFloatServer({
    dataDir,
    htmlPath: path.join(dataDir, 'missing.html'),
    applyWin32Window: () => {},
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const sameOrigin = {
    Origin: `http://127.0.0.1:${port}`,
    'Content-Type': 'application/json',
  };

  try {
    // /api/state attaches safe prefs and errorLoc/errorDigest on failed command
    const stateRes = await httpRequest(port, 'GET', '/api/state');
    const snap = JSON.parse(stateRes.body);
    assert.equal(snap.prefs?.narration, 'dev');
    assert.equal(snap.prefs?.paperTheme, 'default');
    assert.equal(snap.commands[0].errorDigest, 'type mismatch or undefined value');
    assert.equal(snap.commands[0].errorLoc?.line, 18);

    // /api/turn enriches failed turn step
    const turnRes = await httpRequest(port, 'GET', '/api/turn');
    const turn = JSON.parse(turnRes.body);
    const errStep = turn.steps.find((st) => st.error);
    assert.ok(errStep, 'expected failed turn step');
    assert.equal(errStep.errorDigest, 'type mismatch or undefined value');
    assert.equal(errStep.errorLoc?.line, 18);

    // Locked theme cannot be equipped via /api/prefs before buying
    const lockedPrefsRes = await httpRequest(port, 'POST', '/api/prefs', sameOrigin, JSON.stringify({ paperTheme: 'matcha' }));
    assert.equal(JSON.parse(lockedPrefsRes.body).prefs.paperTheme, 'default');

    // Buy theme-matcha via /api/buy (180 stars), then equip via /api/prefs
    const buyRes = await httpRequest(port, 'POST', '/api/buy', sameOrigin, JSON.stringify({ itemId: 'theme-matcha' }));
    const afterBuy = JSON.parse(buyRes.body);
    assert.ok(afterBuy.stats.ownedItems.includes('theme-matcha'));

    const prefsRes = await httpRequest(
      port,
      'POST',
      '/api/prefs',
      sameOrigin,
      JSON.stringify({ paperTheme: 'matcha', focusMode: true, narration: 'cozy', sprintPreset: 50 })
    );
    const afterPrefs = JSON.parse(prefsRes.body);
    assert.equal(afterPrefs.prefs.paperTheme, 'matcha');
    assert.equal(afterPrefs.prefs.focusMode, true);
    assert.equal(afterPrefs.prefs.narration, 'cozy');
    assert.equal(afterPrefs.prefs.sprintPreset, 50);

    const getPrefsRes = await httpRequest(port, 'GET', '/api/prefs');
    assert.equal(JSON.parse(getPrefsRes.body).paperTheme, 'matcha');

    // /api/notes add -> toggle -> remove
    const addNoteRes = await httpRequest(port, 'POST', '/api/notes', sameOrigin, JSON.stringify({ action: 'add', text: 'ship phase 4' }));
    const afterAdd = JSON.parse(addNoteRes.body);
    assert.equal(afterAdd.notes.length, 1);
    const noteId = afterAdd.notes[0].id;

    const toggleRes = await httpRequest(port, 'POST', '/api/notes', sameOrigin, JSON.stringify({ action: 'toggle', id: noteId }));
    assert.equal(JSON.parse(toggleRes.body).notes[0].done, true);

    const removeRes = await httpRequest(port, 'POST', '/api/notes', sameOrigin, JSON.stringify({ action: 'remove', id: noteId }));
    assert.equal(JSON.parse(removeRes.body).notes.length, 0);

    // /api/diary exposes 7-day range and recap
    const diaryRes = await httpRequest(port, 'GET', '/api/diary');
    const diary = JSON.parse(diaryRes.body);
    assert.equal(diary.range?.days?.length, 7);
    assert.equal(typeof diary.recap, 'string');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('createFloatServer exposes GET /api/agent-detail and hydrates swarm + usage telemetry', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-float-agent-'));
  const brainRoot = path.join(dataDir, 'brain');
  const coordConv = 'coord-conv-1';
  const workerConv = 'worker-conv-1';
  const coordSys = path.join(brainRoot, coordConv, '.system_generated');
  const workerLogs = path.join(brainRoot, workerConv, '.system_generated', 'logs');
  fs.mkdirSync(path.join(coordSys, 'swarm'), { recursive: true });
  fs.mkdirSync(path.join(coordSys, 'logs'), { recursive: true });
  fs.mkdirSync(workerLogs, { recursive: true });

  const coordTranscript = path.join(coordSys, 'logs', 'transcript.jsonl');
  fs.writeFileSync(coordTranscript, '', 'utf8');
  fs.writeFileSync(
    path.join(coordSys, 'swarm', 'members.json'),
    JSON.stringify({
      members: {
        'core-arch': {
          conversation_id: workerConv,
          role: 'worker',
          wake_mode: 'working',
          created_at: new Date().toISOString(),
        },
      },
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(workerLogs, 'transcript.jsonl'),
    [
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        created_at: new Date().toISOString(),
        model: 'gemini-4-neon',
        input_tokens: 10000,
        cache_read_tokens: 5000,
        output_tokens: 400,
        thinking: 'inspecting swarm watcher cache',
        tool_calls: [{ name: 'edit_file', arguments: { Path: 'server/swarm-watcher.mjs' } }],
      }),
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(dataDir, 'events.jsonl'),
    JSON.stringify({ v: 1, ts: Date.now(), kind: 'invoke', conv: coordConv, inv: 0, prompt: 'check', transcript: coordTranscript }) + '\n',
    'utf8'
  );

  const server = createFloatServer({
    dataDir,
    brainRoots: [brainRoot],
    htmlPath: path.join(dataDir, 'missing.html'),
    applyWin32Window: () => {},
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // Missing id -> 400
    const badRes = await httpRequest(port, 'GET', '/api/agent-detail');
    assert.equal(badRes.status, 400);

    // Valid id -> 200 with worker label, tokens, and recentSteps
    const okRes = await httpRequest(port, 'GET', `/api/agent-detail?id=${encodeURIComponent(workerConv)}`);
    assert.equal(okRes.status, 200);
    const detail = JSON.parse(okRes.body);
    assert.equal(detail.id, workerConv);
    assert.equal(detail.label, 'core-arch');
    assert.ok(detail.tokens.input >= 10000);
    assert.ok(Array.isArray(detail.recentSteps) && detail.recentSteps.length >= 1);

    // /api/state passes full hydrateSnapshot opts so swarm + usage telemetry are populated
    const stateRes = await httpRequest(port, 'GET', '/api/state');
    assert.equal(stateRes.status, 200);
    const snap = JSON.parse(stateRes.body);
    assert.equal(snap.swarm?.active, true);
    assert.equal(snap.knownAgents?.some((a) => a.id === workerConv), true);
    assert.ok(snap.usage && typeof snap.usage.daily?.costUsd === 'number');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('findBrowser locates Chromium/Edge/Brave across Windows, macOS, and Linux', () => {
  // Windows
  const winEdge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  assert.equal(
    findBrowser({
      platform: 'win32',
      env: { 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramFiles: 'C:\\Program Files' },
      existsSync: (p) => p === winEdge,
    }),
    winEdge
  );
  assert.equal(
    findBrowser({ platform: 'win32', env: {}, existsSync: () => false }),
    ''
  );

  // macOS /Applications and ~/Applications
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  assert.equal(
    findBrowser({
      platform: 'darwin',
      env: { HOME: '/Users/alice' },
      existsSync: (p) => p === macChrome,
    }),
    macChrome
  );
  const macUserBrave = '/Users/alice/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
  assert.equal(
    findBrowser({
      platform: 'darwin',
      env: { HOME: '/Users/alice' },
      existsSync: (p) => p === macUserBrave,
    }),
    macUserBrave
  );
  const macEdge = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
  assert.equal(
    findBrowser({
      platform: 'darwin',
      env: { HOME: '/Users/alice' },
      existsSync: (p) => p === macEdge,
    }),
    macEdge
  );
  assert.equal(
    findBrowser({ platform: 'darwin', env: { HOME: '/Users/alice' }, existsSync: () => false }),
    ''
  );

  // Linux PATH and standard directories
  const linuxChrome = '/usr/local/bin/google-chrome';
  assert.equal(
    findBrowser({
      platform: 'linux',
      env: { PATH: '/usr/local/bin:/usr/bin' },
      existsSync: (p) => p === linuxChrome,
    }),
    linuxChrome
  );
  const snapChromium = '/snap/bin/chromium';
  assert.equal(
    findBrowser({
      platform: 'linux',
      env: { PATH: '' },
      existsSync: (p) => p === snapChromium,
    }),
    snapChromium
  );
  assert.equal(
    findBrowser({ platform: 'linux', env: { PATH: '/usr/bin' }, existsSync: () => false }),
    ''
  );
});

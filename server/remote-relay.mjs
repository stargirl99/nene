import crypto from 'node:crypto';
import http from 'node:http';
import { appendEvent, toEvent } from './events.mjs';
import { redactText } from './redact.mjs';

export const DEFAULT_REMOTE_RELAY_PORT = 18765;
export const MAX_REMOTE_BODY_BYTES = 32 * 1024;
const ALLOWED_EVENT_KINDS = new Set(['session', 'invoke', 'tool_pre', 'tool_post', 'stop']);

export function generateRemoteRelayToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function normalizeRelayPort(port) {
  const n = Math.floor(Number(port));
  if (!Number.isFinite(n) || n < 1024 || n > 65535) return DEFAULT_REMOTE_RELAY_PORT;
  return n;
}

export function formatRemoteSetupSnippet({ port = DEFAULT_REMOTE_RELAY_PORT, token = '' } = {}) {
  const safePort = normalizeRelayPort(port);
  const safeToken = typeof token === 'string' ? token.trim() : '';
  return [
    `# 1) Tunnel from your local machine when connecting over SSH:`,
    `ssh -R ${safePort}:127.0.0.1:${safePort} <user>@<host>`,
    `# 2) Export in your remote shell / Antigravity remote env:`,
    `export MUKA_REMOTE_URL="http://127.0.0.1:${safePort}/event"`,
    `export MUKA_REMOTE_TOKEN="${safeToken}"`,
  ].join('\n');
}

function constantTimeTokenEquals(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeRemoteEvent(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  // Accept either a raw Antigravity hook payload (hookEventName) or an already-shaped event (kind).
  let ev = null;
  if (typeof raw.hookEventName === 'string' && raw.hookEventName.trim()) {
    ev = toEvent(raw, now);
  } else if (typeof raw.kind === 'string' && ALLOWED_EVENT_KINDS.has(raw.kind)) {
    ev = {
      v: 1,
      ts: typeof raw.ts === 'number' && Number.isFinite(raw.ts) ? Math.floor(raw.ts) : now,
      kind: raw.kind,
      conv: typeof raw.conv === 'string' ? raw.conv.trim().slice(0, 80) : '',
    };
    if (typeof raw.ws === 'string' && raw.ws.trim()) {
      ev.ws = raw.ws.trim().slice(0, 512);
    }
    if (typeof raw.prompt === 'string' && raw.prompt.trim()) {
      ev.prompt = redactText(raw.prompt.trim()).slice(0, 160);
    }
    if (typeof raw.model === 'string' && raw.model.trim()) {
      ev.model = raw.model.trim().slice(0, 64);
    }
    if (typeof raw.cwd === 'string' && raw.cwd.trim()) {
      ev.cwd = raw.cwd.trim().slice(0, 512);
    }
    if (typeof raw.stepIdx === 'number' && Number.isFinite(raw.stepIdx)) {
      ev.stepIdx = Math.floor(raw.stepIdx);
    }
    if (ev.kind === 'invoke') {
      ev.inv = Math.max(0, Math.floor(Number(raw.inv || 0)));
    } else if (ev.kind === 'tool_pre' || ev.kind === 'tool_post') {
      if (typeof raw.tool === 'string' && raw.tool.trim()) {
        ev.tool = raw.tool.trim().slice(0, 80);
      }
      if (typeof raw.callId === 'string' && raw.callId.trim()) {
        ev.callId = raw.callId.trim().slice(0, 80);
      }
      if (raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args)) {
        const mapped = toEvent(
          {
            hookEventName: ev.kind === 'tool_pre' ? 'PreToolUse' : 'PostToolUse',
            conversationId: ev.conv,
            toolCall: { name: ev.tool || 'tool', args: raw.args },
            error: typeof raw.error === 'string' ? raw.error : undefined,
          },
          ev.ts
        );
        if (mapped?.args) ev.args = mapped.args;
        if (mapped?.error) ev.error = mapped.error;
      } else if (ev.kind === 'tool_post' && typeof raw.error === 'string' && raw.error.trim()) {
        ev.error = redactText(raw.error.trim()).slice(0, 1024);
      }
    } else if (ev.kind === 'stop') {
      if (typeof raw.reason === 'string' && raw.reason.trim()) {
        ev.reason = raw.reason.trim().slice(0, 48);
      }
      if (typeof raw.error === 'string' && raw.error.trim()) {
        ev.error = redactText(raw.error.trim()).slice(0, 1024);
      }
      if (typeof raw.fullyIdle === 'boolean') {
        ev.fullyIdle = raw.fullyIdle;
      }
    }
  }

  if (!ev) return null;
  ev.remote = true;
  ev.remoteSource = 'relay';
  const host = typeof raw.remoteHost === 'string' ? redactText(raw.remoteHost.trim()).slice(0, 64) : '';
  if (host) ev.remoteHost = host;
  return ev;
}

function readBoundedBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    let overflowed = false;
    req.on('data', (chunk) => {
      if (overflowed) return;
      total += chunk.length;
      if (total > maxBytes) {
        overflowed = true;
        chunks.length = 0;
        if (!settled) {
          settled = true;
          reject(Object.assign(new Error('payload too large'), { statusCode: 413 }));
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export function createRemoteRelay({
  dataDir = '',
  port = DEFAULT_REMOTE_RELAY_PORT,
  token = '',
  onEvent = null,
  onError = null,
} = {}) {
  const bindPort = port === 0 ? 0 : normalizeRelayPort(port);
  const authToken = typeof token === 'string' && token.trim() ? token.trim() : generateRemoteRelayToken();
  let server = null;
  let listeningPort = 0;
  let receivedCount = 0;
  let lastReceivedAt = 0;
  let lastHost = '';

  function sendJson(res, status, obj, closeConn = false) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      ...(closeConn ? { Connection: 'close' } : {}),
    });
    res.end(body);
  }

  async function handleRequest(req, res) {
    const authHeader = String(req.headers?.authorization || '');
    const supplied = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!constantTimeTokenEquals(supplied, authToken)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }

    const urlPath = String(req.url || '').split('?')[0];
    if (req.method === 'GET' && urlPath === '/health') {
      sendJson(res, 200, { ok: true, receivedCount, lastReceivedAt, lastHost });
      return;
    }

    if (req.method !== 'POST' || urlPath !== '/event') {
      sendJson(res, 404, { ok: false, error: 'not found' });
      return;
    }

    let rawText = '';
    try {
      rawText = await readBoundedBody(req, MAX_REMOTE_BODY_BYTES);
    } catch (err) {
      const code = err?.statusCode === 413 ? 413 : 400;
      sendJson(res, code, { ok: false, error: code === 413 ? 'payload too large' : 'bad request' }, code === 413);
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      sendJson(res, 400, { ok: false, error: 'invalid json' });
      return;
    }

    const ev = sanitizeRemoteEvent(parsed, Date.now());
    if (!ev) {
      sendJson(res, 400, { ok: false, error: 'invalid event payload' });
      return;
    }

    if (dataDir) {
      try {
        appendEvent(dataDir, ev);
      } catch {
        // fail open
      }
    }
    receivedCount += 1;
    lastReceivedAt = ev.ts;
    if (ev.remoteHost) lastHost = ev.remoteHost;
    if (typeof onEvent === 'function') {
      try {
        onEvent(ev);
      } catch {
        // ignore listener failure
      }
    }
    sendJson(res, 200, { ok: true });
  }

  return {
    start() {
      if (server) return Promise.resolve(this.getStatus());
      return new Promise((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          void handleRequest(req, res);
        });
        srv.on('error', (err) => {
          if (typeof onError === 'function') onError(err);
          if (!listeningPort) reject(err);
        });
        // Bind strictly to loopback so remote machines must use an explicit SSH tunnel.
        srv.listen(bindPort, '127.0.0.1', () => {
          const addr = srv.address();
          listeningPort = typeof addr === 'object' && addr ? addr.port : bindPort;
          server = srv;
          resolve(this.getStatus());
        });
      });
    },
    stop() {
      if (!server) return Promise.resolve();
      const srv = server;
      server = null;
      listeningPort = 0;
      return new Promise((resolve) => {
        try {
          srv.close(() => resolve());
        } catch {
          resolve();
        }
      });
    },
    getStatus() {
      return {
        running: Boolean(server),
        host: '127.0.0.1',
        port: listeningPort || bindPort,
        token: authToken,
        receivedCount,
        lastReceivedAt,
        lastHost,
      };
    },
  };
}

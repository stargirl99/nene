import fs from 'node:fs';
import { appendEvent } from './events.mjs';
import { redact } from './redact.mjs';

const REMOTE_SCHEME_RE = /^(?:vscode-remote|antigravity-remote|ssh|remote):\/\/([^/]+)(\/.*)?$/i;
const REMOTE_AUTH_PREFIX_RE = /^(ssh-remote|wsl|dev-container|attached-container|codespaces|tunnel|cloud|remote)\+([^/]+)(?:(\/.*))?$/i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const UNC_PATH_RE = /^\\\\[^\\]+\\/;

function cleanSegment(raw) {
  const s = String(raw || '').trim().replace(/^\/+|\/+$/g, '');
  if (!s) return '';
  const parts = s.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function decodeSafe(val) {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export function parseRemoteWorkspace(ws, opts = {}) {
  const platform = opts.platform || process.platform;
  const raw = typeof ws === 'string' ? ws.trim() : '';
  if (!raw) {
    return {
      isRemote: Boolean(opts.forceRemote),
      kind: opts.forceRemote ? 'remote' : 'local',
      host: typeof opts.remoteHost === 'string' ? redact(opts.remoteHost.trim()).text.slice(0, 48) : '',
      remotePath: '',
      projectName: '',
    };
  }

  const schemeMatch = raw.match(REMOTE_SCHEME_RE);
  if (schemeMatch) {
    const auth = decodeSafe(schemeMatch[1] || '');
    const pathPart = decodeSafe(schemeMatch[2] || '');
    const authMatch = auth.match(REMOTE_AUTH_PREFIX_RE);
    const kind = authMatch ? authMatch[1].toLowerCase() : 'remote';
    const host = redact((authMatch ? authMatch[2] : auth).split('@').pop() || '').text.slice(0, 48);
    const projectName = redact(cleanSegment(pathPart) || host || 'remote').text.slice(0, 48);
    return {
      isRemote: true,
      kind,
      host,
      remotePath: pathPart || '/',
      projectName,
    };
  }

  const prefixMatch = raw.match(REMOTE_AUTH_PREFIX_RE);
  if (prefixMatch) {
    const kind = prefixMatch[1].toLowerCase();
    const host = redact(decodeSafe(prefixMatch[2] || '').split('@').pop() || '').text.slice(0, 48);
    const pathPart = decodeSafe(prefixMatch[3] || '');
    const projectName = redact(cleanSegment(pathPart) || host || 'remote').text.slice(0, 48);
    return {
      isRemote: true,
      kind,
      host,
      remotePath: pathPart || '/',
      projectName,
    };
  }

  // On Windows, a POSIX absolute path (/home/user/repo) that does not exist locally indicates a remote Linux workspace.
  const looksPosixOnWin =
    platform === 'win32' &&
    raw.startsWith('/') &&
    !raw.startsWith('//') &&
    !WINDOWS_DRIVE_RE.test(raw) &&
    !UNC_PATH_RE.test(raw);
  if (looksPosixOnWin || opts.forceRemote) {
    const host = typeof opts.remoteHost === 'string' ? redact(opts.remoteHost.trim()).text.slice(0, 48) : '';
    const projectName = redact(cleanSegment(raw) || host || 'remote').text.slice(0, 48);
    return {
      isRemote: true,
      kind: looksPosixOnWin ? 'remote-posix' : 'remote',
      host,
      remotePath: raw,
      projectName,
    };
  }

  return {
    isRemote: false,
    kind: 'local',
    host: '',
    remotePath: '',
    projectName: redact(cleanSegment(raw)).text.slice(0, 48),
  };
}

export function isRemoteWorkspacePath(ws, opts = {}) {
  return parseRemoteWorkspace(ws, opts).isRemote;
}

export function canAccessLocalWorkspace(ws, opts = {}) {
  if (!ws || typeof ws !== 'string') return false;
  if (isRemoteWorkspacePath(ws, opts)) return false;
  try {
    return fs.existsSync(ws);
  } catch {
    return false;
  }
}

export function createRemoteConversationPoller({
  dataDir = '',
  env = process.env,
  fetchFn = globalThis.fetch,
  pollMs = 2500,
  localHookGraceMs = 8000,
  getLastLocalEventAt = null,
  onEvent = null,
  nowFn = Date.now,
} = {}) {
  const address = typeof env?.ANTIGRAVITY_LS_ADDRESS === 'string' ? env.ANTIGRAVITY_LS_ADDRESS.trim() : '';
  const csrfToken = typeof env?.ANTIGRAVITY_CSRF_TOKEN === 'string' ? env.ANTIGRAVITY_CSRF_TOKEN.trim() : '';
  const enabled = Boolean(address && csrfToken && typeof fetchFn === 'function');

  let timer = null;
  let stopped = false;
  let inFlight = false;
  const activeRemoteIds = new Map();

  function emit(ev) {
    if (dataDir) {
      try {
        appendEvent(dataDir, ev);
      } catch {
        // fail open
      }
    }
    if (typeof onEvent === 'function') {
      try {
        onEvent(ev);
      } catch {
        // ignore callback errors
      }
    }
  }

  async function pollOnce() {
    if (!enabled || stopped || inFlight) return [];
    inFlight = true;
    const emitted = [];
    try {
      const url = `http://${address}/product.v1.ConversationService/ListConversations`;
      const resp = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': csrfToken,
        },
        body: JSON.stringify({ pageSize: 12, includeArchived: false }),
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(2000)
          : undefined,
      });
      if (!resp || !resp.ok) return emitted;
      const data = await resp.json();
      const convs = Array.isArray(data?.conversations) ? data.conversations : [];
      const now = nowFn();
      const lastLocalAt = typeof getLastLocalEventAt === 'function' ? Number(getLastLocalEventAt()) || 0 : 0;
      const localActiveRecently = lastLocalAt > 0 && now - lastLocalAt < localHookGraceMs;

      const currentlyRunning = new Set();
      for (const c of convs) {
        if (!c || typeof c.id !== 'string' || !c.id) continue;
        const runState = String(c?.state?.runState || '');
        const isRunning = runState === 'RUN_STATE_RUNNING';
        const isCancelling = runState === 'RUN_STATE_CANCELLING';
        const envId = String(c?.metadata?.environmentId || '').trim();
        const title = redact(String(c?.annotations?.title || c?.state?.summary || '')).text.slice(0, 120);

        if (isRunning) {
          currentlyRunning.add(c.id);
          // Skip synthesizing when local hooks are already streaming events for this turn.
          if (localActiveRecently && !activeRemoteIds.has(c.id)) continue;

          const prev = activeRemoteIds.get(c.id);
          if (!prev) {
            const ev = {
              v: 1,
              ts: now,
              kind: 'invoke',
              conv: c.id,
              inv: 0,
              prompt: title || 'remote task running',
              remote: true,
              remoteSource: 'api',
              remoteHost: envId || 'cloud',
            };
            activeRemoteIds.set(c.id, { startedAt: now, lastPulseAt: now, envId, title });
            emit(ev);
            emitted.push(ev);
          } else if (now - prev.lastPulseAt >= 35_000) {
            // Keep remote turn alive across long cloud runs past the 95s idle guard.
            const ev = {
              v: 1,
              ts: now,
              kind: 'invoke',
              conv: c.id,
              inv: 1,
              prompt: title || prev.title || 'remote task running',
              remote: true,
              remoteSource: 'api',
              remoteHost: envId || prev.envId || 'cloud',
            };
            prev.lastPulseAt = now;
            emit(ev);
            emitted.push(ev);
          }
        } else if (activeRemoteIds.has(c.id)) {
          const prev = activeRemoteIds.get(c.id);
          activeRemoteIds.delete(c.id);
          const ev = {
            v: 1,
            ts: now,
            kind: 'stop',
            conv: c.id,
            reason: isCancelling ? 'USER_CANCELED' : 'NO_TOOL_CALL',
            fullyIdle: true,
            remote: true,
            remoteSource: 'api',
            remoteHost: envId || prev?.envId || 'cloud',
          };
          emit(ev);
          emitted.push(ev);
        }
      }

      // Close out tracked remote conversations that dropped out of the top-12 running set.
      for (const [id, prev] of Array.from(activeRemoteIds.entries())) {
        if (currentlyRunning.has(id)) continue;
        activeRemoteIds.delete(id);
        const ev = {
          v: 1,
          ts: now,
          kind: 'stop',
          conv: id,
          reason: 'NO_TOOL_CALL',
          fullyIdle: true,
          remote: true,
          remoteSource: 'api',
          remoteHost: prev?.envId || 'cloud',
        };
        emit(ev);
        emitted.push(ev);
      }
    } catch {
      // fail open on transient LS restarts or unreachable port
    } finally {
      inFlight = false;
    }
    return emitted;
  }

  return {
    enabled,
    start() {
      if (!enabled || timer || stopped) return false;
      timer = setInterval(() => {
        void pollOnce();
      }, Math.max(1000, pollMs));
      timer.unref?.();
      return true;
    },
    stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    pollOnce,
  };
}

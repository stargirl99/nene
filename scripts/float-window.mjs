import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveEffectiveAppearance } from '../ui-shared/appearance.mjs';
import { loadPrefs, savePrefs } from '../overlay/prefs.mjs';
import { getDiaryEntry } from '../server/diary.mjs';
import { appendEvent } from '../server/events.mjs';
import { openFileInEditorAsync } from '../server/open-file.mjs';
import {
  deriveSnapshot,
  enrichTurnSteps,
  hydrateSnapshot,
  loadSnapshot,
  pickSafePrefs,
  resolveDataDir,
  sanitizePrefsPatch,
} from '../server/state.mjs';
import { readAgentDetail } from '../server/swarm-watcher.mjs';
import { applyUpdate, checkForUpdates, getInitialUpdateStatus } from '../server/updater.mjs';
import { readRecentEvents, turnSteps } from '../server/turn.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const defaultHtmlPath = path.join(root, 'dist', 'app.html');
const MAX_BODY_BYTES = 32768;

let win32Proc = null;
let queuedWin32Params = null;

function applyWin32Window({ pinned, width, height }) {
  if (process.platform !== 'win32') return;

  if (win32Proc) {
    queuedWin32Params = {
      pinned: pinned !== undefined ? pinned : queuedWin32Params?.pinned,
      width: Number.isFinite(width) ? width : queuedWin32Params?.width,
      height: Number.isFinite(height) ? height : queuedWin32Params?.height,
    };
    return;
  }

  const pinFlag = pinned === undefined ? -1 : pinned ? 1 : 0;
  const w = Number.isFinite(width) ? Math.round(width) : 0;
  const h = Number.isFinite(height) ? Math.round(height) : 0;

  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class MukaWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  public static IntPtr FindByTitle(string needle) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256);
      GetWindowText(h, sb, sb.Capacity);
      var title = sb.ToString();
      if (title.Equals("Nene & Muka Overlay", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.Equals("Nene & Muka Dock", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.Equals("Nene & Muka Stream", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.StartsWith("Nene & Muka \u2014", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.StartsWith("Nene & Muka -", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.StartsWith("Nene & Muka Agent", StringComparison.OrdinalIgnoreCase)) return true;
      if (title.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
        found = h;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@
for ($i = 0; $i -lt 25; $i++) {
  $h = [MukaWin32]::FindByTitle("Nene & Muka")
  if ($h -ne [IntPtr]::Zero) {
    $flags = [uint32](0x0002 -bor 0x0040) # SWP_NOMOVE | SWP_SHOWWINDOW
    $insertAfter = [IntPtr]::new(-1)
    if (${pinFlag} -eq 0) { $insertAfter = [IntPtr]::new(-2) }
    elseif (${pinFlag} -lt 0) { $flags = $flags -bor 0x0004 } # SWP_NOZORDER
    if (${w} -le 0 -or ${h} -le 0) { $flags = $flags -bor 0x0001 } # SWP_NOSIZE
    [void][MukaWin32]::SetWindowPos($h, $insertAfter, 0, 0, ${w}, ${h}, $flags)
    break
  }
  Start-Sleep -Milliseconds 180
}
`;

  const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true,
  });
  win32Proc = child;

  const done = () => {
    if (win32Proc !== child) return;
    win32Proc = null;
    if (queuedWin32Params) {
      const next = queuedWin32Params;
      queuedWin32Params = null;
      applyWin32Window(next);
    }
  };
  child.on('error', done);
  child.on('close', done);
}

export function findBrowser({ platform = process.platform, env = process.env, existsSync = fs.existsSync } = {}) {
  if (platform === 'win32') {
    const candidates = [
      path.win32.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.win32.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.win32.join(env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.win32.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    ];
    return candidates.find((p) => existsSync(p)) || '';
  }

  if (platform === 'darwin') {
    const home = typeof env.HOME === 'string' ? env.HOME.trim() : '';
    const roots = ['/Applications'];
    if (home) roots.push(path.posix.join(home, 'Applications'));
    const macApps = [
      'Google Chrome.app/Contents/MacOS/Google Chrome',
      'Chromium.app/Contents/MacOS/Chromium',
      'Brave Browser.app/Contents/MacOS/Brave Browser',
      'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
    for (const rel of macApps) {
      for (const appRoot of roots) {
        const candidate = path.posix.join(appRoot, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
    return '';
  }

  if (platform === 'linux') {
    const pathDirs = String(env.PATH || '')
      .split(':')
      .map((d) => d.trim())
      .filter(Boolean);
    const dirs = Array.from(new Set([...pathDirs, '/usr/bin', '/usr/local/bin', '/snap/bin']));
    const linuxBrowsers = [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'brave-browser',
      'microsoft-edge',
      'microsoft-edge-stable',
    ];
    for (const name of linuxBrowsers) {
      for (const dir of dirs) {
        const candidate = path.posix.join(dir, name);
        if (existsSync(candidate)) return candidate;
      }
    }
    return '';
  }

  return '';
}

export function isAllowedLoopbackRequest(headers, boundPort) {
  const h = headers && typeof headers === 'object' ? headers : {};
  const host = typeof h.host === 'string' ? h.host.trim().toLowerCase() : '';
  const portSuffix = boundPort ? `:${boundPort}` : '';
  const allowedHosts = new Set([
    `127.0.0.1${portSuffix}`,
    `localhost${portSuffix}`,
    `[::1]${portSuffix}`,
  ]);

  if (boundPort && host && !allowedHosts.has(host)) {
    return false;
  }

  const fetchSite = typeof h['sec-fetch-site'] === 'string' ? h['sec-fetch-site'].trim().toLowerCase() : '';
  if (fetchSite === 'cross-site') {
    return false;
  }

  const origin = typeof h.origin === 'string' ? h.origin.trim() : '';
  if (!origin) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:') return false;
    const isLoopbackHost =
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '[::1]' ||
      parsed.hostname === '::1';
    if (!isLoopbackHost) return false;
    if (boundPort && String(parsed.port) !== String(boundPort)) return false;
    return true;
  } catch {
    return false;
  }
}

export function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let body = '';
    let byteLen = 0;
    let settled = false;

    const ok = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      byteLen += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
      if (byteLen > maxBytes) {
        const err = new Error('body too large');
        err.statusCode = 413;
        fail(err);
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      try {
        ok(body ? JSON.parse(body) : {});
      } catch {
        ok({});
      }
    });
    req.on('error', (err) => fail(err));
    req.on('close', () => {
      if (!settled) {
        const err = new Error('connection closed');
        err.statusCode = 400;
        fail(err);
      }
    });
  });
}

function sendJson(res, payload, code = 200) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function createFloatServer(opts = {}) {
  const dataDir = opts.dataDir || resolveDataDir();
  const htmlPath = opts.htmlPath || defaultHtmlPath;
  const openFileFn = opts.openFile || openFileInEditorAsync;
  const win32Fn = opts.applyWin32Window || applyWin32Window;
  const onPing = typeof opts.onPing === 'function' ? opts.onPing : null;

  function getSnapshot() {
    const now = Date.now();
    const { state } = loadSnapshot(dataDir);
    const fullPrefs = loadPrefs(dataDir);
    const snap = hydrateSnapshot(deriveSnapshot(state, now), {
      dataDir,
      prefs: fullPrefs,
      rawState: state,
      stateRef: state,
      ...(opts.brainRoots ? { brainRoots: opts.brainRoots } : {}),
    });
    const safePrefs = pickSafePrefs(fullPrefs);
    snap.prefs = safePrefs;
    snap.outfit = safePrefs.outfit;
    if (!snap.appearance) {
      snap.appearance = resolveEffectiveAppearance(fullPrefs, snap, now);
    }
    return snap;
  }

  function emitCare(care) {
    appendEvent(dataDir, {
      v: 1,
      ts: Date.now(),
      kind: 'care',
      conv: '',
      care,
    });
    return getSnapshot();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : 0;

      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        if (!isAllowedLoopbackRequest(req.headers, boundPort)) {
          sendJson(res, { ok: false, error: 'forbidden origin' }, 403);
          return;
        }
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        const html = fs.readFileSync(htmlPath, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/state') {
        if (onPing) onPing();
        sendJson(res, getSnapshot());
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/diary') {
        const requestedDate = url.searchParams.get('date') || undefined;
        sendJson(res, getDiaryEntry(dataDir, requestedDate));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/turn') {
        const { state } = loadSnapshot(dataDir);
        const steps = enrichTurnSteps(turnSteps(readRecentEvents(dataDir), state.activeConv), state.workspacePath);
        sendJson(res, { conv: state.activeConv || '', steps });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent-detail') {
        const agentId = (url.searchParams.get('id') || '').trim();
        if (!agentId) {
          sendJson(res, { ok: false, error: 'missing id' }, 400);
          return;
        }
        const { state } = loadSnapshot(dataDir);
        const detail = readAgentDetail({
          transcriptPath: state.transcriptPath || '',
          activeConv: state.activeConv || '',
          childId: agentId,
          id: agentId,
          streamSafe: false,
          ...(opts.brainRoots ? { brainRoots: opts.brainRoots } : {}),
        });
        if (!detail) {
          sendJson(res, { ok: false, error: 'agent not found' }, 404);
          return;
        }
        sendJson(res, detail);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/prefs') {
        sendJson(res, pickSafePrefs(loadPrefs(dataDir)));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/update-status') {
        sendJson(res, getInitialUpdateStatus({ appRoot: opts.appRoot || root, dataDir }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/update-check') {
        const status = await checkForUpdates({ appRoot: opts.appRoot || root, dataDir });
        sendJson(res, status);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/update-load') {
        const result = await applyUpdate({ appRoot: opts.appRoot || root, dataDir });
        sendJson(res, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/prefs') {
        const body = await readJsonBody(req);
        const { state } = loadSnapshot(dataDir);
        const patch = sanitizePrefsPatch(body, state);
        savePrefs(dataDir, patch, { updatedBy: 'float' });
        sendJson(res, getSnapshot());
        return;
      }

      if (req.method === 'POST' && (url.pathname === '/api/buy' || url.pathname === '/api/buy-item')) {
        const body = await readJsonBody(req);
        const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
        sendJson(res, emitCare({ action: 'buy_item', itemId }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/notes') {
        sendJson(res, { notes: getSnapshot().notes || [] });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/notes') {
        const body = await readJsonBody(req);
        const action = typeof body.action === 'string' ? body.action.trim() : '';
        if (action === 'toggle') {
          sendJson(res, emitCare({ action: 'toggle_note', id: typeof body.id === 'string' ? body.id : '' }));
        } else if (action === 'remove') {
          sendJson(res, emitCare({ action: 'remove_note', id: typeof body.id === 'string' ? body.id : '' }));
        } else if (action === 'clear_done') {
          sendJson(res, emitCare({ action: 'clear_done_notes' }));
        } else {
          sendJson(res, emitCare({ action: 'add_note', text: typeof body.text === 'string' ? body.text : '' }));
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/pet') {
        const body = await readJsonBody(req);
        sendJson(res, emitCare({ action: body.target === 'muka' ? 'pet_muka' : 'pet_nene' }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/feed') {
        const body = await readJsonBody(req);
        sendJson(res, emitCare({ action: 'feed', snack: body.snack || 'matcha' }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/preview') {
        const body = await readJsonBody(req);
        sendJson(res, emitCare({ action: 'preview', state: typeof body.state === 'string' ? body.state : '' }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/open-file') {
        const body = await readJsonBody(req);
        const result = await openFileFn({
          filePath: typeof body.filePath === 'string' ? body.filePath : '',
          line: typeof body.line === 'number' ? body.line : undefined,
          matchLine: typeof body.matchLine === 'string' ? body.matchLine : undefined,
        });
        sendJson(res, result);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/pin') {
        const body = await readJsonBody(req);
        win32Fn({ pinned: Boolean(body.pinned) });
        sendJson(res, { ok: true, pinned: Boolean(body.pinned) });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/compact') {
        const body = await readJsonBody(req);
        if (body.compact) {
          win32Fn({ width: 332, height: 312 });
        } else {
          win32Fn({ width: 364, height: 580 });
        }
        sendJson(res, { ok: true, compact: Boolean(body.compact) });
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, { ok: false, error: err?.message || 'internal error' }, status);
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  return server;
}

const isDirectRun =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const dataDir = resolveDataDir();
  const startCompact = process.argv.includes('--mini') || process.argv.includes('--compact');
  const noBrowser = process.argv.includes('--server-only');
  let lastClientPing = 0;
  let everConnected = false;

  const httpServer = createFloatServer({
    dataDir,
    onPing: () => {
      everConnected = true;
      lastClientPing = Date.now();
    },
  });

  httpServer.listen(0, '127.0.0.1', () => {
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const targetUrl = `http://127.0.0.1:${port}/${startCompact ? '?compact=1' : ''}`;
    console.log(`Nene & Muka floating window server: ${targetUrl}`);
    console.log(`Syncing live state from: ${dataDir}`);

    if (noBrowser) return;

    const browser = findBrowser();
    if (!browser) {
      if (process.platform === 'darwin' || process.platform === 'linux') {
        const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
        const child = spawn(opener, [targetUrl], { stdio: 'ignore', detached: true });
        child.on('error', (err) => {
          console.error(`Failed to launch ${opener}: ${err?.message || err}`);
        });
        child.unref();
        setInterval(() => {
          if (everConnected && Date.now() - lastClientPing > 8000) {
            httpServer.close();
            process.exit(0);
          }
        }, 3000).unref();
        return;
      }
      console.error('Could not locate Microsoft Edge or Google Chrome. Open the URL above manually.');
      return;
    }

    const profileDir = path.join(os.tmpdir(), 'muka-pet-floating-profile');
    const winW = startCompact ? 332 : 364;
    const winH = startCompact ? 312 : 580;

    const child = spawn(
      browser,
      [
        `--app=${targetUrl}`,
        `--user-data-dir=${profileDir}`,
        `--window-size=${winW},${winH}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
      ],
      {
        stdio: 'ignore',
        detached: false,
      }
    );

    child.on('error', (err) => {
      console.error(`Failed to launch browser: ${err?.message || err}`);
    });

    // Pin Always-on-Top once the window appears
    applyWin32Window({ pinned: true });

    child.on('exit', () => {
      setTimeout(() => {
        if (!everConnected || Date.now() - lastClientPing > 2500) {
          httpServer.close();
          process.exit(0);
        }
      }, 1500);
    });

    // Auto-clean exit once the floating window has been closed
    setInterval(() => {
      if (everConnected && Date.now() - lastClientPing > 8000) {
        httpServer.close();
        process.exit(0);
      }
    }, 3000).unref();
  });
}


import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDiaryEntry } from '../server/diary.mjs';
import { appendEvent } from '../server/events.mjs';
import { openFileInEditor } from '../server/open-file.mjs';
import {
  deriveSnapshot,
  loadSnapshot,
  resolveDataDir,
} from '../server/state.mjs';
import { readRecentEvents, turnSteps } from '../server/turn.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'dist', 'app.html');
const dataDir = resolveDataDir();
const startCompact = process.argv.includes('--mini') || process.argv.includes('--compact');
const noBrowser = process.argv.includes('--server-only');

function emitCare(care) {
  appendEvent(dataDir, {
    v: 1,
    ts: Date.now(),
    kind: 'care',
    conv: '',
    care,
  });
  return deriveSnapshot(loadSnapshot(dataDir).state);
}

function applyWin32Window({ pinned, width, height }) {
  if (process.platform !== 'win32') return;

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
      if (sb.ToString().IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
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

  spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

function findBrowser() {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 32768) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function sendJson(res, payload, code = 200) {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

let lastClientPing = 0;
let everConnected = false;

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');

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
    everConnected = true;
    lastClientPing = Date.now();
    sendJson(res, deriveSnapshot(loadSnapshot(dataDir).state));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/diary') {
    const requestedDate = url.searchParams.get('date') || undefined;
    sendJson(res, getDiaryEntry(dataDir, requestedDate));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/turn') {
    const { state } = loadSnapshot(dataDir);
    const steps = turnSteps(readRecentEvents(dataDir), state.activeConv);
    sendJson(res, { conv: state.activeConv || '', steps });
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
    sendJson(
      res,
      openFileInEditor({
        filePath: typeof body.filePath === 'string' ? body.filePath : '',
        line: typeof body.line === 'number' ? body.line : undefined,
        matchLine: typeof body.matchLine === 'string' ? body.matchLine : undefined,
      })
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/pin') {
    const body = await readJsonBody(req);
    applyWin32Window({ pinned: Boolean(body.pinned) });
    sendJson(res, { ok: true, pinned: Boolean(body.pinned) });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/compact') {
    const body = await readJsonBody(req);
    if (body.compact) {
      applyWin32Window({ width: 332, height: 312 });
    } else {
      applyWin32Window({ width: 364, height: 580 });
    }
    sendJson(res, { ok: true, compact: Boolean(body.compact) });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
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


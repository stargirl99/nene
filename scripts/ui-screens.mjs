import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  sanitizePrefsForStream,
  sanitizeSnapshotForStream,
  sanitizeWorkForStream,
} from '../overlay/stream-sanitize.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// Self-relaunch under Electron with ELECTRON_RUN_AS_NODE stripped when invoked via `node scripts/ui-screens.mjs`.
if (!process.versions.electron) {
  const req = createRequire(import.meta.url);
  const electronExe = req('electron');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const res = spawnSync(electronExe, [__filename, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env,
  });
  process.exit(res.status ?? 1);
}

const { app, BrowserWindow, ipcMain } = await import('electron');

function parseOutDir() {
  const idx = process.argv.indexOf('--out');
  if (idx >= 0 && process.argv[idx + 1]) {
    return path.resolve(root, process.argv[idx + 1]);
  }
  return path.join(root, 'docs', 'screens', 'ui-v3', 'capture');
}

const outDir = parseOutDir();
fs.mkdirSync(outDir, { recursive: true });

const fixtures = JSON.parse(
  fs.readFileSync(path.join(root, 'tests', 'fixtures', 'ui-snapshots.json'), 'utf8')
);
const preloadPath = path.join(__dirname, 'ui-screens-preload.cjs');

let activePrefs = {
  focusMode: false,
  dockEnabled: true,
  voice: false,
  volume: 0.25,
  renderer: 'svg',
  roam: false,
  bubble: true,
  onlyInAntigravity: true,
  streamWindow: false,
  streamBg: 'transparent',
  avatarScale: 1,
  outfit: {
    head: 'cat-ears',
    face: null,
    neck: 'scarf',
    outerwear: null,
    hoodie: null,
    muka: null,
    desk: null,
    mukaSkin: null,
  },
  layout: null,
  breakNudges: true,
  autostart: true,
};

ipcMain.handle('harness:get-prefs', () =>
  activePrefs.streamWindow ? sanitizePrefsForStream(activePrefs) : activePrefs
);
ipcMain.handle('harness:get-turn', () => fixtures.turn.steps);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function snapWindow(win, name) {
  await wait(240);
  const img = await win.webContents.capturePage();
  const outPath = path.join(outDir, `${name}.png`);
  fs.writeFileSync(outPath, img.toPNG());
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`Captured ${name}.png (${kb} KiB)`);
}

function startPaneServer() {
  let stateKey = 'idle';
  const html = fs.readFileSync(path.join(root, 'dist', 'app.html'), 'utf8');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixtures[stateKey]));
      return;
    }
    if (url.pathname === '/api/diary') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixtures.diary));
      return;
    }
    if (url.pathname === '/api/turn') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixtures.turn));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        setStateKey(k) {
          stateKey = k;
        },
        close() {
          server.close();
        },
      });
    });
  });
}

async function capturePanes() {
  const srv = await startPaneServer();
  const win = new BrowserWindow({
    width: 396,
    height: 640,
    show: false,
    backgroundColor: '#131216',
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    srv.setStateKey('idle');
    await win.loadURL(`http://127.0.0.1:${srv.port}/`);
    await wait(500);
    await snapWindow(win, 'pane-idle');

    srv.setStateKey('coding');
    await wait(1100);
    await snapWindow(win, 'pane-coding');

    await win.webContents.executeJavaScript(`document.getElementById('tab-commands')?.click();`);
    await wait(300);
    await snapWindow(win, 'pane-commands');

    await win.webContents.executeJavaScript(`document.getElementById('tab-diary')?.click();`);
    await wait(400);
    await snapWindow(win, 'pane-diary');
  } finally {
    win.destroy();
    srv.close();
  }
}

async function captureOverlayViews() {
  const win = new BrowserWindow({
    width: 720,
    height: 600,
    show: false,
    backgroundColor: '#18181D',
    webPreferences: {
      offscreen: true,
      sandbox: false,
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    activePrefs = { ...activePrefs, streamWindow: false, streamBg: 'transparent', roam: false };
    await win.loadFile(path.join(root, 'dist', 'overlay.html'));
    win.webContents.send('muka:bounds', { width: 720, height: 600 });
    win.webContents.send('muka:prefs-changed', activePrefs);
    win.webContents.send('muka:visibility', true);
    win.webContents.send('muka:summon', { x: 360, y: 550 });

    // 1. bubble-coding (+ work card)
    win.webContents.send('muka:state', fixtures.coding);
    win.webContents.send('muka:work', fixtures.coding.work[0]);
    await wait(500);
    await snapWindow(win, 'bubble-coding');

    // 2. bubble-approval
    win.webContents.send('muka:state', fixtures.approval);
    await wait(500);
    await snapWindow(win, 'bubble-approval');

    // 3. bubble-error
    win.webContents.send('muka:state', fixtures.error);
    await wait(450);
    await snapWindow(win, 'bubble-error');

    // 4. menu-care (contextmenu dispatched on Nene)
    win.webContents.send('muka:state', fixtures.idle);
    await wait(300);
    await win.webContents.executeJavaScript(`
      (() => {
        const actor = document.getElementById('nene-actor');
        const r = actor ? actor.getBoundingClientRect() : { left: 320, top: 280, width: 100, height: 100 };
        const x = Math.round(r.left + r.width / 2);
        const y = Math.round(r.top + r.height / 2);
        document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      })();
    `);
    await wait(250);
    await snapWindow(win, 'menu-care');

    // 5. menu-care, menu-closet & menu-settings (assert no vertical overflow inside <=540px)
    const menuMetrics = await win.webContents.executeJavaScript(`
      (() => {
        const measure = (tabId) => {
          const tab = document.querySelector('[data-menu-tab="' + tabId + '"]');
          if (tab) tab.click();
          const menu = document.getElementById('ctx-menu');
          const body = menu ? menu.querySelector('.ctx-body') : null;
          return {
            menuHeight: menu ? menu.offsetHeight : 0,
            scrollHeight: body ? body.scrollHeight : 0,
            clientHeight: body ? body.clientHeight : 0,
          };
        };
        const care = measure('care');
        const closet = measure('closet');
        const settings = measure('settings');
        return { care, closet, settings };
      })();
    `);
    for (const [tabName, m] of Object.entries(menuMetrics)) {
      if (m.menuHeight > 540 || m.scrollHeight > m.clientHeight) {
        throw new Error(`menu-${tabName} overflow: ${JSON.stringify(m)}`);
      }
      console.log(`menu-${tabName} metrics: height=${m.menuHeight}px scroll=${m.scrollHeight}/${m.clientHeight}px`);
    }
    await wait(250);
    await snapWindow(win, 'menu-settings');
  } finally {
    win.destroy();
  }
}

async function captureDock() {
  const win = new BrowserWindow({
    width: 336,
    height: 212,
    show: false,
    backgroundColor: '#131216',
    webPreferences: {
      offscreen: true,
      sandbox: false,
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await win.loadFile(path.join(root, 'dist', 'dock.html'));
    win.webContents.send('muka:prefs-changed', activePrefs);
    win.webContents.send('muka:state', fixtures.coding);
    await wait(350);
    await snapWindow(win, 'dock-coding');
  } finally {
    win.destroy();
  }
}

async function captureStreamChroma() {
  const win = new BrowserWindow({
    width: 480,
    height: 300,
    show: false,
    backgroundColor: '#00FF00',
    webPreferences: {
      offscreen: true,
      sandbox: false,
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    activePrefs = { ...activePrefs, streamWindow: true, streamBg: 'chroma', roam: false };
    await win.loadFile(path.join(root, 'dist', 'overlay.html'), { query: { stream: '1' } });
    win.webContents.send('muka:bounds', { width: 480, height: 300 });
    win.webContents.send('muka:prefs-changed', sanitizePrefsForStream(activePrefs));
    win.webContents.send('muka:visibility', true);
    win.webContents.send('muka:summon', { x: 240, y: 268 });
    win.webContents.send('muka:state', sanitizeSnapshotForStream(fixtures.coding));
    win.webContents.send(
      'muka:work',
      sanitizeWorkForStream({
        id: 'w1',
        kind: 'edit',
        ts: 1766558495000,
        file: 'server/parser.ts',
        added: 3,
        removed: 1,
      })
    );
    await wait(450);
    await snapWindow(win, 'stream-chroma');
  } finally {
    win.destroy();
  }
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    await capturePanes();
    await captureOverlayViews();
    await captureDock();
    await captureStreamChroma();
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});

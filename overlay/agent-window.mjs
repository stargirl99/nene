import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export const AGENT_WINDOW_WIDTH = 440;
export const AGENT_WINDOW_HEIGHT = 520;
export const AGENT_WINDOW_MIN_WIDTH = 340;
export const AGENT_WINDOW_MIN_HEIGHT = 360;
export const AGENT_WINDOW_TITLE_PREFIX = 'Nene & Muka — Agent';

export function formatAgentWindowTitle(label = '') {
  const clean = typeof label === 'string' ? label.trim() : '';
  return clean ? `Nene & Muka — ${clean}` : AGENT_WINDOW_TITLE_PREFIX;
}

function resolveBrowserWindow(ctor) {
  if (ctor) return ctor;
  return require('electron').BrowserWindow;
}

export function createAgentWindow({
  BrowserWindowCtor = null,
  root = '',
  preloadPath,
  distHtmlPath = '',
  title = AGENT_WINDOW_TITLE_PREFIX,
  onClosed = null,
} = {}) {
  const BrowserWindow = resolveBrowserWindow(BrowserWindowCtor);
  const htmlPath = distHtmlPath || (root ? path.join(root, 'dist', 'agent.html') : '');

  const win = new BrowserWindow({
    title,
    width: AGENT_WINDOW_WIDTH,
    height: AGENT_WINDOW_HEIGHT,
    minWidth: AGENT_WINDOW_MIN_WIDTH,
    minHeight: AGENT_WINDOW_MIN_HEIGHT,
    frame: true,
    autoHideMenuBar: true,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: true,
    skipTaskbar: false,
    alwaysOnTop: false,
    show: true,
    backgroundColor: '#171514',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setMenuBarVisibility?.(false);

  if (typeof onClosed === 'function') {
    win.on('closed', onClosed);
  }

  if (htmlPath && fs.existsSync(htmlPath)) {
    win.loadFile(htmlPath);
  } else {
    const fallbackHtml =
      '<!doctype html><html><body style="margin:0;padding:24px;background:#171514;color:#e8dfd0;font:13px/1.5 system-ui,sans-serif">building agent inspector...</body></html>';
    win.loadURL?.(`data:text/html;charset=utf-8,${encodeURIComponent(fallbackHtml)}`);
  }

  return win;
}

export function createBabyVisibilityStore() {
  const dismissed = new Set();
  const recalled = new Set();
  const remembered = new Map();
  let trackedConv = '';

  function syncConv(conv) {
    const clean = typeof conv === 'string' ? conv.trim() : '';
    if (!clean) return false;
    if (trackedConv && trackedConv !== clean) {
      dismissed.clear();
      recalled.clear();
      remembered.clear();
      trackedConv = clean;
      return true;
    }
    trackedConv = clean;
    return false;
  }

  function dismiss(id) {
    const clean = typeof id === 'string' ? id.trim() : '';
    if (!clean) return false;
    dismissed.add(clean);
    recalled.delete(clean);
    return true;
  }

  function dismissAll(visibleBabies) {
    let count = 0;
    if (visibleBabies && typeof visibleBabies === 'object') {
      for (const id of Object.keys(visibleBabies)) {
        if (!id) continue;
        dismissed.add(id);
        recalled.delete(id);
        count++;
      }
    }
    return count;
  }

  function respawn(id = '', knownAgents = []) {
    const clean = typeof id === 'string' ? id.trim() : '';
    if (clean) {
      dismissed.delete(clean);
      recalled.add(clean);
      return [clean];
    }
    const restored = new Set();
    for (const d of [...dismissed]) {
      dismissed.delete(d);
      recalled.add(d);
      restored.add(d);
    }
    if (Array.isArray(knownAgents)) {
      for (const agent of knownAgents) {
        const aid = typeof agent?.id === 'string' ? agent.id.trim() : '';
        if (!aid || agent.active) continue;
        dismissed.delete(aid);
        recalled.add(aid);
        restored.add(aid);
      }
    }
    return [...restored];
  }

  function applyToSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return snap;
    if (snap.activeConv) syncConv(snap.activeConv);

    const babies = snap.babies && typeof snap.babies === 'object' ? { ...snap.babies } : {};
    const knownMap = new Map();

    for (const [id, prev] of remembered.entries()) {
      knownMap.set(id, { ...prev });
    }
    if (Array.isArray(snap.knownAgents)) {
      for (const agent of snap.knownAgents) {
        if (!agent || typeof agent !== 'object' || typeof agent.id !== 'string' || !agent.id) continue;
        knownMap.set(agent.id, { ...agent });
      }
    }
    for (const [id, b] of Object.entries(babies)) {
      if (!b || typeof b !== 'object' || knownMap.has(id)) continue;
      knownMap.set(id, {
        id,
        label: b.label || id.slice(0, 8),
        role: b.role || 'helper',
        kind: b.kind || 'subagent',
        model: b.model || '',
        workerStatus: b.workerStatus || (b.phase === 'returning' ? 'done' : 'working'),
        state: b.state || 'idle',
        detail: b.detail || '',
        resultStatus: b.resultStatus || undefined,
        spawnedAt: b.spawnedAt || 0,
        lastActiveAt: b.lastActiveAt || b.spawnedAt || 0,
        active: true,
      });
    }
    for (const [id, entry] of knownMap.entries()) {
      remembered.set(id, { ...entry });
    }
    while (remembered.size > 16) {
      const oldest = remembered.keys().next().value;
      if (oldest === undefined) break;
      remembered.delete(oldest);
    }

    for (const id of dismissed) {
      delete babies[id];
    }

    for (const id of recalled) {
      if (dismissed.has(id) || babies[id]) continue;
      const known = knownMap.get(id);
      if (!known) continue;
      babies[id] = {
        id,
        label: known.label || id.slice(0, 8),
        role: known.role || 'helper',
        kind: known.kind || 'subagent',
        model: known.model || '',
        workerStatus: known.workerStatus === 'killed' ? 'done' : known.workerStatus || 'waiting',
        state: known.state || 'idle',
        detail: known.detail || '',
        ...(known.resultStatus ? { resultStatus: known.resultStatus } : {}),
        spawnedAt: known.spawnedAt || snap.now || Date.now(),
        phase: 'working',
        recalled: true,
      };
    }

    const knownAgents = [...knownMap.values()]
      .slice(0, 16)
      .map((a) => ({
        ...a,
        active: Boolean(babies[a.id]),
      }));

    snap.babies = babies;
    snap.knownAgents = knownAgents;
    snap.dismissedBabies = [...dismissed];
    snap.recalledBabies = [...recalled];
    return snap;
  }

  return {
    dismissed,
    recalled,
    syncConv,
    dismiss,
    dismissAll,
    respawn,
    applyToSnapshot,
  };
}

export function createAgentWindowController({
  createWindow,
  readDetail,
  getPrefs,
  pollMs = 1200,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let win = null;
  let activeId = '';
  let pollTimer = null;
  let lastDetailJson = '';
  let lastTitle = '';

  function stopPolling() {
    if (pollTimer) {
      clearIntervalFn(pollTimer);
      pollTimer = null;
    }
  }

  function pushDetail(force = false) {
    if (!win || win.isDestroyed() || !activeId) return null;
    const detail = readDetail(activeId);
    if (!detail) return null;

    const nextTitle = formatAgentWindowTitle(detail.label || activeId.slice(0, 8));
    if (nextTitle !== lastTitle) {
      lastTitle = nextTitle;
      win.setTitle?.(nextTitle);
    }

    const json = JSON.stringify(detail);
    if (force || json !== lastDetailJson) {
      lastDetailJson = json;
      win.webContents.send('muka:agent-detail', detail);
    }
    return detail;
  }

  function sendPrefs(prefs) {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('muka:prefs-changed', prefs);
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setIntervalFn(() => {
      if (!win || win.isDestroyed()) {
        stopPolling();
        return;
      }
      pushDetail(false);
    }, pollMs);
    pollTimer?.unref?.();
  }

  function open(id) {
    const cleanId = typeof id === 'string' ? id.trim() : '';
    if (!cleanId) return { ok: false, error: 'missing agent id' };

    const switching = activeId !== cleanId;
    activeId = cleanId;
    if (switching) {
      lastDetailJson = '';
    }

    const initial = readDetail(cleanId);
    const title = formatAgentWindowTitle(initial?.label || cleanId.slice(0, 8));

    if (win && !win.isDestroyed()) {
      lastTitle = title;
      win.setTitle?.(title);
      if (win.isMinimized?.()) win.restore?.();
      win.show?.();
      win.focus?.();
      sendPrefs(getPrefs());
      pushDetail(true);
      startPolling();
      return { ok: true, id: cleanId, detail: initial };
    }

    lastTitle = title;
    win = createWindow({
      title,
      onClosed: () => {
        stopPolling();
        win = null;
        activeId = '';
        lastDetailJson = '';
        lastTitle = '';
      },
    });

    win.webContents.on('did-finish-load', () => {
      if (!win || win.isDestroyed()) return;
      sendPrefs(getPrefs());
      pushDetail(true);
    });

    startPolling();
    return { ok: true, id: cleanId, detail: initial };
  }

  function close() {
    stopPolling();
    if (win && !win.isDestroyed()) {
      win.close();
    }
    win = null;
    activeId = '';
    lastDetailJson = '';
    lastTitle = '';
  }

  return {
    open,
    refresh: (force = false) => pushDetail(force),
    sendPrefs,
    close,
    isOpen: () => Boolean(win && !win.isDestroyed()),
    getActiveId: () => activeId,
    getWindow: () => (win && !win.isDestroyed() ? win : null),
  };
}

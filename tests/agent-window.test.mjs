import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  AGENT_WINDOW_HEIGHT,
  AGENT_WINDOW_MIN_HEIGHT,
  AGENT_WINDOW_MIN_WIDTH,
  AGENT_WINDOW_WIDTH,
  createAgentWindow,
  createAgentWindowController,
  createBabyVisibilityStore,
  formatAgentWindowTitle,
} from '../overlay/agent-window.mjs';

class FakeBrowserWindow extends EventEmitter {
  constructor(opts) {
    super();
    this.opts = opts;
    this.title = opts.title || '';
    this.destroyed = false;
    this.minimized = false;
    this.focused = false;
    this.shown = Boolean(opts.show);
    this.loadedFile = '';
    this.loadedUrl = '';
    this.menuBarVisible = true;
    this.sent = [];
    this.webContents = new EventEmitter();
    this.webContents.send = (channel, payload) => {
      this.sent.push({ channel, payload });
    };
  }
  isDestroyed() {
    return this.destroyed;
  }
  isMinimized() {
    return this.minimized;
  }
  restore() {
    this.minimized = false;
  }
  show() {
    this.shown = true;
  }
  focus() {
    this.focused = true;
  }
  setTitle(t) {
    this.title = t;
  }
  setMenuBarVisibility(v) {
    this.menuBarVisible = Boolean(v);
  }
  loadFile(p) {
    this.loadedFile = p;
  }
  loadURL(u) {
    this.loadedUrl = u;
  }
  close() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('closed');
  }
}

test('formatAgentWindowTitle and createAgentWindow configure frame, sizing, and fallback load', () => {
  assert.equal(formatAgentWindowTitle('core-arch'), 'Nene & Muka — core-arch');
  assert.equal(formatAgentWindowTitle(''), 'Nene & Muka — Agent');

  let closed = false;
  const win = createAgentWindow({
    BrowserWindowCtor: FakeBrowserWindow,
    preloadPath: 'C:\\preload.cjs',
    distHtmlPath: 'C:\\does-not-exist\\agent.html',
    title: formatAgentWindowTitle('ui-ux'),
    onClosed: () => {
      closed = true;
    },
  });

  assert.equal(win.opts.width, AGENT_WINDOW_WIDTH);
  assert.equal(win.opts.height, AGENT_WINDOW_HEIGHT);
  assert.equal(win.opts.minWidth, AGENT_WINDOW_MIN_WIDTH);
  assert.equal(win.opts.minHeight, AGENT_WINDOW_MIN_HEIGHT);
  assert.equal(win.opts.frame, true);
  assert.equal(win.opts.autoHideMenuBar, true);
  assert.equal(win.menuBarVisible, false);
  assert.equal(win.title, 'Nene & Muka — ui-ux');
  assert.ok(win.loadedUrl.startsWith('data:text/html'));

  win.close();
  assert.equal(closed, true);
});

test('createBabyVisibilityStore handles dismiss, dismissAll, respawn, recall re-injection, and conv reset', () => {
  const store = createBabyVisibilityStore();

  const makeSnap = (conv = 'conv-1') => ({
    now: 1000,
    activeConv: conv,
    babies: {
      'w-1': { id: 'w-1', label: 'core-arch', role: 'arch', kind: 'swarm', phase: 'working', state: 'coding' },
      'w-2': { id: 'w-2', label: 'ui-ux', role: 'ui', kind: 'swarm', phase: 'working', state: 'reading' },
    },
    knownAgents: [
      { id: 'w-1', label: 'core-arch', role: 'arch', kind: 'swarm', workerStatus: 'working', state: 'coding', active: true },
      { id: 'w-2', label: 'ui-ux', role: 'ui', kind: 'swarm', workerStatus: 'working', state: 'reading', active: true },
      { id: 'w-3', label: 'verifier', role: 'qa', kind: 'swarm', workerStatus: 'done', state: 'celebrating', active: false },
    ],
  });

  // Dismiss w-1 -> removed from babies, recorded in dismissedBabies, marked inactive in knownAgents
  store.dismiss('w-1');
  const afterDismiss = store.applyToSnapshot(makeSnap());
  assert.equal('w-1' in afterDismiss.babies, false);
  assert.equal('w-2' in afterDismiss.babies, true);
  assert.deepEqual(afterDismiss.dismissedBabies, ['w-1']);
  assert.equal(afterDismiss.knownAgents.find((a) => a.id === 'w-1').active, false);

  // Respawn departed w-3 -> re-injected onto desk with phase:'working', recalled:true
  store.respawn('w-3');
  const afterRespawnOne = store.applyToSnapshot(makeSnap());
  assert.equal('w-3' in afterRespawnOne.babies, true);
  assert.equal(afterRespawnOne.babies['w-3'].phase, 'working');
  assert.equal(afterRespawnOne.babies['w-3'].recalled, true);
  assert.equal(afterRespawnOne.knownAgents.find((a) => a.id === 'w-3').active, true);

  // Dismiss all visible babies -> w-2 and w-3 dismissed too
  const count = store.dismissAll(afterRespawnOne.babies);
  assert.equal(count, 2);
  const afterDismissAll = store.applyToSnapshot(makeSnap());
  assert.equal(Object.keys(afterDismissAll.babies).length, 0);

  // Respawn all -> restores w-1, w-2, w-3
  store.respawn('', afterDismissAll.knownAgents);
  const afterRestoreAll = store.applyToSnapshot(makeSnap());
  assert.deepEqual(Object.keys(afterRestoreAll.babies).sort(), ['w-1', 'w-2', 'w-3']);
  assert.deepEqual(afterRestoreAll.dismissedBabies, []);

  // Standalone reducer-only subagent dismissed and omitted from incoming knownAgents stays respawnable
  const subSnap = store.applyToSnapshot({
    now: 2000,
    activeConv: 'conv-1',
    babies: { 'sub-9': { id: 'sub-9', label: 'explorer', role: 'helper', kind: 'subagent', phase: 'working', state: 'reading' } },
    knownAgents: [],
  });
  assert.equal(subSnap.knownAgents.some((a) => a.id === 'sub-9'), true);
  store.dismiss('sub-9');
  const afterSubDismiss = store.applyToSnapshot({ now: 2100, activeConv: 'conv-1', babies: {}, knownAgents: [] });
  assert.equal(afterSubDismiss.knownAgents.some((a) => a.id === 'sub-9' && !a.active), true);
  store.respawn('sub-9');
  const afterSubRespawn = store.applyToSnapshot({ now: 2200, activeConv: 'conv-1', babies: {}, knownAgents: [] });
  assert.equal('sub-9' in afterSubRespawn.babies, true);

  // Switching conversation resets dismissed & recalled sets
  const nextConv = store.applyToSnapshot(makeSnap('conv-2'));
  assert.deepEqual(nextConv.dismissedBabies, []);
  assert.deepEqual(nextConv.recalledBabies, []);
});

test('createAgentWindowController polls only while open, deduplicates payloads, switches focus, and stops on close', () => {
  let pollFn = null;
  let clearedCount = 0;
  let createdWins = [];
  let stepCount = 1;

  const ctrl = createAgentWindowController({
    createWindow: ({ title, onClosed }) => {
      const w = new FakeBrowserWindow({ title, show: true });
      w.on('closed', onClosed);
      createdWins.push(w);
      return w;
    },
    readDetail: (id) => ({
      id,
      label: id === 'w-1' ? 'core-arch' : 'ui-ux',
      workerStatus: 'working',
      recentSteps: [{ ts: stepCount, kind: 'tool', title: 'edit_file', detail: `step-${stepCount}` }],
    }),
    getPrefs: () => ({ paperTheme: 'matcha' }),
    pollMs: 1200,
    setIntervalFn: (fn) => {
      pollFn = fn;
      return { unref() {} };
    },
    clearIntervalFn: () => {
      clearedCount++;
      pollFn = null;
    },
  });

  // Closed by default: zero polling
  assert.equal(ctrl.isOpen(), false);
  assert.equal(pollFn, null);

  // Open for w-1 -> creates window and starts polling
  const res1 = ctrl.open('w-1');
  assert.equal(res1.ok, true);
  assert.equal(createdWins.length, 1);
  assert.equal(ctrl.getActiveId(), 'w-1');
  assert.ok(pollFn);

  // Simulate did-finish-load -> sends prefs and initial detail
  const win = createdWins[0];
  win.webContents.emit('did-finish-load');
  assert.equal(win.sent.filter((m) => m.channel === 'muka:prefs-changed').length, 1);
  assert.equal(win.sent.filter((m) => m.channel === 'muka:agent-detail').length, 1);

  // Unchanged poll tick does not spam duplicate IPC
  pollFn();
  assert.equal(win.sent.filter((m) => m.channel === 'muka:agent-detail').length, 1);

  // Changed detail on next tick emits update
  stepCount = 2;
  pollFn();
  assert.equal(win.sent.filter((m) => m.channel === 'muka:agent-detail').length, 2);

  // Clicking a different baby reuses the open window, updates title, focuses, and pushes new detail
  win.minimized = true;
  ctrl.open('w-2');
  assert.equal(createdWins.length, 1);
  assert.equal(ctrl.getActiveId(), 'w-2');
  assert.equal(win.title, 'Nene & Muka — ui-ux');
  assert.equal(win.minimized, false);
  assert.equal(win.focused, true);
  assert.equal(win.sent.at(-1).payload.id, 'w-2');

  // Closing window stops interval (0 idle CPU)
  win.close();
  assert.equal(ctrl.isOpen(), false);
  assert.equal(ctrl.getActiveId(), '');
  assert.equal(pollFn, null);
  assert.ok(clearedCount >= 1);
});

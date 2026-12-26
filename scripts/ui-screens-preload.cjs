const { contextBridge, ipcRenderer } = require('electron');

let currentPrefs = {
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
  outfit: {
    head: 'cat-ears',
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
  autoUpdate: true,
};

function makeSub(channel) {
  return (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
}

const harnessBridge = {
  isDebug: false,
  setIgnoreMouse: () => {},
  setDragging: () => {},
  setActorBox: () => {},
  setInteractiveBoxes: () => {},
  pet: () => Promise.resolve(null),
  feed: () => Promise.resolve(null),
  buyItem: () => Promise.resolve(null),
  reward: () => Promise.resolve(null),
  setPreview: () => Promise.resolve(null),
  getPrefs: () => ipcRenderer.invoke('harness:get-prefs').then((p) => {
    if (p) currentPrefs = p;
    return currentPrefs;
  }),
  setPrefs: (patch) => {
    currentPrefs = { ...currentPrefs, ...(patch || {}) };
    return Promise.resolve(currentPrefs);
  },
  getUpdateStatus: () =>
    Promise.resolve({
      phase: 'idle',
      available: false,
      canApply: true,
      currentVersion: '0.9.0-beta.1',
      currentShort: '2eb657e',
      behind: 0,
      updateCount: 0,
      error: '',
    }),
  checkUpdate: () => Promise.resolve(null),
  loadUpdate: () => Promise.resolve({ ok: true, updated: false }),
  sprintAction: () => Promise.resolve({ ok: true, prefs: currentPrefs }),
  focusAntigravity: () => Promise.resolve(true),
  openPane: () => Promise.resolve({ ok: true }),
  openAgentWindow: () => Promise.resolve({ ok: true }),
  dismissBaby: () => Promise.resolve({ ok: true }),
  dismissAllBabies: () => Promise.resolve({ ok: true }),
  respawnBaby: () => Promise.resolve({ ok: true }),
  openFile: () => Promise.resolve({ ok: true }),
  sendIconDataUrl: () => {},
  sendAvatarIconReady: () => {},
  ackExit: () => {},
  ackDockExit: () => {},
  ackTransferDepart: () => {},
  setFollowFocus: () => {},
  setCalibrating: () => {},
  setMenuFocus: () => {},
  markBabyHome: () => {},
  notify: () => {},
  getTurn: () => ipcRenderer.invoke('harness:get-turn'),
  quit: () => {},
  onState: makeSub('muka:state'),
  onWork: makeSub('muka:work'),
  onWorkUpdate: makeSub('muka:work-update'),
  onBounds: makeSub('muka:bounds'),
  onVisibility: makeSub('muka:visibility'),
  onPrefsChanged: makeSub('muka:prefs-changed'),
  onExit: makeSub('muka:exit'),
  onEnter: makeSub('muka:enter'),
  onDockEnter: makeSub('muka:dock-enter'),
  onDockExit: makeSub('muka:dock-exit'),
  onDockPulse: makeSub('muka:dock-pulse'),
  onSummon: makeSub('muka:summon'),
  onRasterizeLogo: makeSub('muka:rasterize-logo'),
  onRasterizeAvatar: makeSub('muka:rasterize-avatar'),
  onSprintEvent: makeSub('muka:sprint-event'),
  onDebugAction: makeSub('muka:debug-action'),
  onLayout: makeSub('muka:layout'),
  onGitEvent: makeSub('muka:git-event'),
  onGitDirty: makeSub('muka:git-dirty'),
  onTestSummary: makeSub('muka:test-summary'),
  onUnlock: makeSub('muka:unlock'),
  onMemory: makeSub('muka:memory'),
  onReaction: makeSub('muka:reaction'),
  onStruggle: makeSub('muka:struggle'),
  onRecap: makeSub('muka:recap'),
  onIgnoreMouseSync: makeSub('muka:ignore-mouse-sync'),
  onCursor: makeSub('muka:cursor'),
  onAgentDetail: makeSub('muka:agent-detail'),
  onWindowTransfer: makeSub('muka:window-transfer'),
  onUpdateStatus: makeSub('muka:update-status'),
};

contextBridge.exposeInMainWorld('mukaOverlay', harnessBridge);
contextBridge.exposeInMainWorld('muka', harnessBridge);


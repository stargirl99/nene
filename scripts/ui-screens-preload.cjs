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
  outfit: { head: 'cat-ears', neck: 'scarf', muka: null },
  layout: null,
  breakNudges: true,
  autostart: true,
};

function makeSub(channel) {
  return (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('mukaOverlay', {
  isDebug: false,
  setIgnoreMouse: () => {},
  pet: () => Promise.resolve(null),
  feed: () => Promise.resolve(null),
  setPreview: () => Promise.resolve(null),
  getPrefs: () => ipcRenderer.invoke('harness:get-prefs').then((p) => {
    if (p) currentPrefs = p;
    return currentPrefs;
  }),
  setPrefs: (patch) => {
    currentPrefs = { ...currentPrefs, ...(patch || {}) };
    return Promise.resolve(currentPrefs);
  },
  focusAntigravity: () => Promise.resolve(true),
  sendIconDataUrl: () => {},
  ackExit: () => {},
  ackDockExit: () => {},
  setFollowFocus: () => {},
  setCalibrating: () => {},
  setMenuFocus: () => {},
  markBabyHome: () => {},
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
  onSummon: makeSub('muka:summon'),
  onRasterizeLogo: makeSub('muka:rasterize-logo'),
  onDebugAction: makeSub('muka:debug-action'),
  onLayout: makeSub('muka:layout'),
  onGitEvent: makeSub('muka:git-event'),
  onTestSummary: makeSub('muka:test-summary'),
  onUnlock: makeSub('muka:unlock'),
});


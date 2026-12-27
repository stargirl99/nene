const { contextBridge, ipcRenderer } = require('electron');

const overlayBridge = {
  isDebug: process.env.MUKA_DEBUG === '1',
  setIgnoreMouse: (ignore) => ipcRenderer.send('muka:ignore-mouse', Boolean(ignore)),
  setDragging: (dragging) => ipcRenderer.send('muka:set-dragging', Boolean(dragging)),
  setActorBox: (box) => ipcRenderer.send('muka:actor-box', box || null),
  setInteractiveBoxes: (boxes) =>
    ipcRenderer.send('muka:set-interactive-boxes', Array.isArray(boxes) ? boxes : []),
  pet: (target) => ipcRenderer.invoke('muka:pet', target),
  feed: (snack) => ipcRenderer.invoke('muka:feed', snack),
  buyItem: (itemId) => ipcRenderer.invoke('muka:buy', itemId),
  reward: (kind) => ipcRenderer.invoke('muka:reward', kind),
  setPreview: (state) => ipcRenderer.invoke('muka:preview', state),
  getPrefs: () => ipcRenderer.invoke('muka:prefs-get'),
  setPrefs: (patch) => ipcRenderer.invoke('muka:prefs-set', patch),
  getUpdateStatus: () => ipcRenderer.invoke('muka:update-status'),
  checkUpdate: () => ipcRenderer.invoke('muka:update-check'),
  loadUpdate: () => ipcRenderer.invoke('muka:update-load'),
  copyRemoteSetup: () => ipcRenderer.invoke('muka:copy-remote-setup'),
  sprintAction: (payload) => ipcRenderer.invoke('muka:sprint-action', payload || {}),
  openPane: () => ipcRenderer.invoke('muka:open-pane'),
  openAgentWindow: (id) => ipcRenderer.invoke('muka:open-agent-window', String(id || '')),
  dismissBaby: (id) => ipcRenderer.invoke('muka:dismiss-baby', String(id || '')),
  dismissAllBabies: () => ipcRenderer.invoke('muka:dismiss-all-babies'),
  respawnBaby: (id) => ipcRenderer.invoke('muka:respawn-baby', typeof id === 'string' ? id : ''),
  focusAntigravity: () => ipcRenderer.invoke('muka:focus-ag'),
  openFile: (target) => ipcRenderer.invoke('muka:open-file', target),
  sendIconDataUrl: (url) => ipcRenderer.send('muka:icon-data-url', String(url || '')),
  sendAvatarIconReady: (payload) => ipcRenderer.send('muka:avatar-icon-ready', payload || {}),
  ackExit: () => ipcRenderer.send('muka:exit-done'),
  ackDockExit: () => ipcRenderer.send('muka:dock-exit-done'),
  ackTransferDepart: () => ipcRenderer.send('muka:transfer-depart-done'),
  setFollowFocus: (onlyWhenFocused) => ipcRenderer.send('muka:follow-focus', Boolean(onlyWhenFocused)),
  setCalibrating: (active) => ipcRenderer.send('muka:set-calibrating', Boolean(active)),
  setMenuFocus: (open, restoreFocus = true) =>
    ipcRenderer.send('muka:set-menu-focus', { open: Boolean(open), restoreFocus: Boolean(restoreFocus) }),
  markBabyHome: (childId) => ipcRenderer.send('muka:baby-home', String(childId || '')),
  notify: (payload) => ipcRenderer.send('muka:notify', payload),
  getTurn: () => ipcRenderer.invoke('muka:get-turn'),
  quit: () => ipcRenderer.send('muka:quit'),
  onState: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('muka:state', handler);
    return () => ipcRenderer.removeListener('muka:state', handler);
  },
  onWork: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('muka:work', handler);
    return () => ipcRenderer.removeListener('muka:work', handler);
  },
  onWorkUpdate: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('muka:work-update', handler);
    return () => ipcRenderer.removeListener('muka:work-update', handler);
  },
  onBounds: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('muka:bounds', handler);
    return () => ipcRenderer.removeListener('muka:bounds', handler);
  },
  onVisibility: (cb) => {
    const handler = (_e, visible) => cb(Boolean(visible));
    ipcRenderer.on('muka:visibility', handler);
    return () => ipcRenderer.removeListener('muka:visibility', handler);
  },
  onPrefsChanged: (cb) => {
    const handler = (_e, prefs) => cb(prefs);
    ipcRenderer.on('muka:prefs-changed', handler);
    return () => ipcRenderer.removeListener('muka:prefs-changed', handler);
  },
  onExit: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('muka:exit', handler);
    return () => ipcRenderer.removeListener('muka:exit', handler);
  },
  onEnter: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('muka:enter', handler);
    return () => ipcRenderer.removeListener('muka:enter', handler);
  },
  onDockEnter: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('muka:dock-enter', handler);
    return () => ipcRenderer.removeListener('muka:dock-enter', handler);
  },
  onDockExit: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('muka:dock-exit', handler);
    return () => ipcRenderer.removeListener('muka:dock-exit', handler);
  },
  onSummon: (cb) => {
    const handler = (_e, pt) => cb(pt);
    ipcRenderer.on('muka:summon', handler);
    return () => ipcRenderer.removeListener('muka:summon', handler);
  },
  onRasterizeLogo: (cb) => {
    const handler = (_e, svgText) => cb(svgText);
    ipcRenderer.on('muka:rasterize-logo', handler);
    return () => ipcRenderer.removeListener('muka:rasterize-logo', handler);
  },
  onRasterizeAvatar: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:rasterize-avatar', handler);
    return () => ipcRenderer.removeListener('muka:rasterize-avatar', handler);
  },
  onSprintEvent: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:sprint-event', handler);
    return () => ipcRenderer.removeListener('muka:sprint-event', handler);
  },
  onDebugAction: (cb) => {
    const handler = (_e, action) => cb(action);
    ipcRenderer.on('muka:debug-action', handler);
    return () => ipcRenderer.removeListener('muka:debug-action', handler);
  },
  onLayout: (cb) => {
    const handler = (_e, layout) => cb(layout);
    ipcRenderer.on('muka:layout', handler);
    return () => ipcRenderer.removeListener('muka:layout', handler);
  },
  onGitEvent: (cb) => {
    const handler = (_e, ev) => cb(ev);
    ipcRenderer.on('muka:git-event', handler);
    return () => ipcRenderer.removeListener('muka:git-event', handler);
  },
  onGitDirty: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:git-dirty', handler);
    return () => ipcRenderer.removeListener('muka:git-dirty', handler);
  },
  onDockPulse: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:dock-pulse', handler);
    return () => ipcRenderer.removeListener('muka:dock-pulse', handler);
  },
  onTestSummary: (cb) => {
    const handler = (_e, summary) => cb(summary);
    ipcRenderer.on('muka:test-summary', handler);
    return () => ipcRenderer.removeListener('muka:test-summary', handler);
  },
  onUnlock: (cb) => {
    const handler = (_e, item) => cb(item);
    ipcRenderer.on('muka:unlock', handler);
    return () => ipcRenderer.removeListener('muka:unlock', handler);
  },
  onIgnoreMouseSync: (cb) => {
    const handler = (_e, ignore) => cb(Boolean(ignore));
    ipcRenderer.on('muka:ignore-mouse-sync', handler);
    return () => ipcRenderer.removeListener('muka:ignore-mouse-sync', handler);
  },
  onCursor: (cb) => {
    const handler = (_e, pt) => cb(pt);
    ipcRenderer.on('muka:cursor', handler);
    return () => ipcRenderer.removeListener('muka:cursor', handler);
  },
  onReaction: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('muka:reaction', handler);
    return () => ipcRenderer.removeListener('muka:reaction', handler);
  },
  onStruggle: (cb) => {
    const handler = (_e, flag) => cb(Boolean(flag));
    ipcRenderer.on('muka:struggle', handler);
    return () => ipcRenderer.removeListener('muka:struggle', handler);
  },
  onRecap: (cb) => {
    const handler = (_e, recap) => cb(recap);
    ipcRenderer.on('muka:recap', handler);
    return () => ipcRenderer.removeListener('muka:recap', handler);
  },
  onMemory: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:memory', handler);
    return () => ipcRenderer.removeListener('muka:memory', handler);
  },
  onAgentDetail: (cb) => {
    const handler = (_e, detail) => cb(detail);
    ipcRenderer.on('muka:agent-detail', handler);
    return () => ipcRenderer.removeListener('muka:agent-detail', handler);
  },
  onWindowTransfer: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('muka:window-transfer', handler);
    return () => ipcRenderer.removeListener('muka:window-transfer', handler);
  },
  onUpdateStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('muka:update-status', handler);
    return () => ipcRenderer.removeListener('muka:update-status', handler);
  },
};

contextBridge.exposeInMainWorld('mukaOverlay', overlayBridge);
contextBridge.exposeInMainWorld('muka', overlayBridge);

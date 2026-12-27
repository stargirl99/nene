import path from 'node:path';
import { BrowserWindow } from 'electron';

export const STREAM_WIDTH = 480;
export const STREAM_HEIGHT = 300;
export const STREAM_TITLE = 'Nene & Muka Stream';

export function streamBgColor(mode) {
  if (mode === 'chroma') return '#00FF00';
  if (mode === 'dark') return '#11131B';
  return '#00000000';
}

export function createStreamWindow({ root, preloadPath, streamBg = 'transparent' }) {
  const win = new BrowserWindow({
    title: STREAM_TITLE,
    width: STREAM_WIDTH,
    height: STREAM_HEIGHT,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    // Keep stream window visible to Linux X11/Wayland OBS window capture pickers.
    skipTaskbar: process.platform !== 'linux',
    alwaysOnTop: false,
    show: true,
    // Keep native background transparent so CSS can switch transparent / chroma / dark cleanly on Windows.
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // OBS matches window capture by title; keep it fixed even after HTML loads.
  win.on('page-title-updated', (e) => {
    e.preventDefault();
    win.setTitle(STREAM_TITLE);
  });

  win.loadFile(path.join(root, 'dist', 'overlay.html'), {
    query: { stream: '1' },
  });

  return win;
}


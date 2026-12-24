import path from 'node:path';
import { BrowserWindow } from 'electron';

export function createDockWindow({ root, preloadPath, initialBounds }) {
  const dock = new BrowserWindow({
    title: 'Nene & Muka Dock',
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  dock.setAlwaysOnTop(true, 'pop-up-menu');
  dock.loadFile(path.join(root, 'dist', 'dock.html'));
  return dock;
}


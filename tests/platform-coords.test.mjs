import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyAntigravityProcess,
  detectLinuxSession,
  formatAccelLabel,
  isOwnNeneTitle,
} from '../overlay/platform/common.mjs';
import { trackToDipRect, uiaScaleForScan } from '../overlay/platform/coords.mjs';

test('classifyAntigravityProcess distinguishes IDE vs App across OS process names and macOS bundle IDs', () => {
  assert.equal(classifyAntigravityProcess({ name: 'Antigravity IDE' }), 'ide');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-ide' }), 'ide');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity_ide' }), 'ide');
  assert.equal(classifyAntigravityProcess({ name: 'Antigravity' }), 'app');
  assert.equal(classifyAntigravityProcess({ name: 'Antigravity App' }), 'app');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-app' }), 'app');
  assert.equal(classifyAntigravityProcess({ name: 'Antigravity Desktop' }), 'app');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-desktop' }), 'app');
  assert.equal(classifyAntigravityProcess({ bundleId: 'com.google.antigravity.ide' }), 'ide');
  assert.equal(classifyAntigravityProcess({ bundleId: 'com.google.antigravity' }), 'app');
  assert.equal(classifyAntigravityProcess({ name: 'Antigravity Helper (Renderer)' }), '');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-tools' }), '');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-sidecar' }), '');
  assert.equal(classifyAntigravityProcess({ name: 'antigravity-provider' }), '');
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/opt/antigravity-ide/antigravity-ide --type=renderer',
    }),
    ''
  );
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/opt/antigravity-ide/antigravity-ide --type=gpu-process',
    }),
    ''
  );
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/opt/antigravity-ide/antigravity-ide --type=utility',
    }),
    ''
  );
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/opt/antigravity-ide/antigravity-ide',
    }),
    'ide'
  );
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/Applications/Antigravity IDE.app/Contents/MacOS/Antigravity-IDE --disable-gpu',
    }),
    'ide'
  );
  assert.equal(
    classifyAntigravityProcess({
      name: 'electron',
      cmdline: '/opt/antigravity/antigravity',
    }),
    'app'
  );
  assert.equal(classifyAntigravityProcess({ name: 'chrome', cmdline: 'chrome https://antigravity.dev' }), '');
  assert.equal(classifyAntigravityProcess({}), '');
  assert.equal(classifyAntigravityProcess(null), '');
});

test('isOwnNeneTitle and detectLinuxSession classify titles and Wayland compositors cleanly', () => {
  assert.equal(isOwnNeneTitle('Nene & Muka Overlay'), true);
  assert.equal(isOwnNeneTitle('Nene & Muka Dock'), true);
  assert.equal(isOwnNeneTitle('Nene & Muka Stream'), true);
  assert.equal(isOwnNeneTitle('Nene & Muka \u2014 core-arch'), true);
  assert.equal(isOwnNeneTitle('Nene & Muka - core-arch'), true);
  assert.equal(isOwnNeneTitle('Nene & Muka Agent 1'), true);
  assert.equal(isOwnNeneTitle('main.mjs - Antigravity IDE'), false);
  assert.equal(isOwnNeneTitle(''), false);

  assert.equal(detectLinuxSession({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }), 'x11');
  assert.equal(detectLinuxSession({}), 'x11');
  assert.equal(
    detectLinuxSession({ XDG_SESSION_TYPE: 'wayland', HYPRLAND_INSTANCE_SIGNATURE: 'abc' }),
    'wayland-hyprland'
  );
  assert.equal(
    detectLinuxSession({ WAYLAND_DISPLAY: 'wayland-0', SWAYSOCK: '/run/user/1000/sway.sock' }),
    'wayland-sway'
  );
  assert.equal(
    detectLinuxSession({ XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }),
    'wayland-generic'
  );

  assert.equal(formatAccelLabel('Ctrl+Alt+N', 'darwin'), 'Cmd+Opt+N');
  assert.equal(formatAccelLabel('CommandOrControl+Alt+F', 'darwin'), 'Cmd+Opt+F');
  assert.equal(formatAccelLabel('Ctrl+Alt+N', 'linux'), 'Ctrl+Alt+N');
  assert.equal(formatAccelLabel('CommandOrControl+Alt+F', 'win32'), 'Ctrl+Alt+F');
});

test('trackToDipRect and uiaScaleForScan prevent Retina double-scaling and scale physical Linux X11 rects', () => {
  const retinaScreen = {
    getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1728, height: 1117 }, scaleFactor: 2 }],
    getDisplayMatching: () => ({ scaleFactor: 2 }),
  };

  // macOS DIP rects must not be divided by scaleFactor=2.
  const macInfo = {
    found: true,
    minimized: false,
    coordSpace: 'dip',
    left: 100,
    top: 80,
    width: 1200,
    height: 800,
  };
  assert.deepEqual(trackToDipRect(macInfo, retinaScreen, 'darwin'), {
    x: 100,
    y: 80,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'dip', win: { x: 100, y: 80, width: 1200, height: 800 } },
      retinaScreen,
      'darwin'
    ),
    1
  );

  // macOS with omitted coordSpace also treats coordinates as DIP.
  const macImplicitInfo = {
    found: true,
    minimized: false,
    left: 100,
    top: 80,
    width: 1200,
    height: 800,
  };
  assert.deepEqual(trackToDipRect(macImplicitInfo, retinaScreen, 'darwin'), {
    x: 100,
    y: 80,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan({ win: { x: 100, y: 80, width: 1200, height: 800 } }, retinaScreen, 'darwin'),
    1
  );

  // Linux X11 physical rects divide by matching display scaleFactor when screenToDipRect is absent.
  const x11Info = {
    found: true,
    minimized: false,
    coordSpace: 'physical',
    left: 200,
    top: 160,
    width: 2400,
    height: 1600,
  };
  assert.deepEqual(trackToDipRect(x11Info, retinaScreen, 'linux'), {
    x: 100,
    y: 80,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'physical', win: { x: 200, y: 160, width: 2400, height: 1600 } },
      retinaScreen,
      'linux'
    ),
    2
  );

  // Linux Wayland DIP rects stay unscaled.
  const waylandInfo = {
    found: true,
    minimized: false,
    coordSpace: 'dip',
    left: 120,
    top: 60,
    width: 1100,
    height: 740,
  };
  assert.deepEqual(trackToDipRect(waylandInfo, retinaScreen, 'linux'), {
    x: 120,
    y: 60,
    width: 1100,
    height: 740,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'dip', win: { x: 120, y: 60, width: 1100, height: 740 } },
      retinaScreen,
      'linux'
    ),
    1
  );

  // Windows passes rounded integer rects to screen.screenToDipRect(null, physRect).
  const receivedWinRects = [];
  const winScreen = {
    screenToDipRect: (_w, r) => {
      receivedWinRects.push(r);
      return {
        x: r.x / 1.5,
        y: r.y / 1.5,
        width: r.width / 1.5,
        height: r.height / 1.5,
      };
    },
    getDisplayMatching: () => ({ scaleFactor: 1.5 }),
  };
  const winInfo = { found: true, minimized: false, left: 150.4, top: 89.6, width: 1800.2, height: 1199.8 };
  assert.deepEqual(trackToDipRect(winInfo, winScreen, 'win32'), {
    x: 100,
    y: 60,
    width: 1200,
    height: 800,
  });
  assert.deepEqual(receivedWinRects[0], { x: 150, y: 90, width: 1800, height: 1200 });
  assert.equal(
    uiaScaleForScan({ win: { x: 150, y: 90, width: 1800, height: 1200 } }, winScreen, 'win32'),
    1.5
  );
  assert.equal(
    uiaScaleForScan({ win: { x: NaN, y: 90, width: 1800, height: 1200 } }, winScreen, 'win32'),
    1
  );

  // Invalid / minimized / tiny rects return null; minimum dimensions clamp to 300x220.
  assert.equal(trackToDipRect(null, winScreen, 'win32'), null);
  assert.equal(trackToDipRect({ found: false, width: 1000, height: 800 }, winScreen, 'win32'), null);
  assert.equal(
    trackToDipRect({ found: true, minimized: true, left: 0, top: 0, width: 1000, height: 800 }, winScreen, 'win32'),
    null
  );
  assert.equal(
    trackToDipRect({ found: true, minimized: false, left: 0, top: 0, width: 200, height: 150 }, winScreen, 'win32'),
    null
  );
  assert.deepEqual(
    trackToDipRect({ found: true, minimized: false, coordSpace: 'dip', left: 10, top: 20, width: 270, height: 190 }, retinaScreen, 'darwin'),
    { x: 10, y: 20, width: 300, height: 220 }
  );
});

test('Linux physical coordinate normalization handles mixed-DPI nativeOrigin layouts and nearest-display fallback', () => {
  // 1x left (0..1920) + 2x right (bounds.x=1920, nativeOrigin.x=1920, physical 1920..5760).
  const left1xRight2x = {
    getAllDisplays: () => [
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: 0, y: 0 }, scaleFactor: 1 },
      { bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: 1920, y: 0 }, scaleFactor: 2 },
    ],
    getPrimaryDisplay: () => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      nativeOrigin: { x: 0, y: 0 },
      scaleFactor: 1,
    }),
  };

  const onRight2x = {
    found: true,
    minimized: false,
    coordSpace: 'physical',
    left: 2120,
    top: 200,
    width: 2400,
    height: 1600,
  };
  assert.deepEqual(trackToDipRect(onRight2x, left1xRight2x, 'linux'), {
    x: 2020,
    y: 100,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'physical', win: { x: 2120, y: 200, width: 2400, height: 1600 } },
      left1xRight2x,
      'linux'
    ),
    2
  );

  // 2x left (0..3840) + 1x right (bounds.x=1920, nativeOrigin.x=3840, physical 3840..5760).
  const left2xRight1x = {
    getAllDisplays: () => [
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: 0, y: 0 }, scaleFactor: 2 },
      { bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: 3840, y: 0 }, scaleFactor: 1 },
    ],
    getPrimaryDisplay: () => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      nativeOrigin: { x: 0, y: 0 },
      scaleFactor: 2,
    }),
  };

  const onRight1x = {
    found: true,
    minimized: false,
    coordSpace: 'physical',
    left: 4040,
    top: 120,
    width: 1200,
    height: 800,
  };
  assert.deepEqual(trackToDipRect(onRight1x, left2xRight1x, 'linux'), {
    x: 2120,
    y: 120,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'physical', win: { x: 4040, y: 120, width: 1200, height: 800 } },
      left2xRight1x,
      'linux'
    ),
    1
  );

  // Negative-origin 2x secondary (-3840..0) + 1x primary (0..1920).
  const negSecondary = {
    getAllDisplays: () => [
      { bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: -3840, y: 0 }, scaleFactor: 2 },
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, nativeOrigin: { x: 0, y: 0 }, scaleFactor: 1 },
    ],
    getPrimaryDisplay: () => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      nativeOrigin: { x: 0, y: 0 },
      scaleFactor: 1,
    }),
  };

  const onNegSecondary = {
    found: true,
    minimized: false,
    coordSpace: 'physical',
    left: -3440,
    top: 200,
    width: 2400,
    height: 1600,
  };
  assert.deepEqual(trackToDipRect(onNegSecondary, negSecondary, 'linux'), {
    x: -1720,
    y: 100,
    width: 1200,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'physical', win: { x: -3440, y: 200, width: 2400, height: 1600 } },
      negSecondary,
      'linux'
    ),
    2
  );

  // Off-edge window past the left border of the negative secondary picks nearest display (2x), not primary (1x).
  const offLeftEdge = {
    found: true,
    minimized: false,
    coordSpace: 'physical',
    left: -5000,
    top: 200,
    width: 2000,
    height: 1600,
  };
  assert.deepEqual(trackToDipRect(offLeftEdge, negSecondary, 'linux'), {
    x: -2500,
    y: 100,
    width: 1000,
    height: 800,
  });
  assert.equal(
    uiaScaleForScan(
      { coordSpace: 'physical', win: { x: -5000, y: 200, width: 2000, height: 1600 } },
      negSecondary,
      'linux'
    ),
    2
  );
});

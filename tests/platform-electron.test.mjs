import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyAlwaysOnTop,
  applyAppPlatformFlags,
  applyAppReadyPlatform,
  isCursorInGrabZone,
  platformOverlayWindowOpts,
  raiseOverlayAboveStage,
  resolveWaylandFallbackBounds,
  supportsForwardClickThrough,
  trayIconSize,
} from '../overlay/platform/electron-window.mjs';

test('supportsForwardClickThrough and isCursorInGrabZone handle Linux interactiveBoxes without forward:true', () => {
  assert.equal(supportsForwardClickThrough('win32'), true);
  assert.equal(supportsForwardClickThrough('darwin'), true);
  assert.equal(supportsForwardClickThrough('linux'), false);

  const actorBox = { x: 100, y: 400, width: 120, height: 140 };
  const interactiveBoxes = [
    { id: 'work-stack', x: 500, y: 120, w: 300, h: 120 },
    { id: 'empty', x: 0, y: 0, w: 0, h: 0 },
  ];

  assert.equal(
    isCursorInGrabZone({
      rx: 560,
      ry: 160,
      inside: true,
      cursorInGrabZone: false,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'linux',
    }),
    true
  );

  // Hysteresis pad keeps grab zone active near interactive box edges on Linux.
  assert.equal(
    isCursorInGrabZone({
      rx: 492,
      ry: 160,
      inside: true,
      cursorInGrabZone: true,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'linux',
    }),
    true
  );
  assert.equal(
    isCursorInGrabZone({
      rx: 480,
      ry: 160,
      inside: true,
      cursorInGrabZone: true,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'linux',
    }),
    false
  );

  // Degenerate zero-size boxes should never trap the cursor on Linux.
  assert.equal(
    isCursorInGrabZone({
      rx: 2,
      ry: 2,
      inside: true,
      cursorInGrabZone: true,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'linux',
    }),
    false
  );

  // On win32/darwin, forward:true lets renderer handle interactiveBoxes directly.
  assert.equal(
    isCursorInGrabZone({
      rx: 560,
      ry: 160,
      inside: true,
      cursorInGrabZone: false,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'win32',
    }),
    false
  );
  assert.equal(
    isCursorInGrabZone({
      rx: 560,
      ry: 160,
      inside: true,
      cursorInGrabZone: false,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'darwin',
    }),
    false
  );

  // Actor box still triggers grab zone on all platforms, respecting inside and exitExtra.
  assert.equal(
    isCursorInGrabZone({
      rx: 140,
      ry: 450,
      inside: true,
      cursorInGrabZone: false,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'win32',
    }),
    true
  );
  assert.equal(
    isCursorInGrabZone({
      rx: 92,
      ry: 450,
      inside: true,
      cursorInGrabZone: true,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'win32',
    }),
    true
  );
  assert.equal(
    isCursorInGrabZone({
      rx: 140,
      ry: 450,
      inside: false,
      cursorInGrabZone: true,
      actorBox,
      interactiveBoxes,
      exitExtra: 12,
      platform: 'linux',
    }),
    false
  );
});

test('applyAppPlatformFlags and applyAppReadyPlatform configure OS startup flags and macOS Dock', () => {
  const switches = [];
  const aumids = [];
  const fakeApp = {
    commandLine: { appendSwitch: (k) => switches.push(k) },
    setAppUserModelId: (id) => aumids.push(id),
  };

  applyAppPlatformFlags(fakeApp, 'linux', { aumid: 'nene.app' });
  assert.deepEqual(switches, ['enable-transparent-visuals']);
  assert.deepEqual(aumids, []);

  applyAppPlatformFlags(fakeApp, 'win32', { aumid: 'nene.app' });
  assert.deepEqual(switches, ['enable-transparent-visuals']);
  assert.deepEqual(aumids, ['nene.app']);

  applyAppPlatformFlags(fakeApp, 'win32');
  assert.deepEqual(aumids, ['nene.app']);

  applyAppPlatformFlags(fakeApp, 'darwin', { aumid: 'nene.app' });
  assert.deepEqual(switches, ['enable-transparent-visuals']);
  assert.deepEqual(aumids, ['nene.app']);

  let dockHidden = 0;
  const macApp = { dock: { hide: () => { dockHidden += 1; } } };
  applyAppReadyPlatform(macApp, 'darwin');
  assert.equal(dockHidden, 1);
  applyAppReadyPlatform(macApp, 'linux');
  applyAppReadyPlatform(macApp, 'win32');
  assert.equal(dockHidden, 1);
  assert.doesNotThrow(() => applyAppReadyPlatform({}, 'darwin'));
});

test('platformOverlayWindowOpts, trayIconSize, and applyAlwaysOnTop adapt window and tray behavior per OS', () => {
  assert.deepEqual(platformOverlayWindowOpts('linux'), { type: 'toolbar' });
  assert.deepEqual(platformOverlayWindowOpts('win32'), {});
  assert.deepEqual(platformOverlayWindowOpts('darwin'), {});
  assert.equal(platformOverlayWindowOpts('win32').type, undefined);

  assert.deepEqual(trayIconSize('darwin'), { width: 22, height: 22 });
  assert.deepEqual(trayIconSize('linux'), { width: 22, height: 22 });
  assert.deepEqual(trayIconSize('win32'), { width: 32, height: 32 });

  const macCalls = [];
  applyAlwaysOnTop(
    {
      setAlwaysOnTop: (on, level) => macCalls.push(['aot', on, level]),
      setVisibleOnAllWorkspaces: (on, opts) => macCalls.push(['ws', on, opts]),
    },
    'darwin'
  );
  assert.deepEqual(macCalls, [
    ['ws', true, { visibleOnFullScreen: true }],
    ['aot', true, 'pop-up-menu'],
  ]);

  const winCalls = [];
  applyAlwaysOnTop(
    {
      setAlwaysOnTop: (on, level) => winCalls.push(['aot', on, level]),
      setVisibleOnAllWorkspaces: (on, opts) => winCalls.push(['ws', on, opts]),
    },
    'win32'
  );
  assert.deepEqual(winCalls, [['aot', true, 'pop-up-menu']]);

  const linuxCalls = [];
  applyAlwaysOnTop(
    {
      setAlwaysOnTop: (on, level) => linuxCalls.push(['aot', on, level]),
      setVisibleOnAllWorkspaces: (on, opts) => linuxCalls.push(['ws', on, opts]),
    },
    'linux'
  );
  assert.deepEqual(linuxCalls, [['aot', true, 'pop-up-menu']]);
});

test('resolveWaylandFallbackBounds prefers cursor display workArea and falls back to primary display', () => {
  const primaryOnly = resolveWaylandFallbackBounds(
    { found: true, waylandFallback: true, width: 0, height: 0 },
    { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 28, width: 1920, height: 1052 } }) }
  );
  assert.deepEqual(primaryOnly, { x: 0, y: 28, width: 1920, height: 1052 });

  const cursorDisplay = resolveWaylandFallbackBounds(
    { found: true, waylandFallback: true, width: 0, height: 0 },
    {
      getCursorScreenPoint: () => ({ x: 2100, y: 400 }),
      getDisplayNearestPoint: (pt) =>
        pt.x >= 1920
          ? { workArea: { x: 1920.4, y: 31.6, width: 2559.7, height: 1408.2 } }
          : { workArea: { x: 0, y: 28, width: 1920, height: 1052 } },
      getPrimaryDisplay: () => ({ workArea: { x: 0, y: 28, width: 1920, height: 1052 } }),
    }
  );
  assert.deepEqual(cursorDisplay, { x: 1920, y: 32, width: 2560, height: 1408 });

  // Non-fallback or sized windows return null so normal trackToDipRect handles them.
  assert.equal(
    resolveWaylandFallbackBounds(
      { found: true, waylandFallback: false, width: 0, height: 0 },
      { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
    ),
    null
  );
  assert.equal(
    resolveWaylandFallbackBounds(
      { found: true, waylandFallback: true, width: 1200, height: 800 },
      { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
    ),
    null
  );
  assert.equal(
    resolveWaylandFallbackBounds(
      { found: true, minimized: true, waylandFallback: true, width: 0, height: 0 },
      { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
    ),
    null
  );
});

test('raiseOverlayAboveStage re-asserts topmost z-order and moveTop across platforms', () => {
  const winCalls = [];
  raiseOverlayAboveStage(
    {
      setAlwaysOnTop: (on, level) => winCalls.push(['aot', on, level]),
      moveTop: () => winCalls.push(['top']),
    },
    'win32'
  );
  assert.deepEqual(winCalls, [
    ['aot', true, 'pop-up-menu'],
    ['top'],
  ]);

  const macCalls = [];
  raiseOverlayAboveStage(
    {
      setVisibleOnAllWorkspaces: (on, opts) => macCalls.push(['ws', on, opts]),
      setAlwaysOnTop: (on, level) => macCalls.push(['aot', on, level]),
      moveTop: () => macCalls.push(['top']),
    },
    'darwin'
  );
  assert.deepEqual(macCalls, [
    ['ws', true, { visibleOnFullScreen: true }],
    ['aot', true, 'pop-up-menu'],
    ['top'],
  ]);

  assert.doesNotThrow(() => raiseOverlayAboveStage(null, 'win32'));
  assert.doesNotThrow(() =>
    raiseOverlayAboveStage(
      {
        setAlwaysOnTop: () => {},
        moveTop: () => {
          throw new Error('unsupported');
        },
      },
      'linux'
    )
  );
});

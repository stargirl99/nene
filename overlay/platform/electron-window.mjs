function pointInBox(x, y, box, extra = 0) {
  if (!box) return false;
  const bw = box.width ?? box.w ?? 0;
  const bh = box.height ?? box.h ?? 0;
  if (!Number.isFinite(box.x) || !Number.isFinite(box.y) || !Number.isFinite(bw) || !Number.isFinite(bh)) {
    return false;
  }
  if (bw <= 0 || bh <= 0) return false;
  return (
    x >= box.x - extra &&
    x <= box.x + bw + extra &&
    y >= box.y - extra &&
    y <= box.y + bh + extra
  );
}

export function applyAppPlatformFlags(app, platform = process.platform, opts = {}) {
  if (!app) return;
  if (platform === 'linux') {
    // Required on Linux compositors for RGBA transparency without black fallback frames.
    app.commandLine?.appendSwitch?.('enable-transparent-visuals');
    return;
  }
  if (platform === 'win32' && opts?.aumid) {
    app.setAppUserModelId?.(opts.aumid);
  }
}

export function applyAppReadyPlatform(app, platform = process.platform) {
  if (!app) return;
  if (platform === 'darwin') {
    // Hide the Dock icon so overlay windows behave like a background menu-bar accessory.
    app.dock?.hide?.();
  }
}

export function platformOverlayWindowOpts(platform = process.platform) {
  if (platform === 'linux') {
    // Signal tiling WMs (i3, Sway, Hyprland) to float the overlay without borders or tiling.
    return { type: 'toolbar' };
  }
  return {};
}

export function applyAlwaysOnTop(win, platform = process.platform, level = 'pop-up-menu') {
  if (!win) return;
  if (platform === 'darwin') {
    // Must precede setAlwaysOnTop so the overlay follows fullscreen Spaces on macOS.
    win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
  }
  win.setAlwaysOnTop?.(true, level);
}

export function raiseOverlayAboveStage(win, platform = process.platform, level = 'pop-up-menu') {
  if (!win) return;
  applyAlwaysOnTop(win, platform, level);
  // Re-assert topmost z-order without stealing focus; prevents hardware-accelerated App windows from burying the overlay.
  try {
    win.moveTop?.();
  } catch {
    // ignore unsupported platform moveTop errors
  }
}

export function trayIconSize(platform = process.platform) {
  if (platform === 'darwin' || platform === 'linux') {
    return { width: 22, height: 22 };
  }
  return { width: 32, height: 32 };
}

export function supportsForwardClickThrough(platform = process.platform) {
  return platform === 'win32' || platform === 'darwin';
}

export function isCursorInGrabZone({
  rx,
  ry,
  inside,
  cursorInGrabZone = false,
  actorBox = null,
  interactiveBoxes = [],
  exitExtra = 0,
  platform = process.platform,
} = {}) {
  if (!inside || !Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  const pad = cursorInGrabZone && Number.isFinite(exitExtra) && exitExtra > 0 ? exitExtra : 0;
  if (pointInBox(rx, ry, actorBox, pad)) return true;

  // Electron ignores { forward: true } on Linux, so disable click-through whenever hovering UI boxes.
  if (!supportsForwardClickThrough(platform) && Array.isArray(interactiveBoxes)) {
    for (let i = 0; i < interactiveBoxes.length; i++) {
      if (pointInBox(rx, ry, interactiveBoxes[i], pad)) return true;
    }
  }
  return false;
}

export function resolveWaylandFallbackBounds(info, screenApi) {
  if (!info || !info.waylandFallback) return null;
  if (info.found === false || info.minimized) return null;
  if (Number.isFinite(info.width) && info.width > 0 && Number.isFinite(info.height) && info.height > 0) {
    return null;
  }
  if (!screenApi) return null;

  let display = null;
  try {
    if (
      typeof screenApi.getCursorScreenPoint === 'function' &&
      typeof screenApi.getDisplayNearestPoint === 'function'
    ) {
      const pt = screenApi.getCursorScreenPoint();
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        display = screenApi.getDisplayNearestPoint(pt);
      }
    }
  } catch {
    // Fall back to primary display when cursor lookup fails.
  }

  if (!display && typeof screenApi.getPrimaryDisplay === 'function') {
    try {
      display = screenApi.getPrimaryDisplay();
    } catch {
      display = null;
    }
  }

  const area = display?.workArea || display?.bounds;
  if (
    !area ||
    !Number.isFinite(area.x) ||
    !Number.isFinite(area.y) ||
    !Number.isFinite(area.width) ||
    !Number.isFinite(area.height) ||
    area.width <= 0 ||
    area.height <= 0
  ) {
    return null;
  }

  return {
    x: Math.round(area.x),
    y: Math.round(area.y),
    width: Math.max(300, Math.round(area.width)),
    height: Math.max(220, Math.round(area.height)),
  };
}

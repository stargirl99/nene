function validScaleFactor(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
}

function isDipCoordSpace(coordSpace, platform) {
  return coordSpace === 'dip' || (platform === 'darwin' && !coordSpace);
}

function displayPhysicalBounds(display) {
  const b = display?.bounds;
  if (!b) return null;
  const sf = validScaleFactor(display.scaleFactor);
  const ox = Number.isFinite(display?.nativeOrigin?.x) ? display.nativeOrigin.x : b.x * sf;
  const oy = Number.isFinite(display?.nativeOrigin?.y) ? display.nativeOrigin.y : b.y * sf;
  const width = b.width * sf;
  const height = b.height * sf;
  return { x: ox, y: oy, width, height, sf, bounds: b };
}

function edgeDistanceSq(rect, px, py) {
  const dx =
    px < rect.x
      ? rect.x - px
      : px > rect.x + rect.width
        ? px - (rect.x + rect.width)
        : 0;
  const dy =
    py < rect.y
      ? rect.y - py
      : py > rect.y + rect.height
        ? py - (rect.y + rect.height)
        : 0;
  return dx * dx + dy * dy;
}

function findLinuxDisplayForPhysicalRect(physRect, screenApi) {
  if (!screenApi) return null;
  const cx = physRect.x + physRect.width / 2;
  const cy = physRect.y + physRect.height / 2;

  if (typeof screenApi.getAllDisplays === 'function') {
    const displays = screenApi.getAllDisplays();
    if (Array.isArray(displays) && displays.length > 0) {
      let nearest = null;
      let nearestDist = Infinity;

      for (const d of displays) {
        const pb = displayPhysicalBounds(d);
        if (!pb) continue;
        if (cx >= pb.x && cx < pb.x + pb.width && cy >= pb.y && cy < pb.y + pb.height) {
          return d;
        }
        const dist = edgeDistanceSq(pb, cx, cy);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = d;
        }
      }

      if (nearest) return nearest;
      if (typeof screenApi.getPrimaryDisplay === 'function') {
        const primary = screenApi.getPrimaryDisplay();
        if (primary) return primary;
      }
      return displays[0];
    }
  }

  if (typeof screenApi.getPrimaryDisplay === 'function') {
    const primary = screenApi.getPrimaryDisplay();
    if (primary) return primary;
  }
  if (typeof screenApi.getDisplayMatching === 'function') {
    return screenApi.getDisplayMatching(physRect);
  }
  return null;
}

export function trackToDipRect(info, screenApi, platform = process.platform) {
  if (!info || !info.found || info.minimized) return null;
  if (
    !Number.isFinite(info.left) ||
    !Number.isFinite(info.top) ||
    !Number.isFinite(info.width) ||
    !Number.isFinite(info.height)
  ) {
    return null;
  }
  if (info.width < 260 || info.height < 180) return null;

  if (isDipCoordSpace(info.coordSpace, platform)) {
    return {
      x: Math.round(info.left),
      y: Math.round(info.top),
      width: Math.max(300, Math.round(info.width)),
      height: Math.max(220, Math.round(info.height)),
    };
  }

  const physRect = { x: info.left, y: info.top, width: info.width, height: info.height };

  if (platform === 'win32' && typeof screenApi?.screenToDipRect === 'function') {
    // Pass null so Electron resolves DPI from the display containing physRect across mixed-DPI monitors.
    const roundedPhys = {
      x: Math.round(physRect.x),
      y: Math.round(physRect.y),
      width: Math.round(physRect.width),
      height: Math.round(physRect.height),
    };
    const dipRect = screenApi.screenToDipRect(null, roundedPhys);
    return {
      x: Math.round(dipRect.x),
      y: Math.round(dipRect.y),
      width: Math.max(300, Math.round(dipRect.width)),
      height: Math.max(220, Math.round(dipRect.height)),
    };
  }

  if (platform === 'linux') {
    const display = findLinuxDisplayForPhysicalRect(physRect, screenApi);
    const pb = displayPhysicalBounds(display);
    if (pb) {
      return {
        x: Math.round(pb.bounds.x + (physRect.x - pb.x) / pb.sf),
        y: Math.round(pb.bounds.y + (physRect.y - pb.y) / pb.sf),
        width: Math.max(300, Math.round(physRect.width / pb.sf)),
        height: Math.max(220, Math.round(physRect.height / pb.sf)),
      };
    }
    const sf = validScaleFactor(display?.scaleFactor);
    return {
      x: Math.round(physRect.x / sf),
      y: Math.round(physRect.y / sf),
      width: Math.max(300, Math.round(physRect.width / sf)),
      height: Math.max(220, Math.round(physRect.height / sf)),
    };
  }

  return {
    x: Math.round(physRect.x),
    y: Math.round(physRect.y),
    width: Math.max(300, Math.round(physRect.width)),
    height: Math.max(220, Math.round(physRect.height)),
  };
}

export function uiaScaleForScan(scan, screenApi, platform = process.platform) {
  if (
    !scan?.win ||
    !Number.isFinite(scan.win.x) ||
    !Number.isFinite(scan.win.y) ||
    !Number.isFinite(scan.win.width) ||
    !Number.isFinite(scan.win.height)
  ) {
    return 1;
  }
  if (isDipCoordSpace(scan.coordSpace, platform)) return 1;

  try {
    const physRect = {
      x: Math.round(scan.win.x),
      y: Math.round(scan.win.y),
      width: Math.max(1, Math.round(scan.win.width)),
      height: Math.max(1, Math.round(scan.win.height)),
    };

    if (platform === 'linux') {
      const display = findLinuxDisplayForPhysicalRect(physRect, screenApi);
      return validScaleFactor(display?.scaleFactor);
    }

    const dipRect =
      platform === 'win32' && typeof screenApi?.screenToDipRect === 'function'
        ? screenApi.screenToDipRect(null, physRect)
        : physRect;
    const display =
      typeof screenApi?.getDisplayMatching === 'function'
        ? screenApi.getDisplayMatching(dipRect)
        : null;
    return validScaleFactor(display?.scaleFactor);
  } catch {
    return 1;
  }
}

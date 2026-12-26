function containsPoint(rect, point) {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

function edgeDistanceSq(rect, point) {
  const dx =
    point.x < rect.x
      ? rect.x - point.x
      : point.x > rect.x + rect.width
        ? point.x - (rect.x + rect.width)
        : 0;
  const dy =
    point.y < rect.y
      ? rect.y - point.y
      : point.y > rect.y + rect.height
        ? point.y - (rect.y + rect.height)
        : 0;
  return dx * dx + dy * dy;
}

export function pickDisplay(displays, point) {
  if (!Array.isArray(displays) || displays.length === 0) return null;
  if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') {
    return displays[0];
  }

  for (const d of displays) {
    if (d?.bounds && containsPoint(d.bounds, point)) {
      return d;
    }
  }

  let best = displays[0];
  let bestDist = Infinity;
  for (const d of displays) {
    if (!d?.bounds) continue;
    const dist = edgeDistanceSq(d.bounds, point);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

export function dockBounds(workArea, size = { w: 320, h: 196 }, margin = 16) {
  const w = Math.min(size.w, Math.max(200, workArea.width - margin * 2));
  const h = Math.min(size.h, Math.max(120, workArea.height - margin * 2));
  const x = Math.round(workArea.x + workArea.width - w - margin);
  const y = Math.round(workArea.y + workArea.height - h - margin);
  return { x, y, width: Math.round(w), height: Math.round(h) };
}

export function oppositeEdge(direction) {
  if (direction === 'left') return 'right';
  if (direction === 'right') return 'left';
  if (direction === 'up') return 'bottom';
  if (direction === 'down') return 'top';
  return 'left';
}

export function computeTransferDirection(fromRect, toRect, fromKind = 'ide', toKind = 'ide') {
  if (
    fromRect &&
    toRect &&
    typeof fromRect.x === 'number' &&
    typeof toRect.x === 'number' &&
    typeof fromRect.width === 'number' &&
    typeof toRect.width === 'number'
  ) {
    const cxA = fromRect.x + fromRect.width / 2;
    const cyA = (fromRect.y || 0) + (fromRect.height || 0) / 2;
    const cxB = toRect.x + toRect.width / 2;
    const cyB = (toRect.y || 0) + (toRect.height || 0) / 2;
    const dx = cxB - cxA;
    const dy = cyB - cyA;
    if (Math.abs(dx) >= 60 || Math.abs(dy) >= 60) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        return dx >= 0 ? 'right' : 'left';
      }
      return dy >= 0 ? 'down' : 'up';
    }
  }
  if (fromKind === 'ide' && toKind === 'app') return 'right';
  if (fromKind === 'app' && toKind === 'ide') return 'left';
  return 'right';
}


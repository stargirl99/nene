import { ACTOR_BOX, type ActorFrame, type Box, type Vec } from './types.ts';

/**
 * Axis-aligned hit box in CSS window coordinates covering Nene's visible 122x132 body.
 */
export function actorHitBox(frame: ActorFrame, pad = 0): Box {
  const { x, y } = frame.pos;
  if (frame.pose === 'climb') {
    const cx = frame.rotation > 0 ? x + 46 : x - 46;
    const cy = y - 62;
    const hw = 68 + pad;
    const hh = 58 + pad;
    return { x: cx - hw, y: cy - hh, width: hw * 2, height: hh * 2 };
  }
  if (frame.pose === 'hang') {
    const hw = ACTOR_BOX.halfW + pad;
    const top = y - 6 - pad;
    const bottom = y + ACTOR_BOX.height + 6 + pad;
    return { x: x - hw, y: top, width: hw * 2, height: bottom - top };
  }
  const hw = ACTOR_BOX.halfW + pad;
  const top = y - ACTOR_BOX.height - 6 - pad;
  const bottom = y + 8 + pad;
  return { x: x - hw, y: top, width: hw * 2, height: bottom - top };
}

export function isPointInBox(pt: Vec, b: Box): boolean {
  return pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
}

/**
 * Fallback silhouette check in CSS window coordinates matching Nene's visible 122x132 body.
 * Keeps grabbing reliable on hair/hoodie edges, between 3D idle-throttle frames, and when Muka overlaps her.
 */
export function isPointOnNene(pt: Vec, frame: ActorFrame, pad = 0): boolean {
  return isPointInBox(pt, actorHitBox(frame, pad));
}


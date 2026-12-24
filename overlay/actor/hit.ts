import { ACTOR_BOX, type ActorFrame, type Vec } from './types.ts';

/**
 * Fallback silhouette check in CSS window coordinates matching Nene's visible 122x132 body.
 * Keeps grabbing reliable on hair/hoodie edges, between 3D idle-throttle frames, and when Muka overlaps her.
 */
export function isPointOnNene(pt: Vec, frame: ActorFrame): boolean {
  const { x, y } = frame.pos;
  if (frame.pose === 'climb') {
    const cx = frame.rotation > 0 ? x + 46 : x - 46;
    const cy = y - 62;
    return Math.abs(pt.x - cx) <= 68 && Math.abs(pt.y - cy) <= 58;
  }
  if (frame.pose === 'hang') {
    return Math.abs(pt.x - x) <= ACTOR_BOX.halfW && pt.y >= y - 6 && pt.y <= y + ACTOR_BOX.height + 6;
  }
  const top = y - ACTOR_BOX.height - 6;
  const bottom = y + 8;
  return Math.abs(pt.x - x) <= ACTOR_BOX.halfW && pt.y >= top && pt.y <= bottom;
}


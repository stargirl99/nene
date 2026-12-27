import { nearestSurface } from './surfaces.ts';
import type { Body, Impact, PhysInput, Surface } from './types.ts';

export const PHYS = {
  GRAVITY: 2200,
  WALK: 54,
  RUN: 190,
  CLIMB: 70,
  WALL_SLIDE: 125,
  JUMP_V: 620,
  WALL_JUMP_VX: 240,
  WALL_JUMP_VY: 540,
  MANTLE_TOL: 26,
  MAX_FALL: 1400,
  RESTITUTION: 0.25,
  GROUND_FRICTION: 14,
  WALK_ACCEL: 900,
  RUN_ACCEL: 1400,
};

function findByKind(surfaces: Surface[], kind: Surface['kind']): Surface | undefined {
  for (let i = 0; i < surfaces.length; i++) {
    if (surfaces[i].kind === kind) return surfaces[i];
  }
  return undefined;
}

function getBounds(surfaces: Surface[]) {
  const floor = findByKind(surfaces, 'floor');
  const ceiling = findByKind(surfaces, 'ceiling');
  const leftW = findByKind(surfaces, 'wall-left');
  const rightW = findByKind(surfaces, 'wall-right');
  return {
    minX: leftW ? leftW.a.x : floor ? floor.a.x : 0,
    maxX: rightW ? rightW.a.x : floor ? floor.b.x : 300,
    minY: ceiling ? ceiling.a.y : 32,
    maxY: floor ? floor.a.y : 200,
    floor,
    ceiling,
    leftW,
    rightW,
  };
}

function clampPos(x: number, y: number, b: ReturnType<typeof getBounds>) {
  return {
    x: Math.max(b.minX, Math.min(b.maxX, x)),
    y: Math.max(b.minY, Math.min(b.maxY, y)),
  };
}

export function physicsStep(
  body: Body,
  surfaces: Surface[],
  input: PhysInput,
  dt = 1 / 120
): Body {
  const b = getBounds(surfaces);
  let { x, y } = body.pos;
  let { x: vx, y: vy } = body.vel;
  let mode = body.mode;
  let surfaceId = body.surfaceId;
  let facing: 1 | -1 = mode !== 'air' && input.moveX !== 0 ? input.moveX : body.facing;
  let impact: Impact | undefined;

  const noteImpact = (surface: Impact['surface'], speed: number) => {
    if (!impact || speed > impact.speed) {
      impact = { surface, speed };
    }
  };

  if (mode === 'held') {
    const p = clampPos(x, y, b);
    return { pos: p, vel: { x: 0, y: 0 }, mode: 'held', surfaceId: null, facing };
  }

  // Re-snap if the surface moved out from under the body (e.g. window resize).
  // Dynamic ledges and interior walls drop into air when removed instead of teleporting.
  if (mode === 'ground' || mode === 'wall' || mode === 'ceiling') {
    let curSurf = surfaces.find((s) => s.id === surfaceId);
    const dynamicMissing =
      !curSurf &&
      surfaceId &&
      ((mode === 'ground' && surfaceId !== 'floor') ||
        (mode === 'wall' && surfaceId !== 'wall-left' && surfaceId !== 'wall-right'));

    if (dynamicMissing) {
      mode = 'air';
      surfaceId = null;
    } else {
      if (!curSurf) {
        const kinds =
          mode === 'ground'
            ? (['floor', 'ledge'] as const)
            : mode === 'wall'
              ? (['wall-left', 'wall-right'] as const)
              : (['ceiling'] as const);
        const near = nearestSurface({ x, y }, surfaces, [...kinds]);
        curSurf = near.surface;
        surfaceId = curSurf.id;
      }

      if (mode === 'ground') {
        y = curSurf.a.y;
        x = Math.max(curSurf.a.x, Math.min(curSurf.b.x, x));
      } else if (mode === 'wall') {
        x = curSurf.a.x;
        y = Math.max(curSurf.a.y, Math.min(curSurf.b.y, y));
      } else if (mode === 'ceiling') {
        y = curSurf.a.y;
        x = Math.max(curSurf.a.x, Math.min(curSurf.b.x, x));
      }
    }
  }

  if (mode === 'ground') {
    const curSurf = surfaces.find((s) => s.id === surfaceId) || b.floor;
    const speedMul = Math.max(0.5, Math.min(2, input.speedMul ?? 1));
    const speed = (input.run ? PHYS.RUN : PHYS.WALK) * speedMul;

    if (input.moveX !== 0) {
      const targetVx = input.moveX * speed;
      const reversing = vx !== 0 && Math.sign(vx) !== input.moveX;
      const accel = (input.run ? PHYS.RUN_ACCEL : PHYS.WALK_ACCEL) * (reversing ? 1.45 : 1);
      const maxDelta = accel * dt;
      const diff = targetVx - vx;
      vx = Math.abs(diff) <= maxDelta ? targetVx : vx + Math.sign(diff) * maxDelta;
    } else {
      const decay = Math.exp(-PHYS.GROUND_FRICTION * dt);
      vx *= decay;
      if (Math.abs(vx) < 4) vx = 0;
    }

    x += vx * dt;
    vy = 0;

    // Transition to wall climb if near any climbable wall (outer edges or interior sidePane border).
    let climbWall: Surface | null = null;
    if (input.climb > 0) {
      for (const s of surfaces) {
        if (s.kind !== 'wall-left' && s.kind !== 'wall-right') continue;
        if (y < s.a.y - 2 || y > s.b.y + 2) continue;
        const nearWall = Math.abs(x - s.a.x) <= 4;
        if (!nearWall) continue;
        if (s.id === 'wall-right' && input.moveX < 0) continue;
        if (s.id === 'wall-left' && input.moveX > 0) continue;
        climbWall = s;
        break;
      }
    }

    if (climbWall) {
      mode = 'wall';
      surfaceId = climbWall.id;
      x = climbWall.a.x;
      vx = 0;
      facing = climbWall.kind === 'wall-left' ? -1 : 1;
    } else if (input.jump) {
      mode = 'air';
      surfaceId = null;
      const jv =
        typeof input.jumpV === 'number' && Number.isFinite(input.jumpV)
          ? Math.max(300, Math.min(820, input.jumpV))
          : PHYS.JUMP_V;
      vy = -jv;
    } else if (input.release && curSurf && curSurf.kind === 'ledge') {
      mode = 'air';
      surfaceId = null;
      y += 2;
    } else if (curSurf) {
      if (curSurf.kind === 'ledge' && (x < curSurf.a.x || x > curSurf.b.x)) {
        mode = 'air';
        surfaceId = null;
      } else {
        x = Math.max(curSurf.a.x, Math.min(curSurf.b.x, x));
        y = curSurf.a.y;
      }
    }
  } else if (mode === 'wall') {
    const wall = surfaces.find((s) => s.id === surfaceId);
    if (!wall) {
      mode = 'air';
      surfaceId = null;
    } else if (input.jump) {
      // Wall-jump kicks away from the wall with an angled athletic launch.
      const awayDir: 1 | -1 =
        input.moveX !== 0 ? input.moveX : wall.kind === 'wall-right' ? -1 : 1;
      const wjv =
        typeof input.jumpV === 'number' && Number.isFinite(input.jumpV)
          ? Math.max(340, Math.min(720, input.jumpV))
          : PHYS.WALL_JUMP_VY;
      mode = 'air';
      surfaceId = null;
      vx = awayDir * PHYS.WALL_JUMP_VX;
      vy = -wjv;
      facing = awayDir;
    } else if (input.release) {
      mode = 'air';
      surfaceId = null;
      if (input.moveX !== 0) {
        vx = input.moveX * PHYS.RUN;
        vy = -340;
      } else {
        vx = wall.kind === 'wall-right' ? -40 : wall.kind === 'wall-left' ? 40 : 0;
      }
    } else {
      x = wall.a.x;
      vx = 0;
      vy = input.wallSlide ? PHYS.WALL_SLIDE : -input.climb * PHYS.CLIMB;
      y += vy * dt;

      // Only transition to ceiling/floor when the wall physically meets them; interior walls release instead of teleporting.
      const meetsCeiling = Boolean(b.ceiling && Math.abs(wall.a.y - b.ceiling.a.y) <= 8);
      const meetsFloor = Boolean(b.floor && Math.abs(wall.b.y - b.floor.a.y) <= 8);

      if (y <= wall.a.y && input.climb > 0) {
        if (meetsCeiling && b.ceiling) {
          mode = 'ceiling';
          surfaceId = b.ceiling.id;
          y = b.ceiling.a.y;
          vy = 0;
        } else {
          mode = 'air';
          surfaceId = null;
          y = wall.a.y;
          vx = wall.kind === 'wall-right' ? -70 : 70;
          vy = -180;
        }
      } else if (y >= wall.b.y) {
        if (meetsFloor && b.floor) {
          mode = 'ground';
          surfaceId = b.floor.id;
          y = b.floor.a.y;
          vy = 0;
        } else {
          mode = 'air';
          surfaceId = null;
          y = wall.b.y;
          vx = wall.kind === 'wall-right' ? -40 : 40;
          vy = 20;
        }
      } else {
        y = Math.max(wall.a.y, Math.min(wall.b.y, y));
      }
    }
  } else if (mode === 'ceiling') {
    const ceil = surfaces.find((s) => s.id === surfaceId) || b.ceiling;
    if (!ceil || input.release) {
      mode = 'air';
      surfaceId = null;
      vy = 20;
    } else {
      const speed = input.run ? PHYS.RUN * 0.7 : PHYS.CLIMB;
      const targetVx = input.moveX * speed;
      const maxDelta = 640 * dt;
      const diff = targetVx - vx;
      vx = Math.abs(diff) <= maxDelta ? targetVx : vx + Math.sign(diff) * maxDelta;
      x += vx * dt;
      y = ceil.a.y;
      vy = 0;

      if (input.climb < 0 && b.rightW && x >= b.rightW.a.x - 2) {
        mode = 'wall';
        surfaceId = b.rightW.id;
        x = b.rightW.a.x;
        vx = 0;
      } else if (input.climb < 0 && b.leftW && x <= b.leftW.a.x + 2) {
        mode = 'wall';
        surfaceId = b.leftW.id;
        x = b.leftW.a.x;
        vx = 0;
      } else {
        x = Math.max(ceil.a.x, Math.min(ceil.b.x, x));
      }
    }
  } else {
    // Air mode: swept collision against horizontal surfaces (floor and ledges) prevents tunneling.
    const prevX = x;
    const prevY = y;
    if (input.moveX !== 0) {
      const targetVx = input.moveX * (input.run ? PHYS.RUN : PHYS.WALK * 2.2);
      vx += (targetVx - vx) * Math.min(1, dt * 6);
    }
    const fallCap = Math.max(PHYS.MAX_FALL, Math.abs(vy));
    vy = Math.min(fallCap, vy + PHYS.GRAVITY * dt);

    let nextX = prevX + vx * dt;
    let nextY = prevY + vy * dt;

    if (nextX < b.minX) {
      noteImpact('wall', Math.abs(vx));
      nextX = b.minX;
      vx = Math.abs(vx) * PHYS.RESTITUTION;
    } else if (nextX > b.maxX) {
      noteImpact('wall', Math.abs(vx));
      nextX = b.maxX;
      vx = -Math.abs(vx) * PHYS.RESTITUTION;
    }

    if (nextY < b.minY) {
      noteImpact('ceiling', Math.abs(vy));
      nextY = b.minY;
      vy = Math.abs(vy) * PHYS.RESTITUTION;
    }

    let landed: { surf: Surface; hitX: number; hitY: number; t: number } | null = null;
    if (vy > 0) {
      for (const s of surfaces) {
        if (s.kind !== 'floor' && s.kind !== 'ledge') continue;
        const sy = s.a.y;
        if (prevY <= sy + 0.5 && nextY >= sy) {
          const dy = nextY - prevY;
          const t = dy > 1e-6 ? (sy - prevY) / dy : 1;
          const hitX = prevX + (nextX - prevX) * t;
          if (hitX >= s.a.x - 2 && hitX <= s.b.x + 2) {
            if (!landed || t < landed.t) {
              landed = { surf: s, hitX: Math.max(s.a.x, Math.min(s.b.x, hitX)), hitY: sy, t };
            }
          }
        }
      }
    }

    // Ledge mantle: if airborne near a ledge lip while actively moving horizontally toward it,
    // catch and pull cleanly onto the ledge instead of clipping just under it.
    if (!landed && !input.release && input.moveX !== 0 && vy >= -120 && vy <= 420) {
      for (const s of surfaces) {
        if (s.kind !== 'ledge') continue;
        const sy = s.a.y;
        if (nextY > sy && nextY <= sy + PHYS.MANTLE_TOL) {
          const nearLeftLip = input.moveX > 0 && nextX >= s.a.x - 10 && nextX <= s.a.x + 28;
          const nearRightLip = input.moveX < 0 && nextX <= s.b.x + 10 && nextX >= s.b.x - 28;
          const overSpan = nextX >= s.a.x && nextX <= s.b.x;
          if (nearLeftLip || nearRightLip || (overSpan && vy > 0)) {
            landed = {
              surf: s,
              hitX: Math.max(s.a.x, Math.min(s.b.x, nextX)),
              hitY: sy,
              t: 1,
            };
            break;
          }
        }
      }
    }

    if (landed) {
      x = landed.hitX;
      y = landed.hitY;
      noteImpact('floor', Math.abs(vy));
      if (Math.abs(vy) > 900) {
        vy = -Math.abs(vy) * PHYS.RESTITUTION;
        vx *= 0.7;
        mode = 'air';
        surfaceId = null;
      } else {
        vy = 0;
        vx *= 0.45;
        mode = 'ground';
        surfaceId = landed.surf.id;
      }
    } else {
      x = nextX;
      y = nextY;
      if (y >= b.maxY && b.floor) {
        y = b.maxY;
        noteImpact('floor', Math.abs(vy));
        if (Math.abs(vy) > 900) {
          vy = -Math.abs(vy) * PHYS.RESTITUTION;
        } else {
          vy = 0;
          mode = 'ground';
          surfaceId = b.floor.id;
        }
      }
    }
  }

  const clamped = clampPos(x, y, b);
  return impact
    ? {
        pos: clamped,
        vel: { x: vx, y: vy },
        mode,
        surfaceId,
        facing,
        impact,
      }
    : {
        pos: clamped,
        vel: { x: vx, y: vy },
        mode,
        surfaceId,
        facing,
      };
}

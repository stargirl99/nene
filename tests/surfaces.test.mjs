import test from 'node:test';
import assert from 'node:assert/strict';
import { addLedges, nearestSurface, windowSurfaces } from '../overlay/actor/surfaces.ts';

test('windowSurfaces produces floor, left wall, right wall, ceiling for 1280x800', () => {
  const s = windowSurfaces(1280, 800);
  assert.equal(s.length, 4);
  const byKind = Object.fromEntries(s.map((x) => [x.kind, x]));
  assert.deepEqual(byKind.floor.a, { x: 61, y: 776 });
  assert.deepEqual(byKind.floor.b, { x: 1219, y: 776 });
  assert.deepEqual(byKind.ceiling.a, { x: 61, y: 32 });
  assert.deepEqual(byKind.ceiling.b, { x: 1219, y: 32 });
  assert.equal(byKind['wall-left'].a.x, 61);
  assert.equal(byKind['wall-right'].a.x, 1219);
});

test('tiny window still produces 4 non-degenerate surfaces', () => {
  const s = windowSurfaces(300, 220);
  assert.equal(s.length, 4);
  const floor = s.find((x) => x.kind === 'floor');
  assert.ok(floor.b.x - floor.a.x >= 1);
  const wall = s.find((x) => x.kind === 'wall-left');
  assert.ok(wall.b.y - wall.a.y >= 1);

  const ultra = windowSurfaces(100, 80);
  const uFloor = ultra.find((x) => x.kind === 'floor');
  assert.ok(uFloor.b.x - uFloor.a.x >= 1);
});

test('addLedges keeps wide rects and drops ledges narrower than minWidth', () => {
  const base = windowSurfaces(1280, 800);
  const withLedges = addLedges(base, [
    { id: 'narrow', x: 100, y: 400, w: 90, h: 40 },
    { id: 'chat', x: 200, y: 600, w: 420, h: 80, label: 'Chat' },
  ]);
  const ledges = withLedges.filter((s) => s.kind === 'ledge');
  assert.equal(ledges.length, 1);
  assert.equal(ledges[0].id, 'ledge:chat');
  assert.deepEqual(ledges[0].a, { x: 200, y: 600 });
  assert.deepEqual(ledges[0].b, { x: 620, y: 600 });
});

test('nearestSurface picks closest point and honors kind filter', () => {
  const s = windowSurfaces(1280, 800);
  const nearFloor = nearestSurface({ x: 500, y: 750 }, s);
  assert.equal(nearFloor.surface.kind, 'floor');
  assert.deepEqual(nearFloor.point, { x: 500, y: 776 });
  assert.equal(nearFloor.dist, 26);

  const nearWall = nearestSurface({ x: 500, y: 400 }, s, ['wall-left', 'wall-right']);
  assert.equal(nearWall.surface.kind, 'wall-left');
  assert.equal(nearWall.point.x, 61);
});

test('nearestSurface returns safe fallback for empty surface list', () => {
  const res = nearestSurface({ x: 100, y: 200 }, []);
  assert.deepEqual(res.point, { x: 100, y: 200 });
  assert.equal(res.dist, 0);
});


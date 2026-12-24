import test from 'node:test';
import assert from 'node:assert/strict';
import { dockBounds, pickDisplay } from '../overlay/display.mjs';

test('picks correct monitor for side-by-side and negative-x left monitor', () => {
  const displays = [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    },
    {
      id: 2,
      bounds: { x: -1920, y: 0, width: 1920, height: 1080 },
      workArea: { x: -1920, y: 0, width: 1920, height: 1040 },
    },
  ];
  assert.equal(pickDisplay(displays, { x: 400, y: 300 }).id, 1);
  assert.equal(pickDisplay(displays, { x: -500, y: 200 }).id, 2);

  const leftDock = dockBounds(displays[1].workArea);
  assert.deepEqual(leftDock, {
    x: -1920 + 1920 - 300 - 16,
    y: 1040 - 176 - 16,
    width: 300,
    height: 176,
  });
});

test('respects taskbar on top (workArea.y = 40)', () => {
  const wa = { x: 0, y: 40, width: 1440, height: 860 };
  assert.deepEqual(dockBounds(wa), {
    x: 1440 - 300 - 16,
    y: 40 + 860 - 176 - 16,
    width: 300,
    height: 176,
  });
});

test('nearest display picks closest edge when point is in gap or outside all displays', () => {
  const displays = [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    },
    {
      id: 2,
      bounds: { x: 2020, y: 0, width: 1920, height: 1080 },
      workArea: { x: 2020, y: 0, width: 1920, height: 1040 },
    },
  ];
  assert.equal(pickDisplay(displays, { x: 1940, y: 500 }).id, 1);
  assert.equal(pickDisplay(displays, { x: 2005, y: 500 }).id, 2);
  assert.equal(pickDisplay(displays, { x: 5000, y: -200 }).id, 2);
});


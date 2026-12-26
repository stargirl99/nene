import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTransferDirection,
  dockBounds,
  oppositeEdge,
  pickDisplay,
} from '../overlay/display.mjs';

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
    x: -1920 + 1920 - 320 - 16,
    y: 1040 - 196 - 16,
    width: 320,
    height: 196,
  });
});

test('respects taskbar on top (workArea.y = 40)', () => {
  const wa = { x: 0, y: 40, width: 1440, height: 860 };
  assert.deepEqual(dockBounds(wa), {
    x: 1440 - 320 - 16,
    y: 40 + 860 - 196 - 16,
    width: 320,
    height: 196,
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

test('computeTransferDirection and oppositeEdge handle side-by-side, stacked, and overlapping App/IDE windows', () => {
  const leftWin = { x: 0, y: 0, width: 960, height: 1000 };
  const rightWin = { x: 960, y: 0, width: 960, height: 1000 };
  const lowerWin = { x: 0, y: 540, width: 960, height: 500 };

  assert.equal(computeTransferDirection(leftWin, rightWin), 'right');
  assert.equal(computeTransferDirection(rightWin, leftWin), 'left');
  assert.equal(computeTransferDirection(leftWin, lowerWin), 'down');
  assert.equal(computeTransferDirection(lowerWin, leftWin), 'up');

  // Overlapping maximized windows pick intuitive IDE <-> App directional hop
  assert.equal(computeTransferDirection(leftWin, leftWin, 'ide', 'app'), 'right');
  assert.equal(computeTransferDirection(leftWin, leftWin, 'app', 'ide'), 'left');

  assert.equal(oppositeEdge('right'), 'left');
  assert.equal(oppositeEdge('left'), 'right');
  assert.equal(oppositeEdge('down'), 'top');
  assert.equal(oppositeEdge('up'), 'bottom');
});


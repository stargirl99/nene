import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutToNamed, rectToFrac } from '../overlay/calibrate.ts';

test('layoutToNamed maps stored fractional layout accurately at two different window sizes', () => {
  const layout = {
    chatInput: { x: 0.72, y: 0.88, w: 0.25, h: 0.05 },
    terminal: { x: 0.2, y: 0.7, w: 0.5, h: 0.25 },
    editorTabs: { x: 0.2, y: 0.04, w: 0.5, h: 0.04 },
    sidePane: { x: 0.72, y: 0.04, w: 0.28, h: 0.92 },
  };

  const w1 = layoutToNamed(layout, { x: 0, y: 0, width: 1000, height: 800 });
  assert.deepEqual(w1.chatInput, { x: 720, y: 704, width: 250, height: 40 });
  assert.deepEqual(w1.terminal, { x: 200, y: 560, width: 500, height: 200 });
  assert.deepEqual(w1.sidePane, { x: 720, y: 32, width: 280, height: 736 });
  assert.equal(w1.editorTabs.length, 1);
  assert.deepEqual(w1.editorTabs[0].rect, { x: 200, y: 32, width: 500, height: 32 });
  assert.equal(w1.approval, false);

  const w2 = layoutToNamed(layout, { x: 0, y: 0, width: 1920, height: 1000 });
  assert.deepEqual(w2.chatInput, { x: 1382, y: 880, width: 480, height: 50 });
  assert.deepEqual(w2.terminal, { x: 384, y: 700, width: 960, height: 250 });
});

test('layoutToNamed handles null, partial, or invalid entries safely and rectToFrac round-trips', () => {
  const empty = layoutToNamed(null, { x: 0, y: 0, width: 1280, height: 800 });
  assert.equal(empty.chatInput, undefined);
  assert.deepEqual(empty.editorTabs, []);
  assert.equal(empty.approval, false);

  const win = { x: 0, y: 0, width: 1200, height: 600 };
  const frac = rectToFrac({ x: 300, y: 450, width: 600, height: 60 }, win);
  assert.deepEqual(frac, { x: 0.25, y: 0.75, w: 0.5, h: 0.1 });
  const back = layoutToNamed({ terminal: frac }, win);
  assert.deepEqual(back.terminal, { x: 300, y: 450, width: 600, height: 60 });

  // A 12px tall strip on a 1440p monitor (h = 12/1440 = 0.0083) must not be silently dropped
  const thin = layoutToNamed({ editorTabs: { x: 0.2, y: 0.02, w: 0.5, h: 12 / 1440 } }, { x: 0, y: 0, width: 2560, height: 1440 });
  assert.equal(thin.editorTabs.length, 1);
  assert.equal(thin.editorTabs[0].rect.height, 12);
});

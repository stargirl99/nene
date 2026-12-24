import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUiaScanLine, physToWindowCss } from '../overlay/uia-tracker.mjs';

test('physToWindowCss converts physical screen rect to window-relative CSS px at 1.25 and 1.5 scale', () => {
  const win = { x: 100, y: 50, width: 1500, height: 900 };
  const r125 = physToWindowCss([600, 300, 500, 100], win, 1.25);
  assert.deepEqual(r125, { x: 400, y: 200, width: 400, height: 80 });

  const r150 = physToWindowCss([400, 200, 450, 90], win, 1.5);
  assert.deepEqual(r150, { x: 200, y: 100, width: 300, height: 60 });

  // Degenerate or zero scale falls back safely to 1
  const rZero = physToWindowCss([200, 150, 100, 40], win, 0);
  assert.deepEqual(rZero, { x: 100, y: 100, width: 100, height: 40 });
});

test('parseUiaScanLine parses valid scan payload and returns null on corrupt or empty lines', () => {
  assert.equal(parseUiaScanLine(''), null);
  assert.equal(parseUiaScanLine('not json {'), null);
  assert.equal(parseUiaScanLine('null'), null);

  const line = JSON.stringify({
    ts: 1700000000000,
    win: { x: 0, y: 0, width: 1920, height: 1032 },
    els: [{ role: 'ComboBox', name: 'Message input', aid: '', cls: '', rect: [1407, 917, 492, 40] }],
  });
  const parsed = parseUiaScanLine(line);
  assert.equal(parsed.win.width, 1920);
  assert.equal(parsed.els.length, 1);
  assert.equal(parsed.els[0].role, 'ComboBox');
});


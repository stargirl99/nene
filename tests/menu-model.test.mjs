import test from 'node:test';
import assert from 'node:assert/strict';

import { buildMenuModel, nextFocusIndex } from '../overlay/menu-model.ts';

function sampleState(overrides = {}) {
  return {
    level: 5,
    outfit: { head: 'beanie', neck: 'scarf', muka: null },
    renderer: 'svg',
    webglUnavailable: false,
    voice: true,
    foley: true,
    roam: true,
    bubble: true,
    nudges: true,
    focus: false,
    dock: true,
    stream: false,
    streamBg: 'transparent',
    autostart: true,
    sprintActive: false,
    ...overrides,
  };
}

test('buildMenuModel produces care, closet, and settings tabs with lowercase labels and row limits', () => {
  const model = buildMenuModel(sampleState());
  assert.deepEqual(Object.keys(model), ['care', 'closet', 'settings']);

  assert.ok(model.care.length <= 9, `care has ${model.care.length} items`);
  assert.ok(model.closet.length <= 9, `closet has ${model.closet.length} items`);

  const footerIds = new Set(['calibrate', 'drop-floor', 'dismiss']);
  const settingsControls = model.settings.filter((i) => !footerIds.has(i.id));
  const settingsFooter = model.settings.filter((i) => footerIds.has(i.id));
  assert.equal(settingsControls.length, 10);
  assert.deepEqual(
    settingsFooter.map((i) => i.id),
    ['calibrate', 'drop-floor', 'dismiss']
  );

  const voiceIdx = settingsControls.findIndex((i) => i.id === 'voice');
  const foleyItem = settingsControls[voiceIdx + 1];
  assert.deepEqual(foleyItem, { kind: 'toggle', id: 'foley', label: 'foley', on: true });

  for (const items of Object.values(model)) {
    for (const item of items) {
      assert.equal(item.label, item.label.toLowerCase(), `label "${item.label}" must be lowercase`);
      if (item.kind === 'segmented') {
        for (const opt of item.options) {
          assert.equal(opt.label, opt.label.toLowerCase(), `option "${opt.label}" must be lowercase`);
        }
      }
    }
  }
});

test('buildMenuModel reflects wardrobe locks, equipped state, stream control, and autostart toggle', () => {
  const lv3 = buildMenuModel(sampleState({ level: 3, outfit: { head: null, neck: null, muka: null } }));
  const starPin = lv3.closet.find((i) => i.id === 'star-pin');
  const catEars = lv3.closet.find((i) => i.id === 'cat-ears');
  assert.equal(starPin?.locked, true);
  assert.equal(starPin?.hint, '120 ★ · lv 10');
  assert.equal(catEars?.locked, false);

  const lv5 = buildMenuModel(sampleState({ level: 5, outfit: { head: 'beanie', neck: null, muka: null } }));
  const beanie = lv5.closet.find((i) => i.id === 'beanie');
  assert.equal(beanie?.equipped, true);

  const streamOff = lv5.settings.find((i) => i.id === 'stream');
  assert.equal(streamOff?.kind, 'segmented');
  assert.equal(streamOff?.value, 'off');
  assert.deepEqual(
    streamOff?.options.map((o) => o.label),
    ['off', 'clear', 'green', 'dark']
  );

  const lv5Green = buildMenuModel(sampleState({ stream: true, streamBg: 'chroma', autostart: false, foley: false }));
  const streamGreen = lv5Green.settings.find((i) => i.id === 'stream');
  assert.equal(streamGreen?.value, 'green');

  const auto = lv5Green.settings.find((i) => i.label === 'launch with antigravity');
  assert.equal(auto?.kind, 'toggle');
  assert.equal(auto?.on, false);

  const foleyOff = lv5Green.settings.find((i) => i.id === 'foley');
  assert.equal(foleyOff?.kind, 'toggle');
  assert.equal(foleyOff?.on, false);
});

test('menu care tab shows focus sprint when inactive and end sprint when active', () => {
  const idle = buildMenuModel(sampleState({ sprintActive: false }));
  assert.equal(idle.care.length, 9);
  const startItem = idle.care.find((i) => i.id === 'sprint');
  assert.deepEqual(startItem, { kind: 'action', id: 'sprint', label: 'focus sprint' });

  const active = buildMenuModel(sampleState({ sprintActive: true }));
  const endItem = active.care.find((i) => i.id === 'sprint');
  assert.deepEqual(endItem, { kind: 'action', id: 'sprint', label: 'end sprint' });
});

test('stars balance controls snack affordability and early closet purchases', () => {
  const broke = buildMenuModel(sampleState({ level: 1, stars: 0, ownedItems: [] }));
  const biscuits = broke.care.find((i) => i.id === 'snack:pocky');
  const boba = broke.care.find((i) => i.id === 'snack:boba');
  const sage = broke.closet.find((i) => i.id === 'hoodie-sage');
  assert.equal(biscuits?.locked, false);
  assert.equal(biscuits?.hint, 'free · +12');
  assert.equal(boba?.locked, true);
  assert.equal(sage?.locked, true);
  assert.equal(sage?.buyable, false);

  const rich = buildMenuModel(sampleState({ level: 1, stars: 70, ownedItems: [] }));
  const sageBuyable = rich.closet.find((i) => i.id === 'hoodie-sage');
  assert.equal(sageBuyable?.locked, false);
  assert.equal(sageBuyable?.buyable, true);
  assert.equal(sageBuyable?.hint, 'buy 60 ★');

  const owned = buildMenuModel(sampleState({ level: 1, stars: 0, ownedItems: ['hoodie-sage'] }));
  const sageOwned = owned.closet.find((i) => i.id === 'hoodie-sage');
  assert.equal(sageOwned?.locked, false);
  assert.equal(sageOwned?.buyable, false);
  assert.equal(sageOwned?.hint, 'hoodie');
});

test('nextFocusIndex skips locked swatches and wraps Home/End cleanly', () => {
  const items = [
    { kind: 'swatch', id: 'a', label: 'a', icon: '', equipped: false, locked: false, hint: '' },
    { kind: 'swatch', id: 'b', label: 'b', icon: '', equipped: false, locked: true, hint: 'lv 5' },
    { kind: 'swatch', id: 'c', label: 'c', icon: '', equipped: false, locked: false, hint: '' },
    { kind: 'swatch', id: 'd', label: 'd', icon: '', equipped: false, locked: true, hint: 'lv 10' },
  ];

  assert.equal(nextFocusIndex(items, 0, 'ArrowDown'), 2);
  assert.equal(nextFocusIndex(items, 2, 'ArrowDown'), 0);
  assert.equal(nextFocusIndex(items, 0, 'ArrowUp'), 2);
  assert.equal(nextFocusIndex(items, 2, 'Home'), 0);
  assert.equal(nextFocusIndex(items, 0, 'End'), 2);
});


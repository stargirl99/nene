import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMenuModel,
  closetCategoryForSlot,
  nextFocusIndex,
  paperThemeForItem,
} from '../overlay/menu-model.ts';

function sampleState(overrides = {}) {
  return {
    level: 5,
    outfit: { head: 'beanie', neck: 'scarf', muka: null, hoodie: null, desk: null, mukaSkin: null },
    paperTheme: 'default',
    renderer: 'svg',
    webglUnavailable: false,
    voice: true,
    foley: true,
    ambient: 'off',
    roam: true,
    bubble: true,
    seasonal: true,
    narration: 'dev',
    nudges: true,
    focus: false,
    dock: true,
    stream: false,
    streamBg: 'transparent',
    autostart: true,
    sprintActive: false,
    sprintPreset: 25,
    sprintPhase: 'focus',
    sprintBreakOffer: false,
    ...overrides,
  };
}

test('buildMenuModel produces care, closet, and settings tabs with lowercase labels and controls', () => {
  const model = buildMenuModel(sampleState());
  assert.deepEqual(Object.keys(model), ['care', 'closet', 'settings']);

  assert.equal(model.care.length, 11);
  assert.ok(model.closet.length >= 9);

  const footerIds = new Set(['calibrate', 'drop-floor', 'dismiss']);
  const settingsControls = model.settings.filter((i) => !footerIds.has(i.id));
  const settingsFooter = model.settings.filter((i) => footerIds.has(i.id));
  assert.equal(settingsControls.length, 13);
  assert.deepEqual(
    settingsFooter.map((i) => i.id),
    ['calibrate', 'drop-floor', 'dismiss']
  );

  const voiceIdx = settingsControls.findIndex((i) => i.id === 'voice');
  const foleyItem = settingsControls[voiceIdx + 1];
  assert.deepEqual(foleyItem, { kind: 'toggle', id: 'foley', label: 'foley', on: true });

  const ambientItem = settingsControls.find((i) => i.id === 'ambient');
  assert.equal(ambientItem?.kind, 'segmented');
  assert.equal(ambientItem?.value, 'off');
  assert.deepEqual(
    ambientItem?.options.map((o) => o.value),
    ['off', 'rain', 'brown', 'room']
  );

  const narrationItem = settingsControls.find((i) => i.id === 'narration');
  assert.equal(narrationItem?.kind, 'segmented');
  assert.equal(narrationItem?.value, 'dev');
  assert.deepEqual(
    narrationItem?.options.map((o) => o.value),
    ['dev', 'cozy']
  );

  const seasonalItem = settingsControls.find((i) => i.id === 'seasonal');
  assert.deepEqual(seasonalItem, { kind: 'toggle', id: 'seasonal', label: 'seasonal fx', on: true });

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

test('menu care tab includes toss toy, 15/25/50m sprint preset, break offer, and phase labels', () => {
  const idle = buildMenuModel(sampleState({ sprintActive: false, sprintPreset: 50 }));
  assert.equal(idle.care.length, 11);
  assert.deepEqual(
    idle.care.find((i) => i.id === 'toss-toy'),
    { kind: 'action', id: 'toss-toy', label: 'toss toy' }
  );
  assert.deepEqual(
    idle.care.find((i) => i.id === 'sprint'),
    { kind: 'action', id: 'sprint', label: 'focus sprint' }
  );
  const preset = idle.care.find((i) => i.id === 'sprint-preset');
  assert.equal(preset?.kind, 'segmented');
  assert.equal(preset?.value, '50');
  assert.deepEqual(
    preset?.options.map((o) => o.label),
    ['15m', '25m', '50m']
  );

  const breakOffer = buildMenuModel(sampleState({ sprintActive: false, sprintBreakOffer: true }));
  assert.deepEqual(
    breakOffer.care.find((i) => i.id === 'sprint'),
    { kind: 'action', id: 'sprint', label: '5m break' }
  );

  const activeFocus = buildMenuModel(sampleState({ sprintActive: true, sprintPhase: 'focus' }));
  assert.deepEqual(
    activeFocus.care.find((i) => i.id === 'sprint'),
    { kind: 'action', id: 'sprint', label: 'end sprint' }
  );

  const activeBreak = buildMenuModel(sampleState({ sprintActive: true, sprintPhase: 'break' }));
  assert.deepEqual(
    activeBreak.care.find((i) => i.id === 'sprint'),
    { kind: 'action', id: 'sprint', label: 'end break' }
  );
});

test('closet category and paper theme mapping handle new wardrobe slots cleanly', () => {
  assert.equal(closetCategoryForSlot('head'), 'nene');
  assert.equal(closetCategoryForSlot('hoodie'), 'nene');
  assert.equal(closetCategoryForSlot('desk'), 'desk');
  assert.equal(closetCategoryForSlot('muka'), 'muka');
  assert.equal(closetCategoryForSlot('mukaSkin'), 'muka');
  assert.equal(closetCategoryForSlot('theme'), 'paper');
  assert.equal(paperThemeForItem('theme-matcha'), 'matcha');
  assert.equal(paperThemeForItem('theme-sakura', 'sakura'), 'sakura');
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

test('buildMenuModel renders all 12 shopOnly items and enforces shopOnly + star balance + active theme', () => {
  const highLvBroke = buildMenuModel(sampleState({ level: 20, stars: 0, ownedItems: [] }));
  const shopIds = [
    'desk-cushion',
    'desk-lamp',
    'desk-fern',
    'desk-kettle',
    'muka-jade',
    'muka-indigo',
    'muka-sakura',
    'muka-amber',
    'theme-ivory',
    'theme-matcha',
    'theme-midnight',
    'theme-sakura',
  ];
  assert.equal(highLvBroke.closet.length, 21);
  for (const id of shopIds) {
    const sw = highLvBroke.closet.find((i) => i.id === id);
    assert.ok(sw, `missing shop item ${id}`);
    assert.equal(sw.locked, true, `${id} must stay locked even at level 20 when unowned and stars=0`);
    assert.equal(sw.buyable, false);
    assert.ok(sw.icon.length > 0, `${id} must have a wardrobe SVG icon`);
  }

  const rich = buildMenuModel(sampleState({ level: 1, stars: 400, ownedItems: [] }));
  for (const id of shopIds) {
    const sw = rich.closet.find((i) => i.id === id);
    assert.equal(sw?.locked, false);
    assert.equal(sw?.buyable, true);
  }

  const equipped = buildMenuModel(
    sampleState({
      level: 1,
      stars: 0,
      ownedItems: ['desk-lamp', 'muka-jade', 'theme-matcha'],
      outfit: { head: null, neck: null, muka: null, hoodie: null, desk: 'desk-lamp', mukaSkin: 'muka-jade' },
      paperTheme: 'matcha',
    })
  );
  assert.equal(equipped.closet.find((i) => i.id === 'desk-lamp')?.equipped, true);
  assert.equal(equipped.closet.find((i) => i.id === 'muka-jade')?.equipped, true);
  assert.equal(equipped.closet.find((i) => i.id === 'theme-matcha')?.equipped, true);
  assert.equal(equipped.closet.find((i) => i.id === 'theme-matcha')?.hint, 'active');
  assert.equal(equipped.closet.find((i) => i.id === 'theme-sakura')?.locked, true);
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


import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMenuModel,
  closetCategoryForSlot,
  createModalFocusController,
  nextFocusIndex,
  paperThemeForItem,
  visibleMenuItems,
} from '../overlay/menu-model.ts';

function sampleState(overrides = {}) {
  return {
    level: 5,
    outfit: { head: 'beanie', face: null, neck: 'scarf', outerwear: null, muka: null, hoodie: null, desk: null, mukaSkin: null },
    paperTheme: 'default',
    renderer: 'svg',
    avatarScale: 1,
    webglUnavailable: false,
    volume: 0.25,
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
    streamMode: false,
    autostart: true,
    autoUpdate: true,
    updatePhase: 'idle',
    updateAvailable: false,
    updateCount: 0,
    sprintActive: false,
    sprintPaused: false,
    sprintPreset: 25,
    sprintPhase: 'focus',
    sprintBreakOffer: false,
    ...overrides,
  };
}

test('buildMenuModel produces care, closet, and settings tabs with lowercase labels, volume slider, and sections', () => {
  const model = buildMenuModel(sampleState());
  assert.deepEqual(Object.keys(model), ['care', 'closet', 'settings']);

  assert.equal(model.care.length, 12);
  assert.equal(model.closet.length, 36);

  const footerIds = new Set(['calibrate', 'drop-floor', 'dismiss', 'close-stream']);
  const settingsControls = model.settings.filter((i) => !footerIds.has(i.id));
  const settingsFooter = model.settings.filter((i) => footerIds.has(i.id));
  assert.equal(settingsControls.length, 18);
  assert.deepEqual(
    settingsFooter.map((i) => i.id),
    ['calibrate', 'drop-floor', 'dismiss']
  );

  const remoteRelayItem = settingsControls.find((i) => i.id === 'remote-relay');
  assert.deepEqual(remoteRelayItem, { kind: 'toggle', id: 'remote-relay', label: 'remote relay', on: false, section: 'companion' });

  const autoUpdateItem = settingsControls.find((i) => i.id === 'auto-update');
  assert.deepEqual(autoUpdateItem, { kind: 'toggle', id: 'auto-update', label: 'auto-update', on: true, section: 'stream' });
  const loadUpdateItem = settingsControls.find((i) => i.id === 'load-update');
  assert.equal(loadUpdateItem?.kind, 'action');
  assert.equal(loadUpdateItem?.label, 'load update');
  assert.equal(loadUpdateItem?.disabled, false);

  const volumeItem = settingsControls.find((i) => i.id === 'volume');
  assert.deepEqual(volumeItem, {
    kind: 'slider',
    id: 'volume',
    label: 'volume',
    value: 25,
    min: 0,
    max: 100,
    step: 5,
    section: 'audio',
  });

  const voiceIdx = settingsControls.findIndex((i) => i.id === 'voice');
  const foleyItem = settingsControls[voiceIdx + 1];
  assert.deepEqual(foleyItem, { kind: 'toggle', id: 'foley', label: 'foley', on: true, section: 'audio' });

  const ambientItem = settingsControls.find((i) => i.id === 'ambient');
  assert.equal(ambientItem?.kind, 'segmented');
  assert.equal(ambientItem?.value, 'off');
  assert.deepEqual(
    ambientItem?.options.map((o) => o.value),
    ['off', 'rain', 'brown', 'room']
  );

  const narrationItem = settingsControls.find((i) => i.id === 'narration');
  assert.equal(narrationItem?.kind, 'segmented');
  assert.equal(narrationItem?.label, 'captions');
  assert.equal(narrationItem?.value, 'dev');
  assert.deepEqual(
    narrationItem?.options.map((o) => o.value),
    ['dev', 'cozy']
  );

  const scaleItem = settingsControls.find((i) => i.id === 'avatarScale');
  assert.equal(scaleItem?.kind, 'segmented');
  assert.equal(scaleItem?.label, 'size');
  assert.equal(scaleItem?.value, '1');
  assert.deepEqual(
    scaleItem?.options.map((o) => o.label),
    ['0.75x', '1x', '1.25x']
  );

  const seasonalItem = settingsControls.find((i) => i.id === 'seasonal');
  assert.deepEqual(seasonalItem, { kind: 'toggle', id: 'seasonal', label: 'seasonal fx', on: true, section: 'companion' });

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

test('buildMenuModel reflects wardrobe locks, outerwear migration, stream control, streamMode filter, and autostart', () => {
  const lv3 = buildMenuModel(sampleState({ level: 3, outfit: { head: null, neck: null, muka: null } }));
  const starPin = lv3.closet.find((i) => i.id === 'star-pin');
  const catEars = lv3.closet.find((i) => i.id === 'cat-ears');
  assert.equal(starPin?.locked, true);
  assert.equal(starPin?.hint, '120 ★ · lv 10');
  assert.equal(catEars?.locked, false);

  const lv12Legacy = buildMenuModel(
    sampleState({ level: 12, outfit: { head: 'beanie', face: 'glasses-round', neck: 'winter-coat', muka: null } })
  );
  assert.equal(lv12Legacy.closet.find((i) => i.id === 'beanie')?.equipped, true);
  assert.equal(lv12Legacy.closet.find((i) => i.id === 'glasses-round')?.equipped, true);
  assert.equal(lv12Legacy.closet.find((i) => i.id === 'winter-coat')?.equipped, true);

  // Legacy head:'glasses-round' auto-migrates to face slot
  const legacyGlasses = buildMenuModel(sampleState({ level: 6, outfit: { head: 'glasses-round' } }));
  assert.equal(legacyGlasses.closet.find((i) => i.id === 'glasses-round')?.equipped, true);

  const streamOff = lv12Legacy.settings.find((i) => i.id === 'stream');
  assert.equal(streamOff?.kind, 'segmented');
  assert.equal(streamOff?.value, 'off');
  assert.deepEqual(
    streamOff?.options.map((o) => o.label),
    ['off', 'clear', 'green', 'dark']
  );

  const lv5Green = buildMenuModel(sampleState({ stream: true, streamBg: 'chroma', autostart: false, foley: false }));
  assert.equal(lv5Green.settings.find((i) => i.id === 'stream')?.value, 'green');
  assert.equal(lv5Green.settings.find((i) => i.label === 'launch with antigravity')?.on, false);
  assert.equal(lv5Green.settings.find((i) => i.id === 'foley')?.on, false);

  // Stream window hides main-overlay controls and replaces dismiss with close-stream.
  const streamWin = buildMenuModel(sampleState({ stream: true, streamMode: true }));
  assert.equal(streamWin.settings.some((i) => i.id === 'calibrate'), false);
  assert.equal(streamWin.settings.some((i) => i.id === 'dock'), false);
  assert.equal(streamWin.settings.some((i) => i.id === 'auto-update'), false);
  assert.equal(streamWin.settings.some((i) => i.id === 'load-update'), false);
  assert.equal(streamWin.settings.some((i) => i.id === 'dismiss'), false);
  assert.equal(streamWin.settings.some((i) => i.id === 'close-stream'), true);

  // Update states reflect cleanly on auto-update toggle & load-update action
  const avail = buildMenuModel(
    sampleState({ autoUpdate: false, updatePhase: 'available', updateAvailable: true, updateCount: 3 })
  );
  assert.equal(avail.settings.find((i) => i.id === 'auto-update')?.on, false);
  const availBtn = avail.settings.find((i) => i.id === 'load-update');
  assert.equal(availBtn?.label, 'load update (3)');
  assert.equal(availBtn?.active, true);
  assert.equal(availBtn?.disabled, false);

  const pulling = buildMenuModel(sampleState({ updatePhase: 'pulling' }));
  const pullBtn = pulling.settings.find((i) => i.id === 'load-update');
  assert.equal(pullBtn?.label, 'pulling…');
  assert.equal(pullBtn?.disabled, true);
});

test('menu care tab includes toss toy, timeline, 15/25/50m sprint preset, pause, break offer, and phase labels', () => {
  const idle = buildMenuModel(sampleState({ sprintActive: false, sprintPreset: 50 }));
  assert.equal(idle.care.length, 12);
  assert.equal(idle.care.find((i) => i.id === 'toss-toy')?.label, 'toss toy');
  assert.equal(idle.care.find((i) => i.id === 'timeline')?.label, 'this turn');
  assert.equal(idle.care.find((i) => i.id === 'sprint')?.label, 'focus sprint');

  const preset = idle.care.find((i) => i.id === 'sprint-preset');
  assert.equal(preset?.kind, 'segmented');
  assert.equal(preset?.value, '50');
  assert.deepEqual(
    preset?.options.map((o) => o.label),
    ['15m', '25m', '50m']
  );

  const breakOffer = buildMenuModel(sampleState({ sprintActive: false, sprintBreakOffer: true }));
  assert.equal(breakOffer.care.find((i) => i.id === 'sprint')?.label, '5m break');

  const activeFocus = buildMenuModel(sampleState({ sprintActive: true, sprintPhase: 'focus' }));
  assert.equal(activeFocus.care.length, 13);
  assert.equal(activeFocus.care.find((i) => i.id === 'sprint')?.label, 'end sprint');
  assert.equal(activeFocus.care.find((i) => i.id === 'sprint-pause')?.label, 'pause sprint');

  const pausedFocus = buildMenuModel(sampleState({ sprintActive: false, sprintPaused: true }));
  assert.equal(pausedFocus.care.find((i) => i.id === 'sprint')?.label, 'resume sprint');
  assert.equal(pausedFocus.care.find((i) => i.id === 'sprint-pause')?.label, 'end sprint');

  const activeBreak = buildMenuModel(sampleState({ sprintActive: true, sprintPhase: 'break' }));
  assert.equal(activeBreak.care.find((i) => i.id === 'sprint')?.label, 'end break');
});

test('closet category, visibleMenuItems filtering, and paper theme mapping handle all 8 slots cleanly', () => {
  assert.equal(closetCategoryForSlot('head'), 'head');
  assert.equal(closetCategoryForSlot('face'), 'head');
  assert.equal(closetCategoryForSlot('neck'), 'wear');
  assert.equal(closetCategoryForSlot('outerwear'), 'wear');
  assert.equal(closetCategoryForSlot('hoodie'), 'wear');
  assert.equal(closetCategoryForSlot('desk'), 'desk');
  assert.equal(closetCategoryForSlot('muka'), 'muka');
  assert.equal(closetCategoryForSlot('mukaSkin'), 'muka');
  assert.equal(closetCategoryForSlot('theme'), 'paper');
  assert.equal(paperThemeForItem('theme-matcha'), 'matcha');
  assert.equal(paperThemeForItem('theme-sakura', 'sakura'), 'sakura');

  const model = buildMenuModel(sampleState({ level: 15, stars: 500 }));
  const headItems = visibleMenuItems(model.closet, 'closet', 'head');
  assert.equal(headItems.length, 8);
  assert.ok(headItems.some((i) => i.id === 'beret'));
  assert.ok(headItems.some((i) => i.id === 'glasses-half'));
  assert.ok(headItems.some((i) => i.id === 'blush-bandaid'));
  assert.equal(headItems.every((i) => i.kind === 'swatch' && i.category === 'head'), true);

  const wearItems = visibleMenuItems(model.closet, 'closet', 'wear');
  assert.equal(wearItems.length, 9);
  assert.ok(wearItems.some((i) => i.id === 'cardigan-knit'));
  assert.ok(wearItems.some((i) => i.id === 'flannel-plaid'));
  assert.ok(wearItems.some((i) => i.id === 'hoodie-matcha'));
  assert.equal(wearItems.some((i) => i.id === 'muka-bowtie'), false);

  const mukaItems = visibleMenuItems(model.closet, 'closet', 'muka');
  assert.equal(mukaItems.length, 9);
  assert.ok(mukaItems.some((i) => i.id === 'muka-bowtie'));
  assert.ok(mukaItems.some((i) => i.id === 'muka-scarf'));
  assert.ok(mukaItems.some((i) => i.id === 'muka-crown'));
  assert.ok(mukaItems.some((i) => i.id === 'muka-beanie'));
  assert.ok(mukaItems.some((i) => i.id === 'muka-espresso'));
  assert.equal(mukaItems.every((i) => i.kind === 'swatch' && i.category === 'muka'), true);

  const deskItems = visibleMenuItems(model.closet, 'closet', 'desk');
  assert.equal(deskItems.length, 6);
  assert.ok(deskItems.some((i) => i.id === 'desk-vinyl'));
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

test('buildMenuModel renders all 18 shopOnly items with icons and swatch colors', () => {
  const highLvBroke = buildMenuModel(sampleState({ level: 20, stars: 0, ownedItems: [] }));
  const shopIds = [
    'desk-cushion',
    'desk-lamp',
    'desk-fern',
    'desk-cat',
    'desk-vinyl',
    'desk-kettle',
    'muka-beanie',
    'muka-scarf',
    'muka-crown',
    'muka-jade',
    'muka-indigo',
    'muka-espresso',
    'muka-sakura',
    'muka-amber',
    'theme-ivory',
    'theme-matcha',
    'theme-midnight',
    'theme-sakura',
  ];
  assert.equal(highLvBroke.closet.length, 36);
  for (const sw of highLvBroke.closet) {
    assert.ok(sw.icon.length > 0, `${sw.id} must have a wardrobe SVG icon`);
    assert.ok(Array.isArray(sw.colors) && sw.colors.length >= 2, `${sw.id} must have swatch preview colors`);
  }
  for (const id of shopIds) {
    const sw = highLvBroke.closet.find((i) => i.id === id);
    assert.ok(sw, `missing shop item ${id}`);
    assert.equal(sw.locked, true, `${id} must stay locked even at level 20 when unowned and stars=0`);
    assert.equal(sw.buyable, false);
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
      outfit: { head: null, neck: null, outerwear: null, muka: null, hoodie: null, desk: 'desk-lamp', mukaSkin: 'muka-jade' },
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

test('buildMenuModel adds respawn actions for dismissed or completed copies and hides them in streamMode', () => {
  const withCopies = buildMenuModel(
    sampleState({
      respawnableAgents: [
        { id: 'c1', label: 'Core-Arch', dismissed: true, workerStatus: 'working' },
        { id: 'c2', label: 'UI-UX', dismissed: false, workerStatus: 'done' },
      ],
    })
  );
  const respawns = withCopies.care.filter((i) => i.id.startsWith('respawn:') || i.id === 'respawn-all');
  assert.deepEqual(
    respawns.map((i) => ({ id: i.id, label: i.label })),
    [
      { id: 'respawn:c1', label: 'respawn core-arch' },
      { id: 'respawn:c2', label: 'respawn ui-ux' },
      { id: 'respawn-all', label: 'respawn all' },
    ]
  );

  const singleCopy = buildMenuModel(
    sampleState({
      respawnableAgents: [{ id: 'c1', label: 'verifier', dismissed: true }],
    })
  );
  assert.equal(singleCopy.care.some((i) => i.id === 'respawn:c1'), true);
  assert.equal(singleCopy.care.some((i) => i.id === 'respawn-all'), false);

  const streamSafe = buildMenuModel(
    sampleState({
      streamMode: true,
      respawnableAgents: [{ id: 'c1', label: 'secret-worker', dismissed: true }],
    })
  );
  assert.equal(streamSafe.care.some((i) => i.id.startsWith('respawn')), false);
});

test('createModalFocusController coalesces modal swaps and preserves restoreFocus semantics', () => {
  let ctxOpen = false;
  let babyOpen = false;
  let timelineOpen = false;
  const events = [];

  const ctrl = createModalFocusController({
    isAnyOpen: () => ctxOpen || babyOpen || timelineOpen,
    onFocusChange: (open, restoreFocus) => events.push({ open, restoreFocus }),
  });

  // Opening ctx menu claims focus once
  ctxOpen = true;
  ctrl.sync();
  assert.deepEqual(events, [{ open: true, restoreFocus: true }]);

  // Swapping ctx menu -> timeline across an async gap never flickers focus false
  ctrl.beginTransition();
  ctxOpen = false;
  ctrl.sync(false);
  assert.equal(events.length, 1);
  timelineOpen = true;
  ctrl.sync();
  ctrl.endTransition(true);
  assert.equal(events.length, 1, 'transition lock must prevent setMenuFocus(false) mid-swap');

  // Closing timeline restores focus to Antigravity
  timelineOpen = false;
  ctrl.sync(true);
  assert.deepEqual(events[1], { open: false, restoreFocus: true });

  // Duplicate close is a no-op
  ctrl.sync(false);
  assert.equal(events.length, 2);

  // Opening baby menu then losing window focus (blur) closes with restoreFocus=false
  babyOpen = true;
  ctrl.sync();
  babyOpen = false;
  ctrl.sync(false);
  assert.deepEqual(events.slice(2), [
    { open: true, restoreFocus: true },
    { open: false, restoreFocus: false },
  ]);

  // Stream mode never requests menu focus changes
  const streamEvents = [];
  const streamCtrl = createModalFocusController({
    disabled: true,
    isAnyOpen: () => true,
    onFocusChange: (open, restoreFocus) => streamEvents.push({ open, restoreFocus }),
  });
  streamCtrl.sync();
  assert.equal(streamEvents.length, 0);
});

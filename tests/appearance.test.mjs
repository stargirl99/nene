import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderToastAvatarSvg,
  resolveEffectiveAppearance,
} from '../ui-shared/appearance.mjs';
import {
  ACCESSORY_PALETTES,
  MUKA_SKIN_PALETTES,
  WARDROBE_PALETTES,
} from '../ui-shared/wardrobe-palettes.mjs';

test('resolveEffectiveAppearance normalizes legacy winter-coat, computes blanket/headphones, and hashes stably', () => {
  const dayMs = new Date(2026, 5, 10, 14, 0, 0).getTime();
  const nightMs = new Date(2026, 5, 10, 2, 30, 0).getTime();

  const legacy = resolveEffectiveAppearance(
    {
      focusMode: false,
      paperTheme: 'matcha',
      outfit: { neck: 'winter-coat', head: 'beret', hoodie: 'hoodie-midnight', mukaSkin: 'muka-espresso' },
    },
    null,
    dayMs
  );

  assert.equal(legacy.outfit.outerwear, 'winter-coat');
  assert.equal(legacy.outfit.neck, null);
  assert.equal(legacy.outfit.head, 'beret');
  assert.equal(legacy.outfit.hoodie, 'hoodie-midnight');
  assert.equal(legacy.outfit.mukaSkin, 'muka-espresso');
  assert.equal(legacy.blanket, false);
  assert.equal(legacy.headphones, false);
  assert.equal(legacy.sprintActive, false);
  assert.equal(legacy.paperTheme, 'matcha');
  assert.match(legacy.outfitHash, /^[0-9a-f]{8}$/);

  // Night owl hours (01:00..04:59) enable blanket and change outfitHash
  const night = resolveEffectiveAppearance(
    {
      focusMode: false,
      paperTheme: 'matcha',
      outfit: { outerwear: 'winter-coat', head: 'beret', hoodie: 'hoodie-midnight', mukaSkin: 'muka-espresso' },
    },
    null,
    nightMs
  );
  assert.equal(night.blanket, true);
  assert.notEqual(night.outfitHash, legacy.outfitHash);

  // Active sprint enables sprintActive + headphones; paused sprint disables both
  const sprinting = resolveEffectiveAppearance(
    { focusMode: false, sprintEndsAt: dayMs + 60_000, sprintPausedRemainingMs: 0, sprintPhase: 'focus' },
    null,
    dayMs
  );
  assert.equal(sprinting.sprintActive, true);
  assert.equal(sprinting.headphones, true);

  const paused = resolveEffectiveAppearance(
    { focusMode: false, sprintEndsAt: dayMs + 60_000, sprintPausedRemainingMs: 30_000, sprintPhase: 'focus' },
    null,
    dayMs
  );
  assert.equal(paused.sprintActive, false);
  assert.equal(paused.headphones, false);

  // Focus mode always puts headphones on
  const focused = resolveEffectiveAppearance({ focusMode: true }, null, dayMs);
  assert.equal(focused.focusMode, true);
  assert.equal(focused.headphones, true);
});

test('renderToastAvatarSvg produces valid 128x128 SVG reflecting clothes, Muka accessories, and mood', () => {
  const dayMs = new Date(2026, 5, 10, 14, 0, 0).getTime();
  const baseAp = resolveEffectiveAppearance(
    {
      paperTheme: 'midnight',
      focusMode: true,
      outfit: {
        head: 'beret',
        neck: 'scarf',
        outerwear: 'cardigan-knit',
        hoodie: 'hoodie-midnight',
        muka: 'muka-crown',
        mukaSkin: 'muka-espresso',
      },
    },
    null,
    dayMs
  );

  const doneSvg = renderToastAvatarSvg(baseAp, 'done');
  assert.ok(doneSvg.startsWith('<svg '));
  assert.ok(doneSvg.includes('viewBox="0 0 128 128"'));
  assert.ok(doneSvg.includes(WARDROBE_PALETTES['hoodie-midnight'].top), 'expected midnight hoodie gradient');
  assert.ok(doneSvg.includes(WARDROBE_PALETTES['cardigan-knit'].main), 'expected knit cardigan');
  assert.ok(doneSvg.includes(ACCESSORY_PALETTES.beret.main), 'expected beret');
  assert.ok(doneSvg.includes(ACCESSORY_PALETTES.scarf.main), 'expected scarf');
  assert.ok(doneSvg.includes(MUKA_SKIN_PALETTES['muka-espresso'].head), 'expected espresso muka skin');

  const errorSvg = renderToastAvatarSvg(baseAp, 'error');
  assert.ok(errorSvg.includes('#D2777F'), 'error mood uses rose border');
  assert.notEqual(errorSvg, doneSvg);

  const approvalSvg = renderToastAvatarSvg(baseAp, 'approval');
  assert.ok(approvalSvg.includes('r="9.5"'), 'approval mood renders alert badge');

  // Verify winter-coat + beanie + muka-beanie + glasses-round + hair-ribbon variants render cleanly
  for (const head of ['cat-ears', 'beanie', 'star-pin', 'glasses-round', 'hair-ribbon']) {
    const ap = resolveEffectiveAppearance(
      { outfit: { head, outerwear: 'winter-coat', muka: 'muka-beanie', mukaSkin: 'muka-sakura' } },
      null,
      dayMs
    );
    const svg = renderToastAvatarSvg(ap, 'idle');
    assert.ok(svg.includes('</svg>'), `valid svg for head=${head}`);
  }

  // Legacy head:glasses-round migrates to face:glasses-round and hashes identically
  const legacyGlasses = resolveEffectiveAppearance({ outfit: { head: 'glasses-round' } }, null, dayMs);
  const modernGlasses = resolveEffectiveAppearance({ outfit: { face: 'glasses-round' } }, null, dayMs);
  assert.equal(legacyGlasses.outfit.head, null);
  assert.equal(legacyGlasses.outfit.face, 'glasses-round');
  assert.equal(legacyGlasses.outfitHash, modernGlasses.outfitHash);

  // New Phase 8 wardrobe items render distinct SVG accents and affect outfitHash
  const p8Ap = resolveEffectiveAppearance(
    {
      outfit: {
        head: 'beret',
        face: 'glasses-half',
        outerwear: 'flannel-plaid',
        hoodie: 'hoodie-matcha',
        muka: 'muka-scarf',
      },
    },
    null,
    dayMs
  );
  const p8Svg = renderToastAvatarSvg(p8Ap, 'idle');
  assert.ok(p8Svg.includes(WARDROBE_PALETTES['hoodie-matcha'].top), 'expected matcha hoodie');
  assert.ok(p8Svg.includes(WARDROBE_PALETTES['flannel-plaid'].main), 'expected plaid flannel');
  assert.ok(p8Svg.includes(ACCESSORY_PALETTES['glasses-half'].frame), 'expected half-rim glasses');
  assert.ok(p8Svg.includes(ACCESSORY_PALETTES['muka-scarf'].main), 'expected muka scarf');

  const bandaidAp = resolveEffectiveAppearance({ outfit: { face: 'blush-bandaid' } }, null, dayMs);
  const bandaidSvg = renderToastAvatarSvg(bandaidAp, 'idle');
  assert.ok(bandaidSvg.includes(ACCESSORY_PALETTES['blush-bandaid'].base), 'expected cheek bandaid');
  assert.notEqual(bandaidAp.outfitHash, modernGlasses.outfitHash);

  // Glasses render above bangs so frames are not sliced by hair; neck headphones hide under outerwear
  const comboAp = resolveEffectiveAppearance(
    { outfit: { head: 'cat-ears', face: 'glasses-half', outerwear: 'flannel-plaid', hoodie: null } },
    null,
    dayMs
  );
  const comboSvg = renderToastAvatarSvg(comboAp, 'idle');
  const bangsIdx = comboSvg.indexOf('M27 58 C25 25');
  const glassesIdx = comboSvg.indexOf(ACCESSORY_PALETTES['glasses-half'].frame);
  assert.ok(bangsIdx > 0 && glassesIdx > bangsIdx, 'glasses-half should render above bangs');
  assert.equal(comboSvg.includes('y="91" width="8" height="11.5"'), false, 'neck headphones must hide under flannel-plaid');

  // Neck headphones still appear when wearing default hoodie with no scarf or outerwear
  const plainAp = resolveEffectiveAppearance({ outfit: {} }, null, dayMs);
  const plainSvg = renderToastAvatarSvg(plainAp, 'idle');
  assert.equal(plainSvg.includes('y="91" width="8" height="11.5"'), true, 'neck headphones render on plain hoodie');
});

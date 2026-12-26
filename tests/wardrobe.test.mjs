import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ITEMS,
  SHOP_ITEMS,
  CATALOG,
  OUTFIT_SLOTS,
  WARDROBE_PALETTES,
  resolveHoodiePalette,
  resolveSleeveColor,
  resolveSleepSleeveColor,
  isItemUnlocked,
  paperThemeForItem,
  itemForPaperTheme,
  unlocked,
  newlyUnlocked,
  migrateOutfit,
  equip,
  toggleEquip,
} from '../overlay/wardrobe.mjs';
import { WARDROBE_PALETTES as SHARED_PALETTES } from '../ui-shared/wardrobe-palettes.mjs';
import { mountDockPortrait } from '../overlay/dock-portrait.ts';

test('unlocked returns items up to given level or owned early via stars', () => {
  assert.equal(ITEMS.length, 14);
  assert.deepEqual(OUTFIT_SLOTS, ['head', 'neck', 'outerwear', 'hoodie', 'muka', 'desk', 'mukaSkin']);
  assert.deepEqual(unlocked(1), []);
  assert.deepEqual(unlocked(1, ['hoodie-sage']), ['hoodie-sage']);
  assert.deepEqual(unlocked(3), ['scarf', 'hair-ribbon', 'cat-ears']);
  assert.deepEqual(unlocked(13), [
    'scarf',
    'hair-ribbon',
    'cat-ears',
    'hoodie-sage',
    'glasses-round',
    'beanie',
    'hoodie-cream',
    'muka-bowtie',
    'hoodie-berry',
    'hoodie-midnight',
    'star-pin',
    'beret',
    'winter-coat',
    'cardigan-knit',
  ]);
});

test('newlyUnlocked finds items crossed on level up and skips already-bought items', () => {
  assert.deepEqual(
    newlyUnlocked(1, 3).map((i) => i.id),
    ['scarf', 'hair-ribbon', 'cat-ears'],
  );
  assert.deepEqual(
    newlyUnlocked(1, 3, ['scarf']).map((i) => i.id),
    ['hair-ribbon', 'cat-ears'],
  );
  assert.deepEqual(
    newlyUnlocked(3, 4).map((i) => i.id),
    ['hoodie-sage', 'glasses-round'],
  );
});

test('migrateOutfit moves legacy neck:winter-coat to outerwear and allows scarf + coat layering', () => {
  const migrated = migrateOutfit({ head: 'beret', neck: 'winter-coat', hoodie: 'hoodie-midnight' });
  assert.deepEqual(migrated, {
    head: 'beret',
    neck: null,
    outerwear: 'winter-coat',
    hoodie: 'hoodie-midnight',
    muka: null,
    desk: null,
    mukaSkin: null,
  });

  const layered = equip(migrated, 'scarf', 12);
  assert.equal(layered.neck, 'scarf');
  assert.equal(layered.outerwear, 'winter-coat');
});

test('equip replaces items in the same slot, supports all 7 slots and owned items, and throws if locked or unknown', () => {
  const base = { head: null, neck: null, outerwear: null, hoodie: null, muka: null, desk: null, mukaSkin: null };

  assert.throws(() => equip(base, 'cat-ears', 2), /locked/i);
  assert.throws(() => equip(base, 'unknown-item', 20), /unknown/i);
  assert.throws(() => equip(base, 'desk-lamp', 99), /locked/i);
  assert.throws(() => equip(base, 'muka-crown', 99), /locked/i);

  const boughtEarly = equip(base, 'cat-ears', 1, ['cat-ears']);
  assert.deepEqual(boughtEarly, { ...base, head: 'cat-ears' });

  const withEars = equip(base, 'cat-ears', 5);
  assert.deepEqual(withEars, { ...base, head: 'cat-ears' });
  assert.equal(base.head, null);

  const withBeanie = equip(withEars, 'beanie', 5);
  assert.equal(withBeanie.head, 'beanie');

  const withHoodie = equip(withBeanie, 'hoodie-sage', 5);
  assert.equal(withHoodie.hoodie, 'hoodie-sage');

  const withScarfAndBowtie = equip(equip(withHoodie, 'scarf', 7), 'muka-bowtie', 7);
  assert.equal(withScarfAndBowtie.neck, 'scarf');
  assert.equal(withScarfAndBowtie.muka, 'muka-bowtie');

  // Winter coat goes into outerwear so scarf stays equipped cleanly.
  const withCoat = equip(withScarfAndBowtie, 'winter-coat', 12);
  assert.equal(withCoat.neck, 'scarf');
  assert.equal(withCoat.outerwear, 'winter-coat');

  // Cardigan replaces winter-coat in outerwear.
  const withCardigan = equip(withCoat, 'cardigan-knit', 13);
  assert.equal(withCardigan.outerwear, 'cardigan-knit');
  assert.equal(withCardigan.neck, 'scarf');

  const withDeskAndSkin = equip(
    equip(withCardigan, 'desk-lamp', 13, ['desk-lamp', 'muka-espresso', 'muka-crown']),
    'muka-espresso',
    13,
    ['desk-lamp', 'muka-espresso', 'muka-crown']
  );
  assert.equal(withDeskAndSkin.desk, 'desk-lamp');
  assert.equal(withDeskAndSkin.mukaSkin, 'muka-espresso');

  const withCrown = equip(withDeskAndSkin, 'muka-crown', 13, ['desk-lamp', 'muka-espresso', 'muka-crown']);
  assert.equal(withCrown.muka, 'muka-crown');

  const toggledOff = toggleEquip(withCrown, 'desk-lamp', 13, ['desk-lamp', 'muka-espresso', 'muka-crown']);
  assert.equal(toggledOff.desk, null);
  assert.equal(toggledOff.mukaSkin, 'muka-espresso');

  const withDeskCat = equip(toggledOff, 'desk-cat', 1, ['desk-cat']);
  assert.equal(withDeskCat.desk, 'desk-cat');
  assert.throws(() => equip(base, 'desk-cat', 99), /locked/i);
});

test('shopOnly catalog items never unlock by level alone and support desk, muka, mukaSkin, and theme slots', () => {
  assert.equal(SHOP_ITEMS.length, 16);
  assert.equal(CATALOG.length, ITEMS.length + SHOP_ITEMS.length);
  assert.equal(SHOP_ITEMS.some((i) => i.id === 'desk-cat' && i.slot === 'desk' && i.price === 280), true);

  const lv99Unlocked = unlocked(99, []);
  for (const item of SHOP_ITEMS) {
    assert.equal(item.shopOnly, true);
    assert.equal(isItemUnlocked(item, 99, []), false);
    assert.equal(lv99Unlocked.includes(item.id), false);
    assert.equal(isItemUnlocked(item, 1, [item.id]), true);
  }
  assert.equal(
    newlyUnlocked(1, 99, []).some((item) => item.shopOnly),
    false,
    'shopOnly items must never appear in level-up newlyUnlocked'
  );

  assert.equal(paperThemeForItem('theme-matcha'), 'matcha');
  assert.equal(paperThemeForItem('desk-lamp'), null);
  assert.equal(itemForPaperTheme('sakura')?.id, 'theme-sakura');
  assert.equal(itemForPaperTheme('default'), null);
});

test('WARDROBE_PALETTES provides unified parity across default, hoodie colorways, and winter-coat', () => {
  assert.strictEqual(WARDROBE_PALETTES, SHARED_PALETTES);
  const expectedIds = ['default', 'hoodie-sage', 'hoodie-cream', 'hoodie-berry', 'winter-coat'];
  for (const id of expectedIds) {
    const pal = WARDROBE_PALETTES[id];
    assert.ok(pal, `missing palette for ${id}`);
    for (const key of ['main', 'dark', 'top', 'bot', 'collar', 'sleeve', 'sleepSleeve']) {
      assert.match(pal[key], /^#[0-9A-Fa-f]{6}$/, `${id}.${key} must be a 6-digit hex color`);
    }
  }

  assert.equal(resolveHoodiePalette(null).main, WARDROBE_PALETTES.default.main);
  assert.equal(resolveHoodiePalette({ hoodie: 'hoodie-sage' }).main, WARDROBE_PALETTES['hoodie-sage'].main);
  assert.equal(resolveSleeveColor({ hoodie: 'hoodie-berry' }), WARDROBE_PALETTES['hoodie-berry'].sleeve);
  assert.equal(
    resolveSleeveColor({ hoodie: 'hoodie-berry', neck: 'winter-coat' }),
    WARDROBE_PALETTES['winter-coat'].sleeve
  );
  assert.equal(
    resolveSleepSleeveColor({ coat: true }),
    WARDROBE_PALETTES['winter-coat'].sleepSleeve
  );
});

test('mountDockPortrait applies outfits, hoodie palettes, beanie ahoge hide, reactive mouths, and cleans up on destroy', () => {
  const attrs = new Map();
  const makeNode = (id) => {
    const map = new Map();
    attrs.set(id, map);
    return {
      setAttribute(k, v) {
        map.set(k, v);
      },
      getAttribute(k) {
        return map.get(k) ?? null;
      },
    };
  };
  const svgMock = {
    querySelector(sel) {
      return makeNode(sel);
    },
  };
  const container = {
    innerHTML: '',
    querySelector(sel) {
      return sel === 'svg' ? svgMock : makeNode(sel);
    },
  };

  const portrait = mountDockPortrait(container);
  assert.match(container.innerHTML, /dk-ahoge/);
  assert.match(container.innerHTML, /dk-hp-neck/);
  assert.match(container.innerHTML, /dk-muka-bowtie/);

  portrait.setOutfit({ head: 'beanie', neck: 'winter-coat', hoodie: 'hoodie-sage', muka: 'muka-bowtie', blanket: true });
  assert.equal(attrs.get('#dk-outfit-beanie').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-ahoge').get('visibility'), 'hidden');
  assert.equal(attrs.get('#dk-outfit-coat').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-hoodie-base').get('visibility'), 'hidden');
  assert.equal(attrs.get('#dk-outfit-blanket').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-muka-bowtie').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-hoodie-top').get('stop-color'), WARDROBE_PALETTES['hoodie-sage'].top);

  portrait.setState('celebrating');
  assert.equal(attrs.get('#dk-eyes-happy').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-mf-happy').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-mouth').get('d'), 'M59 77 Q65 84 71 77');

  portrait.setState('error');
  assert.equal(attrs.get('#dk-eyes-error').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-mf-dizzy').get('visibility'), 'visible');

  portrait.setState('sleeping');
  assert.equal(attrs.get('#dk-eyes-sleep').get('visibility'), 'visible');
  assert.equal(attrs.get('#dk-mf-sleep').get('visibility'), 'visible');

  portrait.destroy();
});

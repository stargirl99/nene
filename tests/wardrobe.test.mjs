import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ITEMS,
  WARDROBE_PALETTES,
  resolveHoodiePalette,
  resolveSleeveColor,
  resolveSleepSleeveColor,
  unlocked,
  newlyUnlocked,
  equip,
  toggleEquip,
} from '../overlay/wardrobe.mjs';
import { WARDROBE_PALETTES as SHARED_PALETTES } from '../ui-shared/wardrobe-palettes.mjs';
import { mountDockPortrait } from '../overlay/dock-portrait.ts';

test('unlocked returns items up to given level or owned early via stars', () => {
  assert.equal(ITEMS.length, 9);
  assert.deepEqual(unlocked(1), []);
  assert.deepEqual(unlocked(1, ['hoodie-sage']), ['hoodie-sage']);
  assert.deepEqual(unlocked(3), ['scarf', 'cat-ears']);
  assert.deepEqual(unlocked(12), [
    'scarf',
    'cat-ears',
    'hoodie-sage',
    'beanie',
    'hoodie-cream',
    'muka-bowtie',
    'hoodie-berry',
    'star-pin',
    'winter-coat',
  ]);
});

test('newlyUnlocked finds items crossed on level up and skips already-bought items', () => {
  assert.deepEqual(
    newlyUnlocked(1, 3).map((i) => i.id),
    ['scarf', 'cat-ears'],
  );
  assert.deepEqual(
    newlyUnlocked(1, 3, ['scarf']).map((i) => i.id),
    ['cat-ears'],
  );
  assert.deepEqual(
    newlyUnlocked(3, 4).map((i) => i.id),
    ['hoodie-sage'],
  );
});

test('equip replaces items in the same slot, supports hoodie slot and owned items, and throws if locked or unknown', () => {
  const base = { head: null, neck: null, muka: null, hoodie: null };

  assert.throws(() => equip(base, 'cat-ears', 2), /locked/i);
  assert.throws(() => equip(base, 'unknown-item', 20), /unknown/i);

  const boughtEarly = equip(base, 'cat-ears', 1, ['cat-ears']);
  assert.deepEqual(boughtEarly, { head: 'cat-ears', neck: null, muka: null, hoodie: null });

  const withEars = equip(base, 'cat-ears', 5);
  assert.deepEqual(withEars, { head: 'cat-ears', neck: null, muka: null, hoodie: null });
  // Input object is not mutated.
  assert.equal(base.head, null);

  const withBeanie = equip(withEars, 'beanie', 5);
  assert.deepEqual(withBeanie, { head: 'beanie', neck: null, muka: null, hoodie: null });

  const withHoodie = equip(withBeanie, 'hoodie-sage', 5);
  assert.deepEqual(withHoodie, { head: 'beanie', neck: null, muka: null, hoodie: 'hoodie-sage' });

  const withScarfAndBowtie = equip(equip(withHoodie, 'scarf', 7), 'muka-bowtie', 7);
  assert.deepEqual(withScarfAndBowtie, {
    head: 'beanie',
    neck: 'scarf',
    muka: 'muka-bowtie',
    hoodie: 'hoodie-sage',
  });

  const withCoat = equip(withScarfAndBowtie, 'winter-coat', 12);
  assert.deepEqual(withCoat, {
    head: 'beanie',
    neck: 'winter-coat',
    muka: 'muka-bowtie',
    hoodie: 'hoodie-sage',
  });

  const toggledOff = toggleEquip(withCoat, 'beanie', 12);
  assert.deepEqual(toggledOff, {
    head: null,
    neck: 'winter-coat',
    muka: 'muka-bowtie',
    hoodie: 'hoodie-sage',
  });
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




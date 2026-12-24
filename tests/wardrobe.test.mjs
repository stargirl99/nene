import test from 'node:test';
import assert from 'node:assert/strict';

import { ITEMS, unlocked, newlyUnlocked, equip, toggleEquip } from '../overlay/wardrobe.mjs';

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


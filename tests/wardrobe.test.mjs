import test from 'node:test';
import assert from 'node:assert/strict';

import { ITEMS, unlocked, newlyUnlocked, equip, toggleEquip } from '../overlay/wardrobe.mjs';

test('unlocked returns items up to given level', () => {
  assert.equal(ITEMS.length, 6);
  assert.deepEqual(unlocked(1), []);
  assert.deepEqual(unlocked(3), ['scarf', 'cat-ears']);
  assert.deepEqual(unlocked(12), [
    'scarf',
    'cat-ears',
    'beanie',
    'muka-bowtie',
    'star-pin',
    'winter-coat',
  ]);
});

test('newlyUnlocked finds items crossed on level up', () => {
  assert.deepEqual(
    newlyUnlocked(1, 3).map((i) => i.id),
    ['scarf', 'cat-ears'],
  );
  assert.deepEqual(newlyUnlocked(3, 4), []);
});

test('equip replaces items in the same slot and throws if locked or unknown', () => {
  const base = { head: null, neck: null, muka: null };

  assert.throws(() => equip(base, 'cat-ears', 2), /locked/i);
  assert.throws(() => equip(base, 'unknown-item', 20), /unknown/i);

  const withEars = equip(base, 'cat-ears', 5);
  assert.deepEqual(withEars, { head: 'cat-ears', neck: null, muka: null });
  // Input object is not mutated.
  assert.equal(base.head, null);

  const withBeanie = equip(withEars, 'beanie', 5);
  assert.deepEqual(withBeanie, { head: 'beanie', neck: null, muka: null });

  const withScarfAndBowtie = equip(equip(withBeanie, 'scarf', 7), 'muka-bowtie', 7);
  assert.deepEqual(withScarfAndBowtie, {
    head: 'beanie',
    neck: 'scarf',
    muka: 'muka-bowtie',
  });

  const withCoat = equip(withScarfAndBowtie, 'winter-coat', 12);
  assert.deepEqual(withCoat, {
    head: 'beanie',
    neck: 'winter-coat',
    muka: 'muka-bowtie',
  });

  const toggledOff = toggleEquip(withCoat, 'beanie', 12);
  assert.deepEqual(toggledOff, {
    head: null,
    neck: 'winter-coat',
    muka: 'muka-bowtie',
  });
});


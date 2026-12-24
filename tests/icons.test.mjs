import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SNACK_ICONS,
  STATE_GLYPH,
  WARDROBE_ICONS,
  tickMeter,
} from '../ui-shared/icons.ts';

const ALL_STATES = [
  'idle',
  'thinking',
  'reading',
  'analyzing',
  'coding',
  'running',
  'browsing',
  'delegating',
  'error',
  'celebrating',
  'sleeping',
];

test('tickMeter renders clamped 10-cell pixel meters', () => {
  assert.equal(tickMeter(74), '▮▮▮▮▮▮▮▯▯▯');
  assert.equal(tickMeter(-5), '▯▯▯▯▯▯▯▯▯▯');
  assert.equal(tickMeter(250), '▮▮▮▮▮▮▮▮▮▮');
  assert.equal(tickMeter(50, 4), '▮▮▯▯');
});

test('SNACK_ICONS and WARDROBE_ICONS are inline SVGs with no raw hex colors', () => {
  for (const key of ['matcha', 'espresso', 'pocky', 'leaf']) {
    const svg = SNACK_ICONS[key];
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `SNACK_ICONS.${key} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `SNACK_ICONS.${key} must not contain raw # hex colors`);
  }
  for (const key of ['scarf', 'cat-ears', 'beanie', 'muka-bowtie', 'star-pin', 'winter-coat']) {
    const svg = WARDROBE_ICONS[key];
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `WARDROBE_ICONS.${key} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `WARDROBE_ICONS.${key} must not contain raw # hex colors`);
  }
});

test('STATE_GLYPH covers all 11 mascot states', () => {
  for (const s of ALL_STATES) {
    assert.ok(typeof STATE_GLYPH[s] === 'string' && STATE_GLYPH[s].length > 0, `missing glyph for ${s}`);
  }
});


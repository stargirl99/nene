import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SNACK_ICONS,
  STATE_GLYPH,
  STICKER_ICONS,
  UI_ICONS,
  WARDROBE_ICONS,
  tickMeter,
} from '../ui-shared/icons.ts';
import { STICKERS } from '../server/stickers.mjs';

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

test('SNACK_ICONS, WARDROBE_ICONS, STICKER_ICONS, and UI_ICONS are inline SVGs with no raw hex colors', () => {
  for (const key of ['matcha', 'espresso', 'pocky', 'leaf', 'boba', 'ramen']) {
    const svg = SNACK_ICONS[key];
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `SNACK_ICONS.${key} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `SNACK_ICONS.${key} must not contain raw # hex colors`);
  }
  for (const [key, svg] of Object.entries(WARDROBE_ICONS)) {
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `WARDROBE_ICONS.${key} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `WARDROBE_ICONS.${key} must not contain raw # hex colors`);
  }
  for (const expected of [
    'beret',
    'glasses-round',
    'glasses-half',
    'blush-bandaid',
    'hair-ribbon',
    'hoodie-midnight',
    'hoodie-matcha',
    'cardigan-knit',
    'flannel-plaid',
    'muka-crown',
    'muka-beanie',
    'muka-scarf',
    'muka-espresso',
    'desk-cushion',
    'desk-lamp',
    'desk-fern',
    'desk-cat',
    'desk-vinyl',
    'desk-kettle',
    'muka-jade',
    'muka-indigo',
    'muka-sakura',
    'muka-amber',
    'theme-ivory',
    'theme-matcha',
    'theme-midnight',
    'theme-sakura',
  ]) {
    assert.ok(WARDROBE_ICONS[expected], `missing WARDROBE_ICONS.${expected}`);
  }
  for (const sticker of STICKERS) {
    const svg = STICKER_ICONS[sticker.id];
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `STICKER_ICONS.${sticker.id} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `STICKER_ICONS.${sticker.id} must not contain raw # hex colors`);
  }
  for (const key of [
    'pin',
    'mini',
    'poses',
    'focus',
    'closet',
    'sprint',
    'ambient',
    'note',
    'copy',
    'toy',
    'volume',
    'volumeMute',
    'preset',
    'swarm',
    'context',
    'pause',
    'play',
    'timeline',
    'heart',
    'muka',
    'reset',
    'update',
    'inspect',
    'close',
  ]) {
    const svg = UI_ICONS[key];
    assert.ok(typeof svg === 'string' && svg.trim().startsWith('<svg'), `UI_ICONS.${key} must be an <svg>`);
    assert.equal(svg.includes('#'), false, `UI_ICONS.${key} must not contain raw # hex colors`);
  }
});

test('STATE_GLYPH covers all 11 mascot states', () => {
  for (const s of ALL_STATES) {
    assert.ok(typeof STATE_GLYPH[s] === 'string' && STATE_GLYPH[s].length > 0, `missing glyph for ${s}`);
  }
});


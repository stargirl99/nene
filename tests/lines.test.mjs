import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrain } from '../overlay/actor/brain.ts';
import { daypartEnergy, daypartOf, seasonOf, weekdayFlavorOf } from '../overlay/actor/daypart.ts';
import {
  ARCHETYPE_LINES,
  BREAK_LINES,
  COMBO_LINES,
  COZY_STATE_LABELS,
  GREETINGS,
  INTENT_LINES,
  PERCH_LINES,
  SALTY_LINES,
  SEASONAL_LINES,
  SPRINT_LINES,
  WEEKDAY_LINES,
  WELCOME_LINE,
  contextLineFor,
  cozyDetailFor,
  greetingFor,
  narrateDetail,
  pickLine,
  seasonalLineFor,
  sprintStartLine,
  weekdayLineFor,
} from '../overlay/actor/lines.ts';
import { mulberry32 } from '../overlay/actor/rng.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';

test('daypartOf boundaries and daypartEnergy values', () => {
  assert.equal(daypartOf(0), 'late');
  assert.equal(daypartOf(4), 'late');
  assert.equal(daypartOf(5), 'morning');
  assert.equal(daypartOf(10), 'morning');
  assert.equal(daypartOf(11), 'day');
  assert.equal(daypartOf(17), 'day');
  assert.equal(daypartOf(18), 'evening');
  assert.equal(daypartOf(22), 'evening');
  assert.equal(daypartOf(23), 'late');

  assert.equal(daypartEnergy('morning'), 1);
  assert.equal(daypartEnergy('day'), 1);
  assert.equal(daypartEnergy('evening'), 0.85);
  assert.equal(daypartEnergy('late'), 0.6);
});

test('every line in every deck is lowercase, non-empty, and <= 40 chars', () => {
  const all = [
    ...Object.values(GREETINGS).flat(),
    ...SALTY_LINES,
    ...PERCH_LINES,
    ...COMBO_LINES,
    ...Object.values(SPRINT_LINES),
    WELCOME_LINE,
  ];
  assert.ok(all.length >= 20);
  for (const l of all) {
    assert.equal(l, l.toLowerCase(), `not lowercase: ${l}`);
    assert.ok(l.length > 0 && l.length <= 40, `length out of range (${l.length}): ${l}`);
  }
  assert.ok(GREETINGS.morning.includes(greetingFor('morning', () => 0)));
  assert.equal(pickLine(['a', 'b'], () => 0.99), 'b');
});

test('late daypart lowers wander pressure in a 10-minute soak', () => {
  const countWanders = (daypart, seed) => {
    const surfaces = windowSurfaces(1280, 800);
    const floor = surfaces.find((s) => s.kind === 'floor');
    const rng = mulberry32(seed);
    const brain = createBrain(rng);
    let body = { pos: { x: 640, y: floor.a.y }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: floor.id, facing: -1 };
    const snap = {
      now: 0,
      state: 'idle',
      lockedIn: false,
      detail: 'chilling',
      reasoning: '',
      tool: '',
      reaction: null,
      stats: { affection: 80, energy: 85, xp: 0, level: 1, nextLevelXp: 100 },
    };

    let wanderStarts = 0;
    let prevB = '';
    const dt = 1 / 30;
    for (let i = 0; i < 10 * 60 * 30; i++) {
      const f = brain.tick(
        {
          now: i * (1000 * dt),
          snap,
          body,
          surfaces,
          bounds: { w: 1280, h: 800 },
          cursor: null,
          cursorMovedMs: 9999,
          hoverMs: 0,
          anchor: null,
          daypart,
          rng,
        },
        dt
      );
      body = brain.getBody();
      if (f.behavior === 'wander' && prevB !== 'wander') wanderStarts++;
      prevB = f.behavior;
    }
    return wanderStarts;
  };

  let dayTotal = 0;
  let lateTotal = 0;
  for (const seed of [11, 22, 33, 44]) {
    dayTotal += countWanders('day', seed);
    lateTotal += countWanders('late', seed);
  }
  assert.ok(lateTotal < dayTotal, `expected late wanders (${lateTotal}) < day wanders (${dayTotal})`);
});

test('seasonOf and weekdayFlavorOf handle calendar boundary dates', () => {
  assert.equal(seasonOf(new Date(2026, 1, 28)), 'winter');
  assert.equal(seasonOf(new Date(2026, 2, 1)), 'spring');
  assert.equal(seasonOf(new Date(2026, 4, 31)), 'spring');
  assert.equal(seasonOf(new Date(2026, 5, 1)), 'summer');
  assert.equal(seasonOf(new Date(2026, 7, 31)), 'summer');
  assert.equal(seasonOf(new Date(2026, 8, 1)), 'autumn');
  assert.equal(seasonOf(new Date(2026, 10, 30)), 'autumn');
  assert.equal(seasonOf(new Date(2026, 11, 1)), 'winter');
  assert.equal(seasonOf(new Date(2026, 0, 15)), 'winter');

  // 2026-12-25 is Friday; 2026-12-26 Sat; 2026-12-27 Sun; 2026-12-28 Mon; 2026-12-29 Tue
  assert.equal(weekdayFlavorOf(new Date(2026, 11, 25)), 'friday');
  assert.equal(weekdayFlavorOf(new Date(2026, 11, 26)), 'weekend');
  assert.equal(weekdayFlavorOf(new Date(2026, 11, 27)), 'weekend');
  assert.equal(weekdayFlavorOf(new Date(2026, 11, 28)), 'monday');
  assert.equal(weekdayFlavorOf(new Date(2026, 11, 29)), 'midweek');
});

test('seasonal, weekday, break, and cozy narration lines are lowercase, plain ASCII, and concise', () => {
  const decks = [
    ...Object.values(SEASONAL_LINES).flat(),
    ...Object.values(WEEKDAY_LINES).flat(),
    ...Object.values(BREAK_LINES),
    ...Object.values(COZY_STATE_LABELS),
    sprintStartLine(15),
    sprintStartLine(25),
    sprintStartLine(50),
  ];
  for (const line of decks) {
    assert.equal(line, line.toLowerCase(), `not lowercase: ${line}`);
    assert.match(line, /^[\x20-\x7e]+$/, `not plain ASCII: ${line}`);
    assert.ok(line.length > 0 && line.length <= 40, `length out of range (${line.length}): ${line}`);
  }

  assert.ok(SEASONAL_LINES.winter.includes(seasonalLineFor('winter', () => 0.5)));
  assert.ok(WEEKDAY_LINES.friday.includes(weekdayLineFor('friday', () => 0)));

  assert.equal(cozyDetailFor('reading', 'read_file'), 'checking your files');
  assert.equal(cozyDetailFor('running', 'run_command'), 'running a quick check');
  assert.equal(cozyDetailFor('coding', 'edit_file'), 'updating your project');
  assert.equal(cozyDetailFor('analyzing', 'grep_search'), 'searching the project');
  assert.equal(cozyDetailFor('thinking', ''), 'planning the next step');

  assert.equal(narrateDetail('dev', 'reading', 'reading server/index.mjs', 'read_file'), 'reading server/index.mjs');
  assert.equal(narrateDetail('cozy', 'reading', 'reading server/index.mjs', 'read_file'), 'checking your files');
});

test('contextLineFor covers all 14 project archetypes and all 9 intents with clean lowercase ASCII copy', () => {
  const archetypes = [
    'plugin',
    'desktop-app',
    'web-app',
    'backend-api',
    'game',
    'novel-fiction',
    'research-data',
    'ml-ai',
    'cli-tool',
    'library-sdk',
    'mobile-app',
    'docs-notes',
    'infra-devops',
    'code',
  ];
  for (const arch of archetypes) {
    const line = contextLineFor({ project: { archetype: arch } }, () => 0.25);
    assert.ok(line && line.length > 0 && line.length <= 40, `missing/invalid archetype line for ${arch}: ${line}`);
    assert.equal(line, line.toLowerCase(), `archetype ${arch} not lowercase: ${line}`);
    assert.match(line, /^[\x20-\x7e]+$/, `archetype ${arch} non-ASCII: ${line}`);
    assert.ok(ARCHETYPE_LINES[arch].includes(line));
  }

  const intents = [
    'debugging',
    'building',
    'optimizing',
    'refactoring',
    'testing',
    'polishing',
    'writing',
    'investigating',
    'documenting',
  ];
  for (const intent of intents) {
    const line = contextLineFor({ activity: { intent } }, () => 0.25);
    assert.ok(line && line.length > 0 && line.length <= 40, `missing/invalid intent line for ${intent}: ${line}`);
    assert.equal(line, line.toLowerCase(), `intent ${intent} not lowercase: ${line}`);
    assert.match(line, /^[\x20-\x7e]+$/, `intent ${intent} non-ASCII: ${line}`);
    assert.ok(INTENT_LINES[intent].includes(line));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AVATAR_SCALE_VALUES,
  DEFAULT_PREFS,
  PREFS_FILE,
  loadPrefs,
  mergePrefs,
  savePrefs,
} from '../overlay/prefs.mjs';
import { pickSafePrefs, sanitizePrefsPatch } from '../server/state.mjs';

test('defaults when missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-'));
  try {
    const p = loadPrefs(dir);
    assert.deepEqual(p, DEFAULT_PREFS);
    assert.equal(p.renderer, 'svg');
    assert.equal(p.dockEnabled, true);
    assert.equal(p.focusMode, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('merges partial file including nested outfit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-'));
  try {
    fs.writeFileSync(
      path.join(dir, PREFS_FILE),
      JSON.stringify({ focusMode: true, outfit: { head: 'beanie' } }),
      'utf8'
    );
    const p = loadPrefs(dir);
    assert.equal(p.focusMode, true);
    assert.equal(p.dockEnabled, true);
    assert.equal(p.outfit.head, 'beanie');
    assert.equal(p.outfit.neck, null);
    assert.equal(p.outfit.muka, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('corrupt file gives defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-'));
  try {
    fs.writeFileSync(path.join(dir, PREFS_FILE), '{not valid json', 'utf8');
    assert.deepEqual(loadPrefs(dir), DEFAULT_PREFS);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('save then load round-trips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-'));
  try {
    const saved = savePrefs(dir, { roam: false, volume: 0.5, outfit: { muka: 'muka-bowtie' } });
    assert.equal(saved.roam, false);
    assert.equal(saved.volume, 0.5);
    assert.equal(saved.outfit.muka, 'muka-bowtie');
    assert.equal(saved.outfit.head, null);

    const reloaded = loadPrefs(dir);
    assert.deepEqual(reloaded, saved);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('savePrefs fails open without throwing when target path is a file instead of a directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-bad-'));
  const fileAsDir = path.join(dir, 'not-a-dir');
  fs.writeFileSync(fileAsDir, 'x', 'utf8');
  try {
    const res = savePrefs(fileAsDir, { focusMode: true });
    assert.equal(res.focusMode, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lastMemoryDate defaults to empty string and coerces non-strings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-mem-'));
  try {
    assert.equal(DEFAULT_PREFS.lastMemoryDate, '');
    assert.equal(loadPrefs(dir).lastMemoryDate, '');

    assert.equal(savePrefs(dir, { lastMemoryDate: '2026-12-24' }).lastMemoryDate, '2026-12-24');
    assert.equal(loadPrefs(dir).lastMemoryDate, '2026-12-24');

    assert.equal(savePrefs(dir, { lastMemoryDate: 12345 }).lastMemoryDate, '');
    assert.equal(savePrefs(dir, { lastMemoryDate: null }).lastMemoryDate, '');
    assert.equal(savePrefs(dir, { lastMemoryDate: { d: 'x' } }).lastMemoryDate, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('foley pref defaults true and coerces to boolean', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-foley-'));
  try {
    assert.equal(DEFAULT_PREFS.foley, true);
    assert.equal(loadPrefs(dir).foley, true);

    assert.equal(savePrefs(dir, { foley: false }).foley, false);
    assert.equal(loadPrefs(dir).foley, false);

    assert.equal(savePrefs(dir, { foley: 1 }).foley, true);
    assert.equal(savePrefs(dir, { foley: 0 }).foley, false);
    assert.equal(savePrefs(dir, { foley: 'yes' }).foley, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sprintEndsAt pref defaults to 0 and rejects negatives and non-finite values', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-sprint-'));
  try {
    assert.equal(DEFAULT_PREFS.sprintEndsAt, 0);
    assert.equal(loadPrefs(dir).sprintEndsAt, 0);

    const ts = 1798140000000;
    assert.equal(savePrefs(dir, { sprintEndsAt: ts }).sprintEndsAt, ts);
    assert.equal(loadPrefs(dir).sprintEndsAt, ts);

    assert.equal(savePrefs(dir, { sprintEndsAt: -500 }).sprintEndsAt, 0);
    assert.equal(savePrefs(dir, { sprintEndsAt: Number.NaN }).sprintEndsAt, 0);
    assert.equal(savePrefs(dir, { sprintEndsAt: Number.POSITIVE_INFINITY }).sprintEndsAt, 0);
    assert.equal(savePrefs(dir, { sprintEndsAt: '1234' }).sprintEndsAt, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Phase 4 prefs validate ambient, seasonal, narration, paperTheme, sprintPreset, sprintPhase, and extended outfit slots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-p4-'));
  try {
    assert.equal(DEFAULT_PREFS.ambient, 'off');
    assert.equal(DEFAULT_PREFS.seasonal, true);
    assert.equal(DEFAULT_PREFS.narration, 'dev');
    assert.equal(DEFAULT_PREFS.paperTheme, 'default');
    assert.equal(DEFAULT_PREFS.sprintPreset, 25);
    assert.equal(DEFAULT_PREFS.sprintPhase, 'focus');
    assert.equal(DEFAULT_PREFS.outfit.desk, null);
    assert.equal(DEFAULT_PREFS.outfit.mukaSkin, null);

    const saved = savePrefs(dir, {
      ambient: 'rain',
      seasonal: false,
      narration: 'cozy',
      paperTheme: 'matcha',
      sprintPreset: 50,
      sprintPhase: 'break',
      outfit: { desk: 'desk-fern', mukaSkin: 'muka-jade' },
    });
    assert.equal(saved.ambient, 'rain');
    assert.equal(saved.seasonal, false);
    assert.equal(saved.narration, 'cozy');
    assert.equal(saved.paperTheme, 'matcha');
    assert.equal(saved.sprintPreset, 50);
    assert.equal(saved.sprintPhase, 'break');
    assert.equal(saved.outfit.desk, 'desk-fern');
    assert.equal(saved.outfit.mukaSkin, 'muka-jade');
    assert.deepEqual(loadPrefs(dir), saved);

    // Invalid values fall back to safe defaults via mergePrefs
    const sanitized = mergePrefs(DEFAULT_PREFS, {
      ambient: 'thunder',
      narration: 'pirate',
      paperTheme: 'neon',
      sprintPreset: 99,
      sprintPhase: 'nap',
      seasonal: 0,
      outfit: { desk: '  ', mukaSkin: 123 },
    });
    assert.equal(sanitized.ambient, 'off');
    assert.equal(sanitized.narration, 'dev');
    assert.equal(sanitized.paperTheme, 'default');
    assert.equal(sanitized.sprintPreset, 25);
    assert.equal(sanitized.sprintPhase, 'focus');
    assert.equal(sanitized.seasonal, false);
    assert.equal(sanitized.outfit.desk, null);
    assert.equal(sanitized.outfit.mukaSkin, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prefs bump rev/updatedBy, migrate legacy winter-coat to outerwear, and validate presets + sprint fields', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-v2-'));
  try {
    fs.writeFileSync(
      path.join(dir, PREFS_FILE),
      JSON.stringify({ outfit: { neck: 'winter-coat', head: 'beret' } }),
      'utf8'
    );
    const loaded = loadPrefs(dir);
    assert.equal(loaded.outfit.outerwear, 'winter-coat');
    assert.equal(loaded.outfit.neck, null);
    assert.equal(loaded.outfit.head, 'beret');
    assert.deepEqual(loaded.outfitPresets, [null, null, null]);

    const s1 = savePrefs(
      dir,
      {
        sprintPausedRemainingMs: 120_000,
        sprintAutoBreak: false,
        sprintAutoFocus: true,
        sprintsCompletedToday: 3,
        sprintsDate: '2026-12-26',
        pinnedNoteId: 'note-1',
        outfitPresets: [
          { name: 'Cozy 2am', outfit: { neck: 'winter-coat', hoodie: 'hoodie-midnight' }, paperTheme: 'midnight' },
          null,
          { name: '   ', outfit: { head: 'cat-ears' }, paperTheme: 'invalid-theme' },
        ],
      },
      { updatedBy: 'pane' }
    );
    assert.equal(s1.rev, 1);
    assert.equal(s1.updatedBy, 'pane');
    assert.ok(s1.updatedAt > 0);
    assert.equal(s1.sprintPausedRemainingMs, 120_000);
    assert.equal(s1.sprintAutoBreak, false);
    assert.equal(s1.sprintAutoFocus, true);
    assert.equal(s1.sprintsCompletedToday, 3);
    assert.equal(s1.pinnedNoteId, 'note-1');
    assert.equal(s1.outfitPresets[0].outfit.outerwear, 'winter-coat');
    assert.equal(s1.outfitPresets[0].outfit.neck, null);
    assert.equal(s1.outfitPresets[0].paperTheme, 'midnight');
    assert.equal(s1.outfitPresets[1], null);
    assert.equal(s1.outfitPresets[2].name, 'look');
    assert.equal('paperTheme' in s1.outfitPresets[2], false);

    const s2 = savePrefs(dir, { focusMode: true }, { updatedBy: 'overlay' });
    assert.equal(s2.rev, 2);
    assert.equal(s2.updatedBy, 'overlay');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pickSafePrefs and sanitizePrefsPatch round-trip dockEnabled and autoUpdate cleanly', () => {
  assert.equal(DEFAULT_PREFS.autoUpdate, true);
  assert.equal(pickSafePrefs({}).dockEnabled, true);
  assert.equal(pickSafePrefs({ dockEnabled: false }).dockEnabled, false);
  assert.equal(pickSafePrefs({}).autoUpdate, true);
  assert.equal(pickSafePrefs({ autoUpdate: false }).autoUpdate, false);
  assert.deepEqual(sanitizePrefsPatch({ dockEnabled: false }, { stats: { level: 1 } }), { dockEnabled: false });
  assert.deepEqual(sanitizePrefsPatch({ dockEnabled: true }, { stats: { level: 1 } }), { dockEnabled: true });
  assert.deepEqual(sanitizePrefsPatch({ dockEnabled: 'nope' }, { stats: { level: 1 } }), {});
  assert.deepEqual(sanitizePrefsPatch({ autoUpdate: false }, { stats: { level: 1 } }), { autoUpdate: false });
  assert.deepEqual(sanitizePrefsPatch({ autoUpdate: true }, { stats: { level: 1 } }), { autoUpdate: true });
  assert.deepEqual(sanitizePrefsPatch({ autoUpdate: 'nope' }, { stats: { level: 1 } }), {});
});

test('avatarScale validates allowed steps and outfit.face migrates legacy glasses-round', () => {
  assert.deepEqual(AVATAR_SCALE_VALUES, [0.75, 1, 1.25]);
  assert.equal(DEFAULT_PREFS.avatarScale, 1);
  assert.equal(DEFAULT_PREFS.outfit.face, null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muka-prefs-scale-'));
  try {
    const s1 = savePrefs(dir, { avatarScale: 1.25, outfit: { head: 'beret', face: 'glasses-half' } });
    assert.equal(s1.avatarScale, 1.25);
    assert.equal(s1.outfit.head, 'beret');
    assert.equal(s1.outfit.face, 'glasses-half');
    assert.deepEqual(loadPrefs(dir), s1);

    const s2 = savePrefs(dir, { avatarScale: 0.75 });
    assert.equal(s2.avatarScale, 0.75);

    const invalid = mergePrefs(DEFAULT_PREFS, {
      avatarScale: 2,
      outfit: { head: 'glasses-round' },
    });
    assert.equal(invalid.avatarScale, 1);
    assert.equal(invalid.outfit.head, null);
    assert.equal(invalid.outfit.face, 'glasses-round');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});



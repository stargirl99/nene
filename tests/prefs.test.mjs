import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_PREFS, PREFS_FILE, loadPrefs, savePrefs } from '../overlay/prefs.mjs';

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



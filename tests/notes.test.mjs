import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_NOTES,
  MAX_NOTE_LENGTH,
  NOTE_DAILY_STAR_CAP,
  NOTE_DONE_STARS,
  addNote,
  clearDoneNotes,
  normalizeNoteText,
  normalizeNotes,
  removeNote,
  toggleNote,
} from '../server/notes.mjs';

test('normalizeNoteText collapses whitespace, redacts secrets, and truncates to 80 chars', () => {
  assert.equal(normalizeNoteText('   fix   auth\nbug  '), 'fix auth bug');
  assert.equal(normalizeNoteText('   '), '');

  const withSecret = normalizeNoteText('rotate API_KEY=supersecretvalue12345 today');
  assert.equal(withSecret.includes('supersecretvalue12345'), false);
  assert.match(withSecret, /API_KEY=••••/);

  const long = normalizeNoteText('a'.repeat(120));
  assert.equal(long.length, MAX_NOTE_LENGTH);
});

test('addNote enforces 3-note cap and evicts done notes before rejecting', () => {
  assert.equal(MAX_NOTES, 3);
  let notes = [];

  const r1 = addNote(notes, 'first note', { now: 1000, id: 'n1' });
  assert.equal(r1.ok, true);
  notes = r1.notes;

  const r2 = addNote(notes, 'second note', { now: 2000, id: 'n2' });
  assert.equal(r2.ok, true);
  notes = r2.notes;

  const r3 = addNote(notes, 'third note', { now: 3000, id: 'n3' });
  assert.equal(r3.ok, true);
  notes = r3.notes;
  assert.equal(notes.length, 3);

  // All 3 are active -> 4th is rejected without losing existing notes
  const r4 = addNote(notes, 'fourth note', { now: 4000, id: 'n4' });
  assert.equal(r4.ok, false);
  assert.equal(r4.notes.length, 3);

  // Mark n1 done -> adding a 4th evicts the oldest done note
  const t1 = toggleNote(notes, 'n1', { now: 4500 });
  notes = t1.notes;
  const r5 = addNote(notes, 'fourth note', { now: 5000, id: 'n4' });
  assert.equal(r5.ok, true);
  assert.deepEqual(
    r5.notes.map((n) => n.id),
    ['n2', 'n3', 'n4']
  );

  // Empty note rejected
  assert.equal(addNote([], '   ').ok, false);
});

test('toggleNote awards +5 stars once per note, enforces daily cap, and resets on new day', () => {
  const day1 = new Date(2026, 11, 25, 10, 0, 0).getTime();
  const day2 = new Date(2026, 11, 26, 10, 0, 0).getTime();

  let notes = [];
  let daily = { date: '', earned: 0 };

  for (let i = 1; i <= 3; i++) {
    notes = addNote(notes, `task ${i}`, { now: day1 + i, id: `n${i}` }).notes;
  }

  // First completion awards +5 stars
  const t1 = toggleNote(notes, 'n1', { now: day1 + 100, dailyStars: daily });
  assert.equal(t1.ok, true);
  assert.equal(t1.becameDone, true);
  assert.equal(t1.starsAwarded, NOTE_DONE_STARS);
  notes = t1.notes;
  daily = t1.dailyStars;

  // Unchecking and re-checking same note does NOT farm extra stars
  const t1Undo = toggleNote(notes, 'n1', { now: day1 + 200, dailyStars: daily });
  assert.equal(t1Undo.becameDone, false);
  assert.equal(t1Undo.starsAwarded, 0);
  const t1Redo = toggleNote(t1Undo.notes, 'n1', { now: day1 + 300, dailyStars: t1Undo.dailyStars });
  assert.equal(t1Redo.becameDone, true);
  assert.equal(t1Redo.starsAwarded, 0);
  notes = t1Redo.notes;
  daily = t1Redo.dailyStars;

  // Complete n2 and n3 -> reaches 15 star daily cap
  const t2 = toggleNote(notes, 'n2', { now: day1 + 400, dailyStars: daily });
  const t3 = toggleNote(t2.notes, 'n3', { now: day1 + 500, dailyStars: t2.dailyStars });
  assert.equal(t2.starsAwarded, 5);
  assert.equal(t3.starsAwarded, 5);
  assert.equal(t3.dailyStars.earned, NOTE_DAILY_STAR_CAP);

  // 4th note same day awards 0 stars (cap hit)
  const added4 = addNote(t3.notes, 'task 4', { now: day1 + 600, id: 'n4' });
  const t4 = toggleNote(added4.notes, 'n4', { now: day1 + 700, dailyStars: t3.dailyStars });
  assert.equal(t4.becameDone, true);
  assert.equal(t4.starsAwarded, 0);

  // Next day resets daily cap
  const added5 = addNote(t4.notes, 'next day task', { now: day2, id: 'n5' });
  const t5 = toggleNote(added5.notes, 'n5', { now: day2 + 10, dailyStars: t4.dailyStars });
  assert.equal(t5.starsAwarded, NOTE_DONE_STARS);
  assert.equal(t5.dailyStars.earned, NOTE_DONE_STARS);

  // Missing note ID fails cleanly
  const miss = toggleNote(t5.notes, 'missing', { now: day2 + 20, dailyStars: t5.dailyStars });
  assert.equal(miss.ok, false);
  assert.equal(miss.starsAwarded, 0);
});

test('removeNote, clearDoneNotes, and normalizeNotes handle messy input cleanly', () => {
  const messy = [
    null,
    { id: '', text: 'no id' },
    { id: 'a', text: 'keep me', done: false, ts: 10 },
    { id: 'a', text: 'duplicate id', done: false, ts: 11 },
    { id: 'b', text: 'done item', done: true, ts: 20 },
    { id: 'c', text: 'third', done: false, ts: 30 },
    { id: 'd', text: 'overflow fourth', done: false, ts: 40 },
  ];
  const norm = normalizeNotes(messy);
  assert.deepEqual(
    norm.map((n) => n.id),
    ['a', 'b', 'c']
  );

  assert.deepEqual(
    clearDoneNotes(norm).map((n) => n.id),
    ['a', 'c']
  );

  const rem = removeNote(norm, 'b');
  assert.equal(rem.ok, true);
  assert.deepEqual(
    rem.notes.map((n) => n.id),
    ['a', 'c']
  );
  assert.equal(removeNote(norm, 'missing').ok, false);
});

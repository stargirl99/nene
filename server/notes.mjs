import { redact } from './redact.mjs';

export const MAX_NOTES = 3;
export const MAX_NOTE_LENGTH = 80;
export const NOTE_DONE_STARS = 5;
export const NOTE_DAILY_STAR_CAP = 15;

function localDayKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeNoteText(raw) {
  const singleLine = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!singleLine) return '';
  const safe = redact(singleLine).text.replace(/\s+/g, ' ').trim();
  if (!safe) return '';
  return safe.length > MAX_NOTE_LENGTH ? safe.slice(0, MAX_NOTE_LENGTH).trimEnd() : safe;
}

export function normalizeNotes(notes) {
  if (!Array.isArray(notes)) return [];
  const out = [];
  const seenIds = new Set();
  for (const item of notes) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const text = normalizeNoteText(item.text);
    if (!id || !text || seenIds.has(id)) continue;
    seenIds.add(id);
    const ts = typeof item.ts === 'number' && Number.isFinite(item.ts) && item.ts >= 0 ? item.ts : 0;
    const entry = {
      id,
      text,
      done: Boolean(item.done),
      ts,
    };
    if (item.rewarded === true) {
      entry.rewarded = true;
    }
    out.push(entry);
    if (out.length >= MAX_NOTES) break;
  }
  return out;
}

export function normalizeNoteDailyStars(daily, now = Date.now()) {
  const today = localDayKey(now);
  if (!daily || typeof daily !== 'object' || daily.date !== today) {
    return { date: today, earned: 0 };
  }
  const earned =
    typeof daily.earned === 'number' && Number.isFinite(daily.earned) && daily.earned > 0
      ? Math.min(NOTE_DAILY_STAR_CAP, Math.floor(daily.earned))
      : 0;
  return { date: today, earned };
}

export function addNote(notes, rawText, { now = Date.now(), id } = {}) {
  const list = normalizeNotes(notes);
  const text = normalizeNoteText(rawText);
  if (!text) {
    return { ok: false, error: 'note text is empty', notes: list, note: null };
  }

  let next = list.slice();
  if (next.length >= MAX_NOTES) {
    // Evict oldest completed note first so active tasks are never silently lost.
    const doneIdx = next.findIndex((n) => n.done);
    if (doneIdx === -1) {
      return { ok: false, error: 'max 3 pinned notes reached', notes: list, note: null };
    }
    next.splice(doneIdx, 1);
  }

  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  let noteId = typeof id === 'string' && id.trim() ? id.trim() : `note-${ts}`;
  const used = new Set(next.map((n) => n.id));
  let suffix = 1;
  while (used.has(noteId)) {
    noteId = `note-${ts}-${suffix++}`;
  }

  const note = { id: noteId, text, done: false, ts };
  next.push(note);
  return { ok: true, notes: next, note };
}

export function toggleNote(notes, id, { now = Date.now(), dailyStars } = {}) {
  const list = normalizeNotes(notes);
  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const safeDaily = normalizeNoteDailyStars(dailyStars, ts);

  const idx = list.findIndex((n) => n.id === id);
  if (idx === -1) {
    return {
      ok: false,
      error: 'note not found',
      notes: list,
      note: null,
      becameDone: false,
      starsAwarded: 0,
      dailyStars: safeDaily,
    };
  }

  const target = list[idx];
  const nextDone = !target.done;
  const becameDone = !target.done && nextDone;

  let starsAwarded = 0;
  let nextDaily = safeDaily;
  let rewarded = Boolean(target.rewarded);

  if (becameDone && !rewarded) {
    const remaining = Math.max(0, NOTE_DAILY_STAR_CAP - safeDaily.earned);
    starsAwarded = Math.min(NOTE_DONE_STARS, remaining);
    nextDaily = { date: safeDaily.date, earned: safeDaily.earned + starsAwarded };
    rewarded = true;
  }

  const updated = {
    id: target.id,
    text: target.text,
    done: nextDone,
    ts: target.ts,
    ...(rewarded ? { rewarded: true } : {}),
  };

  const next = list.slice();
  next[idx] = updated;

  return {
    ok: true,
    notes: next,
    note: updated,
    becameDone,
    starsAwarded,
    dailyStars: nextDaily,
  };
}

export function removeNote(notes, id) {
  const list = normalizeNotes(notes);
  const next = list.filter((n) => n.id !== id);
  return {
    ok: next.length !== list.length,
    notes: next,
  };
}

export function clearDoneNotes(notes) {
  const list = normalizeNotes(notes);
  return list.filter((n) => !n.done);
}

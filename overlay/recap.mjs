export const WELCOME_TEXT = 'welcome back';

function truncate(str, max) {
  const clean = String(str || '').replace(/\r?\n[\s\S]*/, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function buildRecap(summary, stop, opts = {}) {
  const s = summary && typeof summary === 'object' ? summary : {};
  const st = stop && typeof stop === 'object' ? stop : {};
  const o = opts && typeof opts === 'object' ? opts : {};
  const ts = typeof o.now === 'number' && Number.isFinite(o.now) ? o.now : Date.now();
  const streamSafe = Boolean(o.streamSafe);
  const isError = Boolean(st.error || st.reason === 'ERROR');

  if (isError) {
    if (streamSafe) {
      return { kind: 'error', text: 'failed a step', ts };
    }
    const cmd = truncate(s.lastFailedCommand, 40);
    return {
      kind: 'error',
      text: cmd ? `failed: ${cmd}` : 'stopped with an error',
      ts,
    };
  }

  const parts = [];
  const files = Number(s.files || 0);
  const added = Number(s.added || 0);
  const removed = Number(s.removed || 0);

  if (files > 0) {
    parts.push(`${files} ${files === 1 ? 'file' : 'files'}`);
  }
  if (added > 0 || removed > 0) {
    parts.push(`+${added} −${removed}`);
  }
  if (s.tests === 'green') {
    parts.push('tests green');
  } else if (s.tests === 'red') {
    parts.push('tests red');
  }

  return {
    kind: 'done',
    text: parts.length ? parts.join(' · ') : 'all done',
    ts,
  };
}

export function createRecapTracker({ awayMs = 30 * 60_000 } = {}) {
  let pendingRecap = null;
  let unfocusedSince = null;

  function onStop(recap, agFocused) {
    if (agFocused) return;
    if (!recap || typeof recap !== 'object') return;
    // Latest finished turn while unfocused replaces any earlier pending recap.
    pendingRecap = recap;
  }

  function onFocusChange(focused, now = Date.now()) {
    if (!focused) {
      if (unfocusedSince === null) {
        unfocusedSince = now;
      }
      return null;
    }

    const awayDuration = unfocusedSince !== null ? now - unfocusedSince : 0;
    unfocusedSince = null;

    if (pendingRecap) {
      return pendingRecap;
    }
    if (awayDuration >= awayMs) {
      return { kind: 'welcome', text: WELCOME_TEXT, ts: now };
    }
    return null;
  }

  function onPrompt() {
    pendingRecap = null;
  }

  function pending() {
    return pendingRecap;
  }

  return {
    onStop,
    onFocusChange,
    onPrompt,
    pending,
  };
}

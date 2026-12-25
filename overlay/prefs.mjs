import fs from 'node:fs';
import path from 'node:path';

export const PREFS_FILE = 'overlay-prefs.json';

export const AMBIENT_VALUES = ['off', 'rain', 'brown', 'room'];
export const NARRATION_VALUES = ['dev', 'cozy'];
export const PAPER_THEME_VALUES = ['default', 'ivory', 'matcha', 'midnight', 'sakura'];
export const SPRINT_PRESET_VALUES = [15, 25, 50];
export const SPRINT_PHASE_VALUES = ['focus', 'break'];

export const DEFAULT_PREFS = {
  focusMode: false,
  dockEnabled: true,
  voice: true,
  foley: true,
  ambient: 'off',
  volume: 0.25,
  renderer: 'svg',
  roam: true,
  bubble: true,
  seasonal: true,
  narration: 'dev',
  paperTheme: 'default',
  onlyInAntigravity: true,
  streamWindow: false,
  streamBg: 'transparent',
  outfit: {
    head: null,
    neck: null,
    muka: null,
    hoodie: null,
    desk: null,
    mukaSkin: null,
  },
  layout: null,
  breakNudges: true,
  autostart: true,
  dismissedAt: 0,
  lastMemoryDate: '',
  sprintEndsAt: 0,
  sprintPreset: 25,
  sprintPhase: 'focus',
};

function sanitizeSlot(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function mergePrefs(base, patch) {
  if (!patch || typeof patch !== 'object') {
    return structuredClone(base);
  }
  const rawOutfit = {
    ...base.outfit,
    ...(patch.outfit && typeof patch.outfit === 'object' ? patch.outfit : {}),
  };
  const merged = {
    ...structuredClone(base),
    ...patch,
    outfit: {
      head: sanitizeSlot(rawOutfit.head),
      neck: sanitizeSlot(rawOutfit.neck),
      muka: sanitizeSlot(rawOutfit.muka),
      hoodie: sanitizeSlot(rawOutfit.hoodie),
      desk: sanitizeSlot(rawOutfit.desk),
      mukaSkin: sanitizeSlot(rawOutfit.mukaSkin),
    },
  };
  if (merged.renderer !== 'svg' && merged.renderer !== '3d') {
    merged.renderer = 'svg';
  }
  if (merged.streamBg !== 'transparent' && merged.streamBg !== 'chroma' && merged.streamBg !== 'dark') {
    merged.streamBg = 'transparent';
  }
  if (!AMBIENT_VALUES.includes(merged.ambient)) {
    merged.ambient = DEFAULT_PREFS.ambient;
  }
  if (!NARRATION_VALUES.includes(merged.narration)) {
    merged.narration = DEFAULT_PREFS.narration;
  }
  if (!PAPER_THEME_VALUES.includes(merged.paperTheme)) {
    merged.paperTheme = DEFAULT_PREFS.paperTheme;
  }
  if (!SPRINT_PRESET_VALUES.includes(merged.sprintPreset)) {
    merged.sprintPreset = DEFAULT_PREFS.sprintPreset;
  }
  if (!SPRINT_PHASE_VALUES.includes(merged.sprintPhase)) {
    merged.sprintPhase = DEFAULT_PREFS.sprintPhase;
  }
  if (typeof merged.volume !== 'number' || Number.isNaN(merged.volume)) {
    merged.volume = DEFAULT_PREFS.volume;
  } else {
    merged.volume = Math.max(0, Math.min(1, merged.volume));
  }
  merged.foley = Boolean(merged.foley);
  merged.seasonal = Boolean(merged.seasonal);
  merged.autostart = Boolean(merged.autostart);
  merged.dismissedAt =
    typeof merged.dismissedAt === 'number' && Number.isFinite(merged.dismissedAt) && merged.dismissedAt >= 0
      ? merged.dismissedAt
      : 0;
  merged.lastMemoryDate = typeof merged.lastMemoryDate === 'string' ? merged.lastMemoryDate : '';
  merged.sprintEndsAt =
    typeof merged.sprintEndsAt === 'number' && Number.isFinite(merged.sprintEndsAt) && merged.sprintEndsAt >= 0
      ? merged.sprintEndsAt
      : 0;
  return merged;
}

export function loadPrefs(dataDir) {
  if (!dataDir) return structuredClone(DEFAULT_PREFS);
  const filePath = path.join(dataDir, PREFS_FILE);
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return mergePrefs(DEFAULT_PREFS, parsed);
  } catch {
    return structuredClone(DEFAULT_PREFS);
  }
}

export function savePrefs(dataDir, patch) {
  const current = loadPrefs(dataDir);
  const next = mergePrefs(current, patch);
  if (!dataDir) return next;

  const filePath = path.join(dataDir, PREFS_FILE);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
  return next;
}


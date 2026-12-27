import fs from 'node:fs';
import path from 'node:path';
import { migrateOutfit } from './wardrobe.mjs';

export const PREFS_FILE = 'overlay-prefs.json';

export const AMBIENT_VALUES = ['off', 'rain', 'brown', 'room'];
export const AVATAR_SCALE_VALUES = [0.75, 1, 1.25];
export const NARRATION_VALUES = ['dev', 'cozy'];
export const PAPER_THEME_VALUES = ['default', 'ivory', 'matcha', 'midnight', 'sakura'];
export const SPRINT_PRESET_VALUES = [15, 25, 50];
export const SPRINT_PHASE_VALUES = ['focus', 'break'];
export const UPDATED_BY_VALUES = ['overlay', 'pane', 'float', 'system'];
export const MAX_OUTFIT_PRESETS = 3;

export const DEFAULT_PREFS = {
  rev: 0,
  updatedAt: 0,
  updatedBy: 'system',
  focusMode: false,
  dockEnabled: true,
  voice: true,
  foley: true,
  ambient: 'off',
  volume: 0.25,
  avatarScale: 1,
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
    face: null,
    neck: null,
    outerwear: null,
    hoodie: null,
    muka: null,
    desk: null,
    mukaSkin: null,
  },
  outfitPresets: [null, null, null],
  layout: null,
  breakNudges: true,
  autostart: true,
  autoUpdate: true,
  remoteRelayEnabled: false,
  remoteRelayPort: 18765,
  remoteRelayToken: '',
  dismissedAt: 0,
  lastMemoryDate: '',
  sprintEndsAt: 0,
  sprintPausedRemainingMs: 0,
  sprintPreset: 25,
  sprintPhase: 'focus',
  sprintAutoBreak: true,
  sprintAutoFocus: false,
  sprintsCompletedToday: 0,
  sprintsDate: '',
  pinnedNoteId: null,
};

function sanitizePreset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 24)
      : 'look';
  const outfit = migrateOutfit(raw.outfit);
  const out = { name, outfit };
  if (typeof raw.paperTheme === 'string' && PAPER_THEME_VALUES.includes(raw.paperTheme.trim())) {
    out.paperTheme = raw.paperTheme.trim();
  }
  return out;
}

function sanitizeOutfitPresets(raw, fallback) {
  const src = Array.isArray(raw) ? raw : Array.isArray(fallback) ? fallback : [];
  const out = [];
  for (let i = 0; i < MAX_OUTFIT_PRESETS; i++) {
    out.push(sanitizePreset(src[i]));
  }
  return out;
}

export function mergePrefs(base, patch) {
  const migratedBase = {
    ...structuredClone(base),
    outfit: migrateOutfit(base?.outfit),
    outfitPresets: sanitizeOutfitPresets(base?.outfitPresets, DEFAULT_PREFS.outfitPresets),
  };
  if (!patch || typeof patch !== 'object') {
    return migratedBase;
  }

  const patchOutfit = patch.outfit && typeof patch.outfit === 'object' ? patch.outfit : null;
  const rawOutfit = patchOutfit ? { ...migratedBase.outfit, ...patchOutfit } : migratedBase.outfit;

  const merged = {
    ...migratedBase,
    ...patch,
    outfit: migrateOutfit(rawOutfit),
    outfitPresets:
      'outfitPresets' in patch
        ? sanitizeOutfitPresets(patch.outfitPresets, migratedBase.outfitPresets)
        : migratedBase.outfitPresets,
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
  if (!AVATAR_SCALE_VALUES.includes(merged.avatarScale)) {
    merged.avatarScale = DEFAULT_PREFS.avatarScale;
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
  if (!UPDATED_BY_VALUES.includes(merged.updatedBy)) {
    merged.updatedBy = DEFAULT_PREFS.updatedBy;
  }
  if (typeof merged.volume !== 'number' || Number.isNaN(merged.volume)) {
    merged.volume = DEFAULT_PREFS.volume;
  } else {
    merged.volume = Math.max(0, Math.min(1, merged.volume));
  }

  merged.rev =
    typeof merged.rev === 'number' && Number.isFinite(merged.rev) && merged.rev >= 0
      ? Math.floor(merged.rev)
      : 0;
  merged.updatedAt =
    typeof merged.updatedAt === 'number' && Number.isFinite(merged.updatedAt) && merged.updatedAt >= 0
      ? Math.floor(merged.updatedAt)
      : 0;
  merged.focusMode = Boolean(merged.focusMode);
  merged.dockEnabled = Boolean(merged.dockEnabled);
  merged.voice = Boolean(merged.voice);
  merged.foley = Boolean(merged.foley);
  merged.roam = Boolean(merged.roam);
  merged.bubble = Boolean(merged.bubble);
  merged.seasonal = Boolean(merged.seasonal);
  merged.onlyInAntigravity = Boolean(merged.onlyInAntigravity);
  merged.streamWindow = Boolean(merged.streamWindow);
  merged.breakNudges = Boolean(merged.breakNudges);
  merged.autostart = Boolean(merged.autostart);
  merged.autoUpdate = Boolean(merged.autoUpdate);
  merged.remoteRelayEnabled = Boolean(merged.remoteRelayEnabled);
  merged.remoteRelayPort =
    typeof merged.remoteRelayPort === 'number' &&
    Number.isFinite(merged.remoteRelayPort) &&
    merged.remoteRelayPort >= 1024 &&
    merged.remoteRelayPort <= 65535
      ? Math.floor(merged.remoteRelayPort)
      : DEFAULT_PREFS.remoteRelayPort;
  merged.remoteRelayToken =
    typeof merged.remoteRelayToken === 'string' ? merged.remoteRelayToken.trim().slice(0, 96) : '';
  merged.dismissedAt =
    typeof merged.dismissedAt === 'number' && Number.isFinite(merged.dismissedAt) && merged.dismissedAt >= 0
      ? merged.dismissedAt
      : 0;
  merged.lastMemoryDate = typeof merged.lastMemoryDate === 'string' ? merged.lastMemoryDate : '';
  merged.sprintEndsAt =
    typeof merged.sprintEndsAt === 'number' && Number.isFinite(merged.sprintEndsAt) && merged.sprintEndsAt >= 0
      ? merged.sprintEndsAt
      : 0;
  merged.sprintPausedRemainingMs =
    typeof merged.sprintPausedRemainingMs === 'number' &&
    Number.isFinite(merged.sprintPausedRemainingMs) &&
    merged.sprintPausedRemainingMs >= 0
      ? Math.floor(merged.sprintPausedRemainingMs)
      : 0;
  merged.sprintAutoBreak = Boolean(merged.sprintAutoBreak);
  merged.sprintAutoFocus = Boolean(merged.sprintAutoFocus);
  merged.sprintsCompletedToday =
    typeof merged.sprintsCompletedToday === 'number' &&
    Number.isFinite(merged.sprintsCompletedToday) &&
    merged.sprintsCompletedToday >= 0
      ? Math.floor(merged.sprintsCompletedToday)
      : 0;
  merged.sprintsDate = typeof merged.sprintsDate === 'string' ? merged.sprintsDate : '';
  merged.pinnedNoteId =
    typeof merged.pinnedNoteId === 'string' && merged.pinnedNoteId.trim()
      ? merged.pinnedNoteId.trim()
      : null;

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

export function savePrefs(dataDir, patch, opts = {}) {
  const current = loadPrefs(dataDir);
  const source =
    (typeof patch?.updatedBy === 'string' && UPDATED_BY_VALUES.includes(patch.updatedBy) && patch.updatedBy) ||
    (typeof opts?.updatedBy === 'string' && UPDATED_BY_VALUES.includes(opts.updatedBy) && opts.updatedBy) ||
    current.updatedBy ||
    'overlay';
  const nextRev = Math.max(current.rev || 0, Number(patch?.rev) || 0) + 1;
  const next = mergePrefs(current, {
    ...(patch && typeof patch === 'object' ? patch : {}),
    rev: nextRev,
    updatedAt: Date.now(),
    updatedBy: source,
  });
  if (!dataDir) return next;

  const filePath = path.join(dataDir, PREFS_FILE);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(next, null, 2);
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmpPath, payload, 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Windows AV/concurrent readers can transiently lock rename target; retry direct write once.
      fs.writeFileSync(filePath, payload, 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup failure
      }
    }
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
  return next;
}

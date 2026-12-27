import { SNACK_ICONS, UI_ICONS, WARDROBE_ICONS, type SnackId, type WardrobeIconId } from '../ui-shared/icons.ts';
import { SWATCH_COLORS } from '../ui-shared/wardrobe-palettes.mjs';
import type { AmbientMode } from './ambient.ts';
import type { NarrationMode } from './actor/lines.ts';
import type { RendererOutfit } from './render/types.ts';
import { normalizeSprintPhase, normalizeSprintPreset, type SprintPhase, type SprintPreset } from './sprint.ts';
import * as wardrobe from './wardrobe.mjs';

const { isItemUnlocked, migrateOutfit } = wardrobe;

export type MenuTab = 'care' | 'closet' | 'settings';
export type ClosetCategory = 'head' | 'wear' | 'muka' | 'desk' | 'paper';
export type SettingsSection = 'audio' | 'companion' | 'stream';
export type AvatarScale = 0.75 | 1 | 1.25;

type OutfitWithFace = RendererOutfit & { face?: string | null };

export interface OutfitPreset {
  name: string;
  outfit: OutfitWithFace;
  paperTheme?: string;
}

export type MenuItem =
  | {
      kind: 'action';
      id: string;
      label: string;
      icon?: string;
      hint?: string;
      active?: boolean;
      disabled?: boolean;
      danger?: boolean;
      section?: SettingsSection;
    }
  | {
      kind: 'toggle';
      id: string;
      label: string;
      on: boolean;
      section?: SettingsSection;
    }
  | {
      kind: 'slider';
      id: string;
      label: string;
      value: number;
      min: number;
      max: number;
      step: number;
      section?: SettingsSection;
    }
  | {
      kind: 'segmented';
      id: string;
      label: string;
      value: string;
      options: Array<{ value: string; label: string }>;
      section?: SettingsSection;
    }
  | {
      kind: 'swatch';
      id: string;
      label: string;
      icon: string;
      colors?: readonly string[];
      equipped: boolean;
      locked: boolean;
      buyable?: boolean;
      price?: number;
      slot?: string;
      category?: ClosetCategory;
      hint: string;
    };

export interface RespawnableAgent {
  id: string;
  label: string;
  dismissed?: boolean;
  workerStatus?: string;
}

export interface MenuState {
  level: number;
  stars?: number;
  ownedItems?: string[];
  outfit: OutfitWithFace | null;
  paperTheme?: string;
  renderer: 'svg' | '3d';
  avatarScale?: AvatarScale;
  webglUnavailable: boolean;
  volume?: number;
  voice: boolean;
  foley?: boolean;
  ambient?: AmbientMode;
  roam: boolean;
  bubble: boolean;
  seasonal?: boolean;
  narration?: NarrationMode;
  nudges: boolean;
  focus: boolean;
  dock: boolean;
  stream: boolean;
  streamBg: 'transparent' | 'chroma' | 'dark';
  streamMode?: boolean;
  autostart: boolean;
  autoUpdate?: boolean;
  remoteRelay?: boolean;
  updatePhase?: string;
  updateAvailable?: boolean;
  updateCount?: number;
  updateVersion?: string;
  updateError?: string;
  sprintActive?: boolean;
  sprintPaused?: boolean;
  sprintRemainingLabel?: string;
  sprintPreset?: SprintPreset;
  sprintPhase?: SprintPhase;
  sprintBreakOffer?: boolean;
  respawnableAgents?: RespawnableAgent[];
}

type CatalogItem = {
  id: string;
  label: string;
  slot: string;
  level?: number;
  price: number;
  shopOnly?: boolean;
  paperTheme?: string;
  paper?: string;
};

const SNACK_META: Array<{ id: SnackId; label: string; cost: number; energy: number }> = [
  { id: 'pocky', label: 'biscuits', cost: 0, energy: 12 },
  { id: 'leaf', label: 'leaf', cost: 4, energy: 14 },
  { id: 'matcha', label: 'matcha', cost: 6, energy: 18 },
  { id: 'espresso', label: 'espresso', cost: 10, energy: 30 },
  { id: 'boba', label: 'boba', cost: 12, energy: 22 },
  { id: 'ramen', label: 'ramen', cost: 16, energy: 42 },
];

export const MENU_TABS: MenuTab[] = ['care', 'closet', 'settings'];
export const CLOSET_CATEGORY_ORDER: ClosetCategory[] = ['head', 'wear', 'muka', 'desk', 'paper'];

export function closetCategoryForSlot(slot: string): ClosetCategory {
  if (slot === 'head' || slot === 'face') return 'head';
  if (slot === 'desk') return 'desk';
  if (slot === 'muka' || slot === 'mukaSkin') return 'muka';
  if (slot === 'theme') return 'paper';
  return 'wear';
}

function normalizeAvatarScale(v: unknown): AvatarScale {
  return v === 0.75 || v === 1.25 ? v : 1;
}

export function paperThemeForItem(itemId: string, paper?: string): string {
  if (typeof paper === 'string' && paper.trim()) return paper.trim();
  return itemId.replace(/^theme-/, '');
}

export function buildMenuModel(s: MenuState): Record<MenuTab, MenuItem[]> {
  const level = Number.isFinite(s.level) ? s.level : 1;
  const stars = typeof s.stars === 'number' && Number.isFinite(s.stars) ? Math.max(0, Math.floor(s.stars)) : null;
  const owned = Array.isArray(s.ownedItems) ? s.ownedItems : [];
  const migratedRaw = migrateOutfit(s.outfit) as OutfitWithFace;
  const outfit: OutfitWithFace =
    migratedRaw.head === 'glasses-round' && !migratedRaw.face
      ? { ...migratedRaw, head: null, face: 'glasses-round' }
      : { face: null, ...migratedRaw };
  const paperTheme = typeof s.paperTheme === 'string' ? s.paperTheme : 'default';
  const preset = normalizeSprintPreset(s.sprintPreset);
  const phase = normalizeSprintPhase(s.sprintPhase);
  const ambientValue: AmbientMode =
    s.ambient === 'rain' || s.ambient === 'brown' || s.ambient === 'room' ? s.ambient : 'off';
  const narrationValue: NarrationMode = s.narration === 'cozy' ? 'cozy' : 'dev';
  const scaleValue = normalizeAvatarScale(s.avatarScale);
  const rawVol = typeof s.volume === 'number' && Number.isFinite(s.volume) ? s.volume : 0.25;
  const volumePct = Math.round(Math.max(0, Math.min(1, rawVol)) * 100);

  const sprintLabel = s.sprintActive
    ? phase === 'break'
      ? 'end break'
      : 'end sprint'
    : s.sprintPaused
      ? 'resume sprint'
      : s.sprintBreakOffer
        ? '5m break'
        : 'focus sprint';

  const respawnables =
    !s.streamMode && Array.isArray(s.respawnableAgents)
      ? s.respawnableAgents.filter((a) => a && typeof a.id === 'string' && a.id.trim()).slice(0, 4)
      : [];

  const respawnItems: MenuItem[] =
    respawnables.length > 0
      ? [
          ...respawnables.map((a) => ({
            kind: 'action' as const,
            id: `respawn:${a.id}`,
            label: `respawn ${(a.label || a.id).toLowerCase()}`,
            icon: UI_ICONS.reset,
            hint: a.dismissed ? 'dismissed' : 'done',
          })),
          ...(respawnables.length > 1
            ? [
                {
                  kind: 'action' as const,
                  id: 'respawn-all',
                  label: 'respawn all',
                  icon: UI_ICONS.swarm,
                },
              ]
            : []),
        ]
      : [];

  const care: MenuItem[] = [
    { kind: 'action', id: 'pet-nene', label: 'pet nene', icon: UI_ICONS.heart },
    { kind: 'action', id: 'pet-muka', label: 'tickle muka', icon: UI_ICONS.muka },
    { kind: 'action', id: 'toss-toy', label: 'toss toy', icon: UI_ICONS.toy },
    {
      kind: 'action',
      id: 'sprint',
      label: sprintLabel,
      icon: UI_ICONS.sprint,
      hint: s.sprintRemainingLabel || undefined,
      active: Boolean(s.sprintActive || s.sprintPaused),
    },
    ...(s.sprintActive || s.sprintPaused
      ? [
          {
            kind: 'action' as const,
            id: 'sprint-pause',
            label: s.sprintPaused ? 'end sprint' : 'pause sprint',
            icon: s.sprintPaused ? UI_ICONS.reset : UI_ICONS.pause,
          },
        ]
      : []),
    { kind: 'action', id: 'timeline', label: 'this turn', icon: UI_ICONS.timeline },
    ...respawnItems,
    {
      kind: 'segmented',
      id: 'sprint-preset',
      label: 'sprint',
      value: String(preset),
      options: [
        { value: '15', label: '15m' },
        { value: '25', label: '25m' },
        { value: '50', label: '50m' },
      ],
    },
    ...SNACK_META.map((sn) => {
      const cantAfford = sn.cost > 0 && stars !== null && stars < sn.cost;
      const hint = sn.cost === 0 ? `free · +${sn.energy}` : `${sn.cost} ★ · +${sn.energy}`;
      return {
        kind: 'swatch' as const,
        id: `snack:${sn.id}`,
        label: sn.label,
        icon: SNACK_ICONS[sn.id],
        equipped: false,
        locked: cantAfford,
        price: sn.cost,
        hint,
      };
    }),
  ];

  const wardrobeMod = wardrobe as Record<string, unknown>;
  const catalog = (Array.isArray(wardrobeMod['CATALOG'])
    ? wardrobeMod['CATALOG']
    : Array.isArray(wardrobeMod['ITEMS'])
      ? wardrobeMod['ITEMS']
      : []) as CatalogItem[];
  const swatches = SWATCH_COLORS as Record<string, readonly string[]>;

  const closet: MenuItem[] = catalog.map((item) => {
    const unlockedByLevelOrBuy = isItemUnlocked(item as never, level, owned);
    const canBuy = !unlockedByLevelOrBuy && stars !== null && stars >= item.price;
    const locked = !unlockedByLevelOrBuy && !canBuy;
    const slotKey = item.slot as keyof OutfitWithFace;
    const equipped =
      item.slot === 'theme'
        ? paperTheme === paperThemeForItem(item.id, item.paperTheme ?? item.paper)
        : outfit[slotKey] === item.id;
    const activeLabel =
      item.slot === 'theme' ? 'active' : item.slot === 'desk' ? 'placed' : 'wearing';
    const slotHint =
      item.slot === 'mukaSkin'
        ? 'skin'
        : item.slot === 'theme'
          ? 'paper'
          : item.slot === 'outerwear'
            ? 'outer'
            : item.slot;
    const lockedHint =
      item.shopOnly || !Number.isFinite(item.level)
        ? `${item.price} ★`
        : `${item.price} ★ · lv ${item.level}`;
    const hint = equipped
      ? activeLabel
      : unlockedByLevelOrBuy
        ? slotHint
        : canBuy
          ? `buy ${item.price} ★`
          : lockedHint;
    return {
      kind: 'swatch' as const,
      id: item.id,
      label: item.label.toLowerCase(),
      icon: WARDROBE_ICONS[item.id as WardrobeIconId] || '',
      colors: swatches[item.id],
      equipped,
      locked,
      buyable: canBuy,
      price: item.price,
      slot: item.slot,
      category: closetCategoryForSlot(item.slot),
      hint,
    };
  });

  const streamValue = !s.stream
    ? 'off'
    : s.streamBg === 'chroma'
      ? 'green'
      : s.streamBg === 'dark'
        ? 'dark'
        : 'clear';

  const isStreamOnly = Boolean(s.streamMode);
  const updatePhase = typeof s.updatePhase === 'string' ? s.updatePhase : 'idle';
  const updateBusy =
    updatePhase === 'checking' ||
    updatePhase === 'pulling' ||
    updatePhase === 'deps' ||
    updatePhase === 'building' ||
    updatePhase === 'installing' ||
    updatePhase === 'restarting';
  const updateCount =
    typeof s.updateCount === 'number' && Number.isFinite(s.updateCount) && s.updateCount > 0
      ? Math.floor(s.updateCount)
      : 0;
  const updateAvailable = Boolean(s.updateAvailable);
  const updateBtnLabel =
    updatePhase === 'checking'
      ? 'checking…'
      : updatePhase === 'pulling'
        ? 'pulling…'
        : updatePhase === 'deps'
          ? 'installing deps…'
          : updatePhase === 'building'
            ? 'building…'
            : updatePhase === 'installing'
              ? 'installing…'
              : updatePhase === 'restarting'
                ? 'restarting…'
                : updateAvailable
                  ? updateCount > 1
                    ? `load update (${updateCount})`
                    : 'load update'
                  : updatePhase === 'up-to-date'
                    ? 'up to date'
                    : updatePhase === 'updated'
                      ? 'updated'
                      : updatePhase === 'error'
                        ? 'retry update'
                        : 'load update';
  const updateBtnHint =
    updatePhase === 'error'
      ? 'error'
      : updateAvailable && updateCount > 0
        ? `${updateCount} new`
        : typeof s.updateVersion === 'string' && s.updateVersion.trim()
          ? s.updateVersion.trim().toLowerCase()
          : undefined;

  const settings: MenuItem[] = [
    {
      kind: 'slider',
      id: 'volume',
      label: 'volume',
      value: volumePct,
      min: 0,
      max: 100,
      step: 5,
      section: 'audio',
    },
    { kind: 'toggle', id: 'voice', label: 'voice', on: s.voice, section: 'audio' },
    { kind: 'toggle', id: 'foley', label: 'foley', on: s.foley ?? true, section: 'audio' },
    {
      kind: 'segmented',
      id: 'ambient',
      label: 'ambient',
      value: ambientValue,
      options: [
        { value: 'off', label: 'off' },
        { value: 'rain', label: 'rain' },
        { value: 'brown', label: 'brown' },
        { value: 'room', label: 'room' },
      ],
      section: 'audio',
    },
    {
      kind: 'segmented',
      id: 'renderer',
      label: 'renderer',
      value: s.renderer,
      options: [
        { value: 'svg', label: '2d' },
        { value: '3d', label: s.webglUnavailable ? '3d (off)' : '3d' },
      ],
      section: 'companion',
    },
    {
      kind: 'segmented',
      id: 'narration',
      label: 'captions',
      value: narrationValue,
      options: [
        { value: 'dev', label: 'dev' },
        { value: 'cozy', label: 'cozy' },
      ],
      section: 'companion',
    },
    {
      kind: 'segmented',
      id: 'avatarScale',
      label: 'size',
      value: String(scaleValue),
      options: [
        { value: '0.75', label: '0.75x' },
        { value: '1', label: '1x' },
        { value: '1.25', label: '1.25x' },
      ],
      section: 'companion',
    },
    { kind: 'toggle', id: 'focus', label: 'focus mode', on: s.focus, section: 'companion' },
    { kind: 'toggle', id: 'roam', label: 'roam', on: s.roam, section: 'companion' },
    { kind: 'toggle', id: 'bubble', label: 'thought bubble', on: s.bubble, section: 'companion' },
    { kind: 'toggle', id: 'seasonal', label: 'seasonal fx', on: s.seasonal ?? true, section: 'companion' },
    { kind: 'toggle', id: 'nudges', label: 'break nudges', on: s.nudges, section: 'companion' },
    ...(!isStreamOnly
      ? [
          { kind: 'toggle' as const, id: 'dock', label: 'dock outside', on: s.dock, section: 'companion' as const },
          {
            kind: 'toggle' as const,
            id: 'autostart',
            label: 'launch with antigravity',
            on: s.autostart,
            section: 'companion' as const,
          },
          {
            kind: 'toggle' as const,
            id: 'remote-relay',
            label: 'remote relay',
            on: Boolean(s.remoteRelay),
            section: 'companion' as const,
          },
        ]
      : []),
    {
      kind: 'segmented',
      id: 'stream',
      label: 'stream',
      value: streamValue,
      options: [
        { value: 'off', label: 'off' },
        { value: 'clear', label: 'clear' },
        { value: 'green', label: 'green' },
        { value: 'dark', label: 'dark' },
      ],
      section: 'stream',
    },
    ...(!isStreamOnly
      ? [
          {
            kind: 'toggle' as const,
            id: 'auto-update',
            label: 'auto-update',
            on: s.autoUpdate !== false,
            section: 'stream' as const,
          },
          {
            kind: 'action' as const,
            id: 'load-update',
            label: updateBtnLabel,
            icon: UI_ICONS.update,
            hint: updateBtnHint,
            active: Boolean(updateAvailable || updateBusy),
            disabled: updateBusy,
            section: 'stream' as const,
          },
          { kind: 'action' as const, id: 'calibrate', label: 'calibrate' },
          { kind: 'action' as const, id: 'drop-floor', label: 'back to floor' },
          { kind: 'action' as const, id: 'dismiss', label: 'dismiss', danger: true },
        ]
      : [{ kind: 'action' as const, id: 'close-stream', label: 'close stream', danger: true }]),
  ];

  return { care, closet, settings };
}

export function visibleMenuItems(
  items: MenuItem[],
  tab: MenuTab,
  closetCat: ClosetCategory
): MenuItem[] {
  if (tab !== 'closet') return items;
  return items.filter((item) => item.kind !== 'swatch' || !item.category || item.category === closetCat);
}

function isFocusable(item: MenuItem | undefined): boolean {
  if (!item) return false;
  if (item.kind === 'swatch' && item.locked) return false;
  if (item.kind === 'action' && item.disabled) return false;
  return true;
}

export function nextFocusIndex(
  items: MenuItem[],
  current: number,
  key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'
): number {
  const n = items.length;
  if (n === 0) return -1;

  if (key === 'Home') {
    for (let i = 0; i < n; i++) {
      if (isFocusable(items[i])) return i;
    }
    return -1;
  }

  if (key === 'End') {
    for (let i = n - 1; i >= 0; i--) {
      if (isFocusable(items[i])) return i;
    }
    return -1;
  }

  const step = key === 'ArrowDown' ? 1 : -1;
  const start = current >= 0 && current < n ? current : step > 0 ? -1 : 0;
  for (let tries = 1; tries <= n; tries++) {
    const idx = (start + step * tries + n * 2) % n;
    if (isFocusable(items[idx])) return idx;
  }
  return -1;
}

export interface ModalFocusController {
  sync(restoreFocus?: boolean): void;
  beginTransition(): void;
  endTransition(restoreFocus?: boolean): void;
  isFocused(): boolean;
}

// Coalesces overlay modal focus transitions so swapping menus or awaiting timeline load
// never drops focus or emits redundant setMenuFocus IPC calls.
export function createModalFocusController(opts: {
  disabled?: boolean;
  isAnyOpen: () => boolean;
  onFocusChange: (open: boolean, restoreFocus: boolean) => void;
}): ModalFocusController {
  let focused = false;
  let transitionDepth = 0;

  function sync(restoreFocus = true): void {
    if (opts.disabled) return;
    const want = transitionDepth > 0 || opts.isAnyOpen();
    if (want === focused) return;
    focused = want;
    opts.onFocusChange(want, restoreFocus);
  }

  return {
    sync,
    beginTransition() {
      transitionDepth += 1;
    },
    endTransition(restoreFocus = true) {
      if (transitionDepth > 0) transitionDepth -= 1;
      sync(restoreFocus);
    },
    isFocused: () => focused,
  };
}

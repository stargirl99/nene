import { SNACK_ICONS, WARDROBE_ICONS, type SnackId, type WardrobeIconId } from '../ui-shared/icons.ts';
import type { AmbientMode } from './ambient.ts';
import type { NarrationMode } from './actor/lines.ts';
import type { RendererOutfit } from './render/types.ts';
import { normalizeSprintPhase, normalizeSprintPreset, type SprintPhase, type SprintPreset } from './sprint.ts';
import * as wardrobe from './wardrobe.mjs';

const { isItemUnlocked } = wardrobe;

export type MenuTab = 'care' | 'closet' | 'settings';
export type ClosetCategory = 'nene' | 'desk' | 'muka' | 'paper';

export type MenuItem =
  | { kind: 'action'; id: string; label: string; hint?: string; danger?: boolean }
  | { kind: 'toggle'; id: string; label: string; on: boolean }
  | {
      kind: 'segmented';
      id: string;
      label: string;
      value: string;
      options: Array<{ value: string; label: string }>;
    }
  | {
      kind: 'swatch';
      id: string;
      label: string;
      icon: string;
      equipped: boolean;
      locked: boolean;
      buyable?: boolean;
      price?: number;
      slot?: string;
      category?: ClosetCategory;
      hint: string;
    };

export interface MenuState {
  level: number;
  stars?: number;
  ownedItems?: string[];
  outfit: RendererOutfit | null;
  paperTheme?: string;
  renderer: 'svg' | '3d';
  webglUnavailable: boolean;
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
  autostart: boolean;
  sprintActive?: boolean;
  sprintPreset?: SprintPreset;
  sprintPhase?: SprintPhase;
  sprintBreakOffer?: boolean;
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

export function closetCategoryForSlot(slot: string): ClosetCategory {
  if (slot === 'desk') return 'desk';
  if (slot === 'muka' || slot === 'mukaSkin') return 'muka';
  if (slot === 'theme') return 'paper';
  return 'nene';
}

export function paperThemeForItem(itemId: string, paper?: string): string {
  if (typeof paper === 'string' && paper.trim()) return paper.trim();
  return itemId.replace(/^theme-/, '');
}

export function buildMenuModel(s: MenuState): Record<MenuTab, MenuItem[]> {
  const level = Number.isFinite(s.level) ? s.level : 1;
  const stars = typeof s.stars === 'number' && Number.isFinite(s.stars) ? Math.max(0, Math.floor(s.stars)) : null;
  const owned = Array.isArray(s.ownedItems) ? s.ownedItems : [];
  const outfit: RendererOutfit = s.outfit || {
    head: null,
    neck: null,
    muka: null,
    hoodie: null,
    desk: null,
    mukaSkin: null,
  };
  const paperTheme = typeof s.paperTheme === 'string' ? s.paperTheme : 'default';
  const preset = normalizeSprintPreset(s.sprintPreset);
  const phase = normalizeSprintPhase(s.sprintPhase);
  const ambientValue: AmbientMode =
    s.ambient === 'rain' || s.ambient === 'brown' || s.ambient === 'room' ? s.ambient : 'off';
  const narrationValue: NarrationMode = s.narration === 'cozy' ? 'cozy' : 'dev';

  const sprintLabel = s.sprintActive
    ? phase === 'break'
      ? 'end break'
      : 'end sprint'
    : s.sprintBreakOffer
      ? '5m break'
      : 'focus sprint';

  const care: MenuItem[] = [
    { kind: 'action', id: 'pet-nene', label: 'pet nene' },
    { kind: 'action', id: 'pet-muka', label: 'tickle muka' },
    { kind: 'action', id: 'toss-toy', label: 'toss toy' },
    { kind: 'action', id: 'sprint', label: sprintLabel },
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

  const closet: MenuItem[] = catalog.map((item) => {
    const unlockedByLevelOrBuy = isItemUnlocked(item as never, level, owned);
    const canBuy = !unlockedByLevelOrBuy && stars !== null && stars >= item.price;
    const locked = !unlockedByLevelOrBuy && !canBuy;
    const equipped =
      item.slot === 'theme'
        ? paperTheme === paperThemeForItem(item.id, item.paperTheme ?? item.paper)
        : outfit[item.slot as 'head' | 'neck' | 'muka' | 'hoodie' | 'desk' | 'mukaSkin'] === item.id;
    const activeLabel =
      item.slot === 'theme' ? 'active' : item.slot === 'desk' ? 'placed' : 'wearing';
    const slotHint =
      item.slot === 'mukaSkin' ? 'muka' : item.slot === 'theme' ? 'paper' : item.slot;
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

  const settings: MenuItem[] = [
    {
      kind: 'segmented',
      id: 'renderer',
      label: 'renderer',
      value: s.renderer,
      options: [
        { value: 'svg', label: '2d' },
        { value: '3d', label: s.webglUnavailable ? '3d (off)' : '3d' },
      ],
    },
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
    },
    {
      kind: 'segmented',
      id: 'narration',
      label: 'style',
      value: narrationValue,
      options: [
        { value: 'dev', label: 'dev' },
        { value: 'cozy', label: 'cozy' },
      ],
    },
    { kind: 'toggle', id: 'voice', label: 'voice', on: s.voice },
    { kind: 'toggle', id: 'foley', label: 'foley', on: s.foley ?? true },
    { kind: 'toggle', id: 'roam', label: 'roam', on: s.roam },
    { kind: 'toggle', id: 'bubble', label: 'thought bubble', on: s.bubble },
    { kind: 'toggle', id: 'seasonal', label: 'seasonal fx', on: s.seasonal ?? true },
    { kind: 'toggle', id: 'nudges', label: 'break nudges', on: s.nudges },
    { kind: 'toggle', id: 'focus', label: 'focus mode', on: s.focus },
    { kind: 'toggle', id: 'dock', label: 'dock outside', on: s.dock },
    { kind: 'toggle', id: 'autostart', label: 'launch with antigravity', on: s.autostart },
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
    },
    { kind: 'action', id: 'calibrate', label: 'calibrate' },
    { kind: 'action', id: 'drop-floor', label: 'back to floor' },
    { kind: 'action', id: 'dismiss', label: 'dismiss', danger: true },
  ];

  return { care, closet, settings };
}

function isFocusable(item: MenuItem | undefined): boolean {
  if (!item) return false;
  return !(item.kind === 'swatch' && item.locked);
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


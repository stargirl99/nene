import { SNACK_ICONS, WARDROBE_ICONS, type SnackId, type WardrobeIconId } from '../ui-shared/icons.ts';
import type { RendererOutfit } from './render/types.ts';
import { isItemUnlocked, ITEMS } from './wardrobe.mjs';

export type MenuTab = 'care' | 'closet' | 'settings';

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
      hint: string;
    };

export interface MenuState {
  level: number;
  stars?: number;
  ownedItems?: string[];
  outfit: RendererOutfit | null;
  renderer: 'svg' | '3d';
  webglUnavailable: boolean;
  voice: boolean;
  foley?: boolean;
  roam: boolean;
  bubble: boolean;
  nudges: boolean;
  focus: boolean;
  dock: boolean;
  stream: boolean;
  streamBg: 'transparent' | 'chroma' | 'dark';
  autostart: boolean;
  sprintActive?: boolean;
}

const SNACK_META: Array<{ id: SnackId; label: string; cost: number; energy: number }> = [
  { id: 'pocky', label: 'biscuits', cost: 0, energy: 12 },
  { id: 'leaf', label: 'leaf', cost: 4, energy: 14 },
  { id: 'matcha', label: 'matcha', cost: 6, energy: 18 },
  { id: 'espresso', label: 'espresso', cost: 10, energy: 30 },
  { id: 'boba', label: 'boba', cost: 12, energy: 22 },
  { id: 'ramen', label: 'ramen', cost: 16, energy: 42 },
];

export const MENU_TABS: MenuTab[] = ['care', 'closet', 'settings'];

export function buildMenuModel(s: MenuState): Record<MenuTab, MenuItem[]> {
  const level = Number.isFinite(s.level) ? s.level : 1;
  const stars = typeof s.stars === 'number' && Number.isFinite(s.stars) ? Math.max(0, Math.floor(s.stars)) : null;
  const owned = Array.isArray(s.ownedItems) ? s.ownedItems : [];
  const outfit = s.outfit || { head: null, neck: null, muka: null, hoodie: null };

  const care: MenuItem[] = [
    { kind: 'action', id: 'pet-nene', label: 'pet nene' },
    { kind: 'action', id: 'pet-muka', label: 'tickle muka' },
    { kind: 'action', id: 'sprint', label: s.sprintActive ? 'end sprint' : 'focus sprint' },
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

  const closet: MenuItem[] = ITEMS.map((item) => {
    const unlockedByLevelOrBuy = isItemUnlocked(item, level, owned);
    const canBuy = !unlockedByLevelOrBuy && stars !== null && stars >= item.price;
    const locked = !unlockedByLevelOrBuy && !canBuy;
    const equipped = outfit[item.slot as 'head' | 'neck' | 'muka' | 'hoodie'] === item.id;
    const hint = equipped
      ? 'wearing'
      : unlockedByLevelOrBuy
        ? item.slot
        : canBuy
          ? `buy ${item.price} ★`
          : `${item.price} ★ · lv ${item.level}`;
    return {
      kind: 'swatch' as const,
      id: item.id,
      label: item.label.toLowerCase(),
      icon: WARDROBE_ICONS[item.id as WardrobeIconId] || '',
      equipped,
      locked,
      buyable: canBuy,
      price: item.price,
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
    { kind: 'toggle', id: 'voice', label: 'voice', on: s.voice },
    { kind: 'toggle', id: 'foley', label: 'foley', on: s.foley ?? true },
    { kind: 'toggle', id: 'roam', label: 'roam', on: s.roam },
    { kind: 'toggle', id: 'bubble', label: 'thought bubble', on: s.bubble },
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


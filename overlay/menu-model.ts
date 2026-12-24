import { SNACK_ICONS, WARDROBE_ICONS, type SnackId, type WardrobeIconId } from '../ui-shared/icons.ts';
import type { RendererOutfit } from './render/types.ts';
import { ITEMS } from './wardrobe.mjs';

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
      hint: string;
    };

export interface MenuState {
  level: number;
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

const SNACK_META: Array<{ id: SnackId; label: string; hint: string }> = [
  { id: 'matcha', label: 'matcha', hint: '+18 energy' },
  { id: 'espresso', label: 'espresso', hint: '+30 energy' },
  { id: 'pocky', label: 'biscuits', hint: '+12 energy' },
  { id: 'leaf', label: 'leaf', hint: '+14 energy' },
];

export const MENU_TABS: MenuTab[] = ['care', 'closet', 'settings'];

export function buildMenuModel(s: MenuState): Record<MenuTab, MenuItem[]> {
  const level = Number.isFinite(s.level) ? s.level : 1;
  const outfit = s.outfit || { head: null, neck: null, muka: null };

  const care: MenuItem[] = [
    { kind: 'action', id: 'pet-nene', label: 'pet nene' },
    { kind: 'action', id: 'pet-muka', label: 'tickle muka' },
    { kind: 'action', id: 'sprint', label: s.sprintActive ? 'end sprint' : 'focus sprint' },
    ...SNACK_META.map((sn) => ({
      kind: 'swatch' as const,
      id: `snack:${sn.id}`,
      label: sn.label,
      icon: SNACK_ICONS[sn.id],
      equipped: false,
      locked: false,
      hint: sn.hint,
    })),
  ];

  const closet: MenuItem[] = ITEMS.map((item) => {
    const locked = level < item.level;
    const equipped = outfit[item.slot as 'head' | 'neck' | 'muka'] === item.id;
    return {
      kind: 'swatch' as const,
      id: item.id,
      label: item.label.toLowerCase(),
      icon: WARDROBE_ICONS[item.id as WardrobeIconId] || '',
      equipped,
      locked,
      hint: locked ? `lv ${item.level}` : equipped ? 'wearing' : item.slot,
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


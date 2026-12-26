import {
  MUKA_SKIN_PALETTES as SHARED_MUKA_SKINS,
  resolveMukaSkinPalette as resolveSharedMukaSkin,
  SWATCH_COLORS,
} from '../../ui-shared/wardrobe-palettes.mjs';
import type { BabyActor } from '../actor/babies.ts';
import type { ActorFrame, PetSnapshot, Vec } from '../actor/types.ts';

export type DeskPropId =
  | 'desk-cushion'
  | 'desk-lamp'
  | 'desk-fern'
  | 'desk-kettle'
  | 'desk-cat'
  | 'desk-vinyl';
export type MukaSkinId =
  | 'default'
  | 'muka-jade'
  | 'muka-matcha'
  | 'muka-indigo'
  | 'muka-sakura'
  | 'muka-amber'
  | 'muka-espresso';

export interface MukaSkinPalette {
  head: string;
  body: string;
  dark: string;
  gradTop: string;
  gradBot: string;
  stripe: string;
  legs: string;
  tip: string;
  legOutline: string;
}

export const MUKA_SKIN_PALETTES: Record<Exclude<MukaSkinId, 'muka-matcha'>, MukaSkinPalette> =
  SHARED_MUKA_SKINS as Record<Exclude<MukaSkinId, 'muka-matcha'>, MukaSkinPalette>;

export { SWATCH_COLORS };

export function resolveMukaSkinPalette(outfit?: { mukaSkin?: string | null } | null): MukaSkinPalette {
  return resolveSharedMukaSkin(outfit) as MukaSkinPalette;
}

export const BABY_ACCENT_PALETTE = [
  '#7EA88C', // sage
  '#89A3C7', // slate
  '#D9A45B', // amber
  '#D4747C', // rose
  '#B096C2', // lavender
  '#6CA8A5', // teal
] as const;

export function pickBabyAccentColor(seed: string): string {
  const s = String(seed || 'worker');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return BABY_ACCENT_PALETTE[Math.abs(h) % BABY_ACCENT_PALETTE.length];
}

export interface RendererOutfit {
  head?: string | null;
  face?: string | null;
  neck?: string | null;
  outerwear?: string | null;
  muka?: string | null;
  hoodie?: string | null;
  desk?: string | null;
  mukaSkin?: string | null;
  coat?: boolean;
  blanket?: boolean;
  headphones?: boolean;
}

export interface Renderer {
  mount(el: HTMLElement): void;
  draw(frame: ActorFrame, snap: PetSnapshot, dt: number): void;
  hitTest(p: Vec): 'nene' | 'muka' | null;
  hitTestBaby?(x: number, y: number): string | null;
  resize(w: number, h: number): void;
  destroy(): void;
  setOpacity?(alpha: number): void;
  triggerSquish?(amount: number): void;
  setCursor?(p: Vec | null): void;
  setLookTarget?(p: Vec | null): void;
  setVisible?(visible: boolean): void;
  setOutfit?(outfit: RendererOutfit | null): void;
  setScoreboard?(text: string | null): void;
  setMukaOverride?(o: { wrench?: boolean; scoreboard?: string | null } | null): void;
  setBabies?(babies: BabyActor[], overflow: number): void;
  setSpeaking?(speaking: boolean): void;
  setScale?(scale: number): void;
}

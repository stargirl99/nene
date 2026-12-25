import type { BabyActor } from '../actor/babies.ts';
import type { ActorFrame, PetSnapshot, Vec } from '../actor/types.ts';

export type DeskPropId = 'desk-cushion' | 'desk-lamp' | 'desk-fern' | 'desk-kettle';
export type MukaSkinId = 'default' | 'muka-jade' | 'muka-indigo' | 'muka-sakura' | 'muka-amber';

export interface MukaSkinPalette {
  head: string;
  body: string;
  dark: string;
  gradTop: string;
  gradBot: string;
  stripe: string;
  legs: string;
  tip: string;
}

export const MUKA_SKIN_PALETTES: Record<MukaSkinId, MukaSkinPalette> = {
  default: {
    head: '#8A5A42',
    body: '#6E4633',
    dark: '#583626',
    gradTop: '#966248',
    gradBot: '#583626',
    stripe: '#E2AE68',
    legs: '#DDA968',
    tip: '#E8B973',
  },
  'muka-jade': {
    head: '#5E8E72',
    body: '#49735B',
    dark: '#365845',
    gradTop: '#6B9F80',
    gradBot: '#365845',
    stripe: '#E4C680',
    legs: '#C4B37B',
    tip: '#EAD293',
  },
  'muka-indigo': {
    head: '#505E8C',
    body: '#3D4870',
    dark: '#2B3454',
    gradTop: '#5E6FA3',
    gradBot: '#2B3454',
    stripe: '#B8C9EB',
    legs: '#99AFD9',
    tip: '#D1DDF5',
  },
  'muka-sakura': {
    head: '#C97F94',
    body: '#AD657A',
    dark: '#8A4C5E',
    gradTop: '#D68FA3',
    gradBot: '#8A4C5E',
    stripe: '#FCE1E8',
    legs: '#EBBAC7',
    tip: '#FFEBF0',
  },
  'muka-amber': {
    head: '#C99346',
    body: '#AD7933',
    dark: '#8A5C22',
    gradTop: '#D9A45B',
    gradBot: '#8A5C22',
    stripe: '#FBE6BE',
    legs: '#E8C587',
    tip: '#FFF0CE',
  },
};

export function resolveMukaSkinPalette(outfit?: { mukaSkin?: string | null } | null): MukaSkinPalette {
  const key = outfit?.mukaSkin;
  if (key && key in MUKA_SKIN_PALETTES) {
    return MUKA_SKIN_PALETTES[key as MukaSkinId];
  }
  return MUKA_SKIN_PALETTES.default;
}

export interface RendererOutfit {
  head?: string | null;
  neck?: string | null;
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
}

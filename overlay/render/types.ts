import type { BabyActor } from '../actor/babies.ts';
import type { ActorFrame, PetSnapshot, Vec } from '../actor/types.ts';

export interface RendererOutfit {
  head?: string | null;
  neck?: string | null;
  muka?: string | null;
  hoodie?: string | null;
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

import {
  ACCESSORY_PALETTES,
  resolveCollarColor,
  resolveCuffColor,
  resolveFaceAccessory,
  resolveHoodiePalette,
  resolveOuterwear,
  resolveSleepSleeveColor,
  resolveSleeveColor,
  WARDROBE_PALETTES,
} from '../ui-shared/wardrobe-palettes.mjs';
import type { ContextPropHint } from '../overlay/actor/types.ts';
import { resolveMukaSkinPalette } from '../overlay/render/types.ts';

export type MascotState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'analyzing'
  | 'coding'
  | 'running'
  | 'browsing'
  | 'delegating'
  | 'error'
  | 'celebrating'
  | 'sleeping';

export interface MascotOutfit {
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

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'steam' | 'dot' | 'glyph' | 'heart' | 'spark' | 'zzz' | 'sweat' | 'confetti' | 'ring';
  text?: string;
  rot?: number;
  vrot?: number;
}

interface MukaPose {
  pts: Array<[number, number]>;
  waveAmp: number;
  waveFreq: number;
  legSpeed: number;
  expr: 'happy' | 'curious' | 'focused' | 'dizzy' | 'sleep' | 'cheer';
  holdWrench?: boolean;
}

const MUKA_POSES: Record<MascotState, MukaPose> = {
  idle: {
    pts: [
      [121, 146],
      [111, 152],
      [101, 159],
      [94, 169],
      [93, 180],
      [97, 190],
      [104, 197],
    ],
    waveAmp: 1.4,
    waveFreq: 2.1,
    legSpeed: 3.4,
    expr: 'happy',
  },
  thinking: {
    pts: [
      [172, 49],
      [162, 46],
      [151, 46],
      [141, 49],
      [132, 54],
      [125, 61],
      [120, 68],
    ],
    waveAmp: 1.8,
    waveFreq: 3.0,
    legSpeed: 4.5,
    expr: 'curious',
  },
  reading: {
    pts: [
      [212, 166],
      [223, 169],
      [233, 174],
      [241, 182],
      [246, 192],
      [247, 202],
      [242, 211],
    ],
    waveAmp: 1.5,
    waveFreq: 2.5,
    legSpeed: 3.8,
    expr: 'curious',
  },
  analyzing: {
    pts: [
      [234, 199],
      [245, 204],
      [256, 207],
      [267, 207],
      [278, 205],
      [287, 201],
      [294, 196],
    ],
    waveAmp: 2.1,
    waveFreq: 3.6,
    legSpeed: 6.2,
    expr: 'curious',
  },
  coding: {
    pts: [
      [226, 202],
      [237, 207],
      [249, 210],
      [261, 211],
      [272, 209],
      [282, 205],
      [290, 200],
    ],
    waveAmp: 2.4,
    waveFreq: 6.8,
    legSpeed: 10.5,
    expr: 'focused',
  },
  running: {
    pts: [
      [235, 192],
      [243, 200],
      [252, 206],
      [263, 210],
      [274, 211],
      [284, 208],
      [292, 203],
    ],
    waveAmp: 2.2,
    waveFreq: 5.5,
    legSpeed: 8.4,
    expr: 'focused',
    holdWrench: true,
  },
  browsing: {
    pts: [
      [232, 197],
      [243, 202],
      [254, 206],
      [265, 207],
      [276, 205],
      [286, 201],
      [293, 195],
    ],
    waveAmp: 2.0,
    waveFreq: 3.8,
    legSpeed: 6.0,
    expr: 'curious',
  },
  delegating: {
    pts: [
      [228, 194],
      [239, 199],
      [250, 205],
      [261, 208],
      [272, 208],
      [282, 205],
      [290, 200],
    ],
    waveAmp: 2.2,
    waveFreq: 4.2,
    legSpeed: 6.5,
    expr: 'happy',
  },
  error: {
    pts: [
      [254, 202],
      [262, 197],
      [270, 203],
      [268, 212],
      [259, 215],
      [250, 211],
      [249, 204],
    ],
    waveAmp: 0.9,
    waveFreq: 11.0,
    legSpeed: 13.0,
    expr: 'dizzy',
  },
  celebrating: {
    pts: [
      [252, 154],
      [255, 165],
      [252, 176],
      [255, 187],
      [261, 197],
      [270, 205],
      [281, 209],
    ],
    waveAmp: 3.4,
    waveFreq: 6.5,
    legSpeed: 12.0,
    expr: 'cheer',
  },
  sleeping: {
    pts: [
      [243, 205],
      [252, 200],
      [261, 203],
      [263, 211],
      [255, 216],
      [246, 214],
      [242, 209],
    ],
    waveAmp: 0.6,
    waveFreq: 1.2,
    legSpeed: 0.8,
    expr: 'sleep',
  },
};

export class MascotStage {
  private mountEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private svg!: SVGSVGElement;

  private state: MascotState = 'idle';
  private propHint: ContextPropHint | null = null;
  private outfit: MascotOutfit | null = null;
  private quietMode = false;
  private reactionKind: 'pet' | 'muka' | 'snack' | null = null;
  private reactionUntil = 0;

  private squish = 0;
  private squishVel = 0;
  private mukaBounce = 0;

  private blinkStartAt = 0;
  private blinkUntil = 0;
  private nextBlinkAt = performance.now() + 2600;

  private particles: Particle[] = [];
  private canvasW = 320;
  private canvasH = 250;
  private canvasDirty = false;
  private lastFrame = performance.now();
  private lastSpawn = 0;
  private idleAccum = 0;
  private rafId = 0;
  private destroyed = false;
  private breathePhase = 0;
  private mukaWavePhase = 0;
  private mukaLegPhase = 0;
  private lastBodyBobY = 0;
  private lastHeadBobY = 0;
  private lastHeadRotDeg = 0;
  private resizeObs: ResizeObserver | null = null;
  private onResize = () => this.resizeCanvas();
  private onVisibilityChange = () => {
    if (this.destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (!this.rafId) {
      this.lastFrame = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  // Cached SVG DOM refs (zero querySelector inside RAF)
  private neneClipWrap!: SVGGElement;
  private neneRoot!: SVGGElement;
  private headGroup!: SVGGElement;
  private hairBack!: SVGGElement;
  private headphonesOn!: SVGGElement;
  private headphonesNeck!: SVGGElement;
  private glassesGroup!: SVGGElement;
  private glassesHalf!: SVGGElement;
  private blushBandaid!: SVGGElement;
  private glassesStrokes: SVGElement[] = [];
  private eyesDefault!: SVGGElement;
  private eyesBlinkHalf!: SVGGElement;
  private eyesBlink!: SVGGElement;
  private eyesHappy!: SVGGElement;
  private eyesError!: SVGGElement;
  private eyesSleep!: SVGGElement;
  private pupilsGroup!: SVGGElement;
  private mouthPath!: SVGPathElement;
  private blushGroup!: SVGGElement;
  private torsoHoodieBase!: SVGPathElement;
  private hoodieDetails!: SVGGElement;
  private innerTee!: SVGPathElement;
  private drawstringCords: SVGPathElement[] = [];
  private drawstringTips: SVGCircleElement[] = [];
  private ahogeEl!: SVGPathElement;
  private hairpinDefault!: SVGGElement;
  private outfitScarf!: SVGGElement;
  private outfitCoat!: SVGGElement;
  private outfitCardigan!: SVGGElement;
  private outfitFlannel!: SVGGElement;
  private outfitBlanket!: SVGGElement;
  private outfitCatEars!: SVGGElement;
  private outfitBeanie!: SVGGElement;
  private outfitBeret!: SVGGElement;
  private outfitStarPin!: SVGGElement;
  private outfitHairRibbon!: SVGGElement;
  private sleeveEls: SVGElement[] = [];
  private sleepSleeveEls: SVGElement[] = [];
  private cuffEls: SVGElement[] = [];
  private handTypeL: SVGGElement | null = null;
  private handTypeR: SVGGElement | null = null;
  private deskVinylDisc: SVGGElement | null = null;
  private vinylAngle = 0;
  private deskProps: Record<string, SVGGElement> = {};
  private propGroups: Record<string, SVGGElement> = {};
  private propGroupEntries: Array<[string, SVGGElement]> = [];

  private mukaGroup!: SVGGElement;
  private mukaSegs: SVGCircleElement[] = [];
  private mukaStripes: SVGPathElement[] = [];
  private mukaLegs: SVGPathElement[] = [];
  private mukaCerci!: SVGPathElement;
  private mukaHead!: SVGGElement;
  private mukaHeadCircle!: SVGCircleElement;
  private mukaAntL!: SVGPathElement;
  private mukaAntR!: SVGPathElement;
  private mukaTipL!: SVGCircleElement;
  private mukaTipR!: SVGCircleElement;
  private mukaWrench!: SVGGElement;
  private mukaBowtie!: SVGGElement;
  private mukaScarf!: SVGGElement;
  private mukaCrown!: SVGGElement;
  private mukaBeanie!: SVGGElement;
  private mukaFaceDefault!: SVGGElement;
  private mukaFaceHappy!: SVGGElement;
  private mukaFaceDizzy!: SVGGElement;
  private mukaFaceSleep!: SVGGElement;

  private curPts: Array<[number, number]>;
  private animPtsBuf: Array<[number, number]> = Array.from({ length: 7 }, () => [0, 0]);

  private onPetNene: () => void;
  private onPetMuka: () => void;

  constructor(
    mountEl: HTMLElement,
    canvas: HTMLCanvasElement,
    callbacks: { onPetNene: () => void; onPetMuka: () => void }
  ) {
    this.mountEl = mountEl;
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
    this.onPetNene = callbacks.onPetNene;
    this.onPetMuka = callbacks.onPetMuka;

    this.curPts = MUKA_POSES.idle.pts.map(([x, y]) => [x, y]);
    this.buildSvg();
    this.resizeCanvas();
    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver === 'function') {
      this.resizeObs = new ResizeObserver(() => this.resizeCanvas());
      this.resizeObs.observe(this.canvas);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.applyOutfitDom();
    this.applyStateVisuals();
    if (typeof document === 'undefined' || !document.hidden) {
      this.loop(performance.now());
    }
  }

  public setOutfit(outfit?: MascotOutfit | null) {
    this.outfit = outfit ?? null;
    this.applyOutfitDom();
    this.applyStateVisuals();
  }

  public setQuietMode(quiet: boolean) {
    this.quietMode = Boolean(quiet);
    if (this.quietMode && this.particles.length > 0) {
      this.particles.length = 0;
      this.canvasDirty = true;
    }
  }

  public setContextProp(hint?: string | null) {
    const valid: ContextPropHint[] = [
      'terminal',
      'notebook-pen',
      'research-books',
      'clipboard',
      'coffee-code',
    ];
    const next = hint && (valid as string[]).includes(hint) ? (hint as ContextPropHint) : null;
    if (this.propHint === next) return;
    this.propHint = next;
    this.applyStateVisuals();
  }

  public setState(next: MascotState, propHint?: ContextPropHint | null) {
    const hintChanged = propHint !== undefined && propHint !== this.propHint;
    if (propHint !== undefined) this.propHint = propHint ?? null;
    if (this.state === next && !hintChanged) return;
    const stateChanged = this.state !== next;
    this.state = next;
    if (stateChanged) {
      this.squish = next === 'celebrating' ? 0.14 : next === 'error' ? -0.1 : 0.06;
    }
    this.applyStateVisuals();

    if (stateChanged && !this.quietMode) {
      if (next === 'celebrating') {
        this.burst('confetti', 160, 115, 16);
      } else if (next === 'error') {
        this.burst('sweat', 195, 92, 3);
      }
    }
  }

  public triggerReaction(kind: 'pet' | 'muka' | 'snack', now = performance.now()) {
    this.reactionKind = kind;
    this.reactionUntil = now + 2600;
    if (kind === 'pet') {
      this.squish = 0.17;
      if (!this.quietMode) this.burst('heart', 160, 92, 6);
    } else if (kind === 'muka') {
      this.mukaBounce = 1;
      const [mx, my] = this.curPts[0];
      if (!this.quietMode) this.burst('spark', mx, my - 10, 7);
    } else if (kind === 'snack') {
      this.squish = 0.14;
      this.mukaBounce = 0.9;
      if (!this.quietMode) {
        this.burst('spark', 165, 130, 8);
        this.burst('heart', 155, 95, 3);
      }
    }
    this.applyStateVisuals();
  }

  private resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width || 320);
    const h = Math.max(1, rect.height || 250);
    this.canvasW = w;
    this.canvasH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(w * dpr));
    this.canvas.height = Math.max(1, Math.floor(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.canvasDirty = true;
  }

  private buildSvg() {
    this.mountEl.innerHTML = `
      <svg viewBox="0 0 320 250" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <clipPath id="nene-desk-clip">
            <rect x="0" y="0" width="320" height="216"/>
          </clipPath>
          <linearGradient id="hair-grad" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stop-color="#35394D"/>
            <stop offset="55%" stop-color="#252837"/>
            <stop offset="100%" stop-color="#1B1E2A"/>
          </linearGradient>
          <linearGradient id="hoodie-grad" x1="0" y1="0" x2="0" y2="1">
            <stop id="ms-hoodie-top" offset="0%" stop-color="#3A3E50"/>
            <stop id="ms-hoodie-bot" offset="100%" stop-color="#262A38"/>
          </linearGradient>
          <linearGradient id="eye-iris" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4A2A16"/>
            <stop offset="30%" stop-color="#8E562C"/>
            <stop offset="68%" stop-color="#D2924E"/>
            <stop offset="100%" stop-color="#F7D38C"/>
          </linearGradient>
          <linearGradient id="muka-seg" x1="0" y1="0" x2="0" y2="1">
            <stop id="ms-muka-top" offset="0%" stop-color="#926047"/>
            <stop id="ms-muka-bot" offset="100%" stop-color="#583626"/>
          </linearGradient>
          <linearGradient id="muka-seg-alt" x1="0" y1="0" x2="0" y2="1">
            <stop id="ms-muka-alt-top" offset="0%" stop-color="#7B4E39"/>
            <stop id="ms-muka-alt-bot" offset="100%" stop-color="#482B1D"/>
          </linearGradient>
          <linearGradient id="desk-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2A2830"/>
            <stop offset="100%" stop-color="#1D1C23"/>
          </linearGradient>
          <radialGradient id="lamp-glow" cx="50%" cy="40%" r="50%">
            <stop offset="0%" stop-color="#E5B56B" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#E5B56B" stop-opacity="0"/>
          </radialGradient>
        </defs>

        <circle cx="160" cy="118" r="95" fill="url(#lamp-glow)"/>
        <g opacity="0.22">
          <rect x="20" y="18" width="54" height="68" rx="5" fill="#1C2030" stroke="#7A8098" stroke-width="1.2"/>
          <line x1="47" y1="18" x2="47" y2="86" stroke="#7A8098" stroke-width="1"/>
          <line x1="20" y1="52" x2="74" y2="52" stroke="#7A8098" stroke-width="1"/>
          <circle cx="34" cy="33" r="1.4" fill="#E9DEC9"/>
          <circle cx="60" cy="29" r="1" fill="#E9DEC9"/>
          <circle cx="62" cy="42" r="1.2" fill="#D9A45B"/>
        </g>

        <rect x="14" y="216" width="292" height="12" rx="6" fill="url(#desk-grad)" stroke="#484552" stroke-opacity="0.45" stroke-width="1.2"/>
        <ellipse cx="160" cy="219" rx="76" ry="5" fill="#0B0C11" opacity="0.45"/>

        <g id="ms-desk-props">
          <g id="ms-desk-cushion" visibility="hidden" transform="translate(30, 196)">
            <ellipse cx="22" cy="18" rx="22" ry="8.5" fill="#C97A5C" stroke="#141620" stroke-width="2.1"/>
            <path d="M3 17 Q22 24 41 17" fill="none" stroke="#D9A45B" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="22" cy="15.5" r="2.5" fill="#EAE0D0" stroke="#141620" stroke-width="1.1"/>
          </g>
          <g id="ms-desk-lamp" visibility="hidden" transform="translate(26, 152)">
            <ellipse cx="20" cy="64" rx="14" ry="4.5" fill="#232632" stroke="#141620" stroke-width="2"/>
            <path d="M18 62 L14 30 L26 24" fill="none" stroke="#C89E60" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M18 16 L36 16 L42 32 L12 32 Z" fill="#D9A45B" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="27" cy="34" r="4" fill="#FFE8B6"/>
          </g>
          <g id="ms-desk-fern" visibility="hidden" transform="translate(28, 162)">
            <path d="M14 34 L34 34 L31 54 L17 54 Z" fill="#C97A5C" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
            <path d="M24 34 C14 26, 8 18, 11 9 C20 15, 22 23, 24 34 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.7"/>
            <path d="M24 34 C34 26, 40 18, 37 9 C28 15, 26 23, 24 34 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.7"/>
            <path d="M24 34 C22 21, 24 12, 24 5 C28 13, 28 23, 24 34 Z" fill="#6B9A7B" stroke="#141620" stroke-width="1.6"/>
          </g>
          <g id="ms-desk-kettle" visibility="hidden" transform="translate(26, 168)">
            <path d="M16 18 L34 18 L38 48 L12 48 Z" fill="#89A3C7" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <rect x="15" y="14" width="20" height="4.5" rx="2" fill="#232632" stroke="#141620" stroke-width="1.6"/>
            <circle cx="25" cy="11" r="2.8" fill="#D9A45B" stroke="#141620" stroke-width="1.4"/>
            <path d="M35 24 C45 24, 45 38, 37 38" fill="none" stroke="#232632" stroke-width="2.8" stroke-linecap="round"/>
            <path d="M14 39 C7 36, 5 27, 2 22" fill="none" stroke="#89A3C7" stroke-width="3" stroke-linecap="round"/>
          </g>
          <g id="ms-desk-cat" visibility="hidden" transform="translate(26, 184)">
            <ellipse cx="22" cy="24" rx="16" ry="9" fill="#E5D8C3" stroke="#141620" stroke-width="2"/>
            <circle cx="31" cy="18" r="8" fill="#EFE4D2" stroke="#141620" stroke-width="2"/>
            <path d="M25 13 L25 5 L30 10 Z M32 10 L37 5 L37 13 Z" fill="#E5D8C3" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M28 18 Q31 20.5 34 18" fill="none" stroke="#18151C" stroke-width="1.4" stroke-linecap="round"/>
            <path d="M25 25 Q31 27.5 36 25" fill="none" stroke="#D9A45B" stroke-width="2" stroke-linecap="round"/>
          </g>
          <g id="ms-desk-vinyl" visibility="hidden" transform="translate(22, 186)">
            <rect x="2" y="16" width="42" height="15" rx="3" fill="#6E4C3E" stroke="#141620" stroke-width="2"/>
            <rect x="5" y="12.5" width="36" height="5" rx="1.6" fill="#4A332A" stroke="#141620" stroke-width="1.5"/>
            <g transform="translate(20, 13) scale(1, 0.42)">
              <g id="ms-desk-vinyl-disc">
                <circle cx="0" cy="0" r="13.5" fill="#1C1F2A" stroke="#141620" stroke-width="2.4"/>
                <path d="M-9 -1.8 A9.2 9.2 0 0 1 8.2 -3.4" fill="none" stroke="#4D546F" stroke-width="1.8" stroke-linecap="round"/>
                <circle cx="0" cy="0" r="4.6" fill="#C97A5C"/>
                <circle cx="0" cy="0" r="1.2" fill="#EAE0D0"/>
              </g>
            </g>
            <path d="M38 13 L35 18 L28 15" fill="none" stroke="#D9A45B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="38" cy="13" r="1.9" fill="#D9A45B" stroke="#141620" stroke-width="1.1"/>
          </g>
        </g>

        <g id="nene-clip-wrap">
        <g id="nene-root" class="puppet-hit" data-hit="nene">
          <g id="hair-back">
            <path d="M110 105 C101 132, 102 158, 113 172 C126 178, 194 178, 207 172 C218 158, 219 132, 210 105 C204 68, 116 68, 110 105 Z"
                  fill="url(#hair-grad)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M107 152 Q100 164 109 170" fill="url(#hair-grad)" stroke="#141620" stroke-width="2" stroke-linecap="round"/>
            <path d="M213 152 Q220 164 211 170" fill="url(#hair-grad)" stroke="#141620" stroke-width="2" stroke-linecap="round"/>
          </g>

          <g id="torso">
            <path id="ms-hoodie-base" d="M122 158 C109 166, 102 188, 105 216 L215 216 C218 188, 211 166, 198 158 C184 152, 136 152, 122 158 Z"
                  fill="url(#hoodie-grad)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
            <!-- Open-front knit cardigan -->
            <g id="ms-outfit-cardigan" visibility="hidden">
              <path d="M118 158 C105 166, 99 188, 102 216 L142 216 L144 160 Z"
                    fill="#C8B498" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M202 158 C215 166, 221 188, 218 216 L178 216 L176 160 Z"
                    fill="#C8B498" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <line x1="142" y1="163" x2="140" y2="215" stroke="#8A6B52" stroke-width="2.2"/>
              <line x1="178" y1="163" x2="180" y2="215" stroke="#8A6B52" stroke-width="2.2"/>
              <circle cx="136" cy="182" r="2.6" fill="#5E4230"/>
              <circle cx="135" cy="197" r="2.6" fill="#5E4230"/>
            </g>
            <!-- Open-front plaid flannel overshirt -->
            <g id="ms-outfit-flannel" visibility="hidden">
              <path d="M118 158 C105 166, 99 188, 102 216 L142 216 L144 160 Z"
                    fill="#8D423A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M202 158 C215 166, 221 188, 218 216 L178 216 L176 160 Z"
                    fill="#8D423A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M104 182 H142 M102 198 H141 M178 182 H216 M179 198 H218" fill="none" stroke="#323A4E" stroke-width="2.6"/>
              <path d="M103 189 H142 M178 189 H217 M122 161 V215 M198 161 V215" fill="none" stroke="#D9A45B" stroke-width="1.6" opacity="0.9"/>
              <line x1="142" y1="163" x2="140" y2="215" stroke="#5E2B27" stroke-width="2.2"/>
              <line x1="178" y1="163" x2="180" y2="215" stroke="#5E2B27" stroke-width="2.2"/>
              <circle cx="136" cy="179" r="2.3" fill="#EAE0D0"/>
              <circle cx="135" cy="194" r="2.3" fill="#EAE0D0"/>
              <circle cx="134" cy="208" r="2.3" fill="#EAE0D0"/>
            </g>
            <!-- Winter duffle coat with lapels & toggles -->
            <g id="ms-outfit-coat" visibility="hidden">
              <path d="M116 156 C102 166, 97 190, 100 216 L220 216 C223 190, 218 166, 204 156 C188 150, 132 150, 116 156 Z"
                    fill="#4B3A3F" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M102 212 Q160 218 218 212" fill="none" stroke="#EAE0D0" stroke-width="4.2" stroke-linecap="round"/>
              <line x1="160" y1="160" x2="160" y2="213" stroke="#261D20" stroke-width="1.4"/>
              <path d="M140 158 L156 176 L160 168 L150 156 Z" fill="#35282C" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
              <path d="M180 158 L164 176 L160 168 L170 156 Z" fill="#35282C" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
              <rect x="153" y="182" width="14" height="3.2" rx="1.6" fill="#D9A45B" stroke="#141620" stroke-width="1.1"/>
              <rect x="153" y="196" width="14" height="3.2" rx="1.6" fill="#D9A45B" stroke="#141620" stroke-width="1.1"/>
            </g>
            <g id="ms-outfit-blanket" visibility="hidden">
              <path d="M108 156 C96 170, 97 196, 108 210 Q160 219 212 210 C223 196, 224 170, 212 156 Q186 167 160 167 Q134 167 108 156 Z"
                    fill="#3C445C" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M110 204 Q160 213 210 204" fill="none" stroke="#D9A45B" stroke-width="2.4" stroke-linecap="round"/>
            </g>
            <path id="ms-inner-tee" d="M148 156 Q160 170 172 156 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.4"/>
            <path id="ms-hood-collar" d="M126 158 Q144 174 160 172 Q176 174 194 158 C190 151, 130 151, 126 158 Z"
                  fill="#2F3343" stroke="#141620" stroke-width="1.6"/>
            <!-- Hoodie drawstrings & pocket hidden when coat or blanket covers torso -->
            <g id="ms-hoodie-details">
              <path class="ms-cord" d="M150 172 L148 190" stroke="#DDD2C0" stroke-width="1.6" stroke-linecap="round"/>
              <circle class="ms-cord-tip" cx="148" cy="191" r="2" fill="#D9A45B"/>
              <path class="ms-cord" d="M170 172 L172 188" stroke="#DDD2C0" stroke-width="1.6" stroke-linecap="round"/>
              <circle class="ms-cord-tip" cx="172" cy="189" r="2" fill="#D9A45B"/>
              <path d="M132 198 Q160 194 188 198" fill="none" stroke="#1B1D27" stroke-width="1.4" stroke-linecap="round" opacity="0.55"/>
            </g>
            <g id="ms-outfit-scarf" visibility="hidden">
              <path d="M124 154 Q160 172 196 154 C199 166, 189 176, 160 176 C131 176, 121 166, 124 154 Z"
                    fill="#D9A45B" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
              <path d="M174 169 L188 171 L184 198 L171 195 Z" fill="#C48A42" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
              <line x1="172" y1="186" x2="185" y2="188" stroke="#9D5340" stroke-width="2.6"/>
              <line x1="171" y1="196" x2="184" y2="199" stroke="#EAE0D0" stroke-width="2" stroke-dasharray="2.4 2"/>
            </g>
          </g>

          <g id="headphones-neck">
            <path d="M132 162 Q160 178 188 162" fill="none" stroke="#484D60" stroke-width="4.5" stroke-linecap="round"/>
            <rect x="125" y="158" width="12" height="17" rx="5" fill="#3B3F50" stroke="#141620" stroke-width="2" transform="rotate(-12 131 166)"/>
            <rect x="183" y="158" width="12" height="17" rx="5" fill="#3B3F50" stroke="#141620" stroke-width="2" transform="rotate(12 189 166)"/>
            <line x1="131" y1="162" x2="131" y2="171" stroke="#C98E5B" stroke-width="1.8" stroke-linecap="round" transform="rotate(-12 131 166)"/>
            <line x1="189" y1="162" x2="189" y2="171" stroke="#C98E5B" stroke-width="1.8" stroke-linecap="round" transform="rotate(12 189 166)"/>
          </g>

          <rect x="152" y="142" width="16" height="17" rx="6" fill="#F2D7C7" stroke="#141620" stroke-width="1.6"/>
          <path d="M153 148 Q160 153 167 148" fill="none" stroke="#DCBAA8" stroke-width="2.0"/>

          <!-- Articulated Head Group -->
          <g id="head-group">
            <ellipse cx="114" cy="118" rx="6.5" ry="8" fill="#F7DFD1" stroke="#141620" stroke-width="2"/>
            <ellipse cx="206" cy="118" rx="6.5" ry="8" fill="#F7DFD1" stroke="#141620" stroke-width="2"/>

            <path d="M115 104 C115 74, 205 74, 205 104 C205 130, 194 148, 160 150 C126 148, 115 130, 115 104 Z"
                  fill="#FDECE1" stroke="#141620" stroke-width="2.3"/>
            <path d="M122 98 Q160 105 198 98 L196 86 Q160 76 124 86 Z" fill="#F0D1C0" opacity="0.55"/>

            <g id="blush-group" opacity="0.65">
              <ellipse cx="131" cy="127" rx="9" ry="4.5" fill="#DF887C"/>
              <ellipse cx="189" cy="127" rx="9" ry="4.5" fill="#DF887C"/>
              <line x1="127" y1="128" x2="129" y2="125" stroke="#C9695F" stroke-width="1" stroke-linecap="round" opacity="0.55"/>
              <line x1="132" y1="128" x2="134" y2="125" stroke="#C9695F" stroke-width="1" stroke-linecap="round" opacity="0.55"/>
              <line x1="186" y1="128" x2="188" y2="125" stroke="#C9695F" stroke-width="1" stroke-linecap="round" opacity="0.55"/>
              <line x1="191" y1="128" x2="193" y2="125" stroke="#C9695F" stroke-width="1" stroke-linecap="round" opacity="0.55"/>
            </g>

            <g id="eyes-default">
              <ellipse cx="140" cy="115" rx="10.5" ry="11" fill="#FFFDF9"/>
              <ellipse cx="180" cy="115" rx="10.5" ry="11" fill="#FFFDF9"/>
              <g id="pupils-group">
                <ellipse cx="140.5" cy="116" rx="8" ry="9" fill="url(#eye-iris)"/>
                <ellipse cx="140.5" cy="120.2" rx="5.2" ry="2.6" fill="#FFEAB8" opacity="0.52"/>
                <ellipse cx="140.5" cy="115.5" rx="4.2" ry="5" fill="#231917"/>
                <circle cx="137.2" cy="111.5" r="2.7" fill="#FFFFFF"/>
                <circle cx="143.5" cy="119.8" r="1.4" fill="#FFF4DE"/>
                <ellipse cx="179.5" cy="116" rx="8" ry="9" fill="url(#eye-iris)"/>
                <ellipse cx="179.5" cy="120.2" rx="5.2" ry="2.6" fill="#FFEAB8" opacity="0.52"/>
                <ellipse cx="179.5" cy="115.5" rx="4.2" ry="5" fill="#231917"/>
                <circle cx="176.2" cy="111.5" r="2.7" fill="#FFFFFF"/>
                <circle cx="182.5" cy="119.8" r="1.4" fill="#FFF4DE"/>
              </g>
              <path d="M128 111 Q140 101 151 110" fill="none" stroke="#181620" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M169 110 Q180 101 192 111" fill="none" stroke="#181620" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M134 125 Q140 127 146 125" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
              <path d="M174 125 Q180 127 186 125" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
              <path d="M132 100 Q140 97 148 99" fill="none" stroke="#2D2F40" stroke-width="1.8" stroke-linecap="round"/>
              <path d="M172 99 Q180 97 188 100" fill="none" stroke="#2D2F40" stroke-width="1.8" stroke-linecap="round"/>
            </g>

            <g id="eyes-blink-half" visibility="hidden">
              <ellipse cx="140" cy="117.5" rx="9.8" ry="4.5" fill="#FFFDF9"/>
              <ellipse cx="180" cy="117.5" rx="9.8" ry="4.5" fill="#FFFDF9"/>
              <ellipse cx="140.5" cy="118" rx="7" ry="4" fill="url(#eye-iris)"/>
              <ellipse cx="179.5" cy="118" rx="7" ry="4" fill="url(#eye-iris)"/>
              <path d="M130 115 Q140 111.5 150 115" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
              <path d="M170 115 Q180 111.5 190 115" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
            </g>

            <g id="eyes-blink" visibility="hidden">
              <path d="M130 116 Q140 120 150 116" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
              <path d="M170 116 Q180 120 190 116" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
            </g>

            <g id="eyes-happy" visibility="hidden">
              <path d="M130 117 Q140 106 150 117" fill="none" stroke="#181620" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M170 117 Q180 106 190 117" fill="none" stroke="#181620" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M132 101 Q140 97 148 100" fill="none" stroke="#2D2F40" stroke-width="1.8" stroke-linecap="round"/>
              <path d="M172 100 Q180 97 188 101" fill="none" stroke="#2D2F40" stroke-width="1.8" stroke-linecap="round"/>
            </g>

            <g id="eyes-error" visibility="hidden">
              <path d="M131 110 L146 116 L131 122" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M189 110 L174 116 L189 122" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M132 103 L147 99" fill="none" stroke="#2D2F40" stroke-width="2" stroke-linecap="round"/>
              <path d="M188 103 L173 99" fill="none" stroke="#2D2F40" stroke-width="2" stroke-linecap="round"/>
            </g>

            <g id="eyes-sleep" visibility="hidden">
              <path d="M130 116 Q140 123 150 116" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
              <path d="M170 116 Q180 123 190 116" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
              <path d="M133 104 Q140 102 147 104" fill="none" stroke="#2D2F40" stroke-width="1.6" stroke-linecap="round" opacity="0.75"/>
              <path d="M173 104 Q180 102 187 104" fill="none" stroke="#2D2F40" stroke-width="1.6" stroke-linecap="round" opacity="0.75"/>
            </g>

            <circle cx="160" cy="124" r="0.9" fill="#BA8E7B"/>
            <path id="mouth-path" d="M154 134 Q160 139 166 134" fill="none" stroke="#5A3932" stroke-width="2" stroke-linecap="round"/>

            <g id="glasses-group" visibility="hidden">
              <circle class="ms-gl-stroke" cx="140" cy="116" r="14.5" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.6"/>
              <circle class="ms-gl-stroke" cx="180" cy="116" r="14.5" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.6"/>
              <path class="ms-gl-stroke" d="M154.5 115 Q160 112 165.5 115" fill="none" stroke="#C89E60" stroke-width="1.5"/>
              <line class="ms-gl-stroke" x1="125.5" y1="115" x2="117" y2="113" stroke="#C89E60" stroke-width="1.5"/>
              <line class="ms-gl-stroke" x1="194.5" y1="115" x2="203" y2="113" stroke="#C89E60" stroke-width="1.5"/>
            </g>
            <g id="ms-glasses-half" visibility="hidden">
              <path d="M126 114 Q140 102 154 114" fill="none" stroke="#3C465E" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M166 114 Q180 102 194 114" fill="none" stroke="#3C465E" stroke-width="3.0" stroke-linecap="round"/>
              <path d="M128 117 Q140 128 152 117" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="1.0" opacity="0.65"/>
              <path d="M168 117 Q180 128 192 117" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="1.0" opacity="0.65"/>
              <path d="M154 114 Q160 111 166 114" fill="none" stroke="#D9A45B" stroke-width="1.8"/>
              <line x1="126" y1="114" x2="117" y2="112" stroke="#3C465E" stroke-width="1.8"/>
              <line x1="194" y1="114" x2="203" y2="112" stroke="#3C465E" stroke-width="1.8"/>
            </g>
            <g id="ms-blush-bandaid" visibility="hidden" transform="translate(188 128) rotate(-14)">
              <rect x="-9.5" y="-3.6" width="19" height="7.2" rx="3.2" fill="#EED6BE" stroke="#141620" stroke-width="1.3"/>
              <rect x="-3.6" y="-2.9" width="7.2" height="5.8" rx="1.1" fill="#F7E7D5"/>
              <circle cx="-6.3" cy="-1.1" r="0.7" fill="#C49A78"/>
              <circle cx="-6.3" cy="1.1" r="0.7" fill="#C49A78"/>
              <circle cx="6.3" cy="-1.1" r="0.7" fill="#C49A78"/>
              <circle cx="6.3" cy="1.1" r="0.7" fill="#C49A78"/>
            </g>

            <g id="hair-front">
              <path d="M107 110 C105 64, 134 52, 160 52 C186 52, 215 64, 213 110 C208 92, 198 81, 185 78 C178 96, 174 103, 170 105 C168 92, 165 82, 161 77 C157 93, 152 104, 146 106 C144 94, 141 85, 136 80 C128 91, 121 101, 114 108 Z"
                    fill="url(#hair-grad)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M114 96 C106 118, 108 142, 118 156 C122 141, 122 122, 122 104 Z"
                    fill="url(#hair-grad)" stroke="#141620" stroke-width="2"/>
              <path d="M206 96 C214 118, 212 142, 202 156 C198 141, 198 122, 198 104 Z"
                    fill="url(#hair-grad)" stroke="#141620" stroke-width="2"/>
              <path id="ms-ahoge" d="M159 53 C156 41, 167 36, 172 42 C166 43, 163 47, 162 53"
                    fill="url(#hair-grad)" stroke="#141620" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M126 76 Q142 70 154 74" fill="none" stroke="#59607D" stroke-width="2.6" stroke-linecap="round" opacity="0.65"/>
              <path d="M168 74 Q182 71 193 78" fill="none" stroke="#59607D" stroke-width="2.2" stroke-linecap="round" opacity="0.55"/>
              <g id="ms-hairpin-default" transform="rotate(-14 188 86)">
                <rect x="181" y="84" width="14" height="3" rx="1.5" fill="#D9A45B" stroke="#181620" stroke-width="1"/>
                <rect x="183" y="89" width="12" height="2.6" rx="1.3" fill="#C97A5C" stroke="#181620" stroke-width="1"/>
              </g>
              <g id="ms-outfit-star-pin" visibility="hidden" transform="translate(188 87)">
                <polygon points="0,-9 2.7,-2.8 9.2,-2.8 4,1.3 5.9,7.6 0,4 -5.9,7.6 -4,1.3 -9.2,-2.8 -2.7,-2.8"
                         fill="#E7B973" stroke="#141620" stroke-width="1.5" stroke-linejoin="round"/>
              </g>
              <g id="ms-outfit-hair-ribbon" visibility="hidden" transform="translate(188 86) rotate(-14)">
                <ellipse cx="-7.5" cy="0" rx="7" ry="4.4" fill="#C97A5C" stroke="#141620" stroke-width="1.5"/>
                <ellipse cx="7.5" cy="0" rx="7" ry="4.4" fill="#C97A5C" stroke="#141620" stroke-width="1.5"/>
                <path d="M-2.5 3 L-7 13 M2.5 3 L7 13" stroke="#A65D44" stroke-width="2.8" stroke-linecap="round"/>
                <circle cx="0" cy="0" r="3" fill="#E7B973" stroke="#141620" stroke-width="1.2"/>
              </g>
              <g id="ms-outfit-cat-ears" visibility="hidden">
                <path d="M118 72 Q112 54 110 42 Q126 47 136 58 Z" fill="#35394A" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <path d="M120 66 L116 51 L130 60 Z" fill="#E2A68C"/>
                <path d="M202 72 Q208 54 210 42 Q194 47 184 58 Z" fill="#35394A" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <path d="M200 66 L204 51 L190 60 Z" fill="#E2A68C"/>
              </g>
              <g id="ms-outfit-beanie" visibility="hidden">
                <circle cx="160" cy="40" r="8" fill="#EAE0D0" stroke="#141620" stroke-width="2"/>
                <path d="M107 88 C108 52, 134 44, 160 44 C186 44, 212 52, 213 88 Z"
                      fill="#C47B5E" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <path d="M132 50 Q129 68 130 80 M160 46 V80 M188 50 Q191 68 190 80" fill="none" stroke="#A9644A" stroke-width="1.8" opacity="0.65"/>
                <rect x="104" y="80" width="112" height="14" rx="7" fill="#D9A45B" stroke="#141620" stroke-width="2.1"/>
              </g>
              <g id="ms-outfit-beret" visibility="hidden">
                <path d="M111 78 C105 52, 140 42, 176 47 C204 52, 214 68, 202 80 C180 73, 134 73, 111 78 Z"
                      fill="#7B4750" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <path d="M115 78 Q159 71 200 80" fill="none" stroke="#5A3139" stroke-width="4.2" stroke-linecap="round"/>
                <path d="M153 46 Q155 37 161 39" fill="none" stroke="#42232A" stroke-width="2.8" stroke-linecap="round"/>
              </g>
            </g>

            <!-- Over-ear headphones placed AFTER hair-front/beanie so headband sits cleanly over beanie -->
            <g id="headphones-on" visibility="hidden">
              <path d="M106 108 C106 54, 214 54, 214 108" fill="none" stroke="#3F4457" stroke-width="6.5" stroke-linecap="round"/>
              <path d="M109 106 C109 58, 211 58, 211 106" fill="none" stroke="#565C73" stroke-width="2" stroke-linecap="round"/>
              <rect x="97" y="102" width="14" height="27" rx="6.5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
              <rect x="209" y="102" width="14" height="27" rx="6.5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
              <rect x="101" y="108" width="4" height="15" rx="2" fill="#C98E5B"/>
              <rect x="215" y="108" width="4" height="15" rx="2" fill="#C98E5B"/>
            </g>
          </g>

          <!-- STATE & CONTEXT PROPS -->
          <g id="prop-idle">
            <path d="M114 178 C110 198, 126 208, 144 202" fill="none" stroke="#141620" stroke-width="21" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 178 C110 198, 126 208, 144 202" fill="none" stroke="#2D3140" stroke-width="16" stroke-linecap="round"/>
            <path d="M206 178 C210 198, 194 208, 176 202" fill="none" stroke="#141620" stroke-width="21" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 178 C210 198, 194 208, 176 202" fill="none" stroke="#2D3140" stroke-width="16" stroke-linecap="round"/>
            <ellipse cx="143" cy="201" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="177" cy="201" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <rect x="145" y="188" width="30" height="28" rx="6" fill="#EAE1D2" stroke="#141620" stroke-width="2.2"/>
            <path d="M175 194 C183 194, 183 209, 175 209" fill="none" stroke="#EAE1D2" stroke-width="3.5" stroke-linecap="round"/>
            <path d="M175 194 C183 194, 183 209, 175 209" fill="none" stroke="#141620" stroke-width="1.5" stroke-linecap="round"/>
            <circle cx="160" cy="202" r="4" fill="#C97A5C" opacity="0.8"/>
          </g>

          <g id="prop-thinking" visibility="hidden">
            <path d="M114 176 C110 196, 124 210, 145 212" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C110 196, 124 210, 145 212" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="146" cy="212" rx="8" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <path d="M204 178 C210 196, 190 194, 175 156" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M204 178 C210 196, 190 194, 175 156" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="174" cy="156" rx="8" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <circle cx="170" cy="148" r="5" fill="#FDECE1" stroke="#141620" stroke-width="1.8"/>
          </g>

          <g id="prop-reading" visibility="hidden">
            <path d="M114 176 C108 184, 110 193, 117 198" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C108 184, 110 193, 117 198" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C212 184, 210 193, 203 198" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C212 184, 210 193, 203 198" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M116 176 L158 182 L158 217 L114 212 Z" fill="#E9E0D0" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
            <path d="M204 176 L162 182 L162 217 L206 212 Z" fill="#DFD5C3" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
            <line x1="160" y1="182" x2="160" y2="217" stroke="#8C7E6D" stroke-width="2"/>
            <line x1="124" y1="188" x2="150" y2="191" stroke="#8E8477" stroke-width="1.6" stroke-linecap="round"/>
            <line x1="124" y1="196" x2="148" y2="199" stroke="#8E8477" stroke-width="1.6" stroke-linecap="round"/>
            <line x1="124" y1="204" x2="144" y2="206" stroke="#C97A5C" stroke-width="1.6" stroke-linecap="round"/>
            <line x1="170" y1="191" x2="196" y2="188" stroke="#8E8477" stroke-width="1.6" stroke-linecap="round"/>
            <line x1="170" y1="199" x2="194" y2="196" stroke="#8E8477" stroke-width="1.6" stroke-linecap="round"/>
            <ellipse cx="117" cy="198" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="203" cy="198" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-coding" visibility="hidden">
            <path d="M114 176 C112 188, 122 196, 136 198" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C112 188, 122 196, 136 198" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C208 188, 198 196, 184 198" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C208 188, 198 196, 184 198" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M104 202 L216 202 L222 217 L98 217 Z" fill="#232632" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
            <g fill="#42475C">
              <rect x="110" y="205" width="11" height="4" rx="1"/>
              <rect x="124" y="205" width="11" height="4" rx="1"/>
              <rect x="138" y="205" width="11" height="4" rx="1"/>
              <rect x="152" y="205" width="11" height="4" rx="1"/>
              <rect x="166" y="205" width="11" height="4" rx="1"/>
              <rect x="180" y="205" width="11" height="4" rx="1"/>
              <rect x="194" y="205" width="14" height="4" rx="1" fill="#C97A5C"/>
              <rect x="113" y="211" width="14" height="3.5" rx="1"/>
              <rect x="131" y="211" width="52" height="3.5" rx="1" fill="#D9A45B" opacity="0.78"/>
              <rect x="187" y="211" width="20" height="3.5" rx="1"/>
            </g>
            <g id="hand-type-l">
              <ellipse cx="136" cy="198" rx="10" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
              <circle cx="141" cy="202" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="hand-type-r">
              <ellipse cx="184" cy="198" rx="10" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
              <circle cx="179" cy="202" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
          </g>

          <!-- Context prop: Notebook + Fountain Pen (writing/fiction/docs) -->
          <g id="prop-notebook-pen" visibility="hidden">
            <path d="M114 176 C110 190, 118 200, 130 202" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C110 190, 118 200, 130 202" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C210 190, 200 198, 188 196" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C210 190, 200 198, 188 196" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <rect x="118" y="182" width="84" height="34" rx="4" fill="#6E4C3E" stroke="#141620" stroke-width="2.1"/>
            <rect x="123" y="186" width="74" height="26" rx="2" fill="#EAE0D0" stroke="#141620" stroke-width="1.3"/>
            <line x1="130" y1="194" x2="188" y2="194" stroke="#9A8E7E" stroke-width="1.4" stroke-linecap="round"/>
            <line x1="130" y1="200" x2="178" y2="200" stroke="#9A8E7E" stroke-width="1.4" stroke-linecap="round"/>
            <line x1="130" y1="206" x2="165" y2="206" stroke="#C97A5C" stroke-width="1.5" stroke-linecap="round"/>
            <line x1="196" y1="172" x2="178" y2="199" stroke="#232632" stroke-width="4" stroke-linecap="round"/>
            <polygon points="178,199 173,205 180,202" fill="#D9A45B" stroke="#141620" stroke-width="1"/>
            <ellipse cx="130" cy="202" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="188" cy="196" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <!-- Context prop: Research Books + Sparkle Compass -->
          <g id="prop-research-books" visibility="hidden">
            <path d="M114 176 C108 188, 112 198, 122 203" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C108 188, 112 198, 122 203" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C212 188, 208 198, 198 203" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C212 188, 208 198, 198 203" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <rect x="120" y="201" width="80" height="14" rx="3" fill="#7EA88C" stroke="#141620" stroke-width="2"/>
            <rect x="126" y="187" width="68" height="14" rx="3" fill="#89A3C7" stroke="#141620" stroke-width="2"/>
            <rect x="132" y="191" width="54" height="5" rx="1.5" fill="#EAE0D0"/>
            <circle cx="192" cy="172" r="9" fill="#1D2130" stroke="#D9A45B" stroke-width="2.2"/>
            <polygon points="192,165 194,170 199,172 194,174 192,179 190,174 185,172 190,170" fill="#FFE8B6"/>
            <ellipse cx="122" cy="203" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="198" cy="203" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-coffee-code" visibility="hidden">
            <path d="M114 176 C110 188, 114 198, 124 202" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C110 188, 114 198, 124 202" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C210 188, 204 198, 194 201" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C210 188, 204 198, 194 201" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <rect x="108" y="188" width="26" height="27" rx="5" fill="#EAE1D2" stroke="#141620" stroke-width="2.1"/>
            <path d="M116 183 Q114 178 117 174 M124 183 Q122 178 125 174" fill="none" stroke="#D9A45B" stroke-width="1.6" stroke-linecap="round" opacity="0.82"/>
            <rect x="140" y="182" width="66" height="34" rx="5" fill="#181C26" stroke="#565C72" stroke-width="2"/>
            <rect x="148" y="191" width="22" height="3.2" rx="1.2" fill="#E2AE68"/>
            <rect x="148" y="198" width="38" height="3.2" rx="1.2" fill="#7EA88C"/>
            <rect x="148" y="205" width="28" height="3.2" rx="1.2" fill="#89A3C7"/>
            <ellipse cx="122" cy="202" rx="8.5" ry="6.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="198" cy="202" rx="8.5" ry="6.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-clipboard" visibility="hidden">
            <path d="M114 176 C110 188, 118 198, 130 202" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C110 188, 118 198, 130 202" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C210 188, 202 198, 190 202" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C210 188, 202 198, 190 202" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <rect x="132" y="172" width="56" height="45" rx="5" fill="#7E5238" stroke="#141620" stroke-width="2.1"/>
            <rect x="138" y="179" width="44" height="33" rx="2" fill="#EAE0D0" stroke="#141620" stroke-width="1.3"/>
            <rect x="148" y="169" width="24" height="8" rx="3" fill="#D9A45B" stroke="#141620" stroke-width="1.6"/>
            <line x1="145" y1="188" x2="174" y2="188" stroke="#7EA88C" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="145" y1="196" x2="170" y2="196" stroke="#D9A45B" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="145" y1="204" x2="176" y2="204" stroke="#89A3C7" stroke-width="2.4" stroke-linecap="round"/>
            <ellipse cx="130" cy="202" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="190" cy="202" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-running" visibility="hidden">
            <path d="M114 176 C106 186, 107 196, 114 203" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 176 C106 186, 107 196, 114 203" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M206 176 C214 186, 213 196, 206 203" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M206 176 C214 186, 213 196, 206 203" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <rect x="116" y="176" width="88" height="41" rx="7" fill="#141720" stroke="#53596E" stroke-width="2"/>
            <rect x="120" y="180" width="80" height="33" rx="4" fill="#10121A"/>
            <path d="M128 190 L134 194 L128 198" fill="none" stroke="#E2AE68" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <rect x="139" y="192" width="26" height="3" rx="1.5" fill="#C97A5C"/>
            <rect x="128" y="203" width="44" height="3" rx="1.5" fill="#7EA88C" opacity="0.8"/>
            <rect x="176" y="203" width="12" height="3" rx="1.5" fill="#E2AE68"/>
            <ellipse cx="114" cy="203" rx="8.5" ry="6.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <ellipse cx="206" cy="203" rx="8.5" ry="6.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-analyzing" visibility="hidden">
            <path d="M114 180 C112 198, 126 210, 144 212" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M114 180 C112 198, 126 210, 144 212" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="145" cy="212" rx="8" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <path d="M205 174 C214 180, 212 184, 205 186" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M205 174 C214 180, 212 184, 205 186" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <line x1="196" y1="168" x2="213" y2="196" stroke="#7E5238" stroke-width="5.5" stroke-linecap="round"/>
            <circle cx="187" cy="153" r="17" fill="#E9DEC9" fill-opacity="0.16" stroke="#D9A45B" stroke-width="3.2"/>
            <path d="M179 145 Q184 140 192 143" fill="none" stroke="#FFF9EE" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
            <ellipse cx="205" cy="186" rx="9" ry="7" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
          </g>

          <g id="prop-error" visibility="hidden">
            <path d="M118 176 C108 174, 108 166, 115 160" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M118 176 C108 174, 108 166, 115 160" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <path d="M202 176 C212 174, 212 166, 205 160" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M202 176 C212 174, 212 166, 205 160" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="115" cy="160" rx="10" ry="8" fill="#C47B5E" stroke="#141620" stroke-width="2" transform="rotate(-24 115 160)"/>
            <circle cx="111" cy="151" r="6" fill="#FDECE1" stroke="#141620" stroke-width="1.8"/>
            <ellipse cx="205" cy="160" rx="10" ry="8" fill="#C47B5E" stroke="#141620" stroke-width="2" transform="rotate(24 205 160)"/>
            <circle cx="209" cy="151" r="6" fill="#FDECE1" stroke="#141620" stroke-width="1.8"/>
          </g>

          <g id="prop-celebrating" visibility="hidden">
            <path d="M122 174 C106 164, 96 146, 98 132" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M122 174 C106 164, 96 146, 98 132" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="98" cy="133" rx="9.5" ry="7.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <circle cx="98" cy="124" r="6" fill="#FDECE1" stroke="#141620" stroke-width="1.8"/>
            <path d="M198 174 C214 164, 224 146, 222 132" fill="none" stroke="#141620" stroke-width="20" stroke-linecap="round"/>
            <path class="ms-sleeve" d="M198 174 C214 164, 224 146, 222 132" fill="none" stroke="#2D3140" stroke-width="15" stroke-linecap="round"/>
            <ellipse cx="222" cy="133" rx="9.5" ry="7.5" fill="#C47B5E" stroke="#141620" stroke-width="2"/>
            <circle cx="222" cy="124" r="6" fill="#FDECE1" stroke="#141620" stroke-width="1.8"/>
          </g>

          <g id="prop-sleeping" visibility="hidden">
            <rect class="ms-sleep-sleeve" x="108" y="196" width="104" height="22" rx="11" fill="#323647" stroke="#141620" stroke-width="2.2"/>
            <rect x="116" y="200" width="22" height="14" rx="7" fill="#C47B5E" stroke="#141620" stroke-width="1.8"/>
            <rect x="182" y="200" width="22" height="14" rx="7" fill="#C47B5E" stroke="#141620" stroke-width="1.8"/>
          </g>
        </g>
        </g>

        <g id="muka-group" class="puppet-hit" data-hit="muka">
          <g id="muka-legs-layer">
            <path id="muka-cerci" fill="none" stroke="#DDA968" stroke-width="1.8" stroke-linecap="round"/>
          </g>
          <g id="muka-body-layer"></g>
          <g id="muka-head-layer">
            <path id="muka-ant-l" fill="none" stroke="#DDA968" stroke-width="2.2" stroke-linecap="round"/>
            <circle id="muka-tip-l" r="2.1" fill="#E8B973"/>
            <path id="muka-ant-r" fill="none" stroke="#DDA968" stroke-width="2.2" stroke-linecap="round"/>
            <circle id="muka-tip-r" r="2.1" fill="#E8B973"/>
            <circle id="muka-head-circle" cx="0" cy="0" r="10.5" fill="url(#muka-seg)" stroke="#16141A" stroke-width="2.1"/>
            <ellipse cx="-2.8" cy="-5.4" rx="2.8" ry="1.4" fill="#FFF4DE" opacity="0.5"/>
            <g id="muka-face-default">
              <circle cx="-3.8" cy="-0.5" r="2.1" fill="#18151C"/>
              <circle cx="-4.4" cy="-1.2" r="0.8" fill="#FFF7EB"/>
              <circle cx="3.8" cy="-0.5" r="2.1" fill="#18151C"/>
              <circle cx="3.2" cy="-1.2" r="0.8" fill="#FFF7EB"/>
              <ellipse cx="-6.3" cy="2.6" rx="2" ry="1.1" fill="#E08478" opacity="0.72"/>
              <ellipse cx="6.3" cy="2.6" rx="2" ry="1.1" fill="#E08478" opacity="0.72"/>
              <path d="M-2 3.2 Q0 5 2 3.2" fill="none" stroke="#F4DFC8" stroke-width="1.4" stroke-linecap="round"/>
            </g>
            <g id="muka-face-happy" visibility="hidden">
              <path d="M-6 0 Q-3.8 -3 -1.6 0" fill="none" stroke="#FFF4DE" stroke-width="1.6" stroke-linecap="round"/>
              <path d="M1.6 0 Q3.8 -3 6 0" fill="none" stroke="#FFF4DE" stroke-width="1.6" stroke-linecap="round"/>
              <ellipse cx="-6.3" cy="2.5" rx="2.2" ry="1.2" fill="#E08478" opacity="0.85"/>
              <ellipse cx="6.3" cy="2.5" rx="2.2" ry="1.2" fill="#E08478" opacity="0.85"/>
              <path d="M-2.2 3 Q0 5.6 2.2 3" fill="none" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>
            </g>
            <g id="muka-face-dizzy" visibility="hidden">
              <path d="M-5.5 -2 L-2 1.5 M-2 -2 L-5.5 1.5" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>
              <path d="M2 -2 L5.5 1.5 M5.5 -2 L2 1.5" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>
              <path d="M-2.5 4 Q0 2.2 2.5 4" fill="none" stroke="#F4DFC8" stroke-width="1.4" stroke-linecap="round"/>
            </g>
            <g id="muka-face-sleep" visibility="hidden">
              <path d="M-5.8 0 Q-3.8 2 -1.8 0" fill="none" stroke="#F4DFC8" stroke-width="1.4" stroke-linecap="round"/>
              <path d="M1.8 0 Q3.8 2 5.8 0" fill="none" stroke="#F4DFC8" stroke-width="1.4" stroke-linecap="round"/>
              <ellipse cx="-6.2" cy="2.6" rx="1.9" ry="1.1" fill="#E08478" opacity="0.6"/>
              <ellipse cx="6.2" cy="2.6" rx="1.9" ry="1.1" fill="#E08478" opacity="0.6"/>
            </g>
            <g id="muka-wrench" visibility="hidden" transform="translate(-14, 3) rotate(-30)">
              <rect x="-2" y="-1.5" width="11" height="3" rx="1.2" fill="#D9A45B" stroke="#16141A" stroke-width="1"/>
              <path d="M-1.8 -3.1 A3.8 3.8 0 1 0 -1.8 3.1 L-4.5 1.4 L-4.5 -1.4 Z" fill="#D9A45B" stroke="#16141A" stroke-width="1" stroke-linejoin="round"/>
            </g>
            <g id="ms-muka-bowtie" visibility="hidden" transform="translate(0, 10.5)">
              <polygon points="0,0 -7,-4 -7,4" fill="#C97A5C" stroke="#16141A" stroke-width="1.1"/>
              <polygon points="0,0 7,-4 7,4" fill="#C97A5C" stroke="#16141A" stroke-width="1.1"/>
              <circle cx="0" cy="0" r="2.1" fill="#D9A45B" stroke="#16141A" stroke-width="1"/>
            </g>
            <g id="ms-muka-scarf" visibility="hidden" transform="translate(0, 9.6)">
              <path d="M-9.5 -2 Q0 3 9.5 -2 C10 1.8, 6.5 4.2, 0 4.2 C-6.5 4.2, -10 1.8, -9.5 -2 Z" fill="#C97A5C" stroke="#16141A" stroke-width="1.2"/>
              <path d="M3.5 1.2 L8.5 2.2 L7.4 10.6 L3 9.6 Z" fill="#A65D44" stroke="#16141A" stroke-width="1.1"/>
              <line x1="3.4" y1="7" x2="7.6" y2="7.8" stroke="#E7B973" stroke-width="1.6"/>
            </g>
            <g id="ms-muka-crown" visibility="hidden" transform="translate(0, -10.5)">
              <path d="M-6 2.5 L-6 -4 L-2.5 -0.8 L0 -5.5 L2.5 -0.8 L6 -4 L6 2.5 Z" fill="#E7B973" stroke="#16141A" stroke-width="1.2" stroke-linejoin="round"/>
              <circle cx="0" cy="0.2" r="1.4" fill="#C97A5C"/>
            </g>
            <g id="ms-muka-beanie" visibility="hidden" transform="translate(0, -7.5)">
              <circle cx="0" cy="-7.8" r="2.5" fill="#D9A45B" stroke="#16141A" stroke-width="1.1"/>
              <path d="M-8.5 2.5 C-8.5 -5, -4.5 -7, 0 -7 C4.5 -7, 8.5 -5, 8.5 2.5 Z" fill="#7EA88C" stroke="#16141A" stroke-width="1.4"/>
              <rect x="-9" y="0.6" width="18" height="3.2" rx="1.6" fill="#EAE0D0" stroke="#16141A" stroke-width="1.2"/>
            </g>
          </g>
        </g>
      </svg>
    `;

    this.svg = this.mountEl.querySelector('svg') as SVGSVGElement;
    this.neneClipWrap = this.svg.querySelector('#nene-clip-wrap') as SVGGElement;
    this.neneRoot = this.svg.querySelector('#nene-root') as SVGGElement;
    this.headGroup = this.svg.querySelector('#head-group') as SVGGElement;
    this.hairBack = this.svg.querySelector('#hair-back') as SVGGElement;
    this.headphonesOn = this.svg.querySelector('#headphones-on') as SVGGElement;
    this.headphonesNeck = this.svg.querySelector('#headphones-neck') as SVGGElement;
    this.glassesGroup = this.svg.querySelector('#glasses-group') as SVGGElement;
    this.glassesHalf = this.svg.querySelector('#ms-glasses-half') as SVGGElement;
    this.blushBandaid = this.svg.querySelector('#ms-blush-bandaid') as SVGGElement;
    this.glassesStrokes = Array.from(this.svg.querySelectorAll('.ms-gl-stroke'));
    this.eyesDefault = this.svg.querySelector('#eyes-default') as SVGGElement;
    this.eyesBlinkHalf = this.svg.querySelector('#eyes-blink-half') as SVGGElement;
    this.eyesBlink = this.svg.querySelector('#eyes-blink') as SVGGElement;
    this.eyesHappy = this.svg.querySelector('#eyes-happy') as SVGGElement;
    this.eyesError = this.svg.querySelector('#eyes-error') as SVGGElement;
    this.eyesSleep = this.svg.querySelector('#eyes-sleep') as SVGGElement;
    this.pupilsGroup = this.svg.querySelector('#pupils-group') as SVGGElement;
    this.mouthPath = this.svg.querySelector('#mouth-path') as SVGPathElement;
    this.blushGroup = this.svg.querySelector('#blush-group') as SVGGElement;
    this.torsoHoodieBase = this.svg.querySelector('#ms-hoodie-base') as SVGPathElement;
    this.hoodieDetails = this.svg.querySelector('#ms-hoodie-details') as SVGGElement;
    this.innerTee = this.svg.querySelector('#ms-inner-tee') as SVGPathElement;
    this.drawstringCords = Array.from(this.svg.querySelectorAll('.ms-cord'));
    this.drawstringTips = Array.from(this.svg.querySelectorAll('.ms-cord-tip'));
    this.ahogeEl = this.svg.querySelector('#ms-ahoge') as SVGPathElement;
    this.hairpinDefault = this.svg.querySelector('#ms-hairpin-default') as SVGGElement;
    this.outfitScarf = this.svg.querySelector('#ms-outfit-scarf') as SVGGElement;
    this.outfitCoat = this.svg.querySelector('#ms-outfit-coat') as SVGGElement;
    this.outfitCardigan = this.svg.querySelector('#ms-outfit-cardigan') as SVGGElement;
    this.outfitFlannel = this.svg.querySelector('#ms-outfit-flannel') as SVGGElement;
    this.outfitBlanket = this.svg.querySelector('#ms-outfit-blanket') as SVGGElement;
    this.outfitCatEars = this.svg.querySelector('#ms-outfit-cat-ears') as SVGGElement;
    this.outfitBeanie = this.svg.querySelector('#ms-outfit-beanie') as SVGGElement;
    this.outfitBeret = this.svg.querySelector('#ms-outfit-beret') as SVGGElement;
    this.outfitStarPin = this.svg.querySelector('#ms-outfit-star-pin') as SVGGElement;
    this.outfitHairRibbon = this.svg.querySelector('#ms-outfit-hair-ribbon') as SVGGElement;
    this.sleeveEls = Array.from(this.svg.querySelectorAll('.ms-sleeve'));
    this.sleepSleeveEls = Array.from(this.svg.querySelectorAll('.ms-sleep-sleeve'));
    this.cuffEls = Array.from(this.svg.querySelectorAll('#nene-root ellipse[fill="#C47B5E"], #prop-sleeping rect[fill="#C47B5E"]'));
    this.handTypeL = this.svg.querySelector('#hand-type-l');
    this.handTypeR = this.svg.querySelector('#hand-type-r');
    this.deskVinylDisc = this.svg.querySelector('#ms-desk-vinyl-disc');

    for (const dk of ['desk-cushion', 'desk-lamp', 'desk-fern', 'desk-kettle', 'desk-cat', 'desk-vinyl']) {
      this.deskProps[dk] = this.svg.querySelector(`#ms-${dk}`) as SVGGElement;
    }

    for (const key of [
      'idle',
      'thinking',
      'reading',
      'coding',
      'notebook-pen',
      'research-books',
      'clipboard',
      'coffee-code',
      'running',
      'analyzing',
      'error',
      'celebrating',
      'sleeping',
    ]) {
      this.propGroups[key] = this.svg.querySelector(`#prop-${key}`) as SVGGElement;
    }
    this.propGroupEntries = Object.entries(this.propGroups);

    this.mukaGroup = this.svg.querySelector('#muka-group') as SVGGElement;
    this.mukaCerci = this.svg.querySelector('#muka-cerci') as SVGPathElement;
    this.mukaHead = this.svg.querySelector('#muka-head-layer') as SVGGElement;
    this.mukaHeadCircle = this.svg.querySelector('#muka-head-circle') as SVGCircleElement;
    this.mukaAntL = this.svg.querySelector('#muka-ant-l') as SVGPathElement;
    this.mukaAntR = this.svg.querySelector('#muka-ant-r') as SVGPathElement;
    this.mukaTipL = this.svg.querySelector('#muka-tip-l') as SVGCircleElement;
    this.mukaTipR = this.svg.querySelector('#muka-tip-r') as SVGCircleElement;
    this.mukaWrench = this.svg.querySelector('#muka-wrench') as SVGGElement;
    this.mukaBowtie = this.svg.querySelector('#ms-muka-bowtie') as SVGGElement;
    this.mukaScarf = this.svg.querySelector('#ms-muka-scarf') as SVGGElement;
    this.mukaCrown = this.svg.querySelector('#ms-muka-crown') as SVGGElement;
    this.mukaBeanie = this.svg.querySelector('#ms-muka-beanie') as SVGGElement;
    this.mukaFaceDefault = this.svg.querySelector('#muka-face-default') as SVGGElement;
    this.mukaFaceHappy = this.svg.querySelector('#muka-face-happy') as SVGGElement;
    this.mukaFaceDizzy = this.svg.querySelector('#muka-face-dizzy') as SVGGElement;
    this.mukaFaceSleep = this.svg.querySelector('#muka-face-sleep') as SVGGElement;

    const ns = 'http://www.w3.org/2000/svg';
    const bodyLayer = this.svg.querySelector('#muka-body-layer') as SVGGElement;
    const legsLayer = this.svg.querySelector('#muka-legs-layer') as SVGGElement;

    for (let i = 6; i >= 1; i--) {
      // 2-segment bent legs matching overlay SVG craftsmanship
      const legL = document.createElementNS(ns, 'path');
      legL.setAttribute('fill', 'none');
      legL.setAttribute('stroke', '#DDA968');
      legL.setAttribute('stroke-width', '2.1');
      legL.setAttribute('stroke-linecap', 'round');
      legL.setAttribute('stroke-linejoin', 'round');
      const legR = document.createElementNS(ns, 'path');
      legR.setAttribute('fill', 'none');
      legR.setAttribute('stroke', '#DDA968');
      legR.setAttribute('stroke-width', '2.1');
      legR.setAttribute('stroke-linecap', 'round');
      legR.setAttribute('stroke-linejoin', 'round');
      legsLayer.append(legL, legR);
      this.mukaLegs.push(legL, legR);

      const seg = document.createElementNS(ns, 'circle');
      const radius = 9.4 - (i - 1) * 0.45;
      seg.setAttribute('r', String(radius));
      seg.setAttribute('fill', i % 2 === 0 ? 'url(#muka-seg-alt)' : 'url(#muka-seg)');
      seg.setAttribute('stroke', '#16141A');
      seg.setAttribute('stroke-width', '2');
      bodyLayer.appendChild(seg);
      this.mukaSegs.push(seg);

      const stripe = document.createElementNS(ns, 'path');
      stripe.setAttribute('fill', 'none');
      stripe.setAttribute('stroke', '#E2AE68');
      stripe.setAttribute('stroke-width', '1.8');
      stripe.setAttribute('stroke-linecap', 'round');
      bodyLayer.appendChild(stripe);
      this.mukaStripes.push(stripe);
    }

    this.neneRoot.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPetNene();
    });
    this.mukaGroup.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPetMuka();
    });
  }

  private applyOutfitDom() {
    if (!this.outfitScarf) return;
    const o = this.outfit;
    const outer = resolveOuterwear(o);
    const coatOn = outer === 'winter-coat';
    const cardiganOn = outer === 'cardigan-knit';
    const flannelOn = outer === 'flannel-plaid';
    const blanketOn = Boolean(o?.blanket);
    const beanieOn = o?.head === 'beanie';
    const beretOn = o?.head === 'beret';
    const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
    const hasRibbon = o?.head === 'hair-ribbon';
    const faceItem = resolveFaceAccessory(o);

    this.outfitScarf.setAttribute('visibility', o?.neck === 'scarf' ? 'visible' : 'hidden');
    this.outfitCoat.setAttribute('visibility', coatOn ? 'visible' : 'hidden');
    this.outfitCardigan.setAttribute('visibility', cardiganOn ? 'visible' : 'hidden');
    this.outfitFlannel?.setAttribute('visibility', flannelOn ? 'visible' : 'hidden');
    this.torsoHoodieBase.setAttribute('visibility', coatOn ? 'hidden' : 'visible');
    this.hoodieDetails.setAttribute('visibility', coatOn || blanketOn || flannelOn ? 'hidden' : 'visible');
    this.outfitBlanket.setAttribute('visibility', blanketOn ? 'visible' : 'hidden');
    this.outfitCatEars.setAttribute('visibility', o?.head === 'cat-ears' ? 'visible' : 'hidden');
    this.outfitBeanie.setAttribute('visibility', beanieOn ? 'visible' : 'hidden');
    this.outfitBeret.setAttribute('visibility', beretOn ? 'visible' : 'hidden');
    this.ahogeEl.setAttribute('visibility', beanieOn || beretOn ? 'hidden' : 'visible');
    this.outfitStarPin.setAttribute('visibility', hasStarPin && !beanieOn && !beretOn ? 'visible' : 'hidden');
    this.outfitHairRibbon.setAttribute('visibility', hasRibbon && !beanieOn && !beretOn ? 'visible' : 'hidden');
    this.hairpinDefault.setAttribute('visibility', hasStarPin || hasRibbon || beanieOn || beretOn ? 'hidden' : 'visible');
    this.blushBandaid?.setAttribute('visibility', faceItem === 'blush-bandaid' ? 'visible' : 'hidden');
    this.headphonesOn?.setAttribute(
      'transform',
      beanieOn || beretOn ? 'translate(160 104) scale(1.05 1.04) translate(-160 -108)' : ''
    );

    const pal = resolveHoodiePalette(o);
    const sleeveColor = resolveSleeveColor(o);
    const sleepSleeveColor = resolveSleepSleeveColor(o);
    const cuffColor = resolveCuffColor(o);

    this.svg.querySelector('#ms-hoodie-top')?.setAttribute('stop-color', pal.top);
    this.svg.querySelector('#ms-hoodie-bot')?.setAttribute('stop-color', pal.bot);
    this.svg.querySelector('#ms-hood-collar')?.setAttribute('fill', resolveCollarColor(o));
    this.innerTee?.setAttribute('fill', pal.innerTee || WARDROBE_PALETTES.default.innerTee);
    for (const c of this.drawstringCords) c.setAttribute('stroke', pal.drawstring || '#DDD2C0');
    for (const tp of this.drawstringTips) tp.setAttribute('fill', pal.tip || '#D9A45B');

    for (const s of this.sleeveEls) s.setAttribute('stroke', sleeveColor);
    for (const s of this.sleepSleeveEls) s.setAttribute('fill', sleepSleeveColor);
    for (const c of this.cuffEls) c.setAttribute('fill', cuffColor);

    const hasBowtie = o?.muka === 'muka-bowtie' || o?.muka === 'bowtie';
    this.mukaBowtie.setAttribute('visibility', hasBowtie ? 'visible' : 'hidden');
    this.mukaScarf?.setAttribute('visibility', o?.muka === 'muka-scarf' ? 'visible' : 'hidden');
    this.mukaCrown.setAttribute('visibility', o?.muka === 'muka-crown' ? 'visible' : 'hidden');
    this.mukaBeanie.setAttribute('visibility', o?.muka === 'muka-beanie' ? 'visible' : 'hidden');

    for (const [dk, el] of Object.entries(this.deskProps)) {
      el?.setAttribute('visibility', o?.desk === dk ? 'visible' : 'hidden');
    }

    const mPal = resolveMukaSkinPalette(o);
    this.svg.querySelector('#ms-muka-top')?.setAttribute('stop-color', mPal.gradTop);
    this.svg.querySelector('#ms-muka-bot')?.setAttribute('stop-color', mPal.gradBot);
    this.svg.querySelector('#ms-muka-alt-top')?.setAttribute('stop-color', mPal.body);
    this.svg.querySelector('#ms-muka-alt-bot')?.setAttribute('stop-color', mPal.dark);
    this.mukaHeadCircle?.setAttribute('fill', mPal.head);
    for (const st of this.mukaStripes) st.setAttribute('stroke', mPal.stripe);
    for (const lg of this.mukaLegs) lg.setAttribute('stroke', mPal.legs);
    this.mukaCerci?.setAttribute('stroke', mPal.legs);
    this.mukaAntL?.setAttribute('stroke', mPal.legs);
    this.mukaAntR?.setAttribute('stroke', mPal.legs);
    this.mukaTipL?.setAttribute('fill', mPal.tip);
    this.mukaTipR?.setAttribute('fill', mPal.tip);
  }

  private resolvePropKey(s: MascotState): string {
    if (s === 'coding') {
      if (this.propHint === 'notebook-pen') return 'notebook-pen';
      if (this.propHint === 'coffee-code') return 'coffee-code';
      return 'coding';
    }
    if (s === 'reading' || s === 'analyzing') {
      if (this.propHint === 'research-books') return 'research-books';
      if (this.propHint === 'notebook-pen') return 'notebook-pen';
      if (this.propHint === 'clipboard') return 'clipboard';
    }
    if (s === 'running' && this.propHint === 'coffee-code') return 'coffee-code';
    if (s === 'thinking' && this.propHint === 'clipboard') return 'clipboard';
    if (s === 'browsing') return 'research-books';
    if (s === 'delegating') return 'clipboard';
    return this.propGroups[s] ? s : 'idle';
  }

  private applyStateVisuals() {
    const now = performance.now();
    const isReacting = now < this.reactionUntil;
    const s = this.state;

    if (s === 'sleeping') {
      this.neneClipWrap.setAttribute('clip-path', 'url(#nene-desk-clip)');
    } else {
      this.neneClipWrap.removeAttribute('clip-path');
    }

    const hasScarf = this.outfit?.neck === 'scarf';
    const hasOuter = Boolean(resolveOuterwear(this.outfit)) || Boolean(this.outfit?.blanket);
    const wearsHeadphones =
      ['thinking', 'coding', 'running', 'analyzing', 'browsing', 'delegating'].includes(s) ||
      Boolean(this.outfit?.headphones);
    this.headphonesOn.setAttribute('visibility', wearsHeadphones ? 'visible' : 'hidden');
    this.headphonesNeck.setAttribute('visibility', !wearsHeadphones && !hasScarf && !hasOuter ? 'visible' : 'hidden');

    const faceItem = resolveFaceAccessory(this.outfit);
    const equipHalf = faceItem === 'glasses-half';
    const equipGlasses = faceItem === 'glasses-round';
    const wearsRound = !equipHalf && (equipGlasses || s === 'reading' || s === 'analyzing');
    this.glassesHalf?.setAttribute('visibility', equipHalf ? 'visible' : 'hidden');
    this.glassesGroup.setAttribute('visibility', wearsRound ? 'visible' : 'hidden');
    const glColor = equipGlasses ? ACCESSORY_PALETTES['glasses-round'].frame : '#C89E60';
    for (const gs of this.glassesStrokes) gs.setAttribute('stroke', glColor);

    const propKey = this.resolvePropKey(s);
    for (let i = 0; i < this.propGroupEntries.length; i++) {
      const [k, el] = this.propGroupEntries[i];
      el.setAttribute('visibility', k === propKey ? 'visible' : 'hidden');
    }

    const happyOverride = isReacting && (this.reactionKind === 'pet' || this.reactionKind === 'snack');
    const isBlinking = now < this.blinkUntil;
    const intoBlink = now - this.blinkStartAt;
    const leftInBlink = this.blinkUntil - now;

    let eyeMode: 'default' | 'blink-half' | 'blink' | 'happy' | 'error' | 'sleep' = 'default';
    if (happyOverride || s === 'celebrating') eyeMode = 'happy';
    else if (s === 'error') eyeMode = 'error';
    else if (s === 'sleeping') eyeMode = 'sleep';
    else if (isBlinking) eyeMode = intoBlink < 45 || leftInBlink < 45 ? 'blink-half' : 'blink';

    this.eyesDefault.setAttribute('visibility', eyeMode === 'default' ? 'visible' : 'hidden');
    this.eyesBlinkHalf.setAttribute('visibility', eyeMode === 'blink-half' ? 'visible' : 'hidden');
    this.eyesBlink.setAttribute('visibility', eyeMode === 'blink' ? 'visible' : 'hidden');
    this.eyesHappy.setAttribute('visibility', eyeMode === 'happy' ? 'visible' : 'hidden');
    this.eyesError.setAttribute('visibility', eyeMode === 'error' ? 'visible' : 'hidden');
    this.eyesSleep.setAttribute('visibility', eyeMode === 'sleep' ? 'visible' : 'hidden');

    if (happyOverride || s === 'celebrating') {
      this.mouthPath.setAttribute('d', 'M153 133 Q160 142 167 133');
      this.blushGroup.setAttribute('opacity', '0.92');
    } else if (s === 'error') {
      this.mouthPath.setAttribute('d', 'M153 137 Q156 133 160 136 Q164 139 167 135');
      this.blushGroup.setAttribute('opacity', '0.88');
    } else if (s === 'thinking') {
      this.mouthPath.setAttribute('d', 'M156 135 Q160 134 164 136');
      this.blushGroup.setAttribute('opacity', '0.52');
    } else if (s === 'coding' || s === 'running') {
      this.mouthPath.setAttribute('d', 'M155 135 Q160 137 165 135');
      this.blushGroup.setAttribute('opacity', '0.58');
    } else if (s === 'sleeping') {
      this.mouthPath.setAttribute('d', 'M157 135 Q160 138 163 135');
      this.blushGroup.setAttribute('opacity', '0.72');
    } else {
      this.mouthPath.setAttribute('d', 'M154 134 Q160 139 166 134');
      this.blushGroup.setAttribute('opacity', '0.65');
    }

    const pose = MUKA_POSES[s] || MUKA_POSES.idle;
    const mukaHappy = isReacting && (this.reactionKind === 'muka' || this.reactionKind === 'snack');
    const mExpr = mukaHappy ? 'cheer' : pose.expr;
    this.mukaFaceDefault.setAttribute(
      'visibility',
      mExpr === 'happy' || mExpr === 'curious' || mExpr === 'focused' ? 'visible' : 'hidden'
    );
    this.mukaFaceHappy.setAttribute('visibility', mExpr === 'cheer' ? 'visible' : 'hidden');
    this.mukaFaceDizzy.setAttribute('visibility', mExpr === 'dizzy' ? 'visible' : 'hidden');
    this.mukaFaceSleep.setAttribute('visibility', mExpr === 'sleep' ? 'visible' : 'hidden');
    this.mukaWrench.setAttribute('visibility', pose.holdWrench ? 'visible' : 'hidden');
  }

  private burst(kind: Particle['kind'], svgX: number, svgY: number, count: number) {
    const cx = (svgX / 320) * this.canvasW;
    const cy = (svgY / 250) * this.canvasH;
    const palette = ['#D9A45B', '#C97A5C', '#7EA88C', '#E9DEC9'];

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const speed = kind === 'confetti' ? 40 + Math.random() * 55 : 22 + Math.random() * 34;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 16,
        y: cy + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'heart' || kind === 'confetti' ? 28 : 14),
        life: 0,
        maxLife: kind === 'confetti' ? 1.4 + Math.random() * 0.6 : 0.95 + Math.random() * 0.45,
        size: kind === 'heart' ? 8 + Math.random() * 4 : 4 + Math.random() * 3,
        color:
          kind === 'heart'
            ? '#D97B76'
            : kind === 'sweat'
              ? '#8CA8C8'
              : palette[i % palette.length],
        kind,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 6,
      });
    }
    if (this.particles.length > 80) {
      this.particles.splice(0, this.particles.length - 80);
    }
  }

  private spawnAmbient(now: number) {
    if (this.quietMode) return;
    const interval =
      this.state === 'coding'
        ? 230
        : this.state === 'running'
          ? 280
          : this.state === 'celebrating'
            ? 240
            : this.state === 'sleeping'
              ? 1250
              : this.state === 'error'
                ? 520
                : 680;
    if (now - this.lastSpawn < interval) return;
    this.lastSpawn = now;

    const toX = (sx: number) => (sx / 320) * this.canvasW;
    const toY = (sy: number) => (sy / 250) * this.canvasH;

    if (this.state === 'idle') {
      this.particles.push({
        x: toX(156 + Math.random() * 10),
        y: toY(184),
        vx: (Math.random() - 0.5) * 6,
        vy: -16 - Math.random() * 8,
        life: 0,
        maxLife: 1.7,
        size: 5 + Math.random() * 4,
        color: 'rgba(233, 222, 201, 0.36)',
        kind: 'steam',
      });
    } else if (this.state === 'thinking') {
      const glyphs = ['?', '…', '·'];
      this.particles.push({
        x: toX(202 + Math.random() * 24),
        y: toY(72 + Math.random() * 14),
        vx: 4 + Math.random() * 6,
        vy: -14 - Math.random() * 6,
        life: 0,
        maxLife: 1.5,
        size: 12,
        color: '#9BB1D0',
        kind: 'glyph',
        text: glyphs[Math.floor(Math.random() * glyphs.length)],
      });
    } else if (this.state === 'coding') {
      const glyphs = this.propHint === 'notebook-pen' ? ['✦', '¶', '—', '♪'] : ['{ }', '=>', '//', '01', 'fn', '[]'];
      this.particles.push({
        x: toX(118 + Math.random() * 84),
        y: toY(194),
        vx: (Math.random() - 0.5) * 14,
        vy: -24 - Math.random() * 14,
        life: 0,
        maxLife: 1.15,
        size: 10,
        color: Math.random() > 0.45 ? '#D9A45B' : '#C97A5C',
        kind: 'glyph',
        text: glyphs[Math.floor(Math.random() * glyphs.length)],
      });
    } else if (this.state === 'running') {
      const glyphs = ['>_', '●', '0x', 'ok'];
      this.particles.push({
        x: toX(126 + Math.random() * 68),
        y: toY(176),
        vx: (Math.random() - 0.5) * 10,
        vy: -20 - Math.random() * 12,
        life: 0,
        maxLife: 1.1,
        size: 10,
        color: '#7EA88C',
        kind: 'glyph',
        text: glyphs[Math.floor(Math.random() * glyphs.length)],
      });
    } else if (this.state === 'reading') {
      this.particles.push({
        x: toX(130 + Math.random() * 60),
        y: toY(176),
        vx: (Math.random() - 0.5) * 8,
        vy: -14 - Math.random() * 8,
        life: 0,
        maxLife: 1.4,
        size: 3,
        color: '#D9A45B',
        kind: 'dot',
      });
    } else if (this.state === 'analyzing' || this.state === 'browsing' || this.state === 'delegating') {
      this.particles.push({
        x: toX(187),
        y: toY(153),
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1.1,
        size: 12,
        color: this.state === 'delegating' ? '#B096C2' : '#D9A45B',
        kind: 'ring',
      });
    } else if (this.state === 'error') {
      this.particles.push({
        x: toX(198 + Math.random() * 10),
        y: toY(88),
        vx: 10,
        vy: 18,
        life: 0,
        maxLife: 0.85,
        size: 6,
        color: '#8CA8C8',
        kind: 'sweat',
      });
    } else if (this.state === 'celebrating') {
      const colors = ['#D9A45B', '#C97A5C', '#7EA88C', '#E9DEC9'];
      this.particles.push({
        x: toX(80 + Math.random() * 160),
        y: toY(42 + Math.random() * 35),
        vx: (Math.random() - 0.5) * 20,
        vy: 16 + Math.random() * 18,
        life: 0,
        maxLife: 1.7,
        size: 4.5,
        color: colors[Math.floor(Math.random() * colors.length)],
        kind: 'confetti',
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 5,
      });
    } else if (this.state === 'sleeping') {
      this.particles.push({
        x: toX(188 + Math.random() * 14),
        y: toY(118),
        vx: 7 + Math.random() * 4,
        vy: -15,
        life: 0,
        maxLife: 2.2,
        size: 11 + Math.random() * 4,
        color: '#959CB2',
        kind: 'zzz',
        text: Math.random() > 0.45 ? 'z' : 'Z',
      });
    }
  }

  private loop = (now: number) => {
    if (this.destroyed || (typeof document !== 'undefined' && document.hidden)) {
      this.rafId = 0;
      return;
    }
    const rawDt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    // Throttle calm idle/sleeping frames to ~24fps to cut SVG DOM work while keeping active states 60fps.
    const isCalm =
      (this.state === 'idle' || this.state === 'sleeping') &&
      now >= this.reactionUntil &&
      Math.abs(this.squish) < 0.005 &&
      this.mukaBounce <= 0 &&
      this.blinkUntil === 0;
    this.idleAccum += rawDt;
    if (isCalm && this.idleAccum < 1 / 24) {
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }
    const dt = Math.min(0.08, this.idleAccum);
    this.idleAccum = 0;
    const t = now / 1000;

    if (now >= this.nextBlinkAt) {
      this.blinkStartAt = now;
      this.blinkUntil = now + 160;
      this.nextBlinkAt = now + 2600 + Math.random() * 2800;
      this.applyStateVisuals();
    } else if (this.blinkUntil > 0) {
      if (now >= this.blinkUntil) {
        this.blinkUntil = 0;
        this.applyStateVisuals();
      } else {
        this.applyStateVisuals();
      }
    }

    if (this.reactionUntil > 0 && now >= this.reactionUntil) {
      this.reactionUntil = 0;
      this.reactionKind = null;
      this.applyStateVisuals();
    }

    const springK = 140;
    const damping = 12;
    this.squishVel += (-springK * this.squish - damping * this.squishVel) * dt;
    this.squish += this.squishVel * dt;
    this.mukaBounce = Math.max(0, this.mukaBounce - dt * 2.4);

    this.updateNeneRig(t, dt);
    this.updateMukaRig(t, dt);
    this.spawnAmbient(now);
    this.renderParticles(dt);

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updateNeneRig(t: number, dt: number) {
    const s = this.state;
    const breatheFreq = s === 'sleeping' ? 1.3 : s === 'coding' || s === 'running' ? 3.2 : 2.1;
    this.breathePhase += dt * breatheFreq;
    const breatheAmp = s === 'sleeping' ? 2.6 : 1.7;
    const bobY =
      s === 'celebrating'
        ? -Math.abs(Math.sin(t * 5.2)) * 6.5
        : s === 'error'
          ? Math.sin(t * 28) * 1.1
          : Math.sin(this.breathePhase) * breatheAmp;

    const sx = 1 + this.squish;
    const sy = 1 - this.squish * 0.85;
    const sleepOffsetY = s === 'sleeping' ? 22 : 0;
    this.lastBodyBobY = bobY + sleepOffsetY;

    this.neneRoot.setAttribute(
      'transform',
      `translate(160 ${(216 + bobY + sleepOffsetY).toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-160 -216)`
    );

    let headRot = Math.sin(t * 1.1) * 1.6 + Math.sin(t * 0.45) * 0.9;
    let headY = 0;
    if (s === 'thinking') headRot = -7.5 + Math.sin(t * 1.4) * 1.8;
    else if (s === 'reading') {
      headRot = 2.5;
      headY = 4;
    } else if (s === 'analyzing' || s === 'browsing') headRot = 5.5 + Math.sin(t * 1.8) * 1.5;
    else if (s === 'error') headRot = Math.sin(t * 20) * 2.8;
    else if (s === 'celebrating') headRot = Math.sin(t * 5.2) * 4.5;
    else if (s === 'sleeping') {
      headRot = -9;
      headY = 18 + Math.sin(t * 1.3) * 1.6;
    }

    this.lastHeadBobY = headY;
    this.lastHeadRotDeg = headRot;

    this.headGroup.setAttribute(
      'transform',
      `translate(160 ${(146 + headY).toFixed(1)}) rotate(${headRot.toFixed(2)}) translate(-160 -146)`
    );

    this.hairBack.setAttribute(
      'transform',
      `translate(160 110) rotate(${(headRot * 0.45).toFixed(2)}) translate(-160 -110)`
    );

    let px = 0;
    let py = 0;
    if (s === 'thinking') {
      px = 1.6;
      py = -1.8;
    } else if (s === 'reading') {
      px = Math.sin(t * 2.8) * 2.4;
      py = 1.8;
    } else if (s === 'coding' || s === 'running') {
      px = Math.sin(t * 4.2) * 0.9;
      py = 1.4;
    } else if (s === 'analyzing' || s === 'browsing') {
      px = 2.2;
      py = 0.2;
    }
    this.pupilsGroup.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);

    if (s === 'coding' && this.propHint !== 'notebook-pen') {
      const burst = 0.55 + 0.45 * Math.sin(t * 2.7 + Math.sin(t * 1.1));
      const yl = Math.sin(t * 17) * 2.5 * burst;
      const yr = Math.sin(t * 17 + Math.PI * 0.92) * 2.5 * burst;
      this.handTypeL?.setAttribute('transform', `translate(0 ${yl.toFixed(2)})`);
      this.handTypeR?.setAttribute('transform', `translate(0 ${yr.toFixed(2)})`);
    }
    if (this.outfit?.desk === 'desk-vinyl' && this.deskVinylDisc) {
      this.vinylAngle = (this.vinylAngle + dt * 110) % 360;
      this.deskVinylDisc.setAttribute('transform', `rotate(${this.vinylAngle.toFixed(1)})`);
    }
  }

  private updateMukaRig(t: number, dt: number) {
    const pose = MUKA_POSES[this.state] || MUKA_POSES.idle;
    const lerp = Math.min(1, dt * 8.5);
    const bounceLift = Math.sin(this.mukaBounce * Math.PI) * -9;
    this.mukaWavePhase += dt * pose.waveFreq;
    this.mukaLegPhase += dt * pose.legSpeed;

    const rideHead = this.state === 'thinking';
    const rad = (this.lastHeadRotDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);

    for (let i = 0; i < 7; i++) {
      let [tx, ty] = pose.pts[i];
      if (rideHead) {
        const dx = tx - 160;
        const dy = ty - 146;
        tx = 160 + dx * cosR - dy * sinR;
        ty = 146 + dx * sinR + dy * cosR + this.lastHeadBobY + this.lastBodyBobY;
      }
      this.curPts[i][0] += (tx - this.curPts[i][0]) * lerp;
      this.curPts[i][1] += (ty - this.curPts[i][1]) * lerp;

      const phase = this.mukaWavePhase - i * 0.65;
      const wx = this.state === 'celebrating' ? Math.sin(phase) * pose.waveAmp : 0;
      const wy = Math.sin(phase) * pose.waveAmp + (i === 0 ? bounceLift : bounceLift * 0.45);
      this.animPtsBuf[i][0] = this.curPts[i][0] + wx;
      this.animPtsBuf[i][1] = this.curPts[i][1] + wy;
    }

    const segLen = this.state === 'error' || this.state === 'sleeping' ? 5.2 : 8.2;
    for (let idx = 0; idx < 6; idx++) {
      const ptIdx = 6 - idx;
      const [x, y] = this.animPtsBuf[ptIdx];
      const [nx, ny] = this.animPtsBuf[ptIdx - 1];
      const angle = Math.atan2(ny - y, nx - x);
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const perpX = -sinA;
      const perpY = cosA;
      const r = 9.4 - (ptIdx - 1) * 0.45;

      const seg = this.mukaSegs[idx];
      seg.setAttribute('cx', x.toFixed(1));
      seg.setAttribute('cy', y.toFixed(1));

      const stripe = this.mukaStripes[idx];
      const sx1 = x - cosA * 2.5 - perpX * 3.5;
      const sy1 = y - sinA * 2.5 - perpY * 3.5;
      const sx2 = x + cosA * 2.5 - perpX * 3.5;
      const sy2 = y + sinA * 2.5 - perpY * 3.5;
      stripe.setAttribute(
        'd',
        `M${sx1.toFixed(1)} ${sy1.toFixed(1)} Q${(x - perpX * 5).toFixed(1)} ${(y - perpY * 5).toFixed(1)} ${sx2.toFixed(1)} ${sy2.toFixed(1)}`
      );

      // 2-segment bent legs (hip -> knee -> foot)
      const swing = Math.sin(this.mukaLegPhase - ptIdx * 0.9) * 3.2;
      const hipLX = x + perpX * (r * 0.65);
      const hipLY = y + perpY * (r * 0.65);
      const kneeLX = hipLX + perpX * (segLen * 0.6) + cosA * (swing * 0.7 + 1.5);
      const kneeLY = hipLY + perpY * (segLen * 0.6) + sinA * (swing * 0.7 + 1.5);
      const footLX = kneeLX + perpX * (segLen * 0.55) + cosA * (swing - 1.3);
      const footLY = kneeLY + perpY * (segLen * 0.55) + sinA * (swing - 1.3);
      this.mukaLegs[idx * 2].setAttribute(
        'd',
        `M${hipLX.toFixed(1)} ${hipLY.toFixed(1)} L${kneeLX.toFixed(1)} ${kneeLY.toFixed(1)} L${footLX.toFixed(1)} ${footLY.toFixed(1)}`
      );

      const hipRX = x - perpX * (r * 0.65);
      const hipRY = y - perpY * (r * 0.65);
      const kneeRX = hipRX - perpX * (segLen * 0.6) - cosA * (swing * 0.7 - 1.5);
      const kneeRY = hipRY - perpY * (segLen * 0.6) - sinA * (swing * 0.7 - 1.5);
      const footRX = kneeRX - perpX * (segLen * 0.55) - cosA * (swing + 1.3);
      const footRY = kneeRY - perpY * (segLen * 0.55) - sinA * (swing + 1.3);
      this.mukaLegs[idx * 2 + 1].setAttribute(
        'd',
        `M${hipRX.toFixed(1)} ${hipRY.toFixed(1)} L${kneeRX.toFixed(1)} ${kneeRY.toFixed(1)} L${footRX.toFixed(1)} ${footRY.toFixed(1)}`
      );

      if (ptIdx === 6) {
        const tailBackX = x - cosA * 6;
        const tailBackY = y - sinA * 6;
        const c1x = tailBackX - cosA * 5 + perpX * 4;
        const c1y = tailBackY - sinA * 5 + perpY * 4;
        const c2x = tailBackX - cosA * 5 - perpX * 4;
        const c2y = tailBackY - sinA * 5 - perpY * 4;
        this.mukaCerci.setAttribute(
          'd',
          `M${tailBackX.toFixed(1)} ${tailBackY.toFixed(1)} L${c1x.toFixed(1)} ${c1y.toFixed(1)} M${tailBackX.toFixed(1)} ${tailBackY.toFixed(1)} L${c2x.toFixed(1)} ${c2y.toFixed(1)}`
        );
      }
    }

    const [hx, hy] = this.animPtsBuf[0];
    const headTilt =
      Math.sin(t * 2.4) * 5 +
      (rideHead ? this.lastHeadRotDeg * 0.5 : 0) +
      (this.mukaBounce > 0 ? Math.sin(t * 24) * 10 : 0);
    this.mukaHead.setAttribute(
      'transform',
      `translate(${hx.toFixed(1)} ${hy.toFixed(1)}) rotate(${headTilt.toFixed(1)})`
    );

    const antWiggle = Math.sin(t * (pose.waveFreq * 1.4)) * 2.6;
    const lx = -11 + antWiggle;
    const ly = -16 - Math.abs(antWiggle) * 0.4;
    const rx = 11 - antWiggle;
    const ry = -16 - Math.abs(antWiggle) * 0.4;
    this.mukaAntL.setAttribute('d', `M-4 -8 C-7 -15, ${lx.toFixed(1)} ${(ly - 1).toFixed(1)}, ${lx.toFixed(1)} ${ly.toFixed(1)}`);
    this.mukaTipL.setAttribute('cx', lx.toFixed(1));
    this.mukaTipL.setAttribute('cy', ly.toFixed(1));
    this.mukaAntR.setAttribute('d', `M4 -8 C7 -15, ${rx.toFixed(1)} ${(ry - 1).toFixed(1)}, ${rx.toFixed(1)} ${ry.toFixed(1)}`);
    this.mukaTipR.setAttribute('cx', rx.toFixed(1));
    this.mukaTipR.setAttribute('cy', ry.toFixed(1));
  }

  private renderParticles(dt: number) {
    if (this.particles.length === 0) {
      if (this.canvasDirty) {
        this.ctx.clearRect(0, 0, this.canvasW, this.canvasH);
        this.canvasDirty = false;
      }
      return;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvasW, this.canvasH);
    this.canvasDirty = true;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      const progress = p.life / p.maxLife;
      const alpha = progress < 0.15 ? progress / 0.15 : 1 - (progress - 0.15) / 0.85;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confetti') p.vy += 45 * dt;
      if (p.kind === 'sweat') p.vy += 90 * dt;
      if (p.rot !== undefined && p.vrot !== undefined) p.rot += p.vrot * dt;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

      if (p.kind === 'steam') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x + Math.sin(progress * 5) * 4, p.y, p.size * (0.7 + progress * 0.8), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'dot') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'glyph' || p.kind === 'zzz') {
        ctx.fillStyle = p.color;
        ctx.font = `600 ${Math.round(p.size)}px 'JetBrains Mono', ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(p.text || '', p.x, p.y);
      } else if (p.kind === 'heart') {
        ctx.translate(p.x, p.y);
        ctx.fillStyle = p.color;
        const s = p.size * 0.45;
        ctx.beginPath();
        ctx.moveTo(0, s);
        ctx.bezierCurveTo(-s * 1.4, -s * 0.2, -s * 0.8, -s * 1.5, 0, -s * 0.4);
        ctx.bezierCurveTo(s * 0.8, -s * 1.5, s * 1.4, -s * 0.2, 0, s);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.translate(p.x, p.y);
        ctx.fillStyle = p.color;
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(0, 0, s, 0);
        ctx.quadraticCurveTo(0, 0, 0, s);
        ctx.quadraticCurveTo(0, 0, -s, 0);
        ctx.quadraticCurveTo(0, 0, 0, -s);
        ctx.fill();
      } else if (p.kind === 'sweat') {
        ctx.translate(p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.quadraticCurveTo(p.size * 0.8, 0, 0, p.size * 0.8);
        ctx.quadraticCurveTo(-p.size * 0.8, 0, 0, -p.size);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.7, -p.size * 0.4, p.size * 1.4, p.size * 0.8);
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size + progress * 24, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  public destroy() {
    this.destroyed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    window.removeEventListener('resize', this.onResize);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }
}

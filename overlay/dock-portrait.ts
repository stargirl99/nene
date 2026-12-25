import { resolveHoodiePalette } from '../ui-shared/wardrobe-palettes.mjs';
import { resolveMukaSkinPalette } from './render/types.ts';

export interface DockPortraitOutfit {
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

export interface DockPortraitHandle {
  setState(state: string): void;
  setOutfit(outfit?: DockPortraitOutfit | null): void;
  destroy(): void;
}

const ACTIVE_HP_STATES = new Set([
  'thinking',
  'coding',
  'running',
  'analyzing',
  'browsing',
  'delegating',
]);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function mountDockPortrait(container: HTMLElement): DockPortraitHandle {
  container.innerHTML = `
    <svg viewBox="0 0 130 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="dk-hair" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#363B50"/>
          <stop offset="100%" stop-color="#1A1D29"/>
        </linearGradient>
        <linearGradient id="dk-hoodie" x1="0" y1="0" x2="0" y2="1">
          <stop id="dk-hoodie-top" offset="0%" stop-color="#3A3E50"/>
          <stop id="dk-hoodie-bot" offset="100%" stop-color="#262A38"/>
        </linearGradient>
        <linearGradient id="dk-iris" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#76492B"/>
          <stop offset="55%" stop-color="#C98A49"/>
          <stop offset="100%" stop-color="#E7B973"/>
        </linearGradient>
      </defs>
      <g id="dk-root">
        <g id="dk-breathe">
          <!-- Back hair -->
          <path d="M31 54 C25 76, 26 98, 36 108 C47 113, 83 113, 94 108 C104 98, 105 76, 99 54 C94 24, 36 24, 31 54 Z"
                fill="url(#dk-hair)" stroke="#141620" stroke-width="2.3"/>
          <!-- Hoodie torso -->
          <path id="dk-hoodie-base" d="M40 94 C31 102, 28 122, 32 136 L98 136 C102 122, 99 102, 90 94 C80 89, 50 89, 40 94 Z"
                fill="url(#dk-hoodie)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
          <!-- Winter coat layer -->
          <g id="dk-outfit-coat" visibility="hidden">
            <path d="M36 93 C26 102, 24 123, 28 138 L102 138 C106 123, 104 102, 94 93 C82 88, 48 88, 36 93 Z"
                  fill="#4B3A3F" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M29 134 Q65 139 101 134" fill="none" stroke="#EAE0D0" stroke-width="3.2" stroke-linecap="round"/>
            <line x1="65" y1="97" x2="65" y2="134" stroke="#261D20" stroke-width="1.4"/>
          </g>
          <!-- Night-owl shoulder blanket -->
          <g id="dk-outfit-blanket" visibility="hidden">
            <path d="M32 94 C24 105, 25 123, 33 132 Q65 139 97 132 C105 123, 106 105, 98 94 Q81 102 65 102 Q49 102 32 94 Z"
                  fill="#3C445C" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M34 127 Q65 134 96 127" fill="none" stroke="#D9A45B" stroke-width="2.0" stroke-linecap="round"/>
          </g>
          <!-- Inner cream tee & hood collar -->
          <path d="M56 93 Q65 103 74 93 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.4"/>
          <path id="dk-hood-collar" d="M43 95 Q54 106 65 104 Q76 106 87 95 C84 89, 46 89, 43 95 Z"
                fill="#2F3343" stroke="#141620" stroke-width="1.5"/>
          <!-- Scarf accessory -->
          <g id="dk-outfit-scarf" visibility="hidden">
            <path d="M41 92 Q65 105 89 92 C91 101, 84 108, 65 108 C46 108, 39 101, 41 92 Z"
                  fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M74 102 L83 103 L80 123 L72 121 Z" fill="#C98E45" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
          </g>
          <!-- Neck-resting headphones (shown when not locked in) -->
          <g id="dk-hp-neck">
            <path d="M46 97 Q65 109 84 97" fill="none" stroke="#484D60" stroke-width="3.5" stroke-linecap="round"/>
            <rect x="41" y="94" width="8.5" height="12.5" rx="3.8" fill="#3B3F50" stroke="#141620" stroke-width="1.7"/>
            <rect x="80.5" y="94" width="8.5" height="12.5" rx="3.8" fill="#3B3F50" stroke="#141620" stroke-width="1.7"/>
          </g>
          <!-- Over-ear headphones -->
          <g id="dk-hp-on" visibility="hidden">
            <path d="M28 56 C28 18, 102 18, 102 56" fill="none" stroke="#3F4457" stroke-width="5.5" stroke-linecap="round"/>
            <rect x="20" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.1"/>
            <rect x="99" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.1"/>
            <rect x="23" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
            <rect x="103.5" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
          </g>
          <!-- Face silhouette + forehead bang shadow -->
          <path d="M34 54 C34 30, 96 30, 96 54 C96 76, 87 90, 65 91 C43 90, 34 76, 34 54 Z"
                fill="#FDECE1" stroke="#141620" stroke-width="2.3"/>
          <path d="M38 52 Q65 57 92 52 L90 42 Q65 35 40 42 Z" fill="#F0D1C0" opacity="0.5"/>
          <g id="dk-blush" opacity="0.65">
            <ellipse cx="45" cy="73" rx="6.5" ry="3.2" fill="#DF887C"/>
            <ellipse cx="85" cy="73" rx="6.5" ry="3.2" fill="#DF887C"/>
          </g>
          <!-- Eyes -->
          <g id="dk-eyes-default">
            <ellipse cx="51" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
            <ellipse cx="79" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
            <ellipse cx="51.4" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
            <ellipse cx="51.4" cy="63.4" rx="3" ry="3.6" fill="#231917"/>
            <circle cx="49" cy="60.4" r="2" fill="#FFF"/>
            <circle cx="53.6" cy="66.5" r="1.0" fill="#FFF4DE"/>
            <ellipse cx="78.6" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
            <ellipse cx="78.6" cy="63.4" rx="3" ry="3.6" fill="#231917"/>
            <circle cx="76" cy="60.4" r="2" fill="#FFF"/>
            <circle cx="80.6" cy="66.5" r="1.0" fill="#FFF4DE"/>
            <path d="M42 60 Q51 52 59 59" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
            <path d="M71 59 Q79 52 88 60" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
            <path d="M46 71 Q51 72.5 56 71" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
            <path d="M74 71 Q79 72.5 84 71" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
          </g>
          <g id="dk-eyes-blink" visibility="hidden">
            <path d="M44 64 Q51 67 58 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
            <path d="M72 64 Q79 67 86 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
          </g>
          <g id="dk-eyes-happy" visibility="hidden">
            <path d="M44 65 Q51 56 58 65" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
            <path d="M72 65 Q79 56 86 65" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
          </g>
          <g id="dk-eyes-error" visibility="hidden">
            <path d="M45 59 L56 64 L45 69" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M85 59 L74 64 L85 69" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
          <g id="dk-eyes-sleep" visibility="hidden">
            <path d="M44 64 Q51 70 58 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
            <path d="M72 64 Q79 70 86 64" fill="none" stroke="#181620" stroke-width="2.3" stroke-linecap="round"/>
          </g>
          <g id="dk-glasses" visibility="hidden">
            <circle cx="51" cy="64" r="10.2" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
            <circle cx="79" cy="64" r="10.2" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
            <path d="M61.2 63 Q65 61 68.8 63" fill="none" stroke="#C89E60" stroke-width="1.4"/>
          </g>
          <!-- Nose dot & reactive mouth -->
          <circle cx="65" cy="70.5" r="0.8" fill="#BA8E7B"/>
          <path id="dk-mouth" d="M60 78 Q65 82 70 78" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>
          <!-- Front bangs, side framing locks, ahoge, and double sheen -->
          <path d="M29 59 C27 24, 47 15, 65 15 C83 15, 103 24, 101 59 C97 46, 89 38, 80 36 C75 48, 72 54, 69 55 C67 46, 65 39, 63 35 C60 47, 57 54, 52 56 C50 47, 48 40, 44 37 C38 45, 34 52, 30 58 Z"
                fill="url(#dk-hair)" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M34 49 C28 65, 30 83, 37 93 C40 82, 40 67, 40 54 Z" fill="url(#dk-hair)" stroke="#141620" stroke-width="1.8"/>
          <path d="M96 49 C102 65, 100 83, 93 93 C90 82, 90 67, 90 54 Z" fill="url(#dk-hair)" stroke="#141620" stroke-width="1.8"/>
          <path id="dk-ahoge" d="M64 16 C62 6, 71 3, 75 8 C70 9, 68 12, 67 16" fill="url(#dk-hair)" stroke="#141620" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M42 33 Q54 29 62 32" fill="none" stroke="#59607D" stroke-width="2.0" stroke-linecap="round" opacity="0.65"/>
          <path d="M69 32 Q79 30 87 35" fill="none" stroke="#59607D" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>
          <!-- Default hairpin / star-pin swap -->
          <g id="dk-hairpin-default" transform="rotate(-14 84 41)">
            <rect x="78" y="39" width="11" height="2.4" rx="1.2" fill="#D9A45B" stroke="#181620" stroke-width="0.9"/>
            <rect x="80" y="43" width="9" height="2" rx="1" fill="#C97A5C" stroke="#181620" stroke-width="0.9"/>
          </g>
          <g id="dk-outfit-star-pin" visibility="hidden" transform="translate(84 41)">
            <polygon points="0,-6.5 1.9,-2 6.8,-2 2.9,1 4.3,5.6 0,2.9 -4.3,5.6 -2.9,1 -6.8,-2 -1.9,-2"
                     fill="#E7B973" stroke="#141620" stroke-width="1.3" stroke-linejoin="round"/>
          </g>
          <!-- Cat ears -->
          <g id="dk-outfit-cat-ears" visibility="hidden">
            <path d="M36 31 L30 10 L49 22 Z" fill="#35394A" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
            <path d="M37 27 L34 16 L45 23 Z" fill="#D9A45B"/>
            <path d="M94 31 L100 10 L81 22 Z" fill="#35394A" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
            <path d="M93 27 L96 16 L85 23 Z" fill="#D9A45B"/>
          </g>
          <!-- Beanie -->
          <g id="dk-outfit-beanie" visibility="hidden">
            <path d="M29 42 C30 16, 47 10, 65 10 C83 10, 100 16, 101 42 Z"
                  fill="#C47B5E" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <rect x="27" y="36" width="76" height="10" rx="5" fill="#D9A45B" stroke="#141620" stroke-width="1.9"/>
          </g>
        </g>

        <!-- Expressive mini Muka with tiny legs, dorsal stripes, blush, and reactive faces -->
        <g id="dk-muka" transform="translate(96, 122)">
          <!-- Tiny legs -->
          <path id="dk-muka-legs" d="M13 10 L15 14 M17 9 L20 13 M5 11 L7 15 M9 11 L11 15 M-2 9 L0 13"
                fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <!-- Body segments + dorsal stripes + gloss -->
          <circle id="dk-muka-seg-dark" cx="14" cy="4" r="6" fill="#6F4634" stroke="#141620" stroke-width="1.6"/>
          <path id="dk-muka-stripe-1" d="M11 0 Q14 -2 17 0" fill="none" stroke="#E2AE68" stroke-width="1.4" stroke-linecap="round"/>
          <circle id="dk-muka-seg-body" cx="6" cy="5" r="7" fill="#7F513D" stroke="#141620" stroke-width="1.6"/>
          <path id="dk-muka-stripe-2" d="M3 0.5 Q6 -1.5 9 0.5" fill="none" stroke="#E2AE68" stroke-width="1.5" stroke-linecap="round"/>
          <ellipse cx="5" cy="1.8" rx="1.8" ry="0.9" fill="#FFF4DE" opacity="0.52"/>
          <!-- Head + antennae with bobbles -->
          <path id="dk-muka-ant-l" d="M-5 -5 Q-8 -11 -11 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <circle id="dk-muka-tip-l" cx="-11" cy="-10" r="1.6" fill="#E8B973"/>
          <path id="dk-muka-ant-r" d="M0 -5 Q3 -11 6 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <circle id="dk-muka-tip-r" cx="6" cy="-10" r="1.6" fill="#E8B973"/>
          <circle id="dk-muka-seg-head" cx="-3" cy="2" r="8" fill="#8C5B44" stroke="#141620" stroke-width="1.8"/>
          <ellipse cx="-5.4" cy="-2.2" rx="2.0" ry="1.0" fill="#FFF4DE" opacity="0.5"/>
          <!-- Muka blush -->
          <ellipse cx="-7.2" cy="4.2" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>
          <ellipse cx="1.2" cy="4.2" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>
          <!-- Muka reactive faces -->
          <g id="dk-mf-default">
            <circle cx="-5.5" cy="1.5" r="1.5" fill="#18151C"/>
            <circle cx="-6.0" cy="1.0" r="0.55" fill="#FFF7EB"/>
            <circle cx="-0.5" cy="1.5" r="1.5" fill="#18151C"/>
            <circle cx="-1.0" cy="1.0" r="0.55" fill="#FFF7EB"/>
            <path d="M-4.6 4.4 Q-3 5.8 -1.4 4.4" fill="none" stroke="#F4DFC8" stroke-width="1.2" stroke-linecap="round"/>
          </g>
          <g id="dk-mf-happy" visibility="hidden">
            <path d="M-7.2 1.8 Q-5.5 -0.4 -3.8 1.8" fill="none" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>
            <path d="M-2.2 1.8 Q-0.5 -0.4 1.2 1.8" fill="none" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>
            <path d="M-4.8 4.4 Q-3 6.2 -1.2 4.4" fill="none" stroke="#FFF4DE" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="dk-mf-dizzy" visibility="hidden">
            <path d="M-6.8 0.4 L-4.2 3 M-4.2 0.4 L-6.8 3 M-1.8 0.4 L0.8 3 M0.8 0.4 L-1.8 3"
                  stroke="#FFF4DE" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="dk-mf-sleep" visibility="hidden">
            <path d="M-7 1.8 Q-5.5 3.4 -4 1.8" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>
            <path d="M-2 1.8 Q-0.5 3.4 1 1.8" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <!-- Muka bowtie -->
          <g id="dk-muka-bowtie" visibility="hidden" transform="translate(-3, 9.5)">
            <polygon points="0,0 -5,-2.8 -5,2.8" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/>
            <polygon points="0,0 5,-2.8 5,2.8" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/>
            <circle cx="0" cy="0" r="1.5" fill="#D9A45B" stroke="#16141A" stroke-width="0.8"/>
          </g>
        </g>
      </g>
    </svg>
  `;

  const svg = container.querySelector('svg') as SVGSVGElement;
  const breatheEl = svg.querySelector('#dk-breathe') as SVGGElement;
  const hpOn = svg.querySelector('#dk-hp-on') as SVGGElement;
  const hpNeck = svg.querySelector('#dk-hp-neck') as SVGGElement;
  const glasses = svg.querySelector('#dk-glasses') as SVGGElement;
  const eyesDefault = svg.querySelector('#dk-eyes-default') as SVGGElement;
  const eyesBlink = svg.querySelector('#dk-eyes-blink') as SVGGElement;
  const eyesHappy = svg.querySelector('#dk-eyes-happy') as SVGGElement;
  const eyesError = svg.querySelector('#dk-eyes-error') as SVGGElement;
  const eyesSleep = svg.querySelector('#dk-eyes-sleep') as SVGGElement;
  const mouth = svg.querySelector('#dk-mouth') as SVGPathElement;
  const blush = svg.querySelector('#dk-blush') as SVGGElement;
  const ahoge = svg.querySelector('#dk-ahoge') as SVGPathElement;
  const hoodieBase = svg.querySelector('#dk-hoodie-base') as SVGPathElement;
  const hoodieTop = svg.querySelector('#dk-hoodie-top') as SVGStopElement;
  const hoodieBot = svg.querySelector('#dk-hoodie-bot') as SVGStopElement;
  const hoodCollar = svg.querySelector('#dk-hood-collar') as SVGPathElement;
  const hairpinDefault = svg.querySelector('#dk-hairpin-default') as SVGGElement;
  const outfitScarf = svg.querySelector('#dk-outfit-scarf') as SVGGElement;
  const outfitCoat = svg.querySelector('#dk-outfit-coat') as SVGGElement;
  const outfitBlanket = svg.querySelector('#dk-outfit-blanket') as SVGGElement;
  const outfitCatEars = svg.querySelector('#dk-outfit-cat-ears') as SVGGElement;
  const outfitBeanie = svg.querySelector('#dk-outfit-beanie') as SVGGElement;
  const outfitStarPin = svg.querySelector('#dk-outfit-star-pin') as SVGGElement;
  const mukaBowtie = svg.querySelector('#dk-muka-bowtie') as SVGGElement;
  const mfDefault = svg.querySelector('#dk-mf-default') as SVGGElement;
  const mfHappy = svg.querySelector('#dk-mf-happy') as SVGGElement;
  const mfDizzy = svg.querySelector('#dk-mf-dizzy') as SVGGElement;
  const mfSleep = svg.querySelector('#dk-mf-sleep') as SVGGElement;

  let currentState = 'idle';
  let currentOutfit: DockPortraitOutfit | null = null;
  let blinking = false;
  let destroyed = false;
  let blinkInterval: ReturnType<typeof setInterval> | null = null;
  let blinkCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let breatheTimer: ReturnType<typeof setInterval> | null = null;
  let breatheStep = 0;

  function renderEyes(): void {
    const mode =
      currentState === 'celebrating'
        ? 'happy'
        : currentState === 'error'
          ? 'error'
          : currentState === 'sleeping'
            ? 'sleep'
            : blinking
              ? 'blink'
              : 'default';
    eyesDefault.setAttribute('visibility', mode === 'default' ? 'visible' : 'hidden');
    eyesBlink.setAttribute('visibility', mode === 'blink' ? 'visible' : 'hidden');
    eyesHappy.setAttribute('visibility', mode === 'happy' ? 'visible' : 'hidden');
    eyesError.setAttribute('visibility', mode === 'error' ? 'visible' : 'hidden');
    eyesSleep.setAttribute('visibility', mode === 'sleep' ? 'visible' : 'hidden');
  }

  function applyState(state: string): void {
    currentState = state || 'idle';
    const activeHp = ACTIVE_HP_STATES.has(currentState) || Boolean(currentOutfit?.headphones);
    hpOn.setAttribute('visibility', activeHp ? 'visible' : 'hidden');
    hpNeck.setAttribute('visibility', activeHp ? 'hidden' : 'visible');
    glasses.setAttribute(
      'visibility',
      currentState === 'reading' || currentState === 'analyzing' ? 'visible' : 'hidden'
    );

    renderEyes();

    if (currentState === 'celebrating') {
      mouth.setAttribute('d', 'M59 77 Q65 84 71 77');
      blush.setAttribute('opacity', '0.9');
    } else if (currentState === 'error') {
      mouth.setAttribute('d', 'M59 80 Q62 77 65 79 Q68 81 71 78');
      blush.setAttribute('opacity', '0.88');
    } else if (currentState === 'sleeping') {
      mouth.setAttribute('d', 'M62 78 Q65 81 68 78');
      blush.setAttribute('opacity', '0.72');
    } else if (currentState === 'thinking') {
      mouth.setAttribute('d', 'M62 79 Q65 78 68 80');
      blush.setAttribute('opacity', '0.54');
    } else if (currentState === 'coding' || currentState === 'running') {
      mouth.setAttribute('d', 'M61 79 Q65 81 69 79');
      blush.setAttribute('opacity', '0.6');
    } else {
      mouth.setAttribute('d', 'M60 78 Q65 82 70 78');
      blush.setAttribute('opacity', '0.65');
    }

    const mMode =
      currentState === 'celebrating'
        ? 'happy'
        : currentState === 'error'
          ? 'dizzy'
          : currentState === 'sleeping'
            ? 'sleep'
            : 'default';
    mfDefault.setAttribute('visibility', mMode === 'default' ? 'visible' : 'hidden');
    mfHappy.setAttribute('visibility', mMode === 'happy' ? 'visible' : 'hidden');
    mfDizzy.setAttribute('visibility', mMode === 'dizzy' ? 'visible' : 'hidden');
    mfSleep.setAttribute('visibility', mMode === 'sleep' ? 'visible' : 'hidden');
  }

  function applyOutfit(outfit?: DockPortraitOutfit | null): void {
    currentOutfit = outfit ?? null;
    const o = currentOutfit;
    const coatOn = Boolean(o?.coat || o?.neck === 'winter-coat');
    const beanieOn = o?.head === 'beanie';
    const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';

    outfitScarf.setAttribute('visibility', o?.neck === 'scarf' ? 'visible' : 'hidden');
    outfitCoat.setAttribute('visibility', coatOn ? 'visible' : 'hidden');
    hoodieBase.setAttribute('visibility', coatOn ? 'hidden' : 'visible');
    outfitBlanket.setAttribute('visibility', o?.blanket ? 'visible' : 'hidden');
    outfitCatEars.setAttribute('visibility', o?.head === 'cat-ears' ? 'visible' : 'hidden');
    outfitBeanie.setAttribute('visibility', beanieOn ? 'visible' : 'hidden');
    ahoge.setAttribute('visibility', beanieOn ? 'hidden' : 'visible');
    outfitStarPin.setAttribute('visibility', hasStarPin ? 'visible' : 'hidden');
    hairpinDefault.setAttribute('visibility', hasStarPin ? 'hidden' : 'visible');

    const pal = resolveHoodiePalette(o);
    hoodieTop.setAttribute('stop-color', pal.top);
    hoodieBot.setAttribute('stop-color', pal.bot);
    hoodCollar.setAttribute('fill', pal.collar);

    const hasBowtie = o?.muka === 'muka-bowtie' || o?.muka === 'bowtie';
    mukaBowtie.setAttribute('visibility', hasBowtie ? 'visible' : 'hidden');

    const mPal = resolveMukaSkinPalette(o);
    svg.querySelector('#dk-muka-seg-head')?.setAttribute('fill', mPal.head);
    svg.querySelector('#dk-muka-seg-body')?.setAttribute('fill', mPal.body);
    svg.querySelector('#dk-muka-seg-dark')?.setAttribute('fill', mPal.dark);
    svg.querySelector('#dk-muka-stripe-1')?.setAttribute('stroke', mPal.stripe);
    svg.querySelector('#dk-muka-stripe-2')?.setAttribute('stroke', mPal.stripe);
    svg.querySelector('#dk-muka-legs')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-ant-l')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-ant-r')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-tip-l')?.setAttribute('fill', mPal.tip);
    svg.querySelector('#dk-muka-tip-r')?.setAttribute('fill', mPal.tip);
    applyState(currentState);
  }

  function startTimers(): void {
    if (destroyed || prefersReducedMotion()) return;
    if (!blinkInterval) {
      blinkInterval = setInterval(() => {
        if (destroyed || (typeof document !== 'undefined' && document.hidden)) return;
        blinking = true;
        renderEyes();
        if (blinkCloseTimer) clearTimeout(blinkCloseTimer);
        blinkCloseTimer = setTimeout(() => {
          blinking = false;
          if (!destroyed) renderEyes();
        }, 135);
      }, 4000);
      if (typeof (blinkInterval as unknown as { unref?: () => void }).unref === 'function') {
        (blinkInterval as unknown as { unref: () => void }).unref();
      }
    }
    if (!breatheTimer) {
      breatheTimer = setInterval(() => {
        if (destroyed || (typeof document !== 'undefined' && document.hidden)) return;
        breatheStep += 0.2;
        const dy = Math.sin(breatheStep) * 1.1;
        breatheEl.setAttribute('transform', `translate(0 ${dy.toFixed(2)})`);
      }, 120);
      if (typeof (breatheTimer as unknown as { unref?: () => void }).unref === 'function') {
        (breatheTimer as unknown as { unref: () => void }).unref();
      }
    }
  }

  function stopTimers(): void {
    if (blinkInterval) {
      clearInterval(blinkInterval);
      blinkInterval = null;
    }
    if (blinkCloseTimer) {
      clearTimeout(blinkCloseTimer);
      blinkCloseTimer = null;
    }
    if (breatheTimer) {
      clearInterval(breatheTimer);
      breatheTimer = null;
    }
  }

  const onVisibilityChange = () => {
    if (destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) {
      stopTimers();
    } else {
      startTimers();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  applyOutfit(null);
  startTimers();

  return {
    setState: applyState,
    setOutfit: applyOutfit,
    destroy() {
      destroyed = true;
      stopTimers();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    },
  };
}

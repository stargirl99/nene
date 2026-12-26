import {
  ACCESSORY_PALETTES,
  resolveCollarColor,
  resolveFaceAccessory,
  resolveHoodiePalette,
  resolveOuterwear,
  WARDROBE_PALETTES,
} from '../ui-shared/wardrobe-palettes.mjs';
import { resolveMukaSkinPalette } from './render/types.ts';

export interface DockPortraitOutfit {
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
      <style>
        @keyframes dk-breathe-anim {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(1.2px); }
        }
        #dk-breathe {
          animation: dk-breathe-anim 3.4s ease-in-out infinite;
          will-change: transform;
        }
        @media (prefers-reduced-motion: reduce) {
          #dk-breathe { animation: none; }
        }
      </style>
      <defs>
        <linearGradient id="dk-hair" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#363B50"/>
          <stop offset="55%" stop-color="#252837"/>
          <stop offset="100%" stop-color="#1A1D29"/>
        </linearGradient>
        <linearGradient id="dk-hoodie" x1="0" y1="0" x2="0" y2="1">
          <stop id="dk-hoodie-top" offset="0%" stop-color="#3A3E50"/>
          <stop id="dk-hoodie-bot" offset="100%" stop-color="#262A38"/>
        </linearGradient>
        <linearGradient id="dk-iris" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4A2A16"/>
          <stop offset="30%" stop-color="#8E562C"/>
          <stop offset="68%" stop-color="#D2924E"/>
          <stop offset="100%" stop-color="#F7D38C"/>
        </linearGradient>
      </defs>
      <g id="dk-root">
        <g id="dk-breathe">
          <!-- Back hair with layered tips -->
          <path d="M31 54 C25 76, 26 98, 36 108 C47 113, 83 113, 94 108 C104 98, 105 76, 99 54 C94 24, 36 24, 31 54 Z"
                fill="url(#dk-hair)" stroke="#141620" stroke-width="2.3"/>
          <path d="M29 94 Q25 103 33 107" fill="url(#dk-hair)" stroke="#141620" stroke-width="1.6" stroke-linecap="round"/>
          <path d="M101 94 Q105 103 97 107" fill="url(#dk-hair)" stroke="#141620" stroke-width="1.6" stroke-linecap="round"/>

          <!-- Hoodie torso -->
          <path id="dk-hoodie-base" d="M40 94 C31 102, 28 122, 32 136 L98 136 C102 122, 99 102, 90 94 C80 89, 50 89, 40 94 Z"
                fill="url(#dk-hoodie)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
          <!-- Open-front knit cardigan (layers cleanly over hoodie) -->
          <g id="dk-outfit-cardigan" visibility="hidden">
            <path d="M38 94 C28 102, 26 122, 30 136 L54 136 L55 96 Z"
                  fill="#C8B498" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M92 94 C102 102, 104 122, 100 136 L76 136 L75 96 Z"
                  fill="#C8B498" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <line x1="54" y1="98" x2="53" y2="135" stroke="#8A6B52" stroke-width="1.6"/>
            <line x1="76" y1="98" x2="77" y2="135" stroke="#8A6B52" stroke-width="1.6"/>
            <circle cx="50" cy="112" r="1.8" fill="#5E4230"/>
            <circle cx="49" cy="124" r="1.8" fill="#5E4230"/>
          </g>
          <!-- Open-front plaid flannel overshirt -->
          <g id="dk-outfit-flannel" visibility="hidden">
            <path d="M38 94 C28 102, 26 122, 30 136 L54 136 L55 96 Z"
                  fill="#8D423A" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M92 94 C102 102, 104 122, 100 136 L76 136 L75 96 Z"
                  fill="#8D423A" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M31 112 H54 M30 124 H53 M76 112 H99 M77 124 H100" fill="none" stroke="#323A4E" stroke-width="2.0"/>
            <path d="M31 117 H54 M76 117 H99 M43 97 V135 M87 97 V135" fill="none" stroke="#D9A45B" stroke-width="1.2" opacity="0.9"/>
            <line x1="54" y1="98" x2="53" y2="135" stroke="#5E2B27" stroke-width="1.6"/>
            <line x1="76" y1="98" x2="77" y2="135" stroke="#5E2B27" stroke-width="1.6"/>
            <circle cx="50" cy="110" r="1.5" fill="#EAE0D0"/>
            <circle cx="49" cy="122" r="1.5" fill="#EAE0D0"/>
          </g>
          <!-- Winter coat layer with lapels, toggles, and cream trim -->
          <g id="dk-outfit-coat" visibility="hidden">
            <path d="M36 93 C26 102, 24 123, 28 138 L102 138 C106 123, 104 102, 94 93 C82 88, 48 88, 36 93 Z"
                  fill="#4B3A3F" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
            <path d="M29 134 Q65 139 101 134" fill="none" stroke="#EAE0D0" stroke-width="3.2" stroke-linecap="round"/>
            <line x1="65" y1="97" x2="65" y2="134" stroke="#261D20" stroke-width="1.4"/>
            <path d="M51 94 L62 107 L65 101 L58 92 Z" fill="#35282C" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M79 94 L68 107 L65 101 L72 92 Z" fill="#35282C" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/>
            <rect x="60" y="112" width="10" height="2.4" rx="1.2" fill="#D9A45B" stroke="#141620" stroke-width="0.9"/>
            <rect x="60" y="122" width="10" height="2.4" rx="1.2" fill="#D9A45B" stroke="#141620" stroke-width="0.9"/>
          </g>
          <!-- Night-owl shoulder blanket -->
          <g id="dk-outfit-blanket" visibility="hidden">
            <path d="M32 94 C24 105, 25 123, 33 132 Q65 139 97 132 C105 123, 106 105, 98 94 Q81 102 65 102 Q49 102 32 94 Z"
                  fill="#3C445C" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M34 127 Q65 134 96 127" fill="none" stroke="#D9A45B" stroke-width="2.0" stroke-linecap="round"/>
          </g>
          <!-- Inner tee & hood collar -->
          <path id="dk-inner-tee" d="M56 93 Q65 103 74 93 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.4"/>
          <path id="dk-hood-collar" d="M43 95 Q54 106 65 104 Q76 106 87 95 C84 89, 46 89, 43 95 Z"
                fill="#2F3343" stroke="#141620" stroke-width="1.5"/>
          <!-- Scarf accessory with knit stripe & fringe -->
          <g id="dk-outfit-scarf" visibility="hidden">
            <path d="M41 92 Q65 105 89 92 C91 101, 84 108, 65 108 C46 108, 39 101, 41 92 Z"
                  fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M74 102 L83 103 L80 123 L72 121 Z" fill="#C48A42" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
            <line x1="73" y1="115" x2="81" y2="116" stroke="#9D5340" stroke-width="2.0"/>
            <line x1="72" y1="122" x2="80" y2="123" stroke="#EAE0D0" stroke-width="1.5" stroke-dasharray="1.8 1.5"/>
          </g>
          <!-- Neck-resting headphones (hidden when locked in OR wearing scarf) -->
          <g id="dk-hp-neck">
            <path d="M46 97 Q65 109 84 97" fill="none" stroke="#484D60" stroke-width="3.5" stroke-linecap="round"/>
            <rect x="41" y="94" width="8.5" height="12.5" rx="3.8" fill="#3B3F50" stroke="#141620" stroke-width="1.7"/>
            <rect x="80.5" y="94" width="8.5" height="12.5" rx="3.8" fill="#3B3F50" stroke="#141620" stroke-width="1.7"/>
          </g>

          <!-- Face silhouette + neck shadow + forehead bang shadow -->
          <path d="M34 54 C34 30, 96 30, 96 54 C96 76, 87 90, 65 91 C43 90, 34 76, 34 54 Z"
                fill="#FDECE1" stroke="#141620" stroke-width="2.3"/>
          <path d="M38 52 Q65 57 92 52 L90 42 Q65 35 40 42 Z" fill="#F0D1C0" opacity="0.52"/>
          <g id="dk-blush" opacity="0.65">
            <ellipse cx="45" cy="73" rx="6.5" ry="3.2" fill="#DF887C"/>
            <ellipse cx="85" cy="73" rx="6.5" ry="3.2" fill="#DF887C"/>
          </g>
          <!-- Eyes -->
          <g id="dk-eyes-default">
            <ellipse cx="51" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
            <ellipse cx="79" cy="63" rx="7.6" ry="8.2" fill="#FFFDF9"/>
            <ellipse cx="51.4" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
            <ellipse cx="51.4" cy="66.8" rx="3.8" ry="2.0" fill="#FFEAB8" opacity="0.5"/>
            <ellipse cx="51.4" cy="63.4" rx="2.9" ry="3.5" fill="#231917"/>
            <circle cx="49" cy="60.4" r="2" fill="#FFF"/>
            <circle cx="53.6" cy="66.5" r="1.0" fill="#FFF4DE"/>
            <ellipse cx="78.6" cy="63.8" rx="5.8" ry="6.6" fill="url(#dk-iris)"/>
            <ellipse cx="78.6" cy="66.8" rx="3.8" ry="2.0" fill="#FFEAB8" opacity="0.5"/>
            <ellipse cx="78.6" cy="63.4" rx="2.9" ry="3.5" fill="#231917"/>
            <circle cx="76" cy="60.4" r="2" fill="#FFF"/>
            <circle cx="80.6" cy="66.5" r="1.0" fill="#FFF4DE"/>
            <path d="M42 60 Q51 52 59 59" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
            <path d="M71 59 Q79 52 88 60" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
            <path d="M46 71 Q51 72.5 56 71" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
            <path d="M74 71 Q79 72.5 84 71" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>
          </g>
          <g id="dk-eyes-blink-half" visibility="hidden">
            <ellipse cx="51" cy="65" rx="7.2" ry="3.6" fill="#FFFDF9"/>
            <ellipse cx="79" cy="65" rx="7.2" ry="3.6" fill="#FFFDF9"/>
            <ellipse cx="51.2" cy="65.2" rx="5.2" ry="3.2" fill="url(#dk-iris)"/>
            <ellipse cx="78.8" cy="65.2" rx="5.2" ry="3.2" fill="url(#dk-iris)"/>
            <path d="M43 63.5 Q51 60.5 59 63.5" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M71 63.5 Q79 60.5 87 63.5" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round"/>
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
          <!-- Expressive eyebrows -->
          <g id="dk-brows">
            <path id="dk-brow-l" d="M45 52 Q51 50 57 51.5" fill="none" stroke="#2B2E40" stroke-width="1.5" stroke-linecap="round"/>
            <path id="dk-brow-r" d="M73 51.5 Q79 50 85 52" fill="none" stroke="#2B2E40" stroke-width="1.5" stroke-linecap="round"/>
          </g>
          <g id="dk-glasses" visibility="hidden">
            <circle id="dk-gl-l" cx="51" cy="64" r="10.2" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
            <circle id="dk-gl-r" cx="79" cy="64" r="10.2" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
            <path id="dk-gl-b" d="M61.2 63 Q65 61 68.8 63" fill="none" stroke="#C89E60" stroke-width="1.4"/>
          </g>
          <g id="dk-glasses-half" visibility="hidden">
            <path d="M41.5 62 Q51 53.5 60.5 62" fill="none" stroke="#3C465E" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M69.5 62 Q79 53.5 88.5 62" fill="none" stroke="#3C465E" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M43 64 Q51 72 59 64" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="0.8" opacity="0.65"/>
            <path d="M71 64 Q79 72 87 64" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="0.8" opacity="0.65"/>
            <path d="M60.5 62 Q65 60 69.5 62" fill="none" stroke="#D9A45B" stroke-width="1.4"/>
          </g>
          <g id="dk-blush-bandaid" visibility="hidden" transform="translate(84 74) rotate(-14)">
            <rect x="-6.5" y="-2.4" width="13" height="4.8" rx="2.1" fill="#EED6BE" stroke="#141620" stroke-width="1.0"/>
            <rect x="-2.4" y="-1.9" width="4.8" height="3.8" rx="0.8" fill="#F7E7D5"/>
            <circle cx="-4.3" cy="-0.7" r="0.5" fill="#C49A78"/>
            <circle cx="-4.3" cy="0.7" r="0.5" fill="#C49A78"/>
            <circle cx="4.3" cy="-0.7" r="0.5" fill="#C49A78"/>
            <circle cx="4.3" cy="0.7" r="0.5" fill="#C49A78"/>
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
          <!-- Default hairpin / star-pin / hair-ribbon -->
          <g id="dk-hairpin-default" transform="rotate(-14 84 41)">
            <rect x="78" y="39" width="11" height="2.4" rx="1.2" fill="#D9A45B" stroke="#181620" stroke-width="0.9"/>
            <rect x="80" y="43" width="9" height="2" rx="1" fill="#C97A5C" stroke="#181620" stroke-width="0.9"/>
          </g>
          <g id="dk-outfit-star-pin" visibility="hidden" transform="translate(84 41)">
            <polygon points="0,-6.5 1.9,-2 6.8,-2 2.9,1 4.3,5.6 0,2.9 -4.3,5.6 -2.9,1 -6.8,-2 -1.9,-2"
                     fill="#E7B973" stroke="#141620" stroke-width="1.3" stroke-linejoin="round"/>
          </g>
          <g id="dk-outfit-hair-ribbon" visibility="hidden" transform="translate(84 41) rotate(-14)">
            <ellipse cx="-5.5" cy="0" rx="5.2" ry="3.2" fill="#C97A5C" stroke="#141620" stroke-width="1.2"/>
            <ellipse cx="5.5" cy="0" rx="5.2" ry="3.2" fill="#C97A5C" stroke="#141620" stroke-width="1.2"/>
            <path d="M-2 2 L-5 9 M2 2 L5 9" stroke="#A65D44" stroke-width="2.1" stroke-linecap="round"/>
            <circle cx="0" cy="0" r="2.2" fill="#E7B973" stroke="#141620" stroke-width="1.0"/>
          </g>
          <!-- Cat ears -->
          <g id="dk-outfit-cat-ears" visibility="hidden">
            <path d="M36 31 Q31 18 30 10 Q41 14 49 22 Z" fill="#35394A" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
            <path d="M37 27 L34 16 L45 23 Z" fill="#E2A68C"/>
            <path d="M94 31 Q99 18 100 10 Q89 14 81 22 Z" fill="#35394A" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
            <path d="M93 27 L96 16 L85 23 Z" fill="#E2A68C"/>
          </g>
          <!-- Beanie with knit rib & pom-pom -->
          <g id="dk-outfit-beanie" visibility="hidden">
            <circle cx="65" cy="9" r="5.5" fill="#EAE0D0" stroke="#141620" stroke-width="1.7"/>
            <path d="M29 42 C30 16, 47 10, 65 10 C83 10, 100 16, 101 42 Z"
                  fill="#C47B5E" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
            <path d="M46 15 Q44 28 45 36 M65 12 V36 M84 15 Q86 28 85 36" fill="none" stroke="#A9644A" stroke-width="1.3" opacity="0.65"/>
            <rect x="27" y="36" width="76" height="10" rx="5" fill="#D9A45B" stroke="#141620" stroke-width="1.9"/>
          </g>
          <!-- Tilted wool painter beret -->
          <g id="dk-outfit-beret" visibility="hidden">
            <path d="M32 34 C28 16, 52 9, 76 13 C95 16, 102 27, 94 36 C78 31, 48 31, 32 34 Z"
                  fill="#7B4750" stroke="#141620" stroke-width="2.0" stroke-linejoin="round"/>
            <path d="M35 34 Q65 29 93 36" fill="none" stroke="#5A3139" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M60 12 Q61 6 65 7" fill="none" stroke="#42232A" stroke-width="2.2" stroke-linecap="round"/>
          </g>
          <!-- Over-ear headphones rendered AFTER beanie/beret so headband never slices -->
          <g id="dk-hp-on" visibility="hidden">
            <path d="M27 56 C27 16, 103 16, 103 56" fill="none" stroke="#3F4457" stroke-width="5.2" stroke-linecap="round"/>
            <rect x="19.5" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.1"/>
            <rect x="99.5" y="52" width="11" height="22" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.1"/>
            <rect x="22.5" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
            <rect x="104" y="58" width="3.5" height="10" rx="1.6" fill="#C98E5B"/>
          </g>
        </g>

        <!-- Miniature desk props in lower-left corner -->
        <g id="dk-desk-props">
          <g id="dk-desk-cushion" visibility="hidden" transform="translate(3, 121)">
            <ellipse cx="13" cy="11" rx="12" ry="5.5" fill="#C97A5C" stroke="#141620" stroke-width="1.6"/>
            <path d="M3 10.5 Q13 15 23 10.5" fill="none" stroke="#D9A45B" stroke-width="1.3" stroke-linecap="round"/>
            <circle cx="13" cy="9.5" r="1.5" fill="#EAE0D0"/>
          </g>
          <g id="dk-desk-lamp" visibility="hidden" transform="translate(4, 104)">
            <ellipse cx="10" cy="31" rx="7.5" ry="2.6" fill="#232632" stroke="#141620" stroke-width="1.5"/>
            <path d="M9 30 L7 14 L14 10" fill="none" stroke="#C89E60" stroke-width="2.0" stroke-linecap="round"/>
            <path d="M9 7 L20 7 L23 16 L6 16 Z" fill="#D9A45B" stroke="#141620" stroke-width="1.5" stroke-linejoin="round"/>
            <circle cx="14.5" cy="17" r="2.5" fill="#FFE8B6"/>
          </g>
          <g id="dk-desk-fern" visibility="hidden" transform="translate(4, 108)">
            <path d="M7 18 L19 18 L17 28 L9 28 Z" fill="#C97A5C" stroke="#141620" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M13 18 C7 13, 4 8, 6 3 C11 7, 12 12, 13 18 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.3"/>
            <path d="M13 18 C19 13, 22 8, 20 3 C15 7, 14 12, 13 18 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.3"/>
          </g>
          <g id="dk-desk-kettle" visibility="hidden" transform="translate(4, 111)">
            <path d="M8 10 L18 10 L20 25 L6 25 Z" fill="#89A3C7" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
            <rect x="8" y="8" width="10" height="2.6" rx="1" fill="#232632" stroke="#141620" stroke-width="1.2"/>
            <circle cx="13" cy="6.5" r="1.8" fill="#D9A45B"/>
            <path d="M19 13 C24 13, 24 21, 19.5 21" fill="none" stroke="#232632" stroke-width="1.8" stroke-linecap="round"/>
            <path d="M7 20 C3 18, 2 14, 1 12" fill="none" stroke="#89A3C7" stroke-width="2" stroke-linecap="round"/>
          </g>
          <g id="dk-desk-cat" visibility="hidden" transform="translate(4, 115)">
            <ellipse cx="12" cy="16" rx="10" ry="6" fill="#E5D8C3" stroke="#141620" stroke-width="1.6"/>
            <circle cx="18" cy="12" r="5" fill="#EFE4D2" stroke="#141620" stroke-width="1.5"/>
            <path d="M14 9 L14 4 L17 7 Z M19 7 L22 4 L22 9 Z" fill="#E5D8C3" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M16 12 Q18 13.5 20 12" fill="none" stroke="#18151C" stroke-width="1.1" stroke-linecap="round"/>
          </g>
          <g id="dk-desk-vinyl" visibility="hidden" transform="translate(3, 115)">
            <rect x="1" y="11" width="22" height="9" rx="2" fill="#6E4C3E" stroke="#141620" stroke-width="1.4"/>
            <ellipse cx="11" cy="10" rx="7.5" ry="3.2" fill="#1C1F2A" stroke="#141620" stroke-width="1.2"/>
            <ellipse cx="11" cy="10" rx="2.6" ry="1.1" fill="#C97A5C"/>
            <path d="M20 9.5 L18.5 12.5 L15 11" fill="none" stroke="#D9A45B" stroke-width="1.3" stroke-linecap="round"/>
          </g>
        </g>

        <!-- Expressive mini Muka with legs, dorsal stripes, tail cerci, accessories, and reactive faces -->
        <g id="dk-muka" transform="translate(96, 121)">
          <path id="dk-muka-cerci" d="M19 3 L24 0 M19 6 L24 8" fill="none" stroke="#DDA968" stroke-width="1.4" stroke-linecap="round"/>
          <path id="dk-muka-legs" d="M13 10 L15 14 M17 9 L20 13 M5 11 L7 15 M9 11 L11 15 M-2 9 L0 13"
                fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <circle id="dk-muka-seg-dark" cx="14" cy="4" r="6" fill="#6F4634" stroke="#141620" stroke-width="1.6"/>
          <path id="dk-muka-stripe-1" d="M11 0 Q14 -2 17 0" fill="none" stroke="#E2AE68" stroke-width="1.4" stroke-linecap="round"/>
          <circle id="dk-muka-seg-body" cx="6" cy="5" r="7" fill="#7F513D" stroke="#141620" stroke-width="1.6"/>
          <path id="dk-muka-stripe-2" d="M3 0.5 Q6 -1.5 9 0.5" fill="none" stroke="#E2AE68" stroke-width="1.5" stroke-linecap="round"/>
          <ellipse cx="5" cy="1.8" rx="1.8" ry="0.9" fill="#FFF4DE" opacity="0.52"/>
          <path id="dk-muka-ant-l" d="M-5 -5 Q-8 -11 -11 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <circle id="dk-muka-tip-l" cx="-11" cy="-10" r="1.6" fill="#E8B973"/>
          <path id="dk-muka-ant-r" d="M0 -5 Q3 -11 6 -10" fill="none" stroke="#DDA968" stroke-width="1.7" stroke-linecap="round"/>
          <circle id="dk-muka-tip-r" cx="6" cy="-10" r="1.6" fill="#E8B973"/>
          <circle id="dk-muka-seg-head" cx="-3" cy="2" r="8" fill="#8C5B44" stroke="#141620" stroke-width="1.8"/>
          <ellipse cx="-5.4" cy="-2.2" rx="2.0" ry="1.0" fill="#FFF4DE" opacity="0.5"/>
          <ellipse cx="-7.2" cy="4.2" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>
          <ellipse cx="1.2" cy="4.2" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>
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
          <!-- Muka accessories: bowtie, scarf, crown, mini beanie -->
          <g id="dk-muka-bowtie" visibility="hidden" transform="translate(-3, 9.5)">
            <polygon points="0,0 -5,-2.8 -5,2.8" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/>
            <polygon points="0,0 5,-2.8 5,2.8" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/>
            <circle cx="0" cy="0" r="1.5" fill="#D9A45B" stroke="#16141A" stroke-width="0.8"/>
          </g>
          <g id="dk-muka-scarf" visibility="hidden" transform="translate(-3, 8.6)">
            <path d="M-7 -1.2 Q0 2.2 7 -1.2 C7.4 1.4, 4.8 3, 0 3 C-4.8 3, -7.4 1.4, -7 -1.2 Z" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/>
            <path d="M2.5 0.8 L6 1.5 L5.2 7.5 L2.1 6.8 Z" fill="#A65D44" stroke="#16141A" stroke-width="0.85"/>
            <line x1="2.4" y1="5" x2="5.4" y2="5.5" stroke="#E7B973" stroke-width="1.2"/>
          </g>
          <g id="dk-muka-crown" visibility="hidden" transform="translate(-3, -6.5)">
            <path d="M-4.5 2 L-4.5 -3 L-2 -0.5 L0 -4 L2 -0.5 L4.5 -3 L4.5 2 Z" fill="#E7B973" stroke="#16141A" stroke-width="1.0" stroke-linejoin="round"/>
            <circle cx="0" cy="0.2" r="1.1" fill="#C97A5C"/>
          </g>
          <g id="dk-muka-beanie" visibility="hidden" transform="translate(-3, -4.5)">
            <circle cx="0" cy="-6" r="1.9" fill="#D9A45B" stroke="#16141A" stroke-width="0.9"/>
            <path d="M-6.5 2 C-6.5 -4, -3.5 -5.5, 0 -5.5 C3.5 -5.5, 6.5 -4, 6.5 2 Z" fill="#7EA88C" stroke="#16141A" stroke-width="1.1"/>
            <rect x="-7" y="0.5" width="14" height="2.6" rx="1.3" fill="#EAE0D0" stroke="#16141A" stroke-width="1.0"/>
          </g>
        </g>
      </g>
    </svg>
  `;

  const svg = container.querySelector('svg') as SVGSVGElement;
  const hpOn = svg.querySelector('#dk-hp-on') as SVGGElement;
  const hpNeck = svg.querySelector('#dk-hp-neck') as SVGGElement;
  const glasses = svg.querySelector('#dk-glasses') as SVGGElement;
  const glassesHalf = svg.querySelector('#dk-glasses-half') as SVGGElement | null;
  const blushBandaid = svg.querySelector('#dk-blush-bandaid') as SVGGElement | null;
  const glL = svg.querySelector('#dk-gl-l') as SVGCircleElement | null;
  const glR = svg.querySelector('#dk-gl-r') as SVGCircleElement | null;
  const glB = svg.querySelector('#dk-gl-b') as SVGPathElement | null;
  const eyesDefault = svg.querySelector('#dk-eyes-default') as SVGGElement;
  const eyesBlinkHalf = svg.querySelector('#dk-eyes-blink-half') as SVGGElement | null;
  const eyesBlink = svg.querySelector('#dk-eyes-blink') as SVGGElement;
  const eyesHappy = svg.querySelector('#dk-eyes-happy') as SVGGElement;
  const eyesError = svg.querySelector('#dk-eyes-error') as SVGGElement;
  const eyesSleep = svg.querySelector('#dk-eyes-sleep') as SVGGElement;
  const browL = svg.querySelector('#dk-brow-l') as SVGPathElement | null;
  const browR = svg.querySelector('#dk-brow-r') as SVGPathElement | null;
  const mouth = svg.querySelector('#dk-mouth') as SVGPathElement;
  const blush = svg.querySelector('#dk-blush') as SVGGElement;
  const ahoge = svg.querySelector('#dk-ahoge') as SVGPathElement;
  const hoodieBase = svg.querySelector('#dk-hoodie-base') as SVGPathElement;
  const hoodieTop = svg.querySelector('#dk-hoodie-top') as SVGStopElement;
  const hoodieBot = svg.querySelector('#dk-hoodie-bot') as SVGStopElement;
  const hoodCollar = svg.querySelector('#dk-hood-collar') as SVGPathElement;
  const innerTee = svg.querySelector('#dk-inner-tee') as SVGPathElement | null;
  const hairpinDefault = svg.querySelector('#dk-hairpin-default') as SVGGElement;
  const outfitScarf = svg.querySelector('#dk-outfit-scarf') as SVGGElement;
  const outfitCoat = svg.querySelector('#dk-outfit-coat') as SVGGElement;
  const outfitCardigan = svg.querySelector('#dk-outfit-cardigan') as SVGGElement | null;
  const outfitFlannel = svg.querySelector('#dk-outfit-flannel') as SVGGElement | null;
  const outfitBlanket = svg.querySelector('#dk-outfit-blanket') as SVGGElement;
  const outfitCatEars = svg.querySelector('#dk-outfit-cat-ears') as SVGGElement;
  const outfitBeanie = svg.querySelector('#dk-outfit-beanie') as SVGGElement;
  const outfitBeret = svg.querySelector('#dk-outfit-beret') as SVGGElement | null;
  const outfitStarPin = svg.querySelector('#dk-outfit-star-pin') as SVGGElement;
  const outfitHairRibbon = svg.querySelector('#dk-outfit-hair-ribbon') as SVGGElement | null;
  const mukaBowtie = svg.querySelector('#dk-muka-bowtie') as SVGGElement;
  const mukaScarf = svg.querySelector('#dk-muka-scarf') as SVGGElement | null;
  const mukaCrown = svg.querySelector('#dk-muka-crown') as SVGGElement | null;
  const mukaBeanie = svg.querySelector('#dk-muka-beanie') as SVGGElement | null;
  const mfDefault = svg.querySelector('#dk-mf-default') as SVGGElement;
  const mfHappy = svg.querySelector('#dk-mf-happy') as SVGGElement;
  const mfDizzy = svg.querySelector('#dk-mf-dizzy') as SVGGElement;
  const mfSleep = svg.querySelector('#dk-mf-sleep') as SVGGElement;
  const deskProps: Record<string, SVGGElement | null> = {
    'desk-cushion': svg.querySelector('#dk-desk-cushion'),
    'desk-lamp': svg.querySelector('#dk-desk-lamp'),
    'desk-fern': svg.querySelector('#dk-desk-fern'),
    'desk-kettle': svg.querySelector('#dk-desk-kettle'),
    'desk-cat': svg.querySelector('#dk-desk-cat'),
    'desk-vinyl': svg.querySelector('#dk-desk-vinyl'),
  };

  let currentState = 'idle';
  let currentOutfit: DockPortraitOutfit | null = null;
  let blinkStage: 0 | 1 | 2 = 0; // 0=open, 1=half, 2=closed
  let destroyed = false;
  let blinkInterval: ReturnType<typeof setInterval> | null = null;
  let blinkTimers: Array<ReturnType<typeof setTimeout>> = [];

  function renderEyes(): void {
    const mode =
      currentState === 'celebrating'
        ? 'happy'
        : currentState === 'error'
          ? 'error'
          : currentState === 'sleeping'
            ? 'sleep'
            : blinkStage === 2
              ? 'blink'
              : blinkStage === 1
                ? 'blink-half'
                : 'default';
    eyesDefault.setAttribute('visibility', mode === 'default' ? 'visible' : 'hidden');
    eyesBlinkHalf?.setAttribute('visibility', mode === 'blink-half' ? 'visible' : 'hidden');
    eyesBlink.setAttribute('visibility', mode === 'blink' ? 'visible' : 'hidden');
    eyesHappy.setAttribute('visibility', mode === 'happy' ? 'visible' : 'hidden');
    eyesError.setAttribute('visibility', mode === 'error' ? 'visible' : 'hidden');
    eyesSleep.setAttribute('visibility', mode === 'sleep' ? 'visible' : 'hidden');
  }

  function applyState(state: string): void {
    currentState = state || 'idle';
    const hasScarf = currentOutfit?.neck === 'scarf';
    const hasOuter = Boolean(resolveOuterwear(currentOutfit)) || Boolean(currentOutfit?.blanket);
    const activeHp = ACTIVE_HP_STATES.has(currentState) || Boolean(currentOutfit?.headphones);
    hpOn.setAttribute('visibility', activeHp ? 'visible' : 'hidden');
    hpNeck.setAttribute('visibility', !activeHp && !hasScarf && !hasOuter ? 'visible' : 'hidden');

    const faceItem = resolveFaceAccessory(currentOutfit);
    const equipHalf = faceItem === 'glasses-half';
    const equipGlasses = faceItem === 'glasses-round';
    const showRound = !equipHalf && (equipGlasses || currentState === 'reading' || currentState === 'analyzing');
    glassesHalf?.setAttribute('visibility', equipHalf ? 'visible' : 'hidden');
    glasses.setAttribute('visibility', showRound ? 'visible' : 'hidden');
    const glColor = equipGlasses ? ACCESSORY_PALETTES['glasses-round'].frame : '#C89E60';
    glL?.setAttribute('stroke', glColor);
    glR?.setAttribute('stroke', glColor);
    glB?.setAttribute('stroke', glColor);

    renderEyes();

    if (currentState === 'celebrating') {
      mouth.setAttribute('d', 'M59 77 Q65 84 71 77');
      blush.setAttribute('opacity', '0.9');
      browL?.setAttribute('d', 'M45 50 Q51 47 57 50');
      browR?.setAttribute('d', 'M73 50 Q79 47 85 50');
    } else if (currentState === 'error') {
      mouth.setAttribute('d', 'M59 80 Q62 77 65 79 Q68 81 71 78');
      blush.setAttribute('opacity', '0.88');
      browL?.setAttribute('d', 'M45 53 L57 49');
      browR?.setAttribute('d', 'M85 53 L73 49');
    } else if (currentState === 'sleeping') {
      mouth.setAttribute('d', 'M62 78 Q65 81 68 78');
      blush.setAttribute('opacity', '0.72');
      browL?.setAttribute('d', 'M46 53 Q51 52 56 53');
      browR?.setAttribute('d', 'M74 53 Q79 52 84 53');
    } else if (currentState === 'thinking' || currentState === 'analyzing') {
      mouth.setAttribute('d', 'M62 79 Q65 78 68 80');
      blush.setAttribute('opacity', '0.54');
      browL?.setAttribute('d', 'M45 52 Q51 50 57 52');
      browR?.setAttribute('d', 'M73 50 Q79 47 85 50');
    } else if (currentState === 'coding' || currentState === 'running') {
      mouth.setAttribute('d', 'M61 79 Q65 81 69 79');
      blush.setAttribute('opacity', '0.6');
      browL?.setAttribute('d', 'M45 51 Q51 51 57 53');
      browR?.setAttribute('d', 'M73 53 Q79 51 85 51');
    } else {
      mouth.setAttribute('d', 'M60 78 Q65 82 70 78');
      blush.setAttribute('opacity', '0.65');
      browL?.setAttribute('d', 'M45 52 Q51 50 57 51.5');
      browR?.setAttribute('d', 'M73 51.5 Q79 50 85 52');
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
    const outer = resolveOuterwear(o);
    const coatOn = outer === 'winter-coat';
    const cardiganOn = outer === 'cardigan-knit';
    const flannelOn = outer === 'flannel-plaid';
    const beanieOn = o?.head === 'beanie';
    const beretOn = o?.head === 'beret';
    const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
    const hasRibbon = o?.head === 'hair-ribbon';
    const faceItem = resolveFaceAccessory(o);

    outfitScarf.setAttribute('visibility', o?.neck === 'scarf' ? 'visible' : 'hidden');
    outfitCoat.setAttribute('visibility', coatOn ? 'visible' : 'hidden');
    outfitCardigan?.setAttribute('visibility', cardiganOn ? 'visible' : 'hidden');
    outfitFlannel?.setAttribute('visibility', flannelOn ? 'visible' : 'hidden');
    hoodieBase.setAttribute('visibility', coatOn ? 'hidden' : 'visible');
    outfitBlanket.setAttribute('visibility', o?.blanket ? 'visible' : 'hidden');
    outfitCatEars.setAttribute('visibility', o?.head === 'cat-ears' ? 'visible' : 'hidden');
    outfitBeanie.setAttribute('visibility', beanieOn ? 'visible' : 'hidden');
    outfitBeret?.setAttribute('visibility', beretOn ? 'visible' : 'hidden');
    ahoge.setAttribute('visibility', beanieOn || beretOn ? 'hidden' : 'visible');
    outfitStarPin.setAttribute('visibility', hasStarPin && !beanieOn && !beretOn ? 'visible' : 'hidden');
    outfitHairRibbon?.setAttribute('visibility', hasRibbon && !beanieOn && !beretOn ? 'visible' : 'hidden');
    hairpinDefault.setAttribute('visibility', hasStarPin || hasRibbon || beanieOn || beretOn ? 'hidden' : 'visible');
    blushBandaid?.setAttribute('visibility', faceItem === 'blush-bandaid' ? 'visible' : 'hidden');
    hpOn.setAttribute(
      'transform',
      beanieOn || beretOn ? 'translate(65 56) scale(1.05 1.04) translate(-65 -58)' : ''
    );

    const pal = resolveHoodiePalette(o);
    hoodieTop.setAttribute('stop-color', pal.top);
    hoodieBot.setAttribute('stop-color', pal.bot);
    hoodCollar.setAttribute('fill', resolveCollarColor(o));
    innerTee?.setAttribute('fill', pal.innerTee || WARDROBE_PALETTES.default.innerTee);

    const hasBowtie = o?.muka === 'muka-bowtie' || o?.muka === 'bowtie';
    mukaBowtie.setAttribute('visibility', hasBowtie ? 'visible' : 'hidden');
    mukaScarf?.setAttribute('visibility', o?.muka === 'muka-scarf' ? 'visible' : 'hidden');
    mukaCrown?.setAttribute('visibility', o?.muka === 'muka-crown' ? 'visible' : 'hidden');
    mukaBeanie?.setAttribute('visibility', o?.muka === 'muka-beanie' ? 'visible' : 'hidden');

    for (const [dk, el] of Object.entries(deskProps)) {
      el?.setAttribute('visibility', o?.desk === dk ? 'visible' : 'hidden');
    }

    const mPal = resolveMukaSkinPalette(o);
    svg.querySelector('#dk-muka-seg-head')?.setAttribute('fill', mPal.head);
    svg.querySelector('#dk-muka-seg-body')?.setAttribute('fill', mPal.body);
    svg.querySelector('#dk-muka-seg-dark')?.setAttribute('fill', mPal.dark);
    svg.querySelector('#dk-muka-stripe-1')?.setAttribute('stroke', mPal.stripe);
    svg.querySelector('#dk-muka-stripe-2')?.setAttribute('stroke', mPal.stripe);
    svg.querySelector('#dk-muka-legs')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-cerci')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-ant-l')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-ant-r')?.setAttribute('stroke', mPal.legs);
    svg.querySelector('#dk-muka-tip-l')?.setAttribute('fill', mPal.tip);
    svg.querySelector('#dk-muka-tip-r')?.setAttribute('fill', mPal.tip);
    applyState(currentState);
  }

  function clearBlinkTimers(): void {
    for (const id of blinkTimers) clearTimeout(id);
    blinkTimers = [];
  }

  function startTimers(): void {
    if (destroyed || prefersReducedMotion()) return;
    if (!blinkInterval) {
      blinkInterval = setInterval(() => {
        if (destroyed || (typeof document !== 'undefined' && document.hidden)) return;
        clearBlinkTimers();
        blinkStage = 1;
        renderEyes();
        blinkTimers.push(
          setTimeout(() => {
            if (destroyed) return;
            blinkStage = 2;
            renderEyes();
          }, 40),
          setTimeout(() => {
            if (destroyed) return;
            blinkStage = 1;
            renderEyes();
          }, 115),
          setTimeout(() => {
            if (destroyed) return;
            blinkStage = 0;
            renderEyes();
          }, 155)
        );
      }, 4200);
      if (typeof (blinkInterval as unknown as { unref?: () => void }).unref === 'function') {
        (blinkInterval as unknown as { unref: () => void }).unref();
      }
    }
  }

  function stopTimers(): void {
    if (blinkInterval) {
      clearInterval(blinkInterval);
      blinkInterval = null;
    }
    clearBlinkTimers();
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

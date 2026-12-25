import {
  resolveHoodiePalette,
  resolveSleepSleeveColor,
  resolveSleeveColor,
} from '../../ui-shared/wardrobe-palettes.mjs';
import { truncateBabyLabel, type BabyActor } from '../actor/babies.ts';
import { ACTOR_BOX, type ActorFrame, type PetSnapshot, type Vec } from '../actor/types.ts';
import { headLook } from './look.ts';
import { resolveMukaSkinPalette, type Renderer, type RendererOutfit } from './types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface BabySvgEntry {
  group: SVGGElement;
  segs: SVGCircleElement[];
  headGroup: SVGGElement;
  shell: SVGPathElement;
  scroll: SVGRectElement;
}

export class SvgRenderer implements Renderer {
  private host: HTMLElement | null = null;
  private neneEl!: HTMLElement;
  private neneSvg!: SVGSVGElement;
  private mukaSvg!: SVGSVGElement;
  private mukaGroup!: SVGGElement;
  private mukaSegs: SVGCircleElement[] = [];
  private mukaStripes: SVGPathElement[] = [];
  private mukaSpecs: SVGEllipseElement[] = [];
  private mukaLegs: SVGPathElement[] = [];
  private mukaHead!: SVGGElement;
  private mukaAL!: SVGPathElement;
  private mukaAR!: SVGPathElement;
  private mukaTL!: SVGCircleElement;
  private mukaTR!: SVGCircleElement;
  private mukaWrench!: SVGGElement;
  private mukaBowtie!: SVGGElement;
  private mukaScoreGroup!: SVGGElement;
  private mukaScoreText!: SVGTextElement;
  private babiesGroup!: SVGGElement;
  private babyLabelsEl!: HTMLElement;
  private babySvgPool = new Map<string, BabySvgEntry>();
  private babyPillPool = new Map<string, HTMLSpanElement>();
  private overflowPillEl: HTMLSpanElement | null = null;
  private mfDefault!: SVGGElement;
  private mfHappy!: SVGGElement;
  private mfDizzy!: SVGGElement;
  private mfSleep!: SVGGElement;

  private ovFlip!: SVGGElement;
  private ovBodyRoot!: SVGGElement;
  private ovHairBack!: SVGGElement;
  private ovHead!: SVGGElement;
  private ovHairL!: SVGGElement;
  private ovHairR!: SVGGElement;
  private ovAhoge!: SVGGElement;
  private ovLegL!: SVGGElement;
  private ovLegR!: SVGGElement;
  private ovShinL!: SVGGElement;
  private ovShinR!: SVGGElement;
  private ovArmL!: SVGGElement;
  private ovArmR!: SVGGElement;
  private ovHpOn!: SVGGElement;
  private ovHpNeck!: SVGGElement;
  private ovGlasses!: SVGGElement;
  private ovEyesDefault!: SVGGElement;
  private ovEyesBlink!: SVGGElement;
  private ovEyesHappy!: SVGGElement;
  private ovEyesError!: SVGGElement;
  private ovEyesSleep!: SVGGElement;
  private ovPupils!: SVGGElement;
  private ovMouth!: SVGPathElement;
  private ovBlush!: SVGGElement;
  private ovShadow!: SVGEllipseElement;
  private ovHairpinDefault!: SVGGElement;
  private ovHoodieBase!: SVGPathElement;
  private ovOutfitScarf!: SVGGElement;
  private ovOutfitCoat!: SVGGElement;
  private ovOutfitBlanket!: SVGGElement;
  private ovOutfitCatEars!: SVGGElement;
  private ovOutfitBeanie!: SVGGElement;
  private ovOutfitStarPin!: SVGGElement;
  private ovDeskGroup!: SVGGElement;
  private ovDeskProps: Record<string, SVGGElement> = {};
  private ovProps: Record<string, SVGGElement> = {};

  private outfit: RendererOutfit | null = null;
  private scoreboardText: string | null = null;
  private mukaOverride: { wrench?: boolean; scoreboard?: string | null } | null = null;
  private babies: BabyActor[] = [];
  private babyOverflow = 0;

  private elapsed = 0;
  private viewW = 1280;
  private squish = 0;
  private squishVel = 0;
  private hairLag = 0;
  private hairLagVel = 0;
  private ahogeLag = 0;
  private ahogeLagVel = 0;
  private blinkUntil = 0;
  private nextBlinkAt = 2.4;
  private lastMukaPoints: Vec[] = [];
  private cursor: Vec | null = null;
  private lookTarget: Vec | null = null;
  private prevPos: Vec | null = null;
  private prevMukaHead: Vec | null = null;
  private climbPhase = 0;
  private mukaLegPhase = 0;

  public mount(el: HTMLElement): void {
    this.host = el;
    el.innerHTML = '';
    this.babySvgPool.clear();
    this.babyPillPool.clear();
    this.overflowPillEl = null;

    this.neneEl = document.createElement('div');
    this.neneEl.id = 'nene-actor';
    this.neneEl.className = 'actor interactive';
    this.neneEl.title = 'Click to pet · Drag to fling · Right-click for menu';
    this.neneEl.innerHTML = `
      <svg viewBox="0 0 150 165" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="ov-hair" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stop-color="#363B50"/>
            <stop offset="55%" stop-color="#252837"/>
            <stop offset="100%" stop-color="#1A1D29"/>
          </linearGradient>
          <linearGradient id="ov-hoodie" x1="0" y1="0" x2="0" y2="1">
            <stop id="ov-hoodie-top" offset="0%" stop-color="#3A3E50"/>
            <stop id="ov-hoodie-bot" offset="100%" stop-color="#262A38"/>
          </linearGradient>
          <linearGradient id="ov-iris" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#76492B"/>
            <stop offset="50%" stop-color="#C98A49"/>
            <stop offset="100%" stop-color="#E7B973"/>
          </linearGradient>
        </defs>
        <ellipse id="ov-shadow" cx="75" cy="156" rx="28" ry="5" fill="#090A10" opacity="0.45"/>
        <g id="ov-desk-props">
          <g id="ov-desk-cushion" visibility="hidden" transform="translate(8, 138)">
            <ellipse cx="16" cy="16" rx="16" ry="7" fill="#C97A5C" stroke="#141620" stroke-width="2"/>
            <path d="M2 15 Q16 21 30 15" fill="none" stroke="#D9A45B" stroke-width="1.6" stroke-linecap="round"/>
            <circle cx="16" cy="14" r="2" fill="#EAE0D0" stroke="#141620" stroke-width="1"/>
          </g>
          <g id="ov-desk-lamp" visibility="hidden" transform="translate(6, 114)">
            <ellipse cx="14" cy="40" rx="10" ry="3.5" fill="#232632" stroke="#141620" stroke-width="1.8"/>
            <path d="M12 39 L10 18 L18 14" fill="none" stroke="#C89E60" stroke-width="2.6" stroke-linecap="round"/>
            <path d="M12 10 L26 10 L30 22 L8 22 Z" fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
            <circle cx="19" cy="23" r="3.2" fill="#FFE8B6"/>
          </g>
          <g id="ov-desk-fern" visibility="hidden" transform="translate(8, 118)">
            <path d="M10 24 L24 24 L22 37 L12 37 Z" fill="#C97A5C" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M17 24 C10 18, 6 12, 8 6 C14 10, 16 16, 17 24 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.5"/>
            <path d="M17 24 C24 18, 28 12, 26 6 C20 10, 18 16, 17 24 Z" fill="#7EA88C" stroke="#141620" stroke-width="1.5"/>
            <path d="M17 24 C16 15, 17 8, 17 3 C20 9, 20 16, 17 24 Z" fill="#6B9A7B" stroke="#141620" stroke-width="1.4"/>
          </g>
          <g id="ov-desk-kettle" visibility="hidden" transform="translate(6, 122)">
            <path d="M12 14 L24 14 L27 33 L9 33 Z" fill="#89A3C7" stroke="#141620" stroke-width="1.9" stroke-linejoin="round"/>
            <rect x="11" y="11" width="14" height="3.5" rx="1.5" fill="#232632" stroke="#141620" stroke-width="1.4"/>
            <circle cx="18" cy="9" r="2.2" fill="#D9A45B" stroke="#141620" stroke-width="1.2"/>
            <path d="M25 18 C32 18, 32 28, 26 28" fill="none" stroke="#232632" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M10 27 C5 25, 4 19, 2 16" fill="none" stroke="#89A3C7" stroke-width="2.4" stroke-linecap="round"/>
          </g>
        </g>
        <g id="ov-flip">
          <g id="ov-body-root">
            <g id="ov-leg-l">
              <rect x="61" y="128" width="11" height="14" rx="5.5" fill="#E6DDD0" stroke="#141620" stroke-width="2.2"/>
              <g id="ov-shin-l">
                <rect x="61.5" y="138" width="10" height="12" rx="5" fill="#E6DDD0" stroke="#141620" stroke-width="2.0"/>
                <path d="M59 147 C59 143, 73 143, 74 149 C74 153, 59 153, 59 147 Z" fill="#C47B5E" stroke="#141620" stroke-width="2.2"/>
              </g>
            </g>
            <g id="ov-leg-r">
              <rect x="78" y="128" width="11" height="14" rx="5.5" fill="#E6DDD0" stroke="#141620" stroke-width="2.2"/>
              <g id="ov-shin-r">
                <rect x="78.5" y="138" width="10" height="12" rx="5" fill="#E6DDD0" stroke="#141620" stroke-width="2.0"/>
                <path d="M76 147 C76 143, 90 143, 91 149 C91 153, 76 153, 76 147 Z" fill="#C47B5E" stroke="#141620" stroke-width="2.2"/>
              </g>
            </g>
            <g id="ov-hair-back">
              <path d="M40 56 C33 78, 34 99, 44 109 C55 114, 95 114, 106 109 C116 99, 117 78, 110 56 C105 26, 45 26, 40 56 Z"
                    fill="url(#ov-hair)" stroke="#141620" stroke-width="2.3"/>
            </g>
            <path id="ov-hoodie-base" d="M49 95 C41 102, 39 120, 44 134 L106 134 C111 120, 109 102, 101 95 C92 91, 58 91, 49 95 Z"
                  fill="url(#ov-hoodie)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
            <g id="ov-outfit-coat" visibility="hidden">
              <path d="M45 94 C36 104, 34 126, 40 140 L110 140 C116 126, 114 104, 105 94 C94 89, 56 89, 45 94 Z"
                    fill="#4B3A3F" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M41 136 Q75 141 109 136" fill="none" stroke="#EAE0D0" stroke-width="3.6" stroke-linecap="round"/>
              <line x1="75" y1="98" x2="75" y2="136" stroke="#261D20" stroke-width="1.4"/>
            </g>
            <g id="ov-outfit-blanket" visibility="hidden">
              <path d="M41 94 C32 106, 33 125, 42 135 Q75 142 108 135 C117 125, 118 106, 109 94 Q92 102 75 102 Q58 102 41 94 Z"
                    fill="#3C445C" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M43 130 Q75 137 107 130" fill="none" stroke="#D9A45B" stroke-width="2.0" stroke-linecap="round"/>
            </g>
            <path d="M66 94 Q75 104 84 94 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.4"/>
            <path id="ov-hood-collar" d="M52 96 Q64 108 75 106 Q86 108 98 96 C95 90, 55 90, 52 96 Z"
                  fill="#2F3343" stroke="#141620" stroke-width="1.4"/>
            <g id="ov-outfit-scarf" visibility="hidden">
              <path d="M50 93 Q75 106 100 93 C102 102, 95 109, 75 109 C55 109, 48 102, 50 93 Z"
                    fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
              <path d="M84 103 L94 104 L91 124 L82 122 Z" fill="#C98E45" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
            </g>
            <line x1="68" y1="106" x2="67" y2="119" stroke="#DDD2C0" stroke-width="1.4" stroke-linecap="round"/>
            <line x1="82" y1="106" x2="83" y2="117" stroke="#DDD2C0" stroke-width="1.4" stroke-linecap="round"/>
            <g id="ov-hp-neck">
              <path d="M56 98 Q75 110 94 98" fill="none" stroke="#484D60" stroke-width="3.6" stroke-linecap="round"/>
              <rect x="51" y="95" width="9" height="13" rx="4" fill="#3B3F50" stroke="#141620" stroke-width="1.8"/>
              <rect x="90" y="95" width="9" height="13" rx="4" fill="#3B3F50" stroke="#141620" stroke-width="1.8"/>
            </g>
            <g id="ov-head">
              <g id="ov-hp-on" visibility="hidden">
                <path d="M39 58 C39 20, 111 20, 111 58" fill="none" stroke="#3F4457" stroke-width="5.2" stroke-linecap="round"/>
                <rect x="31" y="54" width="11" height="21" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
                <rect x="108" y="54" width="11" height="21" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
                <rect x="34" y="59" width="3.5" height="11" rx="1.6" fill="#C98E5B"/>
                <rect x="112.5" y="59" width="3.5" height="11" rx="1.6" fill="#C98E5B"/>
              </g>
              <path d="M43 56 C43 32, 107 32, 107 56 C107 78, 98 92, 75 93 C52 92, 43 78, 43 56 Z"
                    fill="#FDECE1" stroke="#141620" stroke-width="2.3"/>
              <!-- Forehead bang shadow -->
              <path d="M47 54 Q75 59 103 54 L101 44 Q75 37 49 44 Z" fill="#F0D1C0" opacity="0.52"/>
              <g id="ov-blush" opacity="0.65">
                <ellipse cx="54" cy="75" rx="6.5" ry="3.4" fill="#DF887C"/>
                <ellipse cx="96" cy="75" rx="6.5" ry="3.4" fill="#DF887C"/>
              </g>
              <g id="ov-eyes-default">
                <ellipse cx="60" cy="65" rx="8" ry="8.6" fill="#FFFDF9"/>
                <ellipse cx="90" cy="65" rx="8" ry="8.6" fill="#FFFDF9"/>
                <g id="ov-pupils">
                  <ellipse cx="60.5" cy="65.8" rx="6" ry="7" fill="url(#ov-iris)"/>
                  <ellipse cx="60.5" cy="65.4" rx="3.2" ry="3.8" fill="#231917"/>
                  <circle cx="58" cy="62.2" r="2.1" fill="#FFF"/>
                  <circle cx="62.8" cy="68.5" r="1.1" fill="#FFF4DE"/>
                  <ellipse cx="89.5" cy="65.8" rx="6" ry="7" fill="url(#ov-iris)"/>
                  <ellipse cx="89.5" cy="65.4" rx="3.2" ry="3.8" fill="#231917"/>
                  <circle cx="87" cy="62.2" r="2.1" fill="#FFF"/>
                  <circle cx="91.8" cy="68.5" r="1.1" fill="#FFF4DE"/>
                </g>
                <path d="M51 62 Q60 54 69 61" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <path d="M81 61 Q90 54 99 62" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <!-- Warm lower lid hairline -->
                <path d="M55 73 Q60 74.6 65 73" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
                <path d="M85 73 Q90 74.6 95 73" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
              </g>
              <g id="ov-eyes-blink" visibility="hidden">
                <path d="M53 66 Q60 69 67 66" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M83 66 Q90 69 97 66" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
              </g>
              <g id="ov-eyes-happy" visibility="hidden">
                <path d="M53 67 Q60 58 67 67" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <path d="M83 67 Q90 58 97 67" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
              </g>
              <g id="ov-eyes-error" visibility="hidden">
                <path d="M54 61 L66 66 L54 71" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M96 61 L84 66 L96 71" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
              </g>
              <g id="ov-eyes-sleep" visibility="hidden">
                <path d="M53 66 Q60 72 67 66" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M83 66 Q90 72 97 66" fill="none" stroke="#181620" stroke-width="2.4" stroke-linecap="round"/>
              </g>
              <!-- Subtle anime nose dot -->
              <circle cx="75" cy="72.5" r="0.85" fill="#BA8E7B"/>
              <path id="ov-mouth" d="M70 80 Q75 84 80 80" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>
              <g id="ov-glasses" visibility="hidden">
                <circle cx="60" cy="66" r="10.8" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
                <circle cx="90" cy="66" r="10.8" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.4"/>
                <path d="M70.8 65 Q75 63 79.2 65" fill="none" stroke="#C89E60" stroke-width="1.4"/>
              </g>
              <path d="M38 61 C36 26, 56 17, 75 17 C94 17, 114 26, 112 61 C108 48, 100 40, 91 38 C86 50, 83 56, 80 57 C78 48, 76 41, 74 37 C71 49, 68 56, 63 58 C61 49, 59 42, 55 39 C49 47, 45 54, 41 60 Z"
                    fill="url(#ov-hair)" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <g id="ov-hair-l">
                <path d="M43 50 C37 67, 39 85, 46 95 C49 84, 49 69, 49 56 Z" fill="url(#ov-hair)" stroke="#141620" stroke-width="1.9"/>
              </g>
              <g id="ov-hair-r">
                <path d="M107 50 C113 67, 111 85, 104 95 C101 84, 101 69, 101 56 Z" fill="url(#ov-hair)" stroke="#141620" stroke-width="1.9"/>
              </g>
              <g id="ov-ahoge">
                <path d="M74 18 C72 8, 81 5, 85 10 C80 11, 78 14, 77 18" fill="url(#ov-hair)" stroke="#141620" stroke-width="1.9" stroke-linecap="round"/>
              </g>
              <!-- Double hair-sheen highlight ribbon -->
              <path d="M51 35 Q63 31 72 34" fill="none" stroke="#59607D" stroke-width="2.2" stroke-linecap="round" opacity="0.65"/>
              <path d="M79 34 Q89 32 97 37" fill="none" stroke="#59607D" stroke-width="1.9" stroke-linecap="round" opacity="0.55"/>
              <g id="ov-hairpin-default" transform="rotate(-14 95 43)">
                <rect x="89" y="41" width="11" height="2.4" rx="1.2" fill="#D9A45B" stroke="#181620" stroke-width="0.9"/>
                <rect x="91" y="45" width="9" height="2" rx="1" fill="#C97A5C" stroke="#181620" stroke-width="0.9"/>
              </g>
              <g id="ov-outfit-star-pin" visibility="hidden" transform="translate(95 43)">
                <polygon points="0,-7 2.1,-2.2 7.2,-2.2 3.1,1 4.6,6 0,3.1 -4.6,6 -3.1,1 -7.2,-2.2 -2.1,-2.2"
                         fill="#E7B973" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
              </g>
              <g id="ov-outfit-cat-ears" visibility="hidden">
                <path d="M45 33 L39 12 L58 24 Z" fill="#35394A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
                <path d="M46 29 L43 18 L54 25 Z" fill="#D9A45B"/>
                <path d="M105 33 L111 12 L92 24 Z" fill="#35394A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
                <path d="M104 29 L107 18 L96 25 Z" fill="#D9A45B"/>
              </g>
              <g id="ov-outfit-beanie" visibility="hidden">
                <path d="M38 44 C39 18, 56 12, 75 12 C94 12, 111 18, 112 44 Z"
                      fill="#C47B5E" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <rect x="36" y="38" width="78" height="10" rx="5" fill="#D9A45B" stroke="#141620" stroke-width="2.0"/>
              </g>
            </g>

            <!-- Outlined connected sleeves (outer #141620 15px + inner .ov-sleeve 11px) -->
            <g id="ov-prop-walk">
              <g id="ov-arm-l">
                <path d="M47 104 C41 114, 42 124, 48 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M47 104 C41 114, 42 124, 48 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle cx="48" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              </g>
              <g id="ov-arm-r">
                <path d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle cx="102" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              </g>
            </g>
            <g id="ov-prop-stretch" visibility="hidden">
              <path d="M48 102 C36 74, 34 46, 44 22" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 102 C36 74, 34 46, 44 22" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="44" cy="22" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="45" cy="15" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M102 102 C114 74, 116 46, 106 22" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 102 C114 74, 116 46, 106 22" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="106" cy="22" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="105" cy="15" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-lean" visibility="hidden">
              <path d="M47 104 C36 102, 30 94, 26 84" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M47 104 C36 102, 30 94, 26 84" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="26" cy="84" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="22" cy="79" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="102" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-hang" visibility="hidden">
              <path d="M50 100 C46 72, 50 40, 56 14" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M50 100 C46 72, 50 40, 56 14" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="56" cy="14" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M100 100 C104 72, 100 40, 94 14" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M100 100 C104 72, 100 40, 94 14" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="94" cy="14" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-fall" visibility="hidden">
              <path d="M47 102 C36 88, 30 74, 34 62" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M47 102 C36 88, 30 74, 34 62" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="34" cy="62" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M103 102 C114 88, 120 74, 116 62" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M103 102 C114 88, 120 74, 116 62" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle cx="116" cy="62" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-peek" visibility="hidden">
              <path d="M49 104 C44 108, 43 113, 44 116" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M49 104 C44 108, 43 113, 44 116" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="44" cy="116" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="38" cy="114" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M102 104 C107 113, 106 121, 102 126" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C107 113, 106 121, 102 126" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="102" cy="126" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-knock" visibility="hidden">
              <path d="M48 104 C44 113, 46 121, 52 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 113, 46 121, 52 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="52" cy="124" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <g id="ov-knock-arm">
                <path d="M102 104 C112 94, 114 82, 108 74" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M102 104 C112 94, 114 82, 108 74" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle cx="108" cy="72" r="5.5" fill="#FDECE1" stroke="#141620" stroke-width="1.9"/>
              </g>
            </g>
            <g id="ov-prop-sip" visibility="hidden">
              <path d="M48 104 C45 116, 51 122, 62 122" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C45 116, 51 122, 62 122" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C105 116, 99 122, 88 122" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C105 116, 99 122, 88 122" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="62" cy="122" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse cx="88" cy="122" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <rect x="64" y="112" width="22" height="21" rx="5" fill="#EAE1D2" stroke="#141620" stroke-width="2.1"/>
              <circle cx="75" cy="122" r="3" fill="#C97A5C"/>
            </g>
            <g id="ov-prop-think" visibility="hidden">
              <path d="M48 104 C44 114, 47 122, 55 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 114, 47 122, 55 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="55" cy="124" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M101 104 C104 114, 96 112, 87 98" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M101 104 C104 114, 96 112, 87 98" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="87" cy="98" rx="6.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="84" cy="91" r="4" fill="#FDECE1" stroke="#141620" stroke-width="1.5"/>
            </g>
            <g id="ov-prop-read" visibility="hidden">
              <path d="M48 104 C42 111, 42 118, 47 123" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C42 111, 42 118, 47 123" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C108 111, 108 118, 103 123" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C108 111, 108 118, 103 123" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M46 108 L74 113 L74 137 L44 133 Z" fill="#E9E0D0" stroke="#141620" stroke-width="2.1"/>
              <path d="M104 108 L76 113 L76 137 L106 133 Z" fill="#DFD5C3" stroke="#141620" stroke-width="2.1"/>
              <ellipse cx="47" cy="123" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse cx="103" cy="123" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-type" visibility="hidden">
              <path d="M48 104 C44 114, 47 120, 56 121" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 114, 47 120, 56 121" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C106 114, 103 120, 94 121" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C106 114, 103 120, 94 121" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M36 125 L114 125 L118 138 L32 138 Z" fill="#232632" stroke="#141620" stroke-width="2.1"/>
              <rect x="44" y="129" width="26" height="3.2" rx="1" fill="#4C5269"/>
              <rect x="74" y="129" width="32" height="3.2" rx="1" fill="#D9A45B"/>
              <g id="ov-type-l"><ellipse cx="56" cy="121" rx="7.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/></g>
              <g id="ov-type-r"><ellipse cx="94" cy="121" rx="7.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/></g>
            </g>
            <g id="ov-prop-terminal" visibility="hidden">
              <path d="M48 104 C41 112, 40 120, 44 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C41 112, 40 120, 44 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C109 112, 110 120, 106 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C109 112, 110 120, 106 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="44" y="108" width="62" height="30" rx="5.5" fill="#141720" stroke="#565C72" stroke-width="1.8"/>
              <path d="M53 119 L58 122 L53 125" fill="none" stroke="#E2AE68" stroke-width="1.8" stroke-linecap="round"/>
              <rect x="62" y="121" width="20" height="2.6" rx="1.2" fill="#C97A5C"/>
              <rect x="53" y="129" width="38" height="2.6" rx="1.2" fill="#7EA88C"/>
              <ellipse cx="44" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse cx="106" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-inspect" visibility="hidden">
              <path d="M48 104 C43 114, 44 123, 50 127" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C43 114, 44 123, 50 127" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="50" cy="127" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M102 104 C109 109, 111 114, 107 118" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C109 109, 111 114, 107 118" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <line x1="101" y1="106" x2="112" y2="126" stroke="#7E5238" stroke-width="4.2" stroke-linecap="round"/>
              <circle cx="95" cy="95" r="12.5" fill="#E9DEC9" fill-opacity="0.16" stroke="#D9A45B" stroke-width="2.6"/>
              <ellipse cx="107" cy="118" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-flustered" visibility="hidden">
              <path d="M50 105 C45 104, 44 101, 46 99" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M50 105 C45 104, 44 101, 46 99" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M100 105 C105 104, 106 101, 104 99" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M100 105 C105 104, 106 101, 104 99" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="46" cy="99" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="43" cy="92" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <ellipse cx="104" cy="99" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="107" cy="92" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-cheer" visibility="hidden">
              <path d="M49 102 C38 96, 35 88, 36 80" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M49 102 C38 96, 35 88, 36 80" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M101 102 C112 96, 115 88, 114 80" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M101 102 C112 96, 115 88, 114 80" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse cx="36" cy="80" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="36" cy="73" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <ellipse cx="114" cy="80" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="114" cy="73" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-sleep" visibility="hidden">
              <rect class="ov-sleep-sleeve" x="40" y="122" width="70" height="16" rx="8" fill="#323647" stroke="#141620" stroke-width="2.1"/>
              <rect x="46" y="125" width="16" height="10" rx="5" fill="#C47B5E" stroke="#141620" stroke-width="1.6"/>
              <rect x="88" y="125" width="16" height="10" rx="5" fill="#C47B5E" stroke="#141620" stroke-width="1.6"/>
            </g>
          </g>
        </g>
      </svg>
    `;

    // Full-window SVG layer for world-space articulated Muka chain so climbing/curling never clips.
    this.mukaSvg = document.createElementNS(SVG_NS, 'svg');
    this.mukaSvg.setAttribute('class', 'muka-layer');
    this.mukaSvg.innerHTML = `
      <defs>
        <linearGradient id="ov-muka-seg" x1="0" y1="0" x2="0" y2="1">
          <stop id="ov-muka-top" offset="0%" stop-color="#966248"/>
          <stop id="ov-muka-bot" offset="100%" stop-color="#583626"/>
        </linearGradient>
      </defs>
      <g id="muka-hit-group" class="muka-hit interactive">
        <g id="ov-muka-legs"></g>
        <g id="ov-muka-body"></g>
        <g id="ov-muka-head">
          <path id="ov-muka-al" fill="none" stroke="#DDA968" stroke-width="2" stroke-linecap="round"/>
          <circle id="ov-muka-tl" r="1.9" fill="#E8B973"/>
          <path id="ov-muka-ar" fill="none" stroke="#DDA968" stroke-width="2" stroke-linecap="round"/>
          <circle id="ov-muka-tr" r="1.9" fill="#E8B973"/>
          <circle cx="0" cy="0" r="8.8" fill="url(#ov-muka-seg)" stroke="#16141A" stroke-width="1.9"/>
          <ellipse cx="-2.4" cy="-4.6" rx="2.4" ry="1.2" fill="#FFF4DE" opacity="0.52"/>
          <g id="ov-mf-default">
            <circle cx="-3.1" cy="-0.4" r="1.7" fill="#18151C"/>
            <circle cx="-3.7" cy="-1.0" r="0.65" fill="#FFF7EB"/>
            <circle cx="3.1" cy="-0.4" r="1.7" fill="#18151C"/>
            <circle cx="2.5" cy="-1.0" r="0.65" fill="#FFF7EB"/>
            <ellipse cx="-5.2" cy="2.2" rx="1.7" ry="1" fill="#E08478" opacity="0.75"/>
            <ellipse cx="5.2" cy="2.2" rx="1.7" ry="1" fill="#E08478" opacity="0.75"/>
            <path d="M-1.7 2.7 Q0 4.2 1.7 2.7" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="ov-mf-happy" visibility="hidden">
            <path d="M-5 0 Q-3.1 -2.5 -1.3 0" fill="none" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>
            <path d="M1.3 0 Q3.1 -2.5 5 0" fill="none" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>
            <path d="M-2 2.6 Q0 4.6 2 2.6" fill="none" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>
          </g>
          <g id="ov-mf-dizzy" visibility="hidden">
            <path d="M-4.6 -1.7 L-1.7 1.2 M-1.7 -1.7 L-4.6 1.2" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>
            <path d="M1.7 -1.7 L4.6 1.2 M4.6 -1.7 L1.7 1.2" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>
          </g>
          <g id="ov-mf-sleep" visibility="hidden">
            <path d="M-4.8 0 Q-3.1 1.8 -1.5 0" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>
            <path d="M1.5 0 Q3.1 1.8 4.8 0" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="ov-muka-wrench" visibility="hidden" transform="translate(-11, 2) rotate(-28)">
            <rect x="-2" y="-1.3" width="9" height="2.6" rx="1" fill="#D9A45B" stroke="#16141A" stroke-width="0.9"/>
            <path d="M-1.5 -2.6 A3.2 3.2 0 1 0 -1.5 2.6 L-3.6 1.2 L-3.6 -1.2 Z" fill="#D9A45B" stroke="#16141A" stroke-width="0.9" stroke-linejoin="round"/>
          </g>
          <g id="ov-muka-bowtie" visibility="hidden" transform="translate(0, 9)">
            <polygon points="0,0 -6,-3.5 -6,3.5" fill="#C97A5C" stroke="#16141A" stroke-width="1"/>
            <polygon points="0,0 6,-3.5 6,3.5" fill="#C97A5C" stroke="#16141A" stroke-width="1"/>
            <circle cx="0" cy="0" r="1.8" fill="#D9A45B" stroke="#16141A" stroke-width="0.9"/>
          </g>
          <g id="ov-muka-scoreboard" visibility="hidden" transform="translate(0, -24)">
            <rect x="-29" y="-11" width="58" height="18" rx="4" fill="#181A24" stroke="#D9A45B" stroke-width="1.4"/>
            <text id="ov-muka-score-text" x="0" y="1" text-anchor="middle" fill="#EFE9DF" font-family="ui-monospace, monospace" font-size="9.5" font-weight="600"></text>
          </g>
        </g>
      </g>
      <g id="ov-babies-layer"></g>
    `;

    this.babyLabelsEl = document.createElement('div');
    this.babyLabelsEl.className = 'baby-labels-layer';
    el.append(this.neneEl, this.mukaSvg, this.babyLabelsEl);

    this.neneSvg = this.neneEl.querySelector('svg') as SVGSVGElement;
    this.ovFlip = this.neneSvg.querySelector('#ov-flip') as SVGGElement;
    this.ovBodyRoot = this.neneSvg.querySelector('#ov-body-root') as SVGGElement;
    this.ovHairBack = this.neneSvg.querySelector('#ov-hair-back') as SVGGElement;
    this.ovHead = this.neneSvg.querySelector('#ov-head') as SVGGElement;
    this.ovHairL = this.neneSvg.querySelector('#ov-hair-l') as SVGGElement;
    this.ovHairR = this.neneSvg.querySelector('#ov-hair-r') as SVGGElement;
    this.ovAhoge = this.neneSvg.querySelector('#ov-ahoge') as SVGGElement;
    this.ovLegL = this.neneSvg.querySelector('#ov-leg-l') as SVGGElement;
    this.ovLegR = this.neneSvg.querySelector('#ov-leg-r') as SVGGElement;
    this.ovShinL = this.neneSvg.querySelector('#ov-shin-l') as SVGGElement;
    this.ovShinR = this.neneSvg.querySelector('#ov-shin-r') as SVGGElement;
    this.ovArmL = this.neneSvg.querySelector('#ov-arm-l') as SVGGElement;
    this.ovArmR = this.neneSvg.querySelector('#ov-arm-r') as SVGGElement;
    this.ovHpOn = this.neneSvg.querySelector('#ov-hp-on') as SVGGElement;
    this.ovHpNeck = this.neneSvg.querySelector('#ov-hp-neck') as SVGGElement;
    this.ovGlasses = this.neneSvg.querySelector('#ov-glasses') as SVGGElement;
    this.ovEyesDefault = this.neneSvg.querySelector('#ov-eyes-default') as SVGGElement;
    this.ovEyesBlink = this.neneSvg.querySelector('#ov-eyes-blink') as SVGGElement;
    this.ovEyesHappy = this.neneSvg.querySelector('#ov-eyes-happy') as SVGGElement;
    this.ovEyesError = this.neneSvg.querySelector('#ov-eyes-error') as SVGGElement;
    this.ovEyesSleep = this.neneSvg.querySelector('#ov-eyes-sleep') as SVGGElement;
    this.ovPupils = this.neneSvg.querySelector('#ov-pupils') as SVGGElement;
    this.ovMouth = this.neneSvg.querySelector('#ov-mouth') as SVGPathElement;
    this.ovBlush = this.neneSvg.querySelector('#ov-blush') as SVGGElement;
    this.ovShadow = this.neneSvg.querySelector('#ov-shadow') as SVGEllipseElement;
    this.ovHairpinDefault = this.neneSvg.querySelector('#ov-hairpin-default') as SVGGElement;
    this.ovHoodieBase = this.neneSvg.querySelector('#ov-hoodie-base') as SVGPathElement;
    this.ovOutfitScarf = this.neneSvg.querySelector('#ov-outfit-scarf') as SVGGElement;
    this.ovOutfitCoat = this.neneSvg.querySelector('#ov-outfit-coat') as SVGGElement;
    this.ovOutfitBlanket = this.neneSvg.querySelector('#ov-outfit-blanket') as SVGGElement;
    this.ovOutfitCatEars = this.neneSvg.querySelector('#ov-outfit-cat-ears') as SVGGElement;
    this.ovOutfitBeanie = this.neneSvg.querySelector('#ov-outfit-beanie') as SVGGElement;
    this.ovOutfitStarPin = this.neneSvg.querySelector('#ov-outfit-star-pin') as SVGGElement;
    this.ovDeskGroup = this.neneSvg.querySelector('#ov-desk-props') as SVGGElement;
    for (const dk of ['desk-cushion', 'desk-lamp', 'desk-fern', 'desk-kettle']) {
      this.ovDeskProps[dk] = this.neneSvg.querySelector(`#ov-${dk}`) as SVGGElement;
    }

    for (const k of [
      'walk', 'stretch', 'lean', 'hang', 'fall', 'peek', 'knock', 'sip', 'think', 'read',
      'type', 'terminal', 'inspect', 'flustered', 'cheer', 'sleep',
    ]) {
      this.ovProps[k] = this.neneSvg.querySelector(`#ov-prop-${k}`) as SVGGElement;
    }

    this.mukaGroup = this.mukaSvg.querySelector('#muka-hit-group') as SVGGElement;
    this.mukaHead = this.mukaSvg.querySelector('#ov-muka-head') as SVGGElement;
    this.mukaAL = this.mukaSvg.querySelector('#ov-muka-al') as SVGPathElement;
    this.mukaAR = this.mukaSvg.querySelector('#ov-muka-ar') as SVGPathElement;
    this.mukaTL = this.mukaSvg.querySelector('#ov-muka-tl') as SVGCircleElement;
    this.mukaTR = this.mukaSvg.querySelector('#ov-muka-tr') as SVGCircleElement;
    this.mukaWrench = this.mukaSvg.querySelector('#ov-muka-wrench') as SVGGElement;
    this.mukaBowtie = this.mukaSvg.querySelector('#ov-muka-bowtie') as SVGGElement;
    this.mukaScoreGroup = this.mukaSvg.querySelector('#ov-muka-scoreboard') as SVGGElement;
    this.mukaScoreText = this.mukaSvg.querySelector('#ov-muka-score-text') as SVGTextElement;
    this.babiesGroup = this.mukaSvg.querySelector('#ov-babies-layer') as SVGGElement;
    this.mfDefault = this.mukaSvg.querySelector('#ov-mf-default') as SVGGElement;
    this.mfHappy = this.mukaSvg.querySelector('#ov-mf-happy') as SVGGElement;
    this.mfDizzy = this.mukaSvg.querySelector('#ov-mf-dizzy') as SVGGElement;
    this.mfSleep = this.mukaSvg.querySelector('#ov-mf-sleep') as SVGGElement;

    const legsLayer = this.mukaSvg.querySelector('#ov-muka-legs') as SVGGElement;
    const bodyLayer = this.mukaSvg.querySelector('#ov-muka-body') as SVGGElement;
    this.mukaSegs = [];
    this.mukaStripes = [];
    this.mukaSpecs = [];
    this.mukaLegs = [];
    for (let i = 6; i >= 1; i--) {
      const ll = document.createElementNS(SVG_NS, 'path');
      ll.setAttribute('fill', 'none');
      ll.setAttribute('stroke', '#DDA968');
      ll.setAttribute('stroke-width', '2.0');
      ll.setAttribute('stroke-linecap', 'round');
      ll.setAttribute('stroke-linejoin', 'round');
      const lr = document.createElementNS(SVG_NS, 'path');
      lr.setAttribute('fill', 'none');
      lr.setAttribute('stroke', '#DDA968');
      lr.setAttribute('stroke-width', '2.0');
      lr.setAttribute('stroke-linecap', 'round');
      lr.setAttribute('stroke-linejoin', 'round');
      legsLayer.append(ll, lr);
      this.mukaLegs.push(ll, lr);

      const seg = document.createElementNS(SVG_NS, 'circle');
      const r = 7.8 - (i - 1) * 0.45;
      seg.setAttribute('r', String(r));
      seg.setAttribute('fill', 'url(#ov-muka-seg)');
      seg.setAttribute('stroke', '#16141A');
      seg.setAttribute('stroke-width', '1.8');
      bodyLayer.appendChild(seg);
      this.mukaSegs.push(seg);

      const stripe = document.createElementNS(SVG_NS, 'path');
      stripe.setAttribute('fill', 'none');
      stripe.setAttribute('stroke', '#E2AE68');
      stripe.setAttribute('stroke-width', '1.6');
      stripe.setAttribute('stroke-linecap', 'round');
      bodyLayer.appendChild(stripe);
      this.mukaStripes.push(stripe);

      const spec = document.createElementNS(SVG_NS, 'ellipse');
      spec.setAttribute('rx', (r * 0.28).toFixed(1));
      spec.setAttribute('ry', (r * 0.16).toFixed(1));
      spec.setAttribute('fill', '#FFF4DE');
      spec.setAttribute('opacity', '0.52');
      bodyLayer.appendChild(spec);
      this.mukaSpecs.push(spec);
    }
    this.applyOutfitDom();
  }

  public setOutfit(outfit: RendererOutfit | null): void {
    this.outfit = outfit;
    this.applyOutfitDom();
  }

  public setScoreboard(text: string | null): void {
    this.scoreboardText = text || null;
  }

  public setMukaOverride(o: { wrench?: boolean; scoreboard?: string | null } | null): void {
    this.mukaOverride = o;
  }

  public setBabies(babies: BabyActor[], overflow: number): void {
    this.babies = Array.isArray(babies) ? babies.slice(0, 6) : [];
    this.babyOverflow = Math.max(0, Math.floor(overflow || 0));
  }

  private applyOutfitDom(): void {
    if (!this.ovOutfitScarf) return;
    const o = this.outfit;
    const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
    const coatOn = Boolean(o?.coat || o?.neck === 'winter-coat');
    const beanieOn = o?.head === 'beanie';

    this.ovOutfitScarf.setAttribute('visibility', o?.neck === 'scarf' ? 'visible' : 'hidden');
    this.ovOutfitCoat.setAttribute('visibility', coatOn ? 'visible' : 'hidden');
    this.ovHoodieBase.setAttribute('visibility', coatOn ? 'hidden' : 'visible');
    this.ovOutfitBlanket.setAttribute('visibility', o?.blanket ? 'visible' : 'hidden');
    this.ovOutfitCatEars.setAttribute('visibility', o?.head === 'cat-ears' ? 'visible' : 'hidden');
    this.ovOutfitBeanie.setAttribute('visibility', beanieOn ? 'visible' : 'hidden');
    this.ovAhoge.setAttribute('visibility', beanieOn ? 'hidden' : 'visible');
    this.ovOutfitStarPin.setAttribute('visibility', hasStarPin ? 'visible' : 'hidden');
    this.ovHairpinDefault.setAttribute('visibility', hasStarPin ? 'hidden' : 'visible');

    const pal = resolveHoodiePalette(o);
    const sleeveColor = resolveSleeveColor(o);
    const sleepSleeveColor = resolveSleepSleeveColor(o);

    this.neneSvg?.querySelector('#ov-hoodie-top')?.setAttribute('stop-color', pal.top);
    this.neneSvg?.querySelector('#ov-hoodie-bot')?.setAttribute('stop-color', pal.bot);
    this.neneSvg?.querySelector('#ov-hood-collar')?.setAttribute('fill', pal.collar);

    const sleeves = this.neneSvg?.querySelectorAll('.ov-sleeve');
    if (sleeves) {
      for (const s of sleeves) s.setAttribute('stroke', sleeveColor);
    }
    const sleepSleeves = this.neneSvg?.querySelectorAll('.ov-sleep-sleeve');
    if (sleepSleeves) {
      for (const s of sleepSleeves) s.setAttribute('fill', sleepSleeveColor);
    }

    if (this.mukaBowtie) {
      const hasBowtie = o?.muka === 'muka-bowtie' || o?.muka === 'bowtie';
      this.mukaBowtie.setAttribute('visibility', hasBowtie ? 'visible' : 'hidden');
    }

    for (const [dk, el] of Object.entries(this.ovDeskProps)) {
      el?.setAttribute('visibility', o?.desk === dk ? 'visible' : 'hidden');
    }

    const mPal = resolveMukaSkinPalette(o);
    this.mukaSvg?.querySelector('#ov-muka-top')?.setAttribute('stop-color', mPal.gradTop);
    this.mukaSvg?.querySelector('#ov-muka-bot')?.setAttribute('stop-color', mPal.gradBot);
    for (const st of this.mukaStripes) st.setAttribute('stroke', mPal.stripe);
    for (const lg of this.mukaLegs) lg.setAttribute('stroke', mPal.legs);
    this.mukaAL?.setAttribute('stroke', mPal.legs);
    this.mukaAR?.setAttribute('stroke', mPal.legs);
    this.mukaTL?.setAttribute('fill', mPal.tip);
    this.mukaTR?.setAttribute('fill', mPal.tip);
  }

  public resize(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    if (!this.mukaSvg) return;
    this.mukaSvg.setAttribute('viewBox', `0 0 ${Math.max(1, Math.round(w))} ${Math.max(1, Math.round(h))}`);
  }

  public setOpacity(alpha: number): void {
    const val = String(Math.max(0, Math.min(1, alpha)));
    if (this.neneEl) {
      this.neneEl.style.transition = 'opacity 180ms ease';
      this.neneEl.style.opacity = val;
    }
    if (this.mukaSvg) {
      this.mukaSvg.style.transition = 'opacity 180ms ease';
      this.mukaSvg.style.opacity = val;
    }
  }

  public triggerSquish(amount: number): void {
    this.squish = amount;
  }

  public setCursor(p: Vec | null): void {
    this.cursor = p;
  }

  public setLookTarget(p: Vec | null): void {
    this.lookTarget = p;
  }

  public draw(frame: ActorFrame, snap: PetSnapshot, dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.elapsed += safeDt;
    const t = this.elapsed;

    const vx = this.prevPos && safeDt > 1e-4 ? (frame.pos.x - this.prevPos.x) / safeDt : 0;
    const vy = this.prevPos && safeDt > 1e-4 ? (frame.pos.y - this.prevPos.y) / safeDt : 0;
    this.prevPos = { x: frame.pos.x, y: frame.pos.y };

    // Blink scheduler
    if (t >= this.nextBlinkAt) {
      this.blinkUntil = t + 0.13;
      this.nextBlinkAt = t + 2.6 + Math.random() * 2.8;
    }

    // Spring squish (always use clamped safeDt so tab-switch spikes never explode the spring)
    this.squishVel += (-140 * this.squish - 12 * this.squishVel) * safeDt;
    this.squish += this.squishVel * safeDt;

    const pose = frame.pose;
    const lockedPose = ['think', 'read', 'type', 'terminal', 'inspect'].includes(pose);
    const hpOn = lockedPose || Boolean(this.outfit?.headphones);
    this.ovHpOn.setAttribute('visibility', hpOn ? 'visible' : 'hidden');
    this.ovHpNeck.setAttribute('visibility', hpOn ? 'hidden' : 'visible');
    this.ovGlasses.setAttribute('visibility', pose === 'read' || pose === 'inspect' ? 'visible' : 'hidden');

    const propKey = this.ovProps[pose] ? pose : 'walk';
    for (const [k, el] of Object.entries(this.ovProps)) {
      el.setAttribute('visibility', k === propKey ? 'visible' : 'hidden');
    }

    // Expressions
    const isBlink = t < this.blinkUntil && (frame.expr === 'default' || frame.expr === 'focused');
    let eyeMode: 'default' | 'blink' | 'happy' | 'error' | 'sleep' = 'default';
    if (frame.expr === 'happy') eyeMode = 'happy';
    else if (frame.expr === 'error') eyeMode = 'error';
    else if (frame.expr === 'sleep' || frame.expr === 'yawn' || pose === 'stretch') eyeMode = 'sleep';
    else if (isBlink) eyeMode = 'blink';

    this.ovEyesDefault.setAttribute('visibility', eyeMode === 'default' ? 'visible' : 'hidden');
    this.ovEyesBlink.setAttribute('visibility', eyeMode === 'blink' ? 'visible' : 'hidden');
    this.ovEyesHappy.setAttribute('visibility', eyeMode === 'happy' ? 'visible' : 'hidden');
    this.ovEyesError.setAttribute('visibility', eyeMode === 'error' ? 'visible' : 'hidden');
    this.ovEyesSleep.setAttribute('visibility', eyeMode === 'sleep' ? 'visible' : 'hidden');

    this.ovMouth.setAttribute('fill', 'none');
    if (frame.expr === 'yawn' || pose === 'stretch') {
      this.ovMouth.setAttribute('d', 'M75 76 A3.5 5 0 1 0 75 86 A3.5 5 0 1 0 75 76 Z');
      this.ovMouth.setAttribute('fill', '#D67C76');
      this.ovBlush.setAttribute('opacity', '0.72');
    } else if (frame.expr === 'happy') {
      this.ovMouth.setAttribute('d', 'M69 79 Q75 86 81 79');
      this.ovBlush.setAttribute('opacity', '0.9');
    } else if (frame.expr === 'error') {
      this.ovMouth.setAttribute('d', 'M69 82 Q72 79 75 81 Q78 83 81 80');
      this.ovBlush.setAttribute('opacity', '0.88');
    } else if (frame.expr === 'surprised' || pose === 'held' || pose === 'fall') {
      this.ovMouth.setAttribute('d', 'M73 81 Q75 85 77 81');
      this.ovBlush.setAttribute('opacity', '0.82');
    } else if (frame.expr === 'sleep') {
      this.ovMouth.setAttribute('d', 'M72 80 Q75 83 78 80');
      this.ovBlush.setAttribute('opacity', '0.72');
    } else {
      this.ovMouth.setAttribute('d', 'M70 80 Q75 84 80 80');
      this.ovBlush.setAttribute('opacity', '0.64');
    }

    // Shadow hidden while climbing/hanging/falling; stays grounded beneath feet during sit/sleep
    const grounded = !['climb', 'hang', 'fall', 'held'].includes(pose);
    const sitDrop = pose === 'sit' || pose === 'sit-ledge' ? 8 : 0;
    const sleepDrop = pose === 'sleep' ? 12 : 0;
    this.ovShadow.setAttribute('opacity', grounded ? '0.45' : '0');
    this.ovShadow.setAttribute('cy', (156 + sitDrop * 0.45 + sleepDrop * 0.5).toFixed(1));
    this.ovShadow.setAttribute('rx', pose === 'sit' || pose === 'sleep' ? '32' : '28');

    // Facing flip + land squish + hair fall stretch
    this.ovFlip.setAttribute('transform', frame.facing === 1 ? 'translate(150 0) scale(-1 1)' : '');

    const landSquish = pose === 'land' ? 0.18 * Math.max(0, 1 - frame.poseT / 0.3) : 0;
    const totalSquish = this.squish + landSquish;
    const sx = 1 + totalSquish;
    const sy = 1 - totalSquish * 0.85;

    const gait = pose === 'walk' ? Math.max(0.5, Math.min(2, frame.gait ?? 1)) : 1;
    const walkFreq = pose === 'run' ? 16.6 : 9.7 * gait;
    // Rise on passing stance (cos peak) and plant feet cleanly at full stride (sin peak).
    const bobY =
      pose === 'walk' || pose === 'run'
        ? -Math.abs(Math.cos(frame.poseT * walkFreq)) * (pose === 'run' ? 5 : 3.2)
        : pose === 'cheer'
          ? -Math.abs(Math.sin(t * 5.6)) * 7
          : Math.sin(t * (pose === 'sleep' ? 1.3 : 2.3)) * 1.5;

    this.ovBodyRoot.setAttribute(
      'transform',
      `translate(75 ${150 + bobY + sitDrop + sleepDrop}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-75 -150)`
    );

    this.ovHairBack.setAttribute(
      'transform',
      pose === 'fall' ? 'translate(75 60) scale(1 1.08) translate(-75 -60)' : ''
    );

    // Secondary hair-lock & ahoge spring lag driven by horizontal velocity and bob
    const flipSign = frame.facing === 1 ? -1 : 1;
    const hairTarget = Math.max(-14, Math.min(14, -vx * 0.045 * flipSign + bobY * 0.55));
    this.hairLagVel += (90 * (hairTarget - this.hairLag) - 10 * this.hairLagVel) * safeDt;
    this.hairLag += this.hairLagVel * safeDt;

    const ahogeTarget = Math.max(
      -18,
      Math.min(18, -vx * 0.06 * flipSign + Math.sin(t * 2.1) * 4 + (pose === 'fall' ? 12 : 0))
    );
    this.ahogeLagVel += (120 * (ahogeTarget - this.ahogeLag) - 9 * this.ahogeLagVel) * safeDt;
    this.ahogeLag += this.ahogeLagVel * safeDt;

    const fallFlare = pose === 'fall' ? 10 : 0;
    this.ovHairL.setAttribute(
      'transform',
      `translate(45 52) rotate(${(this.hairLag + fallFlare).toFixed(2)}) translate(-45 -52)`
    );
    this.ovHairR.setAttribute(
      'transform',
      `translate(105 52) rotate(${(this.hairLag - fallFlare).toFixed(2)}) translate(-105 -52)`
    );
    this.ovAhoge.setAttribute(
      'transform',
      `translate(75 18) rotate(${this.ahogeLag.toFixed(2)}) translate(-75 -18)`
    );

    // Limb animations (including bent-leg sit / sit-ledge)
    this.ovShinL.setAttribute('transform', '');
    this.ovShinR.setAttribute('transform', '');
    if (pose === 'held') {
      const kick = Math.sin(t * 14) * 18;
      const flail = Math.sin(t * 11) * 7;
      this.ovLegL.setAttribute('transform', `translate(66 130) rotate(${kick.toFixed(1)}) translate(-66 -130)`);
      this.ovLegR.setAttribute('transform', `translate(84 130) rotate(${(-kick).toFixed(1)}) translate(-84 -130)`);
      this.ovArmL.setAttribute('transform', `translate(47 104) rotate(${(52 + flail).toFixed(1)}) translate(-47 -104)`);
      this.ovArmR.setAttribute('transform', `translate(103 104) rotate(${(-52 - flail).toFixed(1)}) translate(-103 -104)`);
    } else if (pose === 'walk' || pose === 'run') {
      const amp = pose === 'run' ? 28 : 20;
      const step = Math.sin(frame.poseT * walkFreq) * amp;
      this.ovLegL.setAttribute('transform', `translate(66 130) rotate(${step.toFixed(1)}) translate(-66 -130)`);
      this.ovLegR.setAttribute('transform', `translate(84 130) rotate(${(-step).toFixed(1)}) translate(-84 -130)`);
      this.ovArmL.setAttribute('transform', `translate(47 104) rotate(${(-step * 0.7).toFixed(1)}) translate(-47 -104)`);
      this.ovArmR.setAttribute('transform', `translate(103 104) rotate(${(step * 0.7).toFixed(1)}) translate(-103 -104)`);
    } else if (pose === 'climb') {
      const climbMoving = Math.abs(vy) > 4;
      if (climbMoving) {
        this.climbPhase += safeDt * Math.PI * 6.8 * (vy > 4 ? -1 : 1);
      }
      const cStep = climbMoving ? Math.sin(this.climbPhase) * 18 : 0;
      this.ovLegL.setAttribute('transform', `translate(66 130) rotate(${cStep.toFixed(1)}) translate(-66 -130)`);
      this.ovLegR.setAttribute('transform', `translate(84 130) rotate(${(-cStep).toFixed(1)}) translate(-84 -130)`);
      this.ovArmL.setAttribute('transform', `translate(47 104) rotate(${(-cStep).toFixed(1)}) translate(-47 -104)`);
      this.ovArmR.setAttribute('transform', `translate(103 104) rotate(${cStep.toFixed(1)}) translate(-103 -104)`);
    } else if (pose === 'hang') {
      const swing = Math.sin(t * Math.PI * 3.6) * 12;
      this.ovLegL.setAttribute('transform', `translate(66 130) rotate(${swing.toFixed(1)}) translate(-66 -130)`);
      this.ovLegR.setAttribute('transform', `translate(84 130) rotate(${(swing * 0.85).toFixed(1)}) translate(-84 -130)`);
      this.ovArmL.setAttribute('transform', '');
      this.ovArmR.setAttribute('transform', '');
    } else if (pose === 'sit' || pose === 'sit-ledge') {
      const swing = pose === 'sit-ledge' ? Math.sin(t * 3.2) * 12 : 0;
      // Thighs splay slightly forward/outward; knees bend cleanly downward (dangling on sit-ledge).
      this.ovLegL.setAttribute('transform', `translate(66 131) rotate(26) translate(-66 -131)`);
      this.ovLegR.setAttribute('transform', `translate(84 131) rotate(-26) translate(-84 -131)`);
      this.ovShinL.setAttribute(
        'transform',
        `translate(66 140) rotate(${(-22 + swing).toFixed(1)}) translate(-66 -140)`
      );
      this.ovShinR.setAttribute(
        'transform',
        `translate(84 140) rotate(${(22 - swing).toFixed(1)}) translate(-84 -140)`
      );
      this.ovArmL.setAttribute('transform', '');
      this.ovArmR.setAttribute('transform', '');
    } else if (pose === 'sleep') {
      this.ovLegL.setAttribute('transform', 'translate(66 132) rotate(32) translate(-66 -132)');
      this.ovLegR.setAttribute('transform', 'translate(84 132) rotate(-32) translate(-84 -132)');
      this.ovShinL.setAttribute('transform', 'translate(66 140) rotate(-30) translate(-66 -140)');
      this.ovShinR.setAttribute('transform', 'translate(84 140) rotate(30) translate(-84 -140)');
      this.ovArmL.setAttribute('transform', '');
      this.ovArmR.setAttribute('transform', '');
    } else {
      this.ovLegL.setAttribute('transform', '');
      this.ovLegR.setAttribute('transform', '');
      this.ovArmL.setAttribute('transform', '');
      this.ovArmR.setAttribute('transform', '');
    }

    if (pose === 'type') {
      const tl = this.neneSvg.querySelector('#ov-type-l');
      const tr = this.neneSvg.querySelector('#ov-type-r');
      tl?.setAttribute('transform', `translate(0 ${(Math.sin(t * 16) * 2).toFixed(1)})`);
      tr?.setAttribute('transform', `translate(0 ${(Math.sin(t * 16 + Math.PI) * 2).toFixed(1)})`);
    } else if (pose === 'knock') {
      const ka = this.neneSvg.querySelector('#ov-knock-arm');
      const tap = Math.sin(t * Math.PI * 8) * 14;
      ka?.setAttribute('transform', `translate(102 104) rotate(${tap.toFixed(1)}) translate(-102 -104)`);
    }

    const activeLook = this.lookTarget ?? this.cursor;
    const look = headLook(frame, activeLook);
    let headRot = Math.sin(t * 1.2) * 1.8;
    if (pose === 'peek') headRot = 20;
    else if (pose === 'think') headRot = -7 + Math.sin(t * 1.5) * 1.5;
    else if (pose === 'flustered') headRot = Math.sin(t * 22) * 3;
    else if (pose === 'inspect') headRot = 5;
    else if (pose === 'sleep') headRot = -9;
    else if (pose === 'lean') headRot += 8;
    headRot += look.tilt * flipSign;
    this.ovHead.setAttribute('transform', `translate(75 92) rotate(${headRot.toFixed(2)}) translate(-75 -92)`);

    let px = 0;
    let py = 0;
    if (pose === 'read') {
      px = Math.sin(t * 2.8) * 2;
      py = 1.4;
    } else if (pose === 'think') {
      px = 1.4;
      py = -1.4;
    } else if (activeLook) {
      const dx = (activeLook.x - frame.pos.x) * flipSign;
      const dy = activeLook.y - (frame.pos.y - 82);
      px = Math.max(-2.2, Math.min(2.2, dx / 120));
      py = Math.max(-1.6, Math.min(1.6, dy / 140));
    }
    this.ovPupils.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);

    // Position Nene actor cleanly with wall rotation or ceiling hang offset.
    this.neneEl.classList.toggle('dragging', pose === 'held');
    const FOOT_INSET = 9.6;
    const offsetY = pose === 'hang' ? -11 : -ACTOR_BOX.height;
    const climbShiftX =
      pose === 'climb'
        ? frame.rotation > 0
          ? -(ACTOR_BOX.halfW + FOOT_INSET)
          : ACTOR_BOX.halfW + FOOT_INSET
        : 0;
    const leanShiftX = pose === 'lean' ? frame.facing * 2 : 0;
    const nx = Math.round(frame.pos.x - ACTOR_BOX.halfW + climbShiftX + leanShiftX);
    const ny = Math.round(frame.pos.y + offsetY);
    const knockScale = frame.behavior === 'tap-glass' && frame.pose === 'knock' ? ' scale(1.15)' : '';
    this.neneEl.style.transform =
      frame.rotation !== 0
        ? `translate3d(${nx}px, ${ny}px, 0) rotate(${frame.rotation}deg)${knockScale}`
        : `translate3d(${nx}px, ${ny}px, 0)${knockScale}`;

    if (this.ovDeskGroup) {
      this.ovDeskGroup.setAttribute('visibility', grounded ? 'visible' : 'hidden');
    }
    this.drawMuka(frame, snap, t, safeDt);
    this.drawBabies(t);
  }

  private createPooledBabySvg(): BabySvgEntry {
    const group = document.createElementNS(SVG_NS, 'g');
    const segs: SVGCircleElement[] = [];
    for (let i = 4; i >= 1; i--) {
      const seg = document.createElementNS(SVG_NS, 'circle');
      seg.setAttribute('r', String((7.2 - i * 0.5) * 0.45));
      seg.setAttribute('fill', 'url(#ov-muka-seg)');
      seg.setAttribute('stroke', '#16141A');
      seg.setAttribute('stroke-width', '1.1');
      group.appendChild(seg);
      segs.push(seg);
    }

    const headGroup = document.createElementNS(SVG_NS, 'g');
    const head = document.createElementNS(SVG_NS, 'circle');
    head.setAttribute('cx', '0');
    head.setAttribute('cy', '0');
    head.setAttribute('r', '8.5');
    head.setAttribute('fill', 'url(#ov-muka-seg)');
    head.setAttribute('stroke', '#16141A');
    head.setAttribute('stroke-width', '1.8');
    headGroup.appendChild(head);

    const eye = document.createElementNS(SVG_NS, 'circle');
    eye.setAttribute('cx', '3');
    eye.setAttribute('cy', '-1');
    eye.setAttribute('r', '1.7');
    eye.setAttribute('fill', '#18151C');
    headGroup.appendChild(eye);

    const ant = document.createElementNS(SVG_NS, 'path');
    ant.setAttribute('d', 'M2 -8 Q6 -15 10 -14');
    ant.setAttribute('fill', 'none');
    ant.setAttribute('stroke', '#DDA968');
    ant.setAttribute('stroke-width', '2');
    ant.setAttribute('stroke-linecap', 'round');
    headGroup.appendChild(ant);

    const shell = document.createElementNS(SVG_NS, 'path');
    shell.setAttribute('d', 'M-10 4 L-6 -4 L-2 2 L3 -5 L8 3 L10 8 Q0 12 -10 8 Z');
    shell.setAttribute('fill', '#EAE0D0');
    shell.setAttribute('stroke', '#16141A');
    shell.setAttribute('stroke-width', '1.5');
    shell.setAttribute('visibility', 'hidden');
    headGroup.appendChild(shell);

    const scroll = document.createElementNS(SVG_NS, 'rect');
    scroll.setAttribute('x', '-9');
    scroll.setAttribute('y', '-20');
    scroll.setAttribute('width', '18');
    scroll.setAttribute('height', '8');
    scroll.setAttribute('rx', '3');
    scroll.setAttribute('fill', '#EAE0D0');
    scroll.setAttribute('stroke', '#C97A5C');
    scroll.setAttribute('stroke-width', '1.6');
    scroll.setAttribute('visibility', 'hidden');
    headGroup.appendChild(scroll);

    group.appendChild(headGroup);
    return { group, segs, headGroup, shell, scroll };
  }

  private drawBabies(t: number): void {
    if (!this.babiesGroup || !this.babyLabelsEl) return;

    const activeIds = new Set<string>();
    let lastOnScreen: BabyActor | null = null;

    for (const baby of this.babies) {
      if (baby.phase === 'away' || baby.phase === 'home') continue;
      activeIds.add(baby.id);
      lastOnScreen = baby;

      let entry = this.babySvgPool.get(baby.id);
      if (!entry) {
        entry = this.createPooledBabySvg();
        this.babiesGroup.appendChild(entry.group);
        this.babySvgPool.set(baby.id, entry);
      }

      const hasChain = Array.isArray(baby.points) && baby.points.length >= 5;
      const flip = baby.facing >= 0 ? 1 : -1;
      for (let idx = 0; idx < 4; idx++) {
        const ptIdx = 4 - idx;
        let sx: number;
        let sy: number;
        if (hasChain) {
          sx = baby.points[ptIdx].x;
          sy = baby.points[ptIdx].y;
        } else {
          sx = baby.pos.x - flip * ptIdx * 4.5;
          sy = baby.pos.y + Math.sin(t * 11 - ptIdx * 0.9) * 1.1;
        }
        entry.segs[idx].setAttribute('cx', sx.toFixed(1));
        entry.segs[idx].setAttribute('cy', sy.toFixed(1));
      }

      const hx = hasChain ? baby.points[0].x : baby.pos.x;
      const hy = hasChain ? baby.points[0].y : baby.pos.y;
      entry.headGroup.setAttribute(
        'transform',
        `translate(${hx.toFixed(1)} ${hy.toFixed(1)}) scale(${(0.45 * flip).toFixed(2)} 0.45)`
      );
      entry.shell.setAttribute('visibility', baby.phase === 'hatch' ? 'visible' : 'hidden');
      entry.scroll.setAttribute('visibility', baby.carryingScroll ? 'visible' : 'hidden');

      let pill = this.babyPillPool.get(baby.id);
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'baby-pill';
        this.babyLabelsEl.appendChild(pill);
        this.babyPillPool.set(baby.id, pill);
      }
      const label = truncateBabyLabel(baby.label);
      if (pill.textContent !== label) {
        pill.textContent = label;
      }
      pill.style.transform = `translate3d(${Math.round(hx)}px, ${Math.round(hy - 24)}px, 0) translateX(-50%)`;
    }

    for (const [id, entry] of this.babySvgPool.entries()) {
      if (!activeIds.has(id)) {
        entry.group.remove();
        this.babySvgPool.delete(id);
      }
    }
    for (const [id, pill] of this.babyPillPool.entries()) {
      if (!activeIds.has(id)) {
        pill.remove();
        this.babyPillPool.delete(id);
      }
    }

    if (this.babyOverflow > 0 && lastOnScreen) {
      if (!this.overflowPillEl) {
        this.overflowPillEl = document.createElement('span');
        this.overflowPillEl.className = 'baby-pill baby-overflow';
        this.babyLabelsEl.appendChild(this.overflowPillEl);
      }
      const txt = `+${this.babyOverflow}`;
      if (this.overflowPillEl.textContent !== txt) {
        this.overflowPillEl.textContent = txt;
      }
      this.overflowPillEl.style.display = '';
      this.overflowPillEl.style.transform = `translate3d(${Math.round(lastOnScreen.pos.x + 28)}px, ${Math.round(lastOnScreen.pos.y - 40)}px, 0) translateX(-50%)`;
    } else if (this.overflowPillEl) {
      this.overflowPillEl.style.display = 'none';
    }
  }

  private drawMuka(frame: ActorFrame, snap: PetSnapshot, t: number, dt: number): void {
    const pts = frame.muka.points;
    if (!pts || pts.length < 7) return;
    this.lastMukaPoints = pts;

    const headSpeed =
      this.prevMukaHead && dt > 1e-4
        ? Math.hypot(pts[0].x - this.prevMukaHead.x, pts[0].y - this.prevMukaHead.y) / dt
        : 0;
    this.prevMukaHead = { x: pts[0].x, y: pts[0].y };

    const mMode = frame.muka.mode;
    const expr =
      mMode === 'nudge'
        ? 'default'
        : snap.state === 'celebrating' || mMode === 'scurry' || mMode === 'spin' || mMode === 'target'
          ? 'happy'
          : snap.state === 'error'
            ? 'dizzy'
            : snap.state === 'sleeping'
              ? 'sleep'
              : 'default';
    this.mfDefault.setAttribute('visibility', expr === 'default' ? 'visible' : 'hidden');
    this.mfHappy.setAttribute('visibility', expr === 'happy' ? 'visible' : 'hidden');
    this.mfDizzy.setAttribute('visibility', expr === 'dizzy' ? 'visible' : 'hidden');
    this.mfSleep.setAttribute('visibility', expr === 'sleep' ? 'visible' : 'hidden');
    this.mukaWrench.setAttribute(
      'visibility',
      snap.state === 'running' || Boolean(this.mukaOverride?.wrench) ? 'visible' : 'hidden'
    );
    const score = this.scoreboardText ?? this.mukaOverride?.scoreboard ?? null;
    if (score) {
      this.mukaScoreGroup.setAttribute('visibility', 'visible');
      this.mukaScoreText.textContent = score;
    } else {
      this.mukaScoreGroup.setAttribute('visibility', 'hidden');
    }

    const speedNorm = Math.max(0, Math.min(1, (headSpeed - 4) / 70));
    const legSpeed = mMode === 'curl' ? 1.5 : mMode === 'scurry' ? 14 : 3 + speedNorm * 10;
    const legAmp = mMode === 'curl' ? 1.1 : 1.4 + speedNorm * 2.4;
    this.mukaLegPhase += dt * legSpeed;
    const segLen = mMode === 'curl' ? 4.2 : 6.4;

    for (let idx = 0; idx < 6; idx++) {
      const ptIdx = 6 - idx; // 6 -> 1 (back-to-front)
      const p = pts[ptIdx];
      const prev = pts[ptIdx - 1];
      const ang = Math.atan2(prev.y - p.y, prev.x - p.x);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const perpX = -sinA;
      const perpY = cosA;
      const r = 7.8 - (ptIdx - 1) * 0.45;

      this.mukaSegs[idx].setAttribute('cx', p.x.toFixed(1));
      this.mukaSegs[idx].setAttribute('cy', p.y.toFixed(1));

      // Dorsal amber stripe arc
      const sx1 = p.x - cosA * 2.1 - perpX * (r * 0.45);
      const sy1 = p.y - sinA * 2.1 - perpY * (r * 0.45);
      const scx = p.x - perpX * (r * 0.65);
      const scy = p.y - perpY * (r * 0.65);
      const sx2 = p.x + cosA * 2.1 - perpX * (r * 0.45);
      const sy2 = p.y + sinA * 2.1 - perpY * (r * 0.45);
      this.mukaStripes[idx].setAttribute(
        'd',
        `M${sx1.toFixed(1)} ${sy1.toFixed(1)} Q${scx.toFixed(1)} ${scy.toFixed(1)} ${sx2.toFixed(1)} ${sy2.toFixed(1)}`
      );

      // Glossy dorsal highlight dot
      this.mukaSpecs[idx].setAttribute('cx', (p.x - perpX * (r * 0.35)).toFixed(1));
      this.mukaSpecs[idx].setAttribute('cy', (p.y - perpY * (r * 0.35) - 1.2).toFixed(1));

      // 2-segment bent legs (hip -> knee -> foot) with metachronal wave
      const swing = Math.sin(this.mukaLegPhase - ptIdx * 0.9) * legAmp;
      const ll = this.mukaLegs[idx * 2];
      const lr = this.mukaLegs[idx * 2 + 1];

      const hipLX = p.x + perpX * (r * 0.65);
      const hipLY = p.y + perpY * (r * 0.65);
      const kneeLX = hipLX + perpX * (segLen * 0.62) + cosA * (swing * 0.7 + 1.4);
      const kneeLY = hipLY + perpY * (segLen * 0.62) + sinA * (swing * 0.7 + 1.4);
      const footLX = kneeLX + perpX * (segLen * 0.55) + cosA * (swing - 1.2);
      const footLY = kneeLY + perpY * (segLen * 0.55) + sinA * (swing - 1.2);
      ll.setAttribute(
        'd',
        `M${hipLX.toFixed(1)} ${hipLY.toFixed(1)} L${kneeLX.toFixed(1)} ${kneeLY.toFixed(1)} L${footLX.toFixed(1)} ${footLY.toFixed(1)}`
      );

      const hipRX = p.x - perpX * (r * 0.65);
      const hipRY = p.y - perpY * (r * 0.65);
      const kneeRX = hipRX - perpX * (segLen * 0.62) - cosA * (swing * 0.7 - 1.4);
      const kneeRY = hipRY - perpY * (segLen * 0.62) - sinA * (swing * 0.7 - 1.4);
      const footRX = kneeRX - perpX * (segLen * 0.55) - cosA * (swing + 1.2);
      const footRY = kneeRY - perpY * (segLen * 0.55) - sinA * (swing + 1.2);
      lr.setAttribute(
        'd',
        `M${hipRX.toFixed(1)} ${hipRY.toFixed(1)} L${kneeRX.toFixed(1)} ${kneeRY.toFixed(1)} L${footRX.toFixed(1)} ${footRY.toFixed(1)}`
      );
    }

    const head = pts[0];
    const tilt = Math.sin(t * 3) * 5;
    this.mukaHead.setAttribute('transform', `translate(${head.x.toFixed(1)} ${head.y.toFixed(1)}) rotate(${tilt.toFixed(1)})`);

    const aw = Math.sin(t * 4.5) * 2.2;
    this.mukaAL.setAttribute('d', `M-3 -7 C-6 -13, ${(-9 + aw).toFixed(1)} -14, ${(-9 + aw).toFixed(1)} -14`);
    this.mukaTL.setAttribute('cx', (-9 + aw).toFixed(1));
    this.mukaTL.setAttribute('cy', '-14');
    this.mukaAR.setAttribute('d', `M3 -7 C6 -13, ${(9 - aw).toFixed(1)} -14, ${(9 - aw).toFixed(1)} -14`);
    this.mukaTR.setAttribute('cx', (9 - aw).toFixed(1));
    this.mukaTR.setAttribute('cy', '-14');
  }

  public hitTest(p: Vec): 'nene' | 'muka' | null {
    // Per-segment radial hit-test avoids full-chain AABB click-swallowing when stretched diagonally.
    for (let i = 0; i < this.lastMukaPoints.length; i++) {
      const pt = this.lastMukaPoints[i];
      const radius = i === 0 ? 14 : 12;
      if (Math.hypot(p.x - pt.x, p.y - pt.y) <= radius) {
        return 'muka';
      }
    }
    if (this.neneEl) {
      const nr = this.neneEl.getBoundingClientRect();
      if (nr.width > 0 && p.x >= nr.left && p.x <= nr.right && p.y >= nr.top && p.y <= nr.bottom) {
        return 'nene';
      }
    }
    return null;
  }

  public destroy(): void {
    this.babySvgPool.clear();
    this.babyPillPool.clear();
    this.overflowPillEl = null;
    if (this.host) {
      this.host.innerHTML = '';
      this.host = null;
    }
  }
}

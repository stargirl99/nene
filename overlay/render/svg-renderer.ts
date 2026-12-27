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
} from '../../ui-shared/wardrobe-palettes.mjs';
import { hitTestBabyList, truncateBabyLabel, type BabyActor } from '../actor/babies.ts';
import { ACTOR_BOX, type ActorFrame, type PetSnapshot, type Vec } from '../actor/types.ts';
import { headLook } from './look.ts';
import {
  pickBabyAccentColor,
  resolveMukaSkinPalette,
  type Renderer,
  type RendererOutfit,
} from './types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

type EyeMode =
  | 'default'
  | 'blink-half'
  | 'blink'
  | 'happy'
  | 'error'
  | 'sleep'
  | 'smug'
  | 'drowsy'
  | 'sparkle';

interface BabySvgEntry {
  group: SVGGElement;
  segs: SVGCircleElement[];
  stripes: SVGPathElement[];
  legs: SVGPathElement[];
  headGroup: SVGGElement;
  antL: SVGPathElement;
  antR: SVGPathElement;
  bandana: SVGPathElement;
  faceDefault: SVGGElement;
  faceHappy: SVGGElement;
  faceDizzy: SVGGElement;
  faceSleep: SVGGElement;
  wrench: SVGGElement;
  shell: SVGPathElement;
  scrollGroup: SVGGElement;
  scrollRect: SVGRectElement;
  scrollBand: SVGRectElement;
  lastFace: string;
  lastWrench: boolean;
  lastShell: boolean;
  lastScroll: boolean;
  lastScrollTone: string;
  lastBandanaColor: string;
  lastBandanaVis: boolean;
}

const LOCKED_POSES = new Set(['think', 'read', 'type', 'terminal', 'inspect']);
const AIRBORNE_POSES = new Set(['climb', 'crawl', 'wall-slide', 'hang', 'jump', 'vault', 'fall', 'held']);
const MOVING_POSES = new Set(['walk', 'run', 'peek', 'climb', 'crawl', 'wall-slide', 'hang', 'jump', 'vault', 'fall', 'held']);

function lerpExp(cur: number, target: number, rate: number, dt: number): number {
  const k = 1 - Math.exp(-rate * dt);
  return cur + (target - cur) * k;
}

function wrapDeg(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

function lerpAngleDeg(cur: number, target: number, rate: number, dt: number): number {
  const k = 1 - Math.exp(-rate * dt);
  return wrapDeg(cur + wrapDeg(target - cur) * k);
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
  private mukaTailL!: SVGPathElement;
  private mukaTailR!: SVGPathElement;
  private mukaHead!: SVGGElement;
  private mukaAL!: SVGPathElement;
  private mukaAR!: SVGPathElement;
  private mukaTL!: SVGCircleElement;
  private mukaTR!: SVGCircleElement;
  private mukaWrench!: SVGGElement;
  private mukaBowtie!: SVGGElement;
  private mukaScarf!: SVGGElement;
  private mukaCrown!: SVGGElement;
  private mukaBeanie!: SVGGElement;
  private mukaScoreGroup!: SVGGElement;
  private mukaScoreText!: SVGTextElement;
  private ovMukaTop!: SVGStopElement;
  private ovMukaBot!: SVGStopElement;
  private ovMukaAltTop!: SVGStopElement;
  private ovMukaAltBot!: SVGStopElement;
  private babiesGroup!: SVGGElement;
  private babyLabelsEl!: HTMLElement;
  private babySvgPool = new Map<string, BabySvgEntry>();
  private babyPillPool = new Map<string, HTMLSpanElement>();
  private activeBabyIds = new Set<string>();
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
  private ovGlassesHalf!: SVGGElement;
  private ovBlushBandaid!: SVGGElement;
  private ovGlL!: SVGCircleElement;
  private ovGlR!: SVGCircleElement;
  private ovGlB!: SVGPathElement;
  private ovBrowL!: SVGPathElement;
  private ovBrowR!: SVGPathElement;
  private ovEyesDefault!: SVGGElement;
  private ovEyesBlinkHalf!: SVGGElement;
  private ovEyesBlink!: SVGGElement;
  private ovEyesHappy!: SVGGElement;
  private ovEyesError!: SVGGElement;
  private ovEyesSleep!: SVGGElement;
  private ovEyesSmug!: SVGGElement;
  private ovEyesDrowsy!: SVGGElement;
  private ovEyesSparkle!: SVGGElement;
  private ovPupils!: SVGGElement;
  private ovMouth!: SVGPathElement;
  private ovBlush!: SVGGElement;
  private ovShadow!: SVGEllipseElement;
  private ovHairpinDefault!: SVGGElement;
  private ovHoodieBase!: SVGPathElement;
  private ovHoodieTop!: SVGStopElement;
  private ovHoodieBot!: SVGStopElement;
  private ovHoodCollar!: SVGPathElement;
  private ovInnerTee!: SVGPathElement;
  private ovHoodieDetails!: SVGGElement;
  private ovDrawstringL!: SVGLineElement;
  private ovDrawstringR!: SVGLineElement;
  private ovDrawstringTipL!: SVGCircleElement;
  private ovDrawstringTipR!: SVGCircleElement;
  private ovOutfitScarf!: SVGGElement;
  private ovScarfTail!: SVGGElement;
  private ovOutfitCoat!: SVGGElement;
  private ovOutfitCardigan!: SVGGElement;
  private ovOutfitFlannel!: SVGGElement;
  private ovOutfitBlanket!: SVGGElement;
  private ovOutfitCatEars!: SVGGElement;
  private ovOutfitBeanie!: SVGGElement;
  private ovOutfitBeret!: SVGGElement;
  private ovOutfitStarPin!: SVGGElement;
  private ovOutfitHairRibbon!: SVGGElement;
  private ovDeskGroup!: SVGGElement;
  private ovDeskVinylDisc!: SVGGElement;
  private ovDeskPropList: Array<[string, SVGGElement]> = [];
  private ovProps: Record<string, SVGGElement> = {};
  private ovPropList: Array<[string, SVGGElement]> = [];
  private ovSleeves: SVGPathElement[] = [];
  private ovSleepSleeves: SVGRectElement[] = [];
  private ovCuffs: SVGElement[] = [];
  private ovTypeL!: SVGGElement;
  private ovTypeR!: SVGGElement;
  private ovKnockArm!: SVGGElement;
  private ovClimbL!: SVGGElement;
  private ovClimbR!: SVGGElement;
  private ovPenHand!: SVGGElement;
  private ovTerminalScreen!: SVGGElement;

  private outfit: RendererOutfit | null = null;
  private speaking = false;
  private avatarScale = 1;
  private vinylAngle = 0;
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
  private blinkStart = -1;
  private blinkUntil = 0;
  private nextBlinkAt = 2.4;
  private lastMukaPoints: Vec[] = [];
  private cursor: Vec | null = null;
  private lookTarget: Vec | null = null;
  private prevPos: Vec | null = null;
  private prevMukaHead: Vec | null = null;
  private climbPhase = 0;
  private walkPhase = 0;
  private mukaLegPhase = 0;

  // Smoothed transition state
  private smoothRot = 0;
  private smoothClimbShiftX = 0;
  private smoothSitDrop = 0;
  private smoothPeekOffset = 0;
  private lastPose = '';
  private legLAng = 0;
  private legRAng = 0;
  private shinLAng = 0;
  private shinRAng = 0;
  private armLAng = 0;
  private armRAng = 0;

  // Cached screen transform for zero-reflow analytical hitTest
  private lastNx = -9999;
  private lastNy = -9999;
  private lastRot = 0;
  private hasDrawn = false;

  // Dirty tracking for static DOM mutations
  private lastPropKey = '';
  private lastEyeMode: EyeMode | '' = '';
  private lastMouthKey = '';
  private lastHpOn: boolean | null = null;
  private lastHpNeck: boolean | null = null;
  private lastGlassesMode = '';
  private lastDeskVis: boolean | null = null;
  private lastGrounded: boolean | null = null;
  private lastFacing: number | null = null;
  private lastMukaExpr = '';
  private lastMukaWrench: boolean | null = null;
  private lastScoreText: string | null | undefined = undefined;
  private lastSkinLegs = '#DDA968';
  private lastSkinStripe = '#E2AE68';

  public mount(el: HTMLElement): void {
    this.host = el;
    el.innerHTML = '';
    this.babySvgPool.clear();
    this.babyPillPool.clear();
    this.activeBabyIds.clear();
    this.overflowPillEl = null;
    this.resetDirtyState();

    this.neneEl = document.createElement('div');
    this.neneEl.id = 'nene-actor';
    this.neneEl.className = 'actor interactive';
    this.neneEl.title = 'Click to pet · Drag to fling · Right-click for menu';
    this.neneEl.innerHTML = `
      <svg viewBox="0 0 150 165" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="ov-skin" x1="0" y1="0" x2="0.15" y2="1">
            <stop offset="0%" stop-color="#FFF2E8"/>
            <stop offset="62%" stop-color="#FDECE1"/>
            <stop offset="100%" stop-color="#F3D6C4"/>
          </linearGradient>
          <linearGradient id="ov-hair" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stop-color="#3B4058"/>
            <stop offset="52%" stop-color="#252837"/>
            <stop offset="100%" stop-color="#191C28"/>
          </linearGradient>
          <linearGradient id="ov-hoodie" x1="0" y1="0" x2="0" y2="1">
            <stop id="ov-hoodie-top" offset="0%" stop-color="#3A3E50"/>
            <stop id="ov-hoodie-bot" offset="100%" stop-color="#262A38"/>
          </linearGradient>
          <linearGradient id="ov-iris" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#5C341E"/>
            <stop offset="35%" stop-color="#9B6134"/>
            <stop offset="72%" stop-color="#D19450"/>
            <stop offset="100%" stop-color="#F2CA86"/>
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
          <g id="ov-desk-cat" visibility="hidden" transform="translate(6, 130)">
            <ellipse cx="16" cy="20" rx="13" ry="7.5" fill="#E5D8C3" stroke="#141620" stroke-width="1.9"/>
            <path d="M7 22 Q16 26 26 21" fill="none" stroke="#C9A276" stroke-width="2.2" stroke-linecap="round"/>
            <circle cx="24" cy="15" r="6.2" fill="#EFE4D2" stroke="#141620" stroke-width="1.8"/>
            <path d="M19 11 L19 5 L23 9 Z M25 9 L29 5 L29 11 Z" fill="#E5D8C3" stroke="#141620" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M21.5 15 Q24 16.8 26.5 15" fill="none" stroke="#18151C" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <g id="ov-desk-vinyl" visibility="hidden" transform="translate(4, 131)">
            <rect x="2" y="13" width="28" height="12" rx="2.4" fill="#6E4C3E" stroke="#141620" stroke-width="1.8"/>
            <rect x="4" y="10.5" width="24" height="4" rx="1.4" fill="#4A332A" stroke="#141620" stroke-width="1.4"/>
            <g transform="translate(14, 11) scale(1, 0.44)">
              <g id="ov-desk-vinyl-disc">
                <circle cx="0" cy="0" r="9.5" fill="#1C1F2A" stroke="#141620" stroke-width="2.0"/>
                <path d="M-6.4 -1.2 A6.5 6.5 0 0 1 5.8 -2.6" fill="none" stroke="#4D546F" stroke-width="1.5" stroke-linecap="round"/>
                <circle cx="0" cy="0" r="3.4" fill="#C97A5C"/>
                <circle cx="0" cy="0" r="0.9" fill="#EAE0D0"/>
              </g>
            </g>
            <path d="M26 11 L24 14.5 L19 12.5" fill="none" stroke="#D9A45B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="26" cy="11" r="1.4" fill="#D9A45B" stroke="#141620" stroke-width="0.9"/>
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
            <g id="ov-outfit-cardigan" visibility="hidden">
              <path d="M47 94 C39 103, 37 123, 42 136 L67 136 L69 99 Q58 95 47 94 Z"
                    fill="#C8B498" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M103 94 C111 103, 113 123, 108 136 L83 136 L81 99 Q92 95 103 94 Z"
                    fill="#C8B498" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M67 99 L65 135 M83 99 L85 135" fill="none" stroke="#8A6B52" stroke-width="2.0" stroke-linecap="round"/>
              <path d="M43 132 L66 132 M84 132 L107 132" fill="none" stroke="#A69074" stroke-width="2.4" stroke-linecap="round"/>
              <circle cx="62" cy="112" r="2.1" fill="#5E4230"/>
              <circle cx="61.5" cy="122" r="2.1" fill="#5E4230"/>
            </g>
            <g id="ov-outfit-flannel" visibility="hidden">
              <path d="M47 94 C39 103, 37 123, 42 136 L67 136 L69 99 Q58 95 47 94 Z"
                    fill="#8D423A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M103 94 C111 103, 113 123, 108 136 L83 136 L81 99 Q92 95 103 94 Z"
                    fill="#8D423A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M41 111 H68 M40 123 H67 M82 111 H109 M83 123 H110" fill="none" stroke="#323A4E" stroke-width="2.2"/>
              <path d="M41 116 H68 M82 116 H109 M53 96 V135 M97 96 V135" fill="none" stroke="#D9A45B" stroke-width="1.3" opacity="0.9"/>
              <path d="M67 99 L65 135 M83 99 L85 135" fill="none" stroke="#5E2B27" stroke-width="2.0" stroke-linecap="round"/>
              <circle cx="62" cy="109" r="1.7" fill="#EAE0D0"/>
              <circle cx="61.5" cy="119" r="1.7" fill="#EAE0D0"/>
              <circle cx="61" cy="129" r="1.7" fill="#EAE0D0"/>
            </g>
            <g id="ov-outfit-coat" visibility="hidden">
              <path d="M45 94 C36 104, 34 126, 40 140 L110 140 C116 126, 114 104, 105 94 C94 89, 56 89, 45 94 Z"
                    fill="#4B3A3F" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M58 94 L71 107 L61 112 L52 99 Z" fill="#35282C" stroke="#141620" stroke-width="1.3" stroke-linejoin="round"/>
              <path d="M92 94 L79 107 L89 112 L98 99 Z" fill="#35282C" stroke="#141620" stroke-width="1.3" stroke-linejoin="round"/>
              <line x1="75" y1="104" x2="75" y2="136" stroke="#261D20" stroke-width="1.5"/>
              <line x1="69" y1="114" x2="81" y2="114" stroke="#D9A45B" stroke-width="2.4" stroke-linecap="round"/>
              <line x1="69" y1="123" x2="81" y2="123" stroke="#D9A45B" stroke-width="2.4" stroke-linecap="round"/>
              <line x1="69" y1="131" x2="81" y2="131" stroke="#D9A45B" stroke-width="2.4" stroke-linecap="round"/>
              <path d="M41 136 Q75 141 109 136" fill="none" stroke="#EAE0D0" stroke-width="3.8" stroke-linecap="round"/>
            </g>
            <g id="ov-outfit-blanket" visibility="hidden">
              <path d="M41 94 C32 106, 33 125, 42 135 Q75 142 108 135 C117 125, 118 106, 109 94 Q92 102 75 102 Q58 102 41 94 Z"
                    fill="#3C445C" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
              <path d="M43 130 Q75 137 107 130" fill="none" stroke="#D9A45B" stroke-width="2.0" stroke-linecap="round"/>
            </g>
            <path id="ov-inner-tee" d="M66 94 Q75 104 84 94 Z" fill="#EAE0D0" stroke="#141620" stroke-width="1.4"/>
            <path id="ov-hood-collar" d="M52 96 Q64 108 75 106 Q86 108 98 96 C95 90, 55 90, 52 96 Z"
                  fill="#2F3343" stroke="#141620" stroke-width="1.4"/>
            <g id="ov-hoodie-details">
              <line id="ov-ds-l" x1="70" y1="106" x2="69" y2="118.5" stroke="#DDD2C0" stroke-width="1.5" stroke-linecap="round"/>
              <circle id="ov-ds-tip-l" cx="69" cy="119" r="1.4" fill="#D9A45B"/>
              <line id="ov-ds-r" x1="80" y1="106" x2="81" y2="117" stroke="#DDD2C0" stroke-width="1.5" stroke-linecap="round"/>
              <circle id="ov-ds-tip-r" cx="81" cy="117.5" r="1.4" fill="#D9A45B"/>
            </g>
            <g id="ov-outfit-scarf" visibility="hidden">
              <path d="M50 93 Q75 106 100 93 C102 102, 95 109, 75 109 C55 109, 48 102, 50 93 Z"
                    fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
              <path d="M53 99 Q75 107 97 99" fill="none" stroke="#9D5340" stroke-width="2.0" stroke-linecap="round"/>
              <g id="ov-scarf-tail">
                <path d="M84 103 L94 104 L91 124 L82 122 Z" fill="#C48A42" stroke="#141620" stroke-width="1.6" stroke-linejoin="round"/>
                <line x1="83.5" y1="118" x2="91.5" y2="119.5" stroke="#9D5340" stroke-width="1.8"/>
                <path d="M83 123 L82 126 M86.5 123.5 L86 127 M90 124 L90 127" stroke="#EAE0D0" stroke-width="1.3" stroke-linecap="round"/>
              </g>
            </g>
            <g id="ov-hp-neck">
              <path d="M56 98 Q75 110 94 98" fill="none" stroke="#484D60" stroke-width="3.6" stroke-linecap="round"/>
              <rect x="51" y="95" width="9" height="13" rx="4" fill="#3B3F50" stroke="#141620" stroke-width="1.8"/>
              <rect x="90" y="95" width="9" height="13" rx="4" fill="#3B3F50" stroke="#141620" stroke-width="1.8"/>
            </g>
            <g id="ov-head">
              <path d="M43 56 C43 32, 107 32, 107 56 C107 78, 98 92, 75 93 C52 92, 43 78, 43 56 Z"
                    fill="url(#ov-skin)" stroke="#141620" stroke-width="2.3"/>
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
                  <path d="M56.5 69.2 Q60.5 72.2 64.5 69.2" fill="none" stroke="#F8DFAA" stroke-width="1.5" stroke-linecap="round" opacity="0.72"/>
                  <ellipse cx="60.5" cy="65.2" rx="3.1" ry="3.7" fill="#231917"/>
                  <circle cx="58" cy="62.2" r="2.1" fill="#FFF"/>
                  <circle cx="62.8" cy="68.5" r="1.1" fill="#FFF4DE"/>
                  <ellipse cx="89.5" cy="65.8" rx="6" ry="7" fill="url(#ov-iris)"/>
                  <path d="M85.5 69.2 Q89.5 72.2 93.5 69.2" fill="none" stroke="#F8DFAA" stroke-width="1.5" stroke-linecap="round" opacity="0.72"/>
                  <ellipse cx="89.5" cy="65.2" rx="3.1" ry="3.7" fill="#231917"/>
                  <circle cx="87" cy="62.2" r="2.1" fill="#FFF"/>
                  <circle cx="91.8" cy="68.5" r="1.1" fill="#FFF4DE"/>
                </g>
                <path d="M51 62 Q60 54 69 61" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <path d="M81 61 Q90 54 99 62" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <path d="M55 73 Q60 74.6 65 73" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
                <path d="M85 73 Q90 74.6 95 73" fill="none" stroke="#8C6E63" stroke-width="1.0" stroke-linecap="round" opacity="0.72"/>
              </g>
              <g id="ov-eyes-blink-half" visibility="hidden">
                <ellipse cx="60" cy="66.5" rx="7.2" ry="3.4" fill="#FFFDF9"/>
                <ellipse cx="60.5" cy="66.8" rx="4.6" ry="2.8" fill="url(#ov-iris)"/>
                <path d="M52 64.5 Q60 62 68 64.5" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
                <ellipse cx="90" cy="66.5" rx="7.2" ry="3.4" fill="#FFFDF9"/>
                <ellipse cx="89.5" cy="66.8" rx="4.6" ry="2.8" fill="url(#ov-iris)"/>
                <path d="M82 64.5 Q90 62 98 64.5" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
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
              <g id="ov-eyes-smug" visibility="hidden">
                <ellipse cx="60" cy="66.8" rx="7.6" ry="5.0" fill="#FFFDF9"/>
                <ellipse cx="60.8" cy="67.2" rx="5.2" ry="4.4" fill="url(#ov-iris)"/>
                <circle cx="60.8" cy="67.0" r="2.4" fill="#231917"/>
                <circle cx="58.6" cy="65.2" r="1.4" fill="#FFF"/>
                <path d="M51.5 63.5 Q60 61.5 68.5 64" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <ellipse cx="90" cy="66.8" rx="7.6" ry="5.0" fill="#FFFDF9"/>
                <ellipse cx="89.2" cy="67.2" rx="5.2" ry="4.4" fill="url(#ov-iris)"/>
                <circle cx="89.2" cy="67.0" r="2.4" fill="#231917"/>
                <circle cx="87.0" cy="65.2" r="1.4" fill="#FFF"/>
                <path d="M81.5 64 Q90 61.5 98.5 63.5" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
              </g>
              <g id="ov-eyes-drowsy" visibility="hidden">
                <ellipse cx="60" cy="67.5" rx="7.5" ry="4.2" fill="#FFFDF9"/>
                <ellipse cx="60.3" cy="68.0" rx="5.0" ry="3.5" fill="url(#ov-iris)"/>
                <circle cx="60.3" cy="68.0" r="2.1" fill="#231917"/>
                <path d="M52 64.5 Q60 66 68 64.5" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
                <ellipse cx="90" cy="67.5" rx="7.5" ry="4.2" fill="#FFFDF9"/>
                <ellipse cx="89.7" cy="68.0" rx="5.0" ry="3.5" fill="url(#ov-iris)"/>
                <circle cx="89.7" cy="68.0" r="2.1" fill="#231917"/>
                <path d="M82 64.5 Q90 66 98 64.5" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
              </g>
              <g id="ov-eyes-sparkle" visibility="hidden">
                <ellipse cx="60" cy="65" rx="8" ry="8.6" fill="#FFFDF9"/>
                <ellipse cx="60.5" cy="65.8" rx="6" ry="7" fill="url(#ov-iris)"/>
                <polygon points="60.5,60.2 61.8,64.2 65.8,65.5 61.8,66.8 60.5,70.8 59.2,66.8 55.2,65.5 59.2,64.2" fill="#FFFDF4"/>
                <path d="M51 62 Q60 54 69 61" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
                <ellipse cx="90" cy="65" rx="8" ry="8.6" fill="#FFFDF9"/>
                <ellipse cx="89.5" cy="65.8" rx="6" ry="7" fill="url(#ov-iris)"/>
                <polygon points="89.5,60.2 90.8,64.2 94.8,65.5 90.8,66.8 89.5,70.8 88.2,66.8 84.2,65.5 88.2,64.2" fill="#FFFDF4"/>
                <path d="M81 61 Q90 54 99 62" fill="none" stroke="#181620" stroke-width="2.8" stroke-linecap="round"/>
              </g>
              <path id="ov-brow-l" d="M53 54.5 Q60 52.5 67 54" fill="none" stroke="#282B3A" stroke-width="1.7" stroke-linecap="round"/>
              <path id="ov-brow-r" d="M83 54 Q90 52.5 97 54.5" fill="none" stroke="#282B3A" stroke-width="1.7" stroke-linecap="round"/>
              <circle cx="75" cy="72.5" r="0.85" fill="#BA8E7B"/>
              <path id="ov-mouth" d="M70 80 Q75 84 80 80" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>
              <g id="ov-glasses" visibility="hidden">
                <circle id="ov-gl-l" cx="60" cy="66" r="10.8" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.6"/>
                <circle id="ov-gl-r" cx="90" cy="66" r="10.8" fill="#E9DEC9" fill-opacity="0.08" stroke="#C89E60" stroke-width="1.6"/>
                <path id="ov-gl-b" d="M70.8 65 Q75 63 79.2 65" fill="none" stroke="#C89E60" stroke-width="1.5"/>
              </g>
              <g id="ov-glasses-half" visibility="hidden">
                <path d="M49.5 64 Q60 55 70.5 64" fill="none" stroke="#3C465E" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M79.5 64 Q90 55 100.5 64" fill="none" stroke="#3C465E" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M51 66 Q60 75 69 66" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="0.9" opacity="0.65"/>
                <path d="M81 66 Q90 75 99 66" fill="#E9DEC9" fill-opacity="0.06" stroke="#D9A45B" stroke-width="0.9" opacity="0.65"/>
                <path d="M70.5 64 Q75 62 79.5 64" fill="none" stroke="#D9A45B" stroke-width="1.6"/>
              </g>
              <g id="ov-blush-bandaid" visibility="hidden" transform="translate(95 76) rotate(-14)">
                <rect x="-7.2" y="-2.7" width="14.4" height="5.4" rx="2.4" fill="#EED6BE" stroke="#141620" stroke-width="1.1"/>
                <rect x="-2.7" y="-2.2" width="5.4" height="4.4" rx="0.9" fill="#F7E7D5"/>
                <circle cx="-4.8" cy="-0.8" r="0.55" fill="#C49A78"/>
                <circle cx="-4.8" cy="0.8" r="0.55" fill="#C49A78"/>
                <circle cx="4.8" cy="-0.8" r="0.55" fill="#C49A78"/>
                <circle cx="4.8" cy="0.8" r="0.55" fill="#C49A78"/>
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
              <g id="ov-outfit-hair-ribbon" visibility="hidden" transform="translate(97 41) rotate(-14)">
                <path d="M0 0 C-7 -5, -11 -2, -9 3 C-7 6, -3 4, 0 1 Z" fill="#C97A5C" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
                <path d="M0 0 C7 -5, 11 -2, 9 3 C7 6, 3 4, 0 1 Z" fill="#C97A5C" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
                <path d="M-2 2 L-7 11 L-3 9 Z M2 2 L7 11 L3 9 Z" fill="#A65D44" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/>
                <circle cx="0" cy="1" r="2.5" fill="#E7B973" stroke="#141620" stroke-width="1.2"/>
              </g>
              <g id="ov-outfit-cat-ears" visibility="hidden">
                <path d="M45 33 L39 12 L58 24 Z" fill="#35394A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
                <path d="M46 29 L43 18 L54 25 Z" fill="#E2A68C"/>
                <path d="M105 33 L111 12 L92 24 Z" fill="#35394A" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
                <path d="M104 29 L107 18 L96 25 Z" fill="#E2A68C"/>
              </g>
              <g id="ov-outfit-beanie" visibility="hidden">
                <circle cx="75" cy="9" r="5.6" fill="#EAE0D0" stroke="#141620" stroke-width="1.8"/>
                <path d="M38 44 C39 18, 56 12, 75 12 C94 12, 111 18, 112 44 Z"
                      fill="#C47B5E" stroke="#141620" stroke-width="2.3" stroke-linejoin="round"/>
                <path d="M55 16 Q53 29 54 38 M75 13 V38 M95 16 Q97 29 96 38" fill="none" stroke="#A9644A" stroke-width="1.4" opacity="0.65"/>
                <rect x="36" y="38" width="78" height="10" rx="5" fill="#D9A45B" stroke="#141620" stroke-width="2.0"/>
              </g>
              <g id="ov-outfit-beret" visibility="hidden">
                <path d="M37 36 C32 17, 58 10, 84 14 C104 17, 112 29, 103 38 C86 33, 55 33, 37 36 Z"
                      fill="#7B4750" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
                <path d="M41 36 Q73 31 102 38" fill="none" stroke="#5A3139" stroke-width="3.4" stroke-linecap="round"/>
                <path d="M68 13 Q70 7 74 8" fill="none" stroke="#42232A" stroke-width="2.3" stroke-linecap="round"/>
              </g>
              <g id="ov-hp-on" visibility="hidden">
                <path d="M38 58 C38 18, 112 18, 112 58" fill="none" stroke="#3F4457" stroke-width="5.2" stroke-linecap="round"/>
                <rect x="30.5" y="54" width="11" height="21" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
                <rect x="108.5" y="54" width="11" height="21" rx="5" fill="#35394A" stroke="#141620" stroke-width="2.2"/>
                <rect x="33.5" y="59" width="3.5" height="11" rx="1.6" fill="#C98E5B"/>
                <rect x="113" y="59" width="3.5" height="11" rx="1.6" fill="#C98E5B"/>
              </g>
            </g>

            <g id="ov-prop-walk">
              <g id="ov-arm-l">
                <path d="M47 104 C41 114, 42 124, 48 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M47 104 C41 114, 42 124, 48 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle class="ov-cuff" cx="48" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              </g>
              <g id="ov-arm-r">
                <path d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle class="ov-cuff" cx="102" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              </g>
            </g>
            <g id="ov-prop-climb" visibility="hidden">
              <g id="ov-climb-l">
                <path d="M48 103 C38 86, 40 66, 46 46" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M48 103 C38 86, 40 66, 46 46" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle class="ov-cuff" cx="46" cy="46" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
                <circle cx="47" cy="40" r="4" fill="#FDECE1" stroke="#141620" stroke-width="1.5"/>
              </g>
              <g id="ov-climb-r">
                <path d="M102 103 C112 86, 110 66, 104 46" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
                <path class="ov-sleeve" d="M102 103 C112 86, 110 66, 104 46" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
                <circle class="ov-cuff" cx="104" cy="46" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
                <circle cx="103" cy="40" r="4" fill="#FDECE1" stroke="#141620" stroke-width="1.5"/>
              </g>
            </g>
            <g id="ov-prop-sit" visibility="hidden">
              <path d="M48 104 C44 115, 48 125, 58 129" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 115, 48 125, 58 129" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="58" cy="129" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M102 104 C106 115, 102 125, 92 129" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C106 115, 102 125, 92 129" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="92" cy="129" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-stretch" visibility="hidden">
              <path d="M48 102 C36 74, 34 46, 44 22" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 102 C36 74, 34 46, 44 22" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="44" cy="22" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="45" cy="15" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M102 102 C114 74, 116 46, 106 22" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 102 C114 74, 116 46, 106 22" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="106" cy="22" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="105" cy="15" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-lean" visibility="hidden">
              <path d="M47 104 C36 102, 30 94, 26 84" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M47 104 C36 102, 30 94, 26 84" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="26" cy="84" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="22" cy="79" r="4.2" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M103 104 C109 114, 108 124, 102 128" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="102" cy="128" r="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-hang" visibility="hidden">
              <path d="M50 100 C46 72, 50 40, 56 14" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M50 100 C46 72, 50 40, 56 14" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="56" cy="14" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M100 100 C104 72, 100 40, 94 14" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M100 100 C104 72, 100 40, 94 14" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="94" cy="14" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-fall" visibility="hidden">
              <path d="M47 102 C36 88, 30 74, 34 62" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M47 102 C36 88, 30 74, 34 62" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="34" cy="62" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M103 102 C114 88, 120 74, 116 62" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M103 102 C114 88, 120 74, 116 62" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <circle class="ov-cuff" cx="116" cy="62" r="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-peek" visibility="hidden">
              <path d="M49 104 C44 108, 43 113, 44 116" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M49 104 C44 108, 43 113, 44 116" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="44" cy="116" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="38" cy="114" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <path d="M102 104 C107 113, 106 121, 102 126" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C107 113, 106 121, 102 126" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="102" cy="126" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-knock" visibility="hidden">
              <path d="M48 104 C44 113, 46 121, 52 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 113, 46 121, 52 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="52" cy="124" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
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
              <ellipse class="ov-cuff" cx="62" cy="122" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="88" cy="122" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <rect x="64" y="112" width="22" height="21" rx="5" fill="#EAE1D2" stroke="#141620" stroke-width="2.1"/>
              <circle cx="75" cy="122" r="3" fill="#C97A5C"/>
            </g>
            <g id="ov-prop-think" visibility="hidden">
              <path d="M48 104 C44 114, 47 122, 55 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 114, 47 122, 55 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="55" cy="124" rx="7" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M101 104 C104 114, 96 112, 87 98" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M101 104 C104 114, 96 112, 87 98" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="87" cy="98" rx="6.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="84" cy="91" r="4" fill="#FDECE1" stroke="#141620" stroke-width="1.5"/>
            </g>
            <g id="ov-prop-read" visibility="hidden">
              <path d="M48 104 C42 111, 42 118, 47 123" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C42 111, 42 118, 47 123" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C108 111, 108 118, 103 123" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C108 111, 108 118, 103 123" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M46 108 L74 113 L74 137 L44 133 Z" fill="#E9E0D0" stroke="#141620" stroke-width="2.1"/>
              <path d="M104 108 L76 113 L76 137 L106 133 Z" fill="#DFD5C3" stroke="#141620" stroke-width="2.1"/>
              <ellipse class="ov-cuff" cx="47" cy="123" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="103" cy="123" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-type" visibility="hidden">
              <path d="M48 104 C44 114, 47 120, 56 121" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 114, 47 120, 56 121" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C106 114, 103 120, 94 121" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C106 114, 103 120, 94 121" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M35 124 L115 124 L119 139 L31 139 Z" fill="#232632" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
              <rect x="40" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="50" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="60" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="70" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="80" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="90" y="127" width="8" height="2.6" rx="0.8" fill="#4C5269"/>
              <rect x="100" y="127" width="10" height="2.6" rx="0.8" fill="#C97A5C"/>
              <rect x="44" y="131.5" width="14" height="2.6" rx="0.8" fill="#3B4056"/>
              <rect x="61" y="131.5" width="28" height="2.6" rx="0.8" fill="#D9A45B"/>
              <rect x="92" y="131.5" width="15" height="2.6" rx="0.8" fill="#3B4056"/>
              <g id="ov-type-l"><ellipse class="ov-cuff" cx="56" cy="121" rx="7.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/></g>
              <g id="ov-type-r"><ellipse class="ov-cuff" cx="94" cy="121" rx="7.5" ry="5.5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/></g>
            </g>
            <g id="ov-prop-terminal" visibility="hidden">
              <path d="M48 104 C41 112, 40 120, 44 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C41 112, 40 120, 44 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C109 112, 110 120, 106 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C109 112, 110 120, 106 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="44" y="108" width="62" height="30" rx="5.5" fill="#141720" stroke="#565C72" stroke-width="1.8"/>
              <g id="ov-terminal-screen">
                <path d="M53 119 L58 122 L53 125" fill="none" stroke="#E2AE68" stroke-width="1.8" stroke-linecap="round"/>
                <rect x="62" y="121" width="20" height="2.6" rx="1.2" fill="#C97A5C"/>
                <rect x="53" y="129" width="38" height="2.6" rx="1.2" fill="#7EA88C"/>
              </g>
              <ellipse class="ov-cuff" cx="44" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="106" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-notebook-pen" visibility="hidden">
              <path d="M48 104 C42 112, 43 120, 50 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C42 112, 43 120, 50 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C108 112, 106 120, 96 122" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C108 112, 106 120, 96 122" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="46" y="111" width="52" height="26" rx="4" fill="#F3ECE0" stroke="#141620" stroke-width="2.0"/>
              <line x1="72" y1="112" x2="72" y2="136" stroke="#C8B9A2" stroke-width="1.4"/>
              <line x1="51" y1="118" x2="67" y2="118" stroke="#9B8D7A" stroke-width="1.3" stroke-linecap="round"/>
              <line x1="51" y1="123" x2="65" y2="123" stroke="#9B8D7A" stroke-width="1.3" stroke-linecap="round"/>
              <line x1="77" y1="118" x2="92" y2="118" stroke="#9B8D7A" stroke-width="1.3" stroke-linecap="round"/>
              <line x1="77" y1="123" x2="88" y2="123" stroke="#C97A5C" stroke-width="1.4" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="50" cy="124" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <g id="ov-pen-hand">
                <line x1="87" y1="125" x2="102" y2="110" stroke="#2C3042" stroke-width="3.2" stroke-linecap="round"/>
                <circle cx="86" cy="126" r="1.4" fill="#D9A45B"/>
                <ellipse class="ov-cuff" cx="96" cy="122" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              </g>
            </g>
            <g id="ov-prop-research-books" visibility="hidden">
              <path d="M48 104 C42 112, 42 120, 47 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C42 112, 42 120, 47 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C108 112, 108 120, 103 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C108 112, 108 120, 103 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="46" y="129" width="58" height="9" rx="2.2" fill="#496356" stroke="#141620" stroke-width="1.8"/>
              <rect x="50" y="121" width="50" height="8" rx="2" fill="#7B4750" stroke="#141620" stroke-width="1.8"/>
              <path d="M48 108 L74 112 L74 123 L46 121 Z" fill="#EFE6D6" stroke="#141620" stroke-width="1.8"/>
              <path d="M102 108 L76 112 L76 123 L104 121 Z" fill="#E3D7C3" stroke="#141620" stroke-width="1.8"/>
              <path d="M74 112 L76 112 L76 127 L73 125 Z" fill="#D9A45B"/>
              <ellipse class="ov-cuff" cx="47" cy="124" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="103" cy="124" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-clipboard" visibility="hidden">
              <path d="M48 104 C43 113, 45 121, 52 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C43 113, 45 121, 52 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C107 113, 105 121, 98 125" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C107 113, 105 121, 98 125" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="54" y="106" width="42" height="32" rx="4" fill="#8A603E" stroke="#141620" stroke-width="1.9"/>
              <rect x="59" y="111" width="32" height="23" rx="2" fill="#F3ECE0" stroke="#141620" stroke-width="1.2"/>
              <rect x="67" y="103.5" width="16" height="6" rx="2" fill="#D9A45B" stroke="#141620" stroke-width="1.4"/>
              <path d="M63 117 L65.5 119.5 L69.5 115" fill="none" stroke="#7EA88C" stroke-width="1.8" stroke-linecap="round"/>
              <line x1="73" y1="117.5" x2="86" y2="117.5" stroke="#8C7E6D" stroke-width="1.4" stroke-linecap="round"/>
              <path d="M63 124 L65.5 126.5 L69.5 122" fill="none" stroke="#7EA88C" stroke-width="1.8" stroke-linecap="round"/>
              <line x1="73" y1="124.5" x2="84" y2="124.5" stroke="#8C7E6D" stroke-width="1.4" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="52" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="98" cy="125" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-coffee-code" visibility="hidden">
              <path d="M48 104 C44 114, 46 121, 52 123" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C44 114, 46 121, 52 123" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M102 104 C107 113, 106 120, 100 124" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C107 113, 106 120, 100 124" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <rect x="44" y="114" width="18" height="19" rx="4" fill="#EAE1D2" stroke="#141620" stroke-width="1.9"/>
              <path d="M50 110 Q48 106 51 103 M56 110 Q54 106 57 103" fill="none" stroke="#D9A45B" stroke-width="1.3" stroke-linecap="round" opacity="0.8"/>
              <rect x="66" y="111" width="40" height="26" rx="4.5" fill="#181C26" stroke="#565C72" stroke-width="1.8"/>
              <rect x="72" y="118" width="14" height="2.4" rx="1" fill="#E2AE68"/>
              <rect x="72" y="123" width="24" height="2.4" rx="1" fill="#7EA88C"/>
              <rect x="72" y="128" width="18" height="2.4" rx="1" fill="#89A3C7"/>
              <ellipse class="ov-cuff" cx="50" cy="124" rx="6" ry="4.8" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <ellipse class="ov-cuff" cx="101" cy="124" rx="6" ry="4.8" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-inspect" visibility="hidden">
              <path d="M48 104 C43 114, 44 123, 50 127" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M48 104 C43 114, 44 123, 50 127" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="50" cy="127" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <path d="M102 104 C109 109, 111 114, 107 118" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M102 104 C109 109, 111 114, 107 118" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <line x1="101" y1="106" x2="112" y2="126" stroke="#7E5238" stroke-width="4.2" stroke-linecap="round"/>
              <circle cx="95" cy="95" r="12.5" fill="#E9DEC9" fill-opacity="0.16" stroke="#D9A45B" stroke-width="2.6"/>
              <ellipse class="ov-cuff" cx="107" cy="118" rx="6.5" ry="5" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
            </g>
            <g id="ov-prop-flustered" visibility="hidden">
              <path d="M50 105 C45 104, 44 101, 46 99" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M50 105 C45 104, 44 101, 46 99" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M100 105 C105 104, 106 101, 104 99" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M100 105 C105 104, 106 101, 104 99" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="46" cy="99" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="43" cy="92" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <ellipse class="ov-cuff" cx="104" cy="99" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="107" cy="92" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-cheer" visibility="hidden">
              <path d="M49 102 C38 96, 35 88, 36 80" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M49 102 C38 96, 35 88, 36 80" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <path d="M101 102 C112 96, 115 88, 114 80" fill="none" stroke="#141620" stroke-width="15" stroke-linecap="round"/>
              <path class="ov-sleeve" d="M101 102 C112 96, 115 88, 114 80" fill="none" stroke="#2D3140" stroke-width="11" stroke-linecap="round"/>
              <ellipse class="ov-cuff" cx="36" cy="80" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="36" cy="73" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
              <ellipse class="ov-cuff" cx="114" cy="80" rx="7.5" ry="6" fill="#C47B5E" stroke="#141620" stroke-width="1.9"/>
              <circle cx="114" cy="73" r="4.5" fill="#FDECE1" stroke="#141620" stroke-width="1.6"/>
            </g>
            <g id="ov-prop-sleep" visibility="hidden">
              <rect class="ov-sleep-sleeve" x="40" y="122" width="70" height="16" rx="8" fill="#323647" stroke="#141620" stroke-width="2.1"/>
              <rect class="ov-cuff" x="46" y="125" width="16" height="10" rx="5" fill="#C47B5E" stroke="#141620" stroke-width="1.6"/>
              <rect class="ov-cuff" x="88" y="125" width="16" height="10" rx="5" fill="#C47B5E" stroke="#141620" stroke-width="1.6"/>
            </g>
          </g>
        </g>
      </svg>
    `;

    this.mukaSvg = document.createElementNS(SVG_NS, 'svg');
    this.mukaSvg.setAttribute('class', 'muka-layer');
    this.mukaSvg.innerHTML = `
      <defs>
        <linearGradient id="ov-muka-seg" x1="0" y1="0" x2="0" y2="1">
          <stop id="ov-muka-top" offset="0%" stop-color="#966248"/>
          <stop id="ov-muka-bot" offset="100%" stop-color="#583626"/>
        </linearGradient>
        <linearGradient id="ov-muka-seg-alt" x1="0" y1="0" x2="0" y2="1">
          <stop id="ov-muka-alt-top" offset="0%" stop-color="#8A5A42"/>
          <stop id="ov-muka-alt-bot" offset="100%" stop-color="#4B2D1F"/>
        </linearGradient>
      </defs>
      <g id="muka-hit-group" class="muka-hit interactive">
        <path id="ov-muka-tail-l" fill="none" stroke="#DDA968" stroke-width="1.8" stroke-linecap="round"/>
        <path id="ov-muka-tail-r" fill="none" stroke="#DDA968" stroke-width="1.8" stroke-linecap="round"/>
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
          <g id="ov-muka-scarf" visibility="hidden" transform="translate(0, 8.2)">
            <path d="M-8 -1.5 Q0 2.5 8 -1.5 C8.5 1.5, 5.5 3.5, 0 3.5 C-5.5 3.5, -8.5 1.5, -8 -1.5 Z" fill="#C97A5C" stroke="#16141A" stroke-width="1.1"/>
            <path d="M3 1 L7.2 1.8 L6.2 9 L2.5 8.2 Z" fill="#A65D44" stroke="#16141A" stroke-width="1"/>
            <line x1="2.8" y1="6" x2="6.4" y2="6.6" stroke="#E7B973" stroke-width="1.4"/>
          </g>
          <g id="ov-muka-crown" visibility="hidden" transform="translate(0, -10.5)">
            <polygon points="-5.5,3 -6.5,-3 -2.5,0 0,-5 2.5,0 6.5,-3 5.5,3" fill="#E7B973" stroke="#16141A" stroke-width="1.2" stroke-linejoin="round"/>
            <circle cx="0" cy="0.6" r="1.3" fill="#C97A5C"/>
          </g>
          <g id="ov-muka-beanie" visibility="hidden" transform="translate(0, -8)">
            <circle cx="0" cy="-6.8" r="2.2" fill="#D9A45B" stroke="#16141A" stroke-width="1"/>
            <path d="M-7 2 C-6.5 -5, 6.5 -5, 7 2 Z" fill="#7EA88C" stroke="#16141A" stroke-width="1.3" stroke-linejoin="round"/>
            <rect x="-7.6" y="0.5" width="15.2" height="3.2" rx="1.6" fill="#EAE0D0" stroke="#16141A" stroke-width="1.1"/>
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
    this.ovGlassesHalf = this.neneSvg.querySelector('#ov-glasses-half') as SVGGElement;
    this.ovBlushBandaid = this.neneSvg.querySelector('#ov-blush-bandaid') as SVGGElement;
    this.ovGlL = this.neneSvg.querySelector('#ov-gl-l') as SVGCircleElement;
    this.ovGlR = this.neneSvg.querySelector('#ov-gl-r') as SVGCircleElement;
    this.ovGlB = this.neneSvg.querySelector('#ov-gl-b') as SVGPathElement;
    this.ovBrowL = this.neneSvg.querySelector('#ov-brow-l') as SVGPathElement;
    this.ovBrowR = this.neneSvg.querySelector('#ov-brow-r') as SVGPathElement;
    this.ovEyesDefault = this.neneSvg.querySelector('#ov-eyes-default') as SVGGElement;
    this.ovEyesBlinkHalf = this.neneSvg.querySelector('#ov-eyes-blink-half') as SVGGElement;
    this.ovEyesBlink = this.neneSvg.querySelector('#ov-eyes-blink') as SVGGElement;
    this.ovEyesHappy = this.neneSvg.querySelector('#ov-eyes-happy') as SVGGElement;
    this.ovEyesError = this.neneSvg.querySelector('#ov-eyes-error') as SVGGElement;
    this.ovEyesSleep = this.neneSvg.querySelector('#ov-eyes-sleep') as SVGGElement;
    this.ovEyesSmug = this.neneSvg.querySelector('#ov-eyes-smug') as SVGGElement;
    this.ovEyesDrowsy = this.neneSvg.querySelector('#ov-eyes-drowsy') as SVGGElement;
    this.ovEyesSparkle = this.neneSvg.querySelector('#ov-eyes-sparkle') as SVGGElement;
    this.ovPupils = this.neneSvg.querySelector('#ov-pupils') as SVGGElement;
    this.ovMouth = this.neneSvg.querySelector('#ov-mouth') as SVGPathElement;
    this.ovBlush = this.neneSvg.querySelector('#ov-blush') as SVGGElement;
    this.ovShadow = this.neneSvg.querySelector('#ov-shadow') as SVGEllipseElement;
    this.ovHairpinDefault = this.neneSvg.querySelector('#ov-hairpin-default') as SVGGElement;
    this.ovHoodieBase = this.neneSvg.querySelector('#ov-hoodie-base') as SVGPathElement;
    this.ovHoodieTop = this.neneSvg.querySelector('#ov-hoodie-top') as SVGStopElement;
    this.ovHoodieBot = this.neneSvg.querySelector('#ov-hoodie-bot') as SVGStopElement;
    this.ovHoodCollar = this.neneSvg.querySelector('#ov-hood-collar') as SVGPathElement;
    this.ovInnerTee = this.neneSvg.querySelector('#ov-inner-tee') as SVGPathElement;
    this.ovHoodieDetails = this.neneSvg.querySelector('#ov-hoodie-details') as SVGGElement;
    this.ovDrawstringL = this.neneSvg.querySelector('#ov-ds-l') as SVGLineElement;
    this.ovDrawstringR = this.neneSvg.querySelector('#ov-ds-r') as SVGLineElement;
    this.ovDrawstringTipL = this.neneSvg.querySelector('#ov-ds-tip-l') as SVGCircleElement;
    this.ovDrawstringTipR = this.neneSvg.querySelector('#ov-ds-tip-r') as SVGCircleElement;
    this.ovOutfitScarf = this.neneSvg.querySelector('#ov-outfit-scarf') as SVGGElement;
    this.ovScarfTail = this.neneSvg.querySelector('#ov-scarf-tail') as SVGGElement;
    this.ovOutfitCoat = this.neneSvg.querySelector('#ov-outfit-coat') as SVGGElement;
    this.ovOutfitCardigan = this.neneSvg.querySelector('#ov-outfit-cardigan') as SVGGElement;
    this.ovOutfitFlannel = this.neneSvg.querySelector('#ov-outfit-flannel') as SVGGElement;
    this.ovOutfitBlanket = this.neneSvg.querySelector('#ov-outfit-blanket') as SVGGElement;
    this.ovOutfitCatEars = this.neneSvg.querySelector('#ov-outfit-cat-ears') as SVGGElement;
    this.ovOutfitBeanie = this.neneSvg.querySelector('#ov-outfit-beanie') as SVGGElement;
    this.ovOutfitBeret = this.neneSvg.querySelector('#ov-outfit-beret') as SVGGElement;
    this.ovOutfitStarPin = this.neneSvg.querySelector('#ov-outfit-star-pin') as SVGGElement;
    this.ovOutfitHairRibbon = this.neneSvg.querySelector('#ov-outfit-hair-ribbon') as SVGGElement;
    this.ovDeskGroup = this.neneSvg.querySelector('#ov-desk-props') as SVGGElement;
    this.ovDeskVinylDisc = this.neneSvg.querySelector('#ov-desk-vinyl-disc') as SVGGElement;
    this.ovTypeL = this.neneSvg.querySelector('#ov-type-l') as SVGGElement;
    this.ovTypeR = this.neneSvg.querySelector('#ov-type-r') as SVGGElement;
    this.ovKnockArm = this.neneSvg.querySelector('#ov-knock-arm') as SVGGElement;
    this.ovClimbL = this.neneSvg.querySelector('#ov-climb-l') as SVGGElement;
    this.ovClimbR = this.neneSvg.querySelector('#ov-climb-r') as SVGGElement;
    this.ovPenHand = this.neneSvg.querySelector('#ov-pen-hand') as SVGGElement;
    this.ovTerminalScreen = this.neneSvg.querySelector('#ov-terminal-screen') as SVGGElement;

    this.ovSleeves = Array.from(this.neneSvg.querySelectorAll('.ov-sleeve'));
    this.ovSleepSleeves = Array.from(this.neneSvg.querySelectorAll('.ov-sleep-sleeve'));
    this.ovCuffs = Array.from(this.neneSvg.querySelectorAll('.ov-cuff'));

    this.ovDeskPropList = [];
    for (const dk of ['desk-cushion', 'desk-lamp', 'desk-fern', 'desk-kettle', 'desk-cat', 'desk-vinyl']) {
      const node = this.neneSvg.querySelector(`#ov-${dk}`) as SVGGElement;
      if (node) this.ovDeskPropList.push([dk, node]);
    }

    this.ovProps = {};
    this.ovPropList = [];
    for (const k of [
      'walk', 'climb', 'sit', 'stretch', 'lean', 'hang', 'fall', 'peek', 'knock', 'sip', 'think',
      'read', 'type', 'terminal', 'notebook-pen', 'research-books', 'clipboard', 'coffee-code',
      'inspect', 'flustered', 'cheer', 'sleep',
    ]) {
      const node = this.neneSvg.querySelector(`#ov-prop-${k}`) as SVGGElement;
      if (node) {
        this.ovProps[k] = node;
        this.ovPropList.push([k, node]);
      }
    }

    this.mukaGroup = this.mukaSvg.querySelector('#muka-hit-group') as SVGGElement;
    this.mukaTailL = this.mukaSvg.querySelector('#ov-muka-tail-l') as SVGPathElement;
    this.mukaTailR = this.mukaSvg.querySelector('#ov-muka-tail-r') as SVGPathElement;
    this.mukaHead = this.mukaSvg.querySelector('#ov-muka-head') as SVGGElement;
    this.mukaAL = this.mukaSvg.querySelector('#ov-muka-al') as SVGPathElement;
    this.mukaAR = this.mukaSvg.querySelector('#ov-muka-ar') as SVGPathElement;
    this.mukaTL = this.mukaSvg.querySelector('#ov-muka-tl') as SVGCircleElement;
    this.mukaTR = this.mukaSvg.querySelector('#ov-muka-tr') as SVGCircleElement;
    this.mukaWrench = this.mukaSvg.querySelector('#ov-muka-wrench') as SVGGElement;
    this.mukaBowtie = this.mukaSvg.querySelector('#ov-muka-bowtie') as SVGGElement;
    this.mukaScarf = this.mukaSvg.querySelector('#ov-muka-scarf') as SVGGElement;
    this.mukaCrown = this.mukaSvg.querySelector('#ov-muka-crown') as SVGGElement;
    this.mukaBeanie = this.mukaSvg.querySelector('#ov-muka-beanie') as SVGGElement;
    this.mukaScoreGroup = this.mukaSvg.querySelector('#ov-muka-scoreboard') as SVGGElement;
    this.mukaScoreText = this.mukaSvg.querySelector('#ov-muka-score-text') as SVGTextElement;
    this.ovMukaTop = this.mukaSvg.querySelector('#ov-muka-top') as SVGStopElement;
    this.ovMukaBot = this.mukaSvg.querySelector('#ov-muka-bot') as SVGStopElement;
    this.ovMukaAltTop = this.mukaSvg.querySelector('#ov-muka-alt-top') as SVGStopElement;
    this.ovMukaAltBot = this.mukaSvg.querySelector('#ov-muka-alt-bot') as SVGStopElement;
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
      seg.setAttribute('fill', i % 2 === 0 ? 'url(#ov-muka-seg-alt)' : 'url(#ov-muka-seg)');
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

  private resetDirtyState(): void {
    this.lastPropKey = '';
    this.lastEyeMode = '';
    this.lastMouthKey = '';
    this.lastHpOn = null;
    this.lastHpNeck = null;
    this.lastGlassesMode = '';
    this.lastDeskVis = null;
    this.lastGrounded = null;
    this.lastFacing = null;
    this.lastMukaExpr = '';
    this.lastMukaWrench = null;
    this.lastScoreText = undefined;
    this.hasDrawn = false;
  }

  public setOutfit(outfit: RendererOutfit | null): void {
    this.outfit = outfit;
    this.applyOutfitDom();
  }

  public setSpeaking(speaking: boolean): void {
    const next = Boolean(speaking);
    if (next === this.speaking) return;
    this.speaking = next;
    this.lastMouthKey = '';
  }

  public setScale(scale: number): void {
    const clamped = Number.isFinite(scale) ? Math.max(0.75, Math.min(1.25, scale)) : 1;
    if (Math.abs(clamped - this.avatarScale) < 1e-4) return;
    this.avatarScale = clamped;
    for (let idx = 0; idx < this.mukaSegs.length; idx++) {
      const ptIdx = 6 - idx;
      const r = (7.8 - (ptIdx - 1) * 0.45) * clamped;
      this.mukaSegs[idx].setAttribute('r', r.toFixed(2));
    }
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
    const outer = resolveOuterwear(o);
    const coatOn = outer === 'winter-coat';
    const cardiganOn = outer === 'cardigan-knit';
    const flannelOn = outer === 'flannel-plaid';
    const blanketOn = Boolean(o?.blanket);
    const scarfOn = o?.neck === 'scarf';
    const beanieOn = o?.head === 'beanie';
    const beretOn = o?.head === 'beret';
    const hasStarPin = o?.head === 'star-pin' || o?.head === 'star-clip';
    const hasRibbon = o?.head === 'hair-ribbon';
    const faceItem = resolveFaceAccessory(o);

    this.ovOutfitScarf.setAttribute('visibility', scarfOn ? 'visible' : 'hidden');
    this.ovOutfitCoat.setAttribute('visibility', coatOn ? 'visible' : 'hidden');
    this.ovOutfitCardigan.setAttribute('visibility', cardiganOn ? 'visible' : 'hidden');
    this.ovOutfitFlannel?.setAttribute('visibility', flannelOn ? 'visible' : 'hidden');
    this.ovHoodieBase.setAttribute('visibility', coatOn ? 'hidden' : 'visible');
    this.ovHoodieDetails.setAttribute('visibility', coatOn || blanketOn || flannelOn ? 'hidden' : 'visible');
    this.ovOutfitBlanket.setAttribute('visibility', blanketOn ? 'visible' : 'hidden');
    this.ovOutfitCatEars.setAttribute('visibility', o?.head === 'cat-ears' ? 'visible' : 'hidden');
    this.ovOutfitBeanie.setAttribute('visibility', beanieOn ? 'visible' : 'hidden');
    this.ovOutfitBeret.setAttribute('visibility', beretOn ? 'visible' : 'hidden');
    this.ovAhoge.setAttribute('visibility', beanieOn || beretOn ? 'hidden' : 'visible');
    this.ovOutfitStarPin.setAttribute('visibility', hasStarPin && !beanieOn && !beretOn ? 'visible' : 'hidden');
    this.ovOutfitHairRibbon.setAttribute('visibility', hasRibbon && !beanieOn && !beretOn ? 'visible' : 'hidden');
    this.ovHairpinDefault.setAttribute(
      'visibility',
      hasStarPin || hasRibbon || beanieOn || beretOn ? 'hidden' : 'visible'
    );
    this.ovBlushBandaid?.setAttribute('visibility', faceItem === 'blush-bandaid' ? 'visible' : 'hidden');
    // Lift headphone headband slightly when worn over beanie or beret so earcups never clip.
    this.ovHpOn?.setAttribute(
      'transform',
      beanieOn || beretOn ? 'translate(75 58) scale(1.05 1.04) translate(-75 -60)' : ''
    );

    const pal = resolveHoodiePalette(o);
    const sleeveColor = resolveSleeveColor(o);
    const sleepSleeveColor = resolveSleepSleeveColor(o);
    const cuffColor = resolveCuffColor(o);

    this.ovHoodieTop?.setAttribute('stop-color', pal.top);
    this.ovHoodieBot?.setAttribute('stop-color', pal.bot);
    this.ovHoodCollar?.setAttribute('fill', resolveCollarColor(o));
    this.ovInnerTee?.setAttribute('fill', pal.innerTee || WARDROBE_PALETTES.default.innerTee);
    const dsColor = pal.drawstring || WARDROBE_PALETTES.default.drawstring;
    const tipColor = pal.tip || WARDROBE_PALETTES.default.tip;
    this.ovDrawstringL?.setAttribute('stroke', dsColor);
    this.ovDrawstringR?.setAttribute('stroke', dsColor);
    this.ovDrawstringTipL?.setAttribute('fill', tipColor);
    this.ovDrawstringTipR?.setAttribute('fill', tipColor);

    for (let i = 0; i < this.ovSleeves.length; i++) {
      this.ovSleeves[i].setAttribute('stroke', sleeveColor);
    }
    for (let i = 0; i < this.ovSleepSleeves.length; i++) {
      this.ovSleepSleeves[i].setAttribute('fill', sleepSleeveColor);
    }
    for (let i = 0; i < this.ovCuffs.length; i++) {
      this.ovCuffs[i].setAttribute('fill', cuffColor);
    }

    const hasBowtie = o?.muka === 'muka-bowtie' || o?.muka === 'bowtie';
    this.mukaBowtie?.setAttribute('visibility', hasBowtie ? 'visible' : 'hidden');
    this.mukaScarf?.setAttribute('visibility', o?.muka === 'muka-scarf' ? 'visible' : 'hidden');
    this.mukaCrown?.setAttribute('visibility', o?.muka === 'muka-crown' ? 'visible' : 'hidden');
    this.mukaBeanie?.setAttribute('visibility', o?.muka === 'muka-beanie' ? 'visible' : 'hidden');

    for (let i = 0; i < this.ovDeskPropList.length; i++) {
      const [dk, el] = this.ovDeskPropList[i];
      // Use 'inherit' (not 'visible') so hiding parent #ov-desk-props always hides active children in SVG.
      el.setAttribute('visibility', o?.desk === dk ? 'inherit' : 'hidden');
    }

    const mPal = resolveMukaSkinPalette(o);
    this.lastSkinLegs = mPal.legs;
    this.lastSkinStripe = mPal.stripe;
    this.ovMukaTop?.setAttribute('stop-color', mPal.gradTop);
    this.ovMukaBot?.setAttribute('stop-color', mPal.gradBot);
    this.ovMukaAltTop?.setAttribute('stop-color', mPal.head);
    this.ovMukaAltBot?.setAttribute('stop-color', mPal.dark);
    for (let i = 0; i < this.mukaStripes.length; i++) this.mukaStripes[i].setAttribute('stroke', mPal.stripe);
    for (let i = 0; i < this.mukaLegs.length; i++) this.mukaLegs[i].setAttribute('stroke', mPal.legs);
    this.mukaTailL?.setAttribute('stroke', mPal.legs);
    this.mukaTailR?.setAttribute('stroke', mPal.legs);
    this.mukaAL?.setAttribute('stroke', mPal.legs);
    this.mukaAR?.setAttribute('stroke', mPal.legs);
    this.mukaTL?.setAttribute('fill', mPal.tip);
    this.mukaTR?.setAttribute('fill', mPal.tip);

    // Sync active baby Muka antennae/stripes/legs with current Muka skin
    for (const entry of this.babySvgPool.values()) {
      entry.antL.setAttribute('stroke', mPal.legs);
      entry.antR.setAttribute('stroke', mPal.legs);
      for (let i = 0; i < entry.stripes.length; i++) entry.stripes[i].setAttribute('stroke', mPal.stripe);
      for (let i = 0; i < entry.legs.length; i++) entry.legs[i].setAttribute('stroke', mPal.legs);
    }

    // Invalidate outfit-coupled dirty flags so next draw syncs hpNeck/glasses/desk immediately
    this.lastHpOn = null;
    this.lastHpNeck = null;
    this.lastGlassesMode = '';
    this.lastDeskVis = null;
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

    const rawVx = this.prevPos && safeDt > 1e-4 ? (frame.pos.x - this.prevPos.x) / safeDt : 0;
    const rawVy = this.prevPos && safeDt > 1e-4 ? (frame.pos.y - this.prevPos.y) / safeDt : 0;
    const vx = frame.speedX !== undefined ? frame.speedX : rawVx;
    const vy = frame.velY !== undefined ? frame.velY : rawVy;
    if (!this.prevPos) {
      this.prevPos = { x: frame.pos.x, y: frame.pos.y };
    } else {
      this.prevPos.x = frame.pos.x;
      this.prevPos.y = frame.pos.y;
    }

    // Blink scheduler with 45ms half-blink transition frame on each side
    if (t >= this.nextBlinkAt) {
      this.blinkStart = t;
      this.blinkUntil = t + 0.16;
      this.nextBlinkAt = t + 2.6 + Math.random() * 2.8;
    }

    this.squishVel += (-140 * this.squish - 12 * this.squishVel) * safeDt;
    this.squish += this.squishVel * safeDt;

    const pose = frame.pose;
    const lockedPose = LOCKED_POSES.has(pose);
    const scarfOn = this.outfit?.neck === 'scarf';
    const outerOn = Boolean(resolveOuterwear(this.outfit)) || Boolean(this.outfit?.blanket);
    const hpOn = lockedPose || Boolean(this.outfit?.headphones);
    const hpNeckVis = !hpOn && !scarfOn && !outerOn;
    if (this.lastHpOn !== hpOn) {
      this.ovHpOn.setAttribute('visibility', hpOn ? 'visible' : 'hidden');
      this.lastHpOn = hpOn;
    }
    if (this.lastHpNeck !== hpNeckVis) {
      this.ovHpNeck.setAttribute('visibility', hpNeckVis ? 'visible' : 'hidden');
      this.lastHpNeck = hpNeckVis;
    }

    const faceItem = resolveFaceAccessory(this.outfit);
    const outfitHalf = faceItem === 'glasses-half';
    const outfitGlasses = faceItem === 'glasses-round';
    const poseGlasses = pose === 'read' || pose === 'inspect';
    const glassesMode = outfitHalf ? 'half' : outfitGlasses ? 'outfit' : poseGlasses ? 'pose' : 'none';
    if (this.lastGlassesMode !== glassesMode) {
      this.ovGlassesHalf?.setAttribute('visibility', glassesMode === 'half' ? 'visible' : 'hidden');
      this.ovGlasses.setAttribute(
        'visibility',
        glassesMode === 'outfit' || glassesMode === 'pose' ? 'visible' : 'hidden'
      );
      if (glassesMode === 'outfit' || glassesMode === 'pose') {
        const stroke = glassesMode === 'outfit' ? ACCESSORY_PALETTES['glasses-round'].frame : '#C89E60';
        this.ovGlL.setAttribute('stroke', stroke);
        this.ovGlR.setAttribute('stroke', stroke);
        this.ovGlB.setAttribute('stroke', stroke);
      }
      this.lastGlassesMode = glassesMode;
    }

    // Resolve active arm/prop layer (context props override generic work poses)
    let propKey: string;
    if (lockedPose && frame.prop && this.ovProps[frame.prop]) {
      propKey = frame.prop;
    } else if (pose === 'sit-ledge') {
      propKey = 'sit';
    } else if (pose === 'crawl' || pose === 'wall-slide') {
      propKey = 'climb';
    } else {
      propKey = this.ovProps[pose] ? pose : 'walk';
    }
    if (this.lastPropKey !== propKey) {
      for (let i = 0; i < this.ovPropList.length; i++) {
        const [k, el] = this.ovPropList[i];
        el.setAttribute('visibility', k === propKey ? 'visible' : 'hidden');
      }
      this.lastPropKey = propKey;
    }

    // Expressions + 45ms half-blink
    let eyeMode: EyeMode = 'default';
    if (frame.expr === 'happy') eyeMode = 'happy';
    else if (frame.expr === 'error') eyeMode = 'error';
    else if (frame.expr === 'sleep' || frame.expr === 'yawn' || pose === 'stretch') eyeMode = 'sleep';
    else if (frame.expr === 'smug') eyeMode = 'smug';
    else if (frame.expr === 'drowsy') eyeMode = 'drowsy';
    else if (frame.expr === 'sparkle') eyeMode = 'sparkle';
    else if (
      t < this.blinkUntil &&
      (frame.expr === 'default' || frame.expr === 'focused' || frame.expr === 'curious')
    ) {
      const elapsedBlink = t - this.blinkStart;
      const remBlink = this.blinkUntil - t;
      eyeMode = elapsedBlink < 0.045 || remBlink < 0.045 ? 'blink-half' : 'blink';
    }

    if (this.lastEyeMode !== eyeMode) {
      this.ovEyesDefault.setAttribute('visibility', eyeMode === 'default' ? 'visible' : 'hidden');
      this.ovEyesBlinkHalf.setAttribute('visibility', eyeMode === 'blink-half' ? 'visible' : 'hidden');
      this.ovEyesBlink.setAttribute('visibility', eyeMode === 'blink' ? 'visible' : 'hidden');
      this.ovEyesHappy.setAttribute('visibility', eyeMode === 'happy' ? 'visible' : 'hidden');
      this.ovEyesError.setAttribute('visibility', eyeMode === 'error' ? 'visible' : 'hidden');
      this.ovEyesSleep.setAttribute('visibility', eyeMode === 'sleep' ? 'visible' : 'hidden');
      this.ovEyesSmug.setAttribute('visibility', eyeMode === 'smug' ? 'visible' : 'hidden');
      this.ovEyesDrowsy.setAttribute('visibility', eyeMode === 'drowsy' ? 'visible' : 'hidden');
      this.ovEyesSparkle.setAttribute('visibility', eyeMode === 'sparkle' ? 'visible' : 'hidden');
      this.lastEyeMode = eyeMode;
    }

    const baseMouthKey =
      frame.expr === 'yawn' || pose === 'stretch'
        ? 'yawn'
        : frame.expr === 'surprised' || pose === 'held' || pose === 'fall'
          ? 'surprised'
          : frame.expr;
    let talkSuffix = '';
    if (this.speaking && baseMouthKey !== 'yawn' && baseMouthKey !== 'sleep') {
      const talkWave = Math.sin(t * 22) + 0.5 * Math.sin(t * 37);
      talkSuffix = talkWave > 0.35 ? ':talk-a' : talkWave < -0.25 ? ':talk-o' : '';
    }
    const mouthKey = baseMouthKey + talkSuffix;
    if (this.lastMouthKey !== mouthKey) {
      this.ovMouth.setAttribute('fill', 'none');
      if (talkSuffix === ':talk-a') {
        this.ovMouth.setAttribute('d', 'M71 79.5 Q75 85.5 79 79.5 Q75 78.2 71 79.5 Z');
        this.ovMouth.setAttribute('fill', '#D67C76');
      } else if (talkSuffix === ':talk-o') {
        this.ovMouth.setAttribute('d', 'M75 78.6 A2.4 2.7 0 1 0 75 84 A2.4 2.7 0 1 0 75 78.6 Z');
        this.ovMouth.setAttribute('fill', '#D67C76');
      } else if (baseMouthKey === 'yawn') {
        this.ovMouth.setAttribute('d', 'M75 76 A3.5 5 0 1 0 75 86 A3.5 5 0 1 0 75 76 Z');
        this.ovMouth.setAttribute('fill', '#D67C76');
        this.ovBlush.setAttribute('opacity', '0.72');
        this.ovBrowL.setAttribute('d', 'M53 54 Q60 51.5 67 54.5');
        this.ovBrowR.setAttribute('d', 'M83 54.5 Q90 51.5 97 54');
      } else if (baseMouthKey === 'happy' || baseMouthKey === 'sparkle') {
        this.ovMouth.setAttribute('d', 'M69 79 Q75 86 81 79');
        this.ovBlush.setAttribute('opacity', baseMouthKey === 'sparkle' ? '0.94' : '0.9');
        this.ovBrowL.setAttribute('d', 'M53 52.5 Q60 49.5 67 52.5');
        this.ovBrowR.setAttribute('d', 'M83 52.5 Q90 49.5 97 52.5');
      } else if (baseMouthKey === 'error') {
        this.ovMouth.setAttribute('d', 'M69 82 Q72 79 75 81 Q78 83 81 80');
        this.ovBlush.setAttribute('opacity', '0.88');
        this.ovBrowL.setAttribute('d', 'M53 55.5 L67 51.5');
        this.ovBrowR.setAttribute('d', 'M97 55.5 L83 51.5');
      } else if (baseMouthKey === 'surprised') {
        this.ovMouth.setAttribute('d', 'M73 81 Q75 85 77 81');
        this.ovBlush.setAttribute('opacity', '0.82');
        this.ovBrowL.setAttribute('d', 'M53 51.5 Q60 48.5 67 51.5');
        this.ovBrowR.setAttribute('d', 'M83 51.5 Q90 48.5 97 51.5');
      } else if (baseMouthKey === 'smug') {
        this.ovMouth.setAttribute('d', 'M70 81 Q76 83 82 78.5');
        this.ovBlush.setAttribute('opacity', '0.68');
        this.ovBrowL.setAttribute('d', 'M53 54.5 L67 56');
        this.ovBrowR.setAttribute('d', 'M83 55 Q90 51 97 52.5');
      } else if (baseMouthKey === 'curious') {
        this.ovMouth.setAttribute('d', 'M73 80.5 Q75 83.2 77 80.5');
        this.ovBlush.setAttribute('opacity', '0.6');
        this.ovBrowL.setAttribute('d', 'M53 55 Q60 53.5 67 55');
        this.ovBrowR.setAttribute('d', 'M83 53 Q90 49.5 97 52');
      } else if (baseMouthKey === 'drowsy') {
        this.ovMouth.setAttribute('d', 'M72 80.5 Q75 82.5 78 80.5');
        this.ovBlush.setAttribute('opacity', '0.68');
        this.ovBrowL.setAttribute('d', 'M53 55.5 Q60 55 67 56');
        this.ovBrowR.setAttribute('d', 'M83 56 Q90 55 97 55.5');
      } else if (baseMouthKey === 'sleep') {
        this.ovMouth.setAttribute('d', 'M72 80 Q75 83 78 80');
        this.ovBlush.setAttribute('opacity', '0.72');
        this.ovBrowL.setAttribute('d', 'M53 55.5 Q60 54.5 67 55.5');
        this.ovBrowR.setAttribute('d', 'M83 55.5 Q90 54.5 97 55.5');
      } else if (baseMouthKey === 'focused') {
        this.ovMouth.setAttribute('d', 'M71 80.5 Q75 82 79 80.5');
        this.ovBlush.setAttribute('opacity', '0.58');
        this.ovBrowL.setAttribute('d', 'M53 53.5 L67 55.5');
        this.ovBrowR.setAttribute('d', 'M97 53.5 L83 55.5');
      } else {
        this.ovMouth.setAttribute('d', 'M70 80 Q75 84 80 80');
        this.ovBlush.setAttribute('opacity', '0.64');
        this.ovBrowL.setAttribute('d', 'M53 54.5 Q60 52.5 67 54');
        this.ovBrowR.setAttribute('d', 'M83 54 Q90 52.5 97 54.5');
      }
      this.lastMouthKey = mouthKey;
    }

    const grounded = !AIRBORNE_POSES.has(pose);
    const targetDrop = pose === 'sleep' ? 12 : pose === 'sit' || pose === 'sit-ledge' ? 8 : 0;
    this.smoothSitDrop = this.hasDrawn ? lerpExp(this.smoothSitDrop, targetDrop, 14, safeDt) : targetDrop;

    if (this.lastGrounded !== grounded) {
      this.ovShadow.setAttribute('opacity', grounded ? '0.45' : '0');
      this.lastGrounded = grounded;
    }
    this.ovShadow.setAttribute('cy', (156 + this.smoothSitDrop * 0.48).toFixed(1));
    this.ovShadow.setAttribute('rx', pose === 'sit' || pose === 'sleep' ? '32' : '28');

    if (this.lastFacing !== frame.facing) {
      this.ovFlip.setAttribute('transform', frame.facing === 1 ? 'translate(150 0) scale(-1 1)' : '');
      // Keep terminal '>' prompt facing left-to-right regardless of Nene flip
      this.ovTerminalScreen?.setAttribute(
        'transform',
        frame.facing === 1 ? 'translate(150 0) scale(-1 1)' : ''
      );
      this.lastFacing = frame.facing;
    }

    // Squish + airborne vertical stretch on jump/vault/fling arcs
    const landSquish = pose === 'land' ? 0.18 * Math.max(0, 1 - frame.poseT / 0.3) : 0;
    let airStretch = 0;
    if (pose === 'fall' || pose === 'jump' || pose === 'vault') {
      if (vy < -160) airStretch = Math.min(0.12, (-vy - 160) / 1300);
      else if (vy > 360) airStretch = Math.min(0.08, (vy - 360) / 2200);
    }
    const totalSquish = this.squish + landSquish;
    const sx = 1 + totalSquish - airStretch * 0.55;
    const sy = 1 - totalSquish * 0.85 + airStretch;

    // Velocity-synced walk cadence so deceleration slows footsteps smoothly
    const gait = pose === 'walk' ? Math.max(0.5, Math.min(2, frame.gait ?? 1)) : 1;
    const absVx = Math.abs(vx);
    const speedRatio =
      pose === 'run'
        ? Math.max(0.45, Math.min(1.5, absVx / 210))
        : pose === 'walk'
          ? Math.max(0.25, Math.min(1.6, absVx > 2 ? absVx / (82 * gait) : gait))
          : 0;
    const walkFreq = pose === 'run' ? 16.6 * speedRatio : 9.7 * gait * speedRatio;
    if (pose === 'walk' || pose === 'run') {
      this.walkPhase += safeDt * walkFreq;
    }

    const bobY =
      pose === 'walk' || pose === 'run'
        ? -Math.abs(Math.cos(this.walkPhase)) * (pose === 'run' ? 5 : 3.2) * Math.min(1, speedRatio + 0.25)
        : pose === 'cheer'
          ? -Math.abs(Math.sin(t * 5.6)) * 7
          : Math.sin(t * (pose === 'sleep' ? 1.3 : 2.3)) * 1.5;

    this.ovBodyRoot.setAttribute(
      'transform',
      `translate(75 ${(150 + bobY + this.smoothSitDrop).toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-75 -150)`
    );

    this.ovHairBack.setAttribute(
      'transform',
      pose === 'fall' ? 'translate(75 60) scale(1 1.08) translate(-75 -60)' : ''
    );

    // Secondary hair-lock & ahoge spring lag (suppress horizontal spike on peek entry)
    const effVx = pose === 'peek' ? 0 : vx;
    const flipSign = frame.facing === 1 ? -1 : 1;
    const hairTarget = Math.max(-14, Math.min(14, -effVx * 0.045 * flipSign + bobY * 0.55));
    this.hairLagVel += (90 * (hairTarget - this.hairLag) - 10 * this.hairLagVel) * safeDt;
    this.hairLag += this.hairLagVel * safeDt;

    const ahogeTarget = Math.max(
      -18,
      Math.min(18, -effVx * 0.06 * flipSign + Math.sin(t * 2.1) * 4 + (pose === 'fall' ? 12 : 0))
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
    if (scarfOn && this.ovScarfTail) {
      const scarfSway = Math.max(-14, Math.min(14, this.hairLag * 0.9 + Math.sin(t * 2.3) * 1.8));
      this.ovScarfTail.setAttribute(
        'transform',
        `translate(89 104) rotate(${scarfSway.toFixed(1)}) translate(-89 -104)`
      );
    }

    // Smooth target limb angles to avoid abrupt pose-change pops
    let tLegL = 0;
    let tLegR = 0;
    let tShinL = 0;
    let tShinR = 0;
    let tArmL = 0;
    let tArmR = 0;

    if (pose === 'held') {
      const kick = Math.sin(t * 14) * 18;
      const flail = Math.sin(t * 11) * 7;
      tLegL = kick;
      tLegR = -kick;
      tArmL = 52 + flail;
      tArmR = -52 - flail;
    } else if (pose === 'walk' || pose === 'run') {
      const amp = (pose === 'run' ? 28 : 20) * Math.min(1, speedRatio + 0.15);
      const step = Math.sin(this.walkPhase) * amp;
      tLegL = step;
      tLegR = -step;
      tArmL = -step * 0.7;
      tArmR = step * 0.7;
    } else if (pose === 'climb') {
      const climbMoving = Math.abs(vy) > 4;
      if (climbMoving) {
        this.climbPhase += safeDt * Math.PI * 6.8 * (vy > 4 ? -1 : 1);
      }
      const cStep = climbMoving ? Math.sin(this.climbPhase) * 18 : 0;
      tLegL = cStep;
      tLegR = -cStep;
      const reachY = climbMoving ? Math.sin(this.climbPhase) * 7 : 0;
      this.ovClimbL.setAttribute('transform', `translate(0 ${(-reachY).toFixed(1)})`);
      this.ovClimbR.setAttribute('transform', `translate(0 ${reachY.toFixed(1)})`);
    } else if (pose === 'crawl') {
      const crawlSpd = Math.hypot(vx, vy);
      const crawlMoving = crawlSpd > 6;
      if (crawlMoving) {
        const rate = Math.max(0.5, Math.min(1.6, crawlSpd / 96));
        this.climbPhase += safeDt * Math.PI * 7.6 * rate;
      }
      const cStep = crawlMoving ? Math.sin(this.climbPhase) * 22 : 0;
      tLegL = cStep;
      tLegR = -cStep;
      const reachY = crawlMoving ? Math.sin(this.climbPhase) * 8.5 : 0;
      const reachX = crawlMoving ? Math.cos(this.climbPhase) * 2.5 : 0;
      this.ovClimbL.setAttribute('transform', `translate(${(-reachX).toFixed(1)} ${(-reachY).toFixed(1)})`);
      this.ovClimbR.setAttribute('transform', `translate(${reachX.toFixed(1)} ${reachY.toFixed(1)})`);
    } else if (pose === 'jump') {
      tLegL = -22;
      tLegR = 14;
      tShinL = 24;
      tArmL = -36;
      tArmR = 26;
    } else if (pose === 'vault') {
      tLegL = -34;
      tLegR = -22;
      tShinL = 34;
      tShinR = 28;
      tArmL = 22;
      tArmR = -44;
    } else if (pose === 'wall-slide') {
      tLegL = -16;
      tLegR = 10;
      tShinL = 22;
      this.ovClimbL.setAttribute('transform', 'translate(0 -4)');
      this.ovClimbR.setAttribute('transform', 'translate(0 -2)');
    } else if (pose === 'hang') {
      const swing = Math.sin(t * Math.PI * 3.6) * 12;
      tLegL = swing;
      tLegR = swing * 0.85;
    } else if (pose === 'sit' || pose === 'sit-ledge') {
      const swing = pose === 'sit-ledge' ? Math.sin(t * 3.2) * 12 : 0;
      tLegL = 26;
      tLegR = -26;
      tShinL = -22 + swing;
      tShinR = 22 - swing;
    } else if (pose === 'sleep') {
      tLegL = 32;
      tLegR = -32;
      tShinL = -30;
      tShinR = 30;
    }

    const jointRate = pose === 'held' ? 26 : 18;
    this.legLAng = this.hasDrawn ? lerpExp(this.legLAng, tLegL, jointRate, safeDt) : tLegL;
    this.legRAng = this.hasDrawn ? lerpExp(this.legRAng, tLegR, jointRate, safeDt) : tLegR;
    this.shinLAng = this.hasDrawn ? lerpExp(this.shinLAng, tShinL, jointRate, safeDt) : tShinL;
    this.shinRAng = this.hasDrawn ? lerpExp(this.shinRAng, tShinR, jointRate, safeDt) : tShinR;
    this.armLAng = this.hasDrawn ? lerpExp(this.armLAng, tArmL, jointRate, safeDt) : tArmL;
    this.armRAng = this.hasDrawn ? lerpExp(this.armRAng, tArmR, jointRate, safeDt) : tArmR;

    const legY = pose === 'sleep' ? 132 : pose === 'sit' || pose === 'sit-ledge' ? 131 : 130;
    this.ovLegL.setAttribute(
      'transform',
      Math.abs(this.legLAng) > 0.15 ? `translate(66 ${legY}) rotate(${this.legLAng.toFixed(1)}) translate(-66 -${legY})` : ''
    );
    this.ovLegR.setAttribute(
      'transform',
      Math.abs(this.legRAng) > 0.15 ? `translate(84 ${legY}) rotate(${this.legRAng.toFixed(1)}) translate(-84 -${legY})` : ''
    );
    this.ovShinL.setAttribute(
      'transform',
      Math.abs(this.shinLAng) > 0.15 ? `translate(66 140) rotate(${this.shinLAng.toFixed(1)}) translate(-66 -140)` : ''
    );
    this.ovShinR.setAttribute(
      'transform',
      Math.abs(this.shinRAng) > 0.15 ? `translate(84 140) rotate(${this.shinRAng.toFixed(1)}) translate(-84 -140)` : ''
    );
    this.ovArmL.setAttribute(
      'transform',
      Math.abs(this.armLAng) > 0.15 ? `translate(47 104) rotate(${this.armLAng.toFixed(1)}) translate(-47 -104)` : ''
    );
    this.ovArmR.setAttribute(
      'transform',
      Math.abs(this.armRAng) > 0.15 ? `translate(103 104) rotate(${this.armRAng.toFixed(1)}) translate(-103 -104)` : ''
    );

    if (propKey === 'type') {
      const burst = 0.55 + 0.45 * Math.sin(t * 2.7 + Math.sin(t * 1.1));
      const yl = Math.sin(t * 17) * 2.2 * burst;
      const yr = Math.sin(t * 17 + Math.PI * 0.92) * 2.2 * burst;
      this.ovTypeL.setAttribute('transform', `translate(0 ${yl.toFixed(1)})`);
      this.ovTypeR.setAttribute('transform', `translate(0 ${yr.toFixed(1)})`);
    } else if (propKey === 'knock') {
      const tap = Math.sin(t * Math.PI * 8) * 14;
      this.ovKnockArm.setAttribute('transform', `translate(102 104) rotate(${tap.toFixed(1)}) translate(-102 -104)`);
    } else if (propKey === 'notebook-pen') {
      const scribX = Math.sin(t * 11) * 1.8;
      const scribY = Math.cos(t * 15) * 1.1;
      this.ovPenHand.setAttribute('transform', `translate(${scribX.toFixed(1)} ${scribY.toFixed(1)})`);
    }

    const activeLook = this.lookTarget ?? this.cursor;
    const look = headLook(frame, activeLook, { scale: this.avatarScale });
    let headRot = Math.sin(t * 1.2) * 1.8;
    if (pose === 'peek') headRot = 20;
    else if (pose === 'think') headRot = -7 + Math.sin(t * 1.5) * 1.5;
    else if (pose === 'flustered') headRot = Math.sin(t * 22) * 3;
    else if (pose === 'inspect') headRot = 5;
    else if (pose === 'sleep') headRot = -9;
    else if (pose === 'lean') headRot += 8;
    else if (frame.expr === 'curious') headRot += 7;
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
      const dy = activeLook.y - (frame.pos.y - 82 * this.avatarScale);
      px = Math.max(-2.2, Math.min(2.2, dx / 120));
      py = Math.max(-1.6, Math.min(1.6, dy / 140));
    }
    this.ovPupils.setAttribute('transform', `translate(${px.toFixed(2)} ${py.toFixed(2)})`);

    const isTransfer = frame.behavior === 'transfer';
    if (pose === 'peek' && this.lastPose !== 'peek' && !isTransfer) {
      this.smoothPeekOffset = frame.pos.x < this.viewW * 0.5 ? -56 : 56;
    }
    this.lastPose = pose;
    this.smoothPeekOffset = pose === 'peek' && !isTransfer ? lerpExp(this.smoothPeekOffset, 0, 12, safeDt) : 0;

    this.neneEl.classList.toggle('dragging', pose === 'held');
    const FOOT_INSET = 9.6;
    const s = this.avatarScale;
    const offsetY =
      pose === 'hang'
        ? -11 - ACTOR_BOX.height * (1 - s) * 0.5
        : -ACTOR_BOX.height * (1 + s) * 0.5;
    const targetClimbShift =
      pose === 'climb'
        ? frame.rotation > 0
          ? -(ACTOR_BOX.halfW + FOOT_INSET) * s
          : (ACTOR_BOX.halfW + FOOT_INSET) * s
        : 0;
    this.smoothClimbShiftX =
      this.hasDrawn && !isTransfer
        ? lerpExp(this.smoothClimbShiftX, targetClimbShift, 18, safeDt)
        : targetClimbShift;
    this.smoothRot =
      this.hasDrawn && !isTransfer ? lerpAngleDeg(this.smoothRot, frame.rotation, 16, safeDt) : wrapDeg(frame.rotation);
    if (Math.abs(wrapDeg(this.smoothRot - frame.rotation)) < 0.2) this.smoothRot = wrapDeg(frame.rotation);

    const leanShiftX = pose === 'lean' ? frame.facing * 2 : 0;
    const nx = Math.round(
      frame.pos.x - ACTOR_BOX.halfW + this.smoothClimbShiftX + leanShiftX + this.smoothPeekOffset
    );
    const ny = Math.round(frame.pos.y + offsetY);
    this.lastNx = nx;
    this.lastNy = ny;
    this.lastRot = this.smoothRot;
    this.hasDrawn = true;

    const totalScale = (frame.behavior === 'tap-glass' && frame.pose === 'knock' ? 1.15 : 1) * s;
    const scaleSuffix = Math.abs(totalScale - 1) > 0.002 ? ` scale(${totalScale.toFixed(3)})` : '';
    this.neneEl.style.transform =
      Math.abs(this.smoothRot) > 0.1
        ? `translate3d(${nx}px, ${ny}px, 0) rotate(${this.smoothRot.toFixed(1)}deg)${scaleSuffix}`
        : `translate3d(${nx}px, ${ny}px, 0)${scaleSuffix}`;

    // Desk props only appear while grounded and stationary (never skate along during walk/drag/transfer).
    const deskVis = grounded && !MOVING_POSES.has(pose) && !isTransfer;
    if (this.lastDeskVis !== deskVis) {
      this.ovDeskGroup.setAttribute('visibility', deskVis ? 'visible' : 'hidden');
      this.ovDeskGroup.style.display = deskVis ? '' : 'none';
      this.lastDeskVis = deskVis;
    }
    if (deskVis && this.outfit?.desk === 'desk-vinyl' && this.ovDeskVinylDisc) {
      this.vinylAngle = (this.vinylAngle + safeDt * 110) % 360;
      this.ovDeskVinylDisc.setAttribute('transform', `rotate(${this.vinylAngle.toFixed(1)})`);
    }

    this.drawMuka(frame, snap, t, safeDt);
    this.drawBabies(t);
  }

  private createPooledBabySvg(): BabySvgEntry {
    const group = document.createElementNS(SVG_NS, 'g');
    const legs: SVGPathElement[] = [];
    const segs: SVGCircleElement[] = [];
    const stripes: SVGPathElement[] = [];

    for (let i = 4; i >= 1; i--) {
      const leg = document.createElementNS(SVG_NS, 'path');
      leg.setAttribute('fill', 'none');
      leg.setAttribute('stroke', this.lastSkinLegs);
      leg.setAttribute('stroke-width', '1.2');
      leg.setAttribute('stroke-linecap', 'round');
      group.appendChild(leg);
      legs.push(leg);

      const seg = document.createElementNS(SVG_NS, 'circle');
      seg.setAttribute('r', ((7.4 - i * 0.55) * 0.48).toFixed(2));
      seg.setAttribute('fill', i % 2 === 0 ? 'url(#ov-muka-seg-alt)' : 'url(#ov-muka-seg)');
      seg.setAttribute('stroke', '#16141A');
      seg.setAttribute('stroke-width', '1.1');
      group.appendChild(seg);
      segs.push(seg);

      const stripe = document.createElementNS(SVG_NS, 'path');
      stripe.setAttribute('fill', 'none');
      stripe.setAttribute('stroke', this.lastSkinStripe);
      stripe.setAttribute('stroke-width', '1.0');
      stripe.setAttribute('stroke-linecap', 'round');
      group.appendChild(stripe);
      stripes.push(stripe);
    }

    const headGroup = document.createElementNS(SVG_NS, 'g');
    const antL = document.createElementNS(SVG_NS, 'path');
    antL.setAttribute('d', 'M-2 -8 Q-6 -14 -9 -13');
    antL.setAttribute('fill', 'none');
    antL.setAttribute('stroke', this.lastSkinLegs);
    antL.setAttribute('stroke-width', '1.8');
    antL.setAttribute('stroke-linecap', 'round');
    headGroup.appendChild(antL);

    const antR = document.createElementNS(SVG_NS, 'path');
    antR.setAttribute('d', 'M2 -8 Q6 -14 10 -13');
    antR.setAttribute('fill', 'none');
    antR.setAttribute('stroke', this.lastSkinLegs);
    antR.setAttribute('stroke-width', '1.8');
    antR.setAttribute('stroke-linecap', 'round');
    headGroup.appendChild(antR);

    const head = document.createElementNS(SVG_NS, 'circle');
    head.setAttribute('cx', '0');
    head.setAttribute('cy', '0');
    head.setAttribute('r', '8.6');
    head.setAttribute('fill', 'url(#ov-muka-seg)');
    head.setAttribute('stroke', '#16141A');
    head.setAttribute('stroke-width', '1.8');
    headGroup.appendChild(head);

    const spec = document.createElementNS(SVG_NS, 'ellipse');
    spec.setAttribute('cx', '-2.2');
    spec.setAttribute('cy', '-4.4');
    spec.setAttribute('rx', '2.2');
    spec.setAttribute('ry', '1.1');
    spec.setAttribute('fill', '#FFF4DE');
    spec.setAttribute('opacity', '0.52');
    headGroup.appendChild(spec);

    // Colored role bandana across forehead
    const bandana = document.createElementNS(SVG_NS, 'path');
    bandana.setAttribute('d', 'M-8.2 -2.8 Q0 -6.2 8.2 -2.8 L7.4 -0.4 Q0 -3.2 -7.4 -0.4 Z');
    bandana.setAttribute('fill', '#7EA88C');
    bandana.setAttribute('stroke', '#16141A');
    bandana.setAttribute('stroke-width', '1.1');
    bandana.setAttribute('visibility', 'hidden');
    headGroup.appendChild(bandana);

    const faceDefault = document.createElementNS(SVG_NS, 'g');
    faceDefault.innerHTML =
      '<circle cx="-2.8" cy="0.2" r="1.6" fill="#18151C"/><circle cx="-3.3" cy="-0.4" r="0.55" fill="#FFF7EB"/>' +
      '<circle cx="3.2" cy="0.2" r="1.6" fill="#18151C"/><circle cx="2.7" cy="-0.4" r="0.55" fill="#FFF7EB"/>' +
      '<ellipse cx="-5.1" cy="2.6" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>' +
      '<ellipse cx="5.2" cy="2.6" rx="1.6" ry="0.9" fill="#E08478" opacity="0.78"/>' +
      '<path d="M-1.5 3.1 Q0.2 4.5 1.9 3.1" fill="none" stroke="#F4DFC8" stroke-width="1.2" stroke-linecap="round"/>';
    headGroup.appendChild(faceDefault);

    const faceHappy = document.createElementNS(SVG_NS, 'g');
    faceHappy.setAttribute('visibility', 'hidden');
    faceHappy.innerHTML =
      '<path d="M-4.6 0.4 Q-2.8 -1.8 -1.0 0.4 M1.4 0.4 Q3.2 -1.8 5.0 0.4" fill="none" stroke="#FFF4DE" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M-1.8 3.0 Q0.2 4.8 2.2 3.0" fill="none" stroke="#FFF4DE" stroke-width="1.3" stroke-linecap="round"/>';
    headGroup.appendChild(faceHappy);

    const faceDizzy = document.createElementNS(SVG_NS, 'g');
    faceDizzy.setAttribute('visibility', 'hidden');
    faceDizzy.innerHTML =
      '<path d="M-4.3 -1.2 L-1.5 1.6 M-1.5 -1.2 L-4.3 1.6 M1.7 -1.2 L4.5 1.6 M4.5 -1.2 L1.7 1.6" stroke="#FFF4DE" stroke-width="1.4" stroke-linecap="round"/>';
    headGroup.appendChild(faceDizzy);

    const faceSleep = document.createElementNS(SVG_NS, 'g');
    faceSleep.setAttribute('visibility', 'hidden');
    faceSleep.innerHTML =
      '<path d="M-4.5 0.6 Q-2.8 2.2 -1.1 0.6 M1.5 0.6 Q3.2 2.2 4.9 0.6" fill="none" stroke="#F4DFC8" stroke-width="1.3" stroke-linecap="round"/>';
    headGroup.appendChild(faceSleep);

    const wrench = document.createElementNS(SVG_NS, 'g');
    wrench.setAttribute('transform', 'translate(10.5, 2) rotate(24)');
    wrench.setAttribute('visibility', 'hidden');
    wrench.innerHTML =
      '<rect x="-2" y="-1.3" width="8" height="2.6" rx="1" fill="#D9A45B" stroke="#16141A" stroke-width="0.9"/>' +
      '<path d="M-1.4 -2.4 A3 3 0 1 0 -1.4 2.4 L-3.4 1.1 L-3.4 -1.1 Z" fill="#D9A45B" stroke="#16141A" stroke-width="0.9"/>';
    headGroup.appendChild(wrench);

    const shell = document.createElementNS(SVG_NS, 'path');
    shell.setAttribute('d', 'M-10 4 L-6 -4 L-2 2 L3 -5 L8 3 L10 8 Q0 12 -10 8 Z');
    shell.setAttribute('fill', '#EAE0D0');
    shell.setAttribute('stroke', '#16141A');
    shell.setAttribute('stroke-width', '1.5');
    shell.setAttribute('visibility', 'hidden');
    headGroup.appendChild(shell);

    const scrollGroup = document.createElementNS(SVG_NS, 'g');
    scrollGroup.setAttribute('visibility', 'hidden');
    const scrollRect = document.createElementNS(SVG_NS, 'rect');
    scrollRect.setAttribute('x', '-9');
    scrollRect.setAttribute('y', '-20');
    scrollRect.setAttribute('width', '18');
    scrollRect.setAttribute('height', '8');
    scrollRect.setAttribute('rx', '3');
    scrollRect.setAttribute('fill', '#EAE0D0');
    scrollRect.setAttribute('stroke', '#C97A5C');
    scrollRect.setAttribute('stroke-width', '1.6');
    const scrollBand = document.createElementNS(SVG_NS, 'rect');
    scrollBand.setAttribute('x', '-2.2');
    scrollBand.setAttribute('y', '-20.5');
    scrollBand.setAttribute('width', '4.4');
    scrollBand.setAttribute('height', '9');
    scrollBand.setAttribute('rx', '1');
    scrollBand.setAttribute('fill', '#C97A5C');
    scrollGroup.append(scrollRect, scrollBand);
    headGroup.appendChild(scrollGroup);

    group.appendChild(headGroup);
    return {
      group,
      segs,
      stripes,
      legs,
      headGroup,
      antL,
      antR,
      bandana,
      faceDefault,
      faceHappy,
      faceDizzy,
      faceSleep,
      wrench,
      shell,
      scrollGroup,
      scrollRect,
      scrollBand,
      lastFace: 'default',
      lastWrench: false,
      lastShell: false,
      lastScroll: false,
      lastScrollTone: '',
      lastBandanaColor: '',
      lastBandanaVis: false,
    };
  }

  private drawBabies(t: number): void {
    if (!this.babiesGroup || !this.babyLabelsEl) return;
    if (
      this.babies.length === 0 &&
      this.babySvgPool.size === 0 &&
      this.babyPillPool.size === 0 &&
      !this.overflowPillEl
    ) {
      return;
    }

    this.activeBabyIds.clear();
    let lastOnScreen: BabyActor | null = null;

    for (let bIdx = 0; bIdx < this.babies.length; bIdx++) {
      const baby = this.babies[bIdx];
      if (baby.phase === 'away' || baby.phase === 'home' || baby.phase === 'done') continue;
      this.activeBabyIds.add(baby.id);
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
        entry.stripes[idx].setAttribute(
          'd',
          `M${(sx - 1.6).toFixed(1)} ${(sy - 1.8).toFixed(1)} Q${sx.toFixed(1)} ${(sy - 3.0).toFixed(1)} ${(sx + 1.6).toFixed(1)} ${(sy - 1.8).toFixed(1)}`
        );
        const legWave = Math.sin(t * 13 - ptIdx * 1.1 + bIdx) * 1.8;
        entry.legs[idx].setAttribute(
          'd',
          `M${sx.toFixed(1)} ${(sy + 2.2).toFixed(1)} L${(sx + legWave).toFixed(1)} ${(sy + 5.8).toFixed(1)}`
        );
      }

      const hx = hasChain ? baby.points[0].x : baby.pos.x;
      const hy = hasChain ? baby.points[0].y : baby.pos.y;
      const bob = baby.phase === 'working' ? Math.sin(t * 7 + bIdx * 1.3) * 0.8 : 0;
      entry.headGroup.setAttribute(
        'transform',
        `translate(${hx.toFixed(1)} ${(hy + bob).toFixed(1)}) scale(${(0.47 * flip).toFixed(2)} 0.47)`
      );

      // Bandana accent per swarm worker
      const isSwarm = baby.kind === 'swarm' || Boolean(baby.accentColor);
      const accent = baby.accentColor || pickBabyAccentColor(baby.id);
      if (entry.lastBandanaVis !== isSwarm) {
        entry.bandana.setAttribute('visibility', isSwarm ? 'visible' : 'hidden');
        entry.lastBandanaVis = isSwarm;
      }
      if (isSwarm && entry.lastBandanaColor !== accent) {
        entry.bandana.setAttribute('fill', accent);
        entry.lastBandanaColor = accent;
      }

      // Reactive mini-face
      const ws = baby.workerStatus;
      const st = baby.state;
      const faceMode =
        st === 'error' || baby.resultStatus === 'error'
          ? 'dizzy'
          : ws === 'waiting' || st === 'sleeping' || st === 'idle'
            ? 'sleep'
            : baby.phase === 'handoff' || baby.phase === 'returning'
              ? 'happy'
              : 'default';
      if (entry.lastFace !== faceMode) {
        entry.faceDefault.setAttribute('visibility', faceMode === 'default' ? 'visible' : 'hidden');
        entry.faceHappy.setAttribute('visibility', faceMode === 'happy' ? 'visible' : 'hidden');
        entry.faceDizzy.setAttribute('visibility', faceMode === 'dizzy' ? 'visible' : 'hidden');
        entry.faceSleep.setAttribute('visibility', faceMode === 'sleep' ? 'visible' : 'hidden');
        entry.lastFace = faceMode;
      }

      const showWrench = st === 'running';
      if (entry.lastWrench !== showWrench) {
        entry.wrench.setAttribute('visibility', showWrench ? 'visible' : 'hidden');
        entry.lastWrench = showWrench;
      }

      const showShell = baby.phase === 'hatch';
      if (entry.lastShell !== showShell) {
        entry.shell.setAttribute('visibility', showShell ? 'visible' : 'hidden');
        entry.lastShell = showShell;
      }

      const showScroll = Boolean(baby.carryingScroll);
      if (entry.lastScroll !== showScroll) {
        entry.scrollGroup.setAttribute('visibility', showScroll ? 'visible' : 'hidden');
        entry.lastScroll = showScroll;
      }
      if (showScroll) {
        const tone =
          baby.resultStatus === 'ok'
            ? '#7EA88C'
            : baby.resultStatus === 'error'
              ? '#D4747C'
              : '#C97A5C';
        if (entry.lastScrollTone !== tone) {
          entry.scrollRect.setAttribute('stroke', tone);
          entry.scrollBand.setAttribute('fill', tone);
          entry.lastScrollTone = tone;
        }
      }

      let pill = this.babyPillPool.get(baby.id);
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'baby-pill';
        if (pill.dataset) pill.dataset.babyId = baby.id;
        this.babyLabelsEl.appendChild(pill);
        this.babyPillPool.set(baby.id, pill);
      }
      const baseLabel = truncateBabyLabel(baby.label);
      const label = baby.roleBadge ? `${baby.roleBadge} · ${baseLabel}` : baseLabel;
      if (pill.textContent !== label) {
        pill.textContent = label;
      }
      if (isSwarm) {
        pill.style.borderLeft = `2.5px solid ${accent}`;
      }
      if (pill.dataset) pill.dataset.state = baby.state || 'working';
      pill.style.transform = `translate3d(${Math.round(hx)}px, ${Math.round(hy - 24)}px, 0) translateX(-50%)`;
    }

    for (const [id, entry] of this.babySvgPool.entries()) {
      if (!this.activeBabyIds.has(id)) {
        entry.group.remove();
        this.babySvgPool.delete(id);
      }
    }
    for (const [id, pill] of this.babyPillPool.entries()) {
      if (!this.activeBabyIds.has(id)) {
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

    const headDs = this.prevMukaHead
      ? Math.hypot(pts[0].x - this.prevMukaHead.x, pts[0].y - this.prevMukaHead.y)
      : 0;
    const headSpeed = dt > 1e-4 ? headDs / dt : 0;
    if (!this.prevMukaHead) {
      this.prevMukaHead = { x: pts[0].x, y: pts[0].y };
    } else {
      this.prevMukaHead.x = pts[0].x;
      this.prevMukaHead.y = pts[0].y;
    }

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
    if (this.lastMukaExpr !== expr) {
      this.mfDefault.setAttribute('visibility', expr === 'default' ? 'visible' : 'hidden');
      this.mfHappy.setAttribute('visibility', expr === 'happy' ? 'visible' : 'hidden');
      this.mfDizzy.setAttribute('visibility', expr === 'dizzy' ? 'visible' : 'hidden');
      this.mfSleep.setAttribute('visibility', expr === 'sleep' ? 'visible' : 'hidden');
      this.lastMukaExpr = expr;
    }

    const wrenchOn = snap.state === 'running' || Boolean(this.mukaOverride?.wrench);
    if (this.lastMukaWrench !== wrenchOn) {
      this.mukaWrench.setAttribute('visibility', wrenchOn ? 'visible' : 'hidden');
      this.lastMukaWrench = wrenchOn;
    }

    const score = this.scoreboardText ?? this.mukaOverride?.scoreboard ?? null;
    if (this.lastScoreText !== score) {
      if (score) {
        this.mukaScoreGroup.setAttribute('visibility', 'visible');
        this.mukaScoreText.textContent = score;
      } else {
        this.mukaScoreGroup.setAttribute('visibility', 'hidden');
      }
      this.lastScoreText = score;
    }

    const s = this.avatarScale;
    const speedNorm = Math.max(0, Math.min(1, (headSpeed - 4) / 70));
    const legSpeed = mMode === 'curl' ? 1.5 : mMode === 'scurry' ? 14 : 3 + speedNorm * 10;
    const legAmp = (mMode === 'curl' ? 1.1 : 1.4 + speedNorm * 2.5) * s;
    if (mMode === 'curl') {
      this.mukaLegPhase += dt * 1.5;
    } else if (headDs > 0.15) {
      this.mukaLegPhase += headDs / (5.6 * s);
    } else {
      this.mukaLegPhase += dt * legSpeed;
    }
    const segLen = (mMode === 'curl' ? 4.2 : 6.4) * s;

    // Twin rear tail cerci anchored to tail segment (pts[6])
    const tail = pts[6];
    const tailPrev = pts[5];
    const tAng = Math.atan2(tail.y - tailPrev.y, tail.x - tailPrev.x);
    const tCos = Math.cos(tAng);
    const tSin = Math.sin(tAng);
    const tPerpX = -tSin;
    const tPerpY = tCos;
    const tailWag = Math.sin(t * 5.2) * 1.4;
    const tStartLX = tail.x + tCos * 4.2 + tPerpX * 2.0;
    const tStartLY = tail.y + tSin * 4.2 + tPerpY * 2.0;
    const tEndLX = tail.x + tCos * 10.5 + tPerpX * (4.6 + tailWag);
    const tEndLY = tail.y + tSin * 10.5 + tPerpY * (4.6 + tailWag);
    this.mukaTailL.setAttribute(
      'd',
      `M${tStartLX.toFixed(1)} ${tStartLY.toFixed(1)} L${tEndLX.toFixed(1)} ${tEndLY.toFixed(1)}`
    );
    const tStartRX = tail.x + tCos * 4.2 - tPerpX * 2.0;
    const tStartRY = tail.y + tSin * 4.2 - tPerpY * 2.0;
    const tEndRX = tail.x + tCos * 10.5 - tPerpX * (4.6 - tailWag);
    const tEndRY = tail.y + tSin * 10.5 - tPerpY * (4.6 - tailWag);
    this.mukaTailR.setAttribute(
      'd',
      `M${tStartRX.toFixed(1)} ${tStartRY.toFixed(1)} L${tEndRX.toFixed(1)} ${tEndRY.toFixed(1)}`
    );

    for (let idx = 0; idx < 6; idx++) {
      const ptIdx = 6 - idx;
      const p = pts[ptIdx];
      const prev = pts[ptIdx - 1];
      const ang = Math.atan2(prev.y - p.y, prev.x - p.x);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const perpX = -sinA;
      const perpY = cosA;
      const r = (7.8 - (ptIdx - 1) * 0.45) * s;

      this.mukaSegs[idx].setAttribute('cx', p.x.toFixed(1));
      this.mukaSegs[idx].setAttribute('cy', p.y.toFixed(1));

      const sx1 = p.x - cosA * 2.1 * s - perpX * (r * 0.45);
      const sy1 = p.y - sinA * 2.1 * s - perpY * (r * 0.45);
      const scx = p.x - perpX * (r * 0.65);
      const scy = p.y - perpY * (r * 0.65);
      const sx2 = p.x + cosA * 2.1 * s - perpX * (r * 0.45);
      const sy2 = p.y + sinA * 2.1 * s - perpY * (r * 0.45);
      this.mukaStripes[idx].setAttribute(
        'd',
        `M${sx1.toFixed(1)} ${sy1.toFixed(1)} Q${scx.toFixed(1)} ${scy.toFixed(1)} ${sx2.toFixed(1)} ${sy2.toFixed(1)}`
      );

      this.mukaSpecs[idx].setAttribute('cx', (p.x - perpX * (r * 0.35)).toFixed(1));
      this.mukaSpecs[idx].setAttribute('cy', (p.y - perpY * (r * 0.35) - 1.2 * s).toFixed(1));

      const wave = this.mukaLegPhase - ptIdx * 0.72;
      const swing = Math.sin(wave) * legAmp;
      const liftL = mMode === 'curl' ? 0 : Math.max(0, Math.cos(wave)) * 1.1 * s;
      const liftR = mMode === 'curl' ? 0 : Math.max(0, Math.cos(wave + Math.PI)) * 1.1 * s;
      const ll = this.mukaLegs[idx * 2];
      const lr = this.mukaLegs[idx * 2 + 1];

      const hipLX = p.x + perpX * (r * 0.65);
      const hipLY = p.y + perpY * (r * 0.65);
      const kneeLX = hipLX + perpX * (segLen * 0.62) + cosA * (swing * 0.7 + 1.4 * s);
      const kneeLY = hipLY + perpY * (segLen * 0.62) + sinA * (swing * 0.7 + 1.4 * s) - liftL * 0.5;
      const footLX = kneeLX + perpX * (segLen * 0.55) + cosA * (swing - 1.2 * s);
      const footLY = kneeLY + perpY * (segLen * 0.55) + sinA * (swing - 1.2 * s) - liftL;
      ll.setAttribute(
        'd',
        `M${hipLX.toFixed(1)} ${hipLY.toFixed(1)} L${kneeLX.toFixed(1)} ${kneeLY.toFixed(1)} L${footLX.toFixed(1)} ${footLY.toFixed(1)}`
      );

      const hipRX = p.x - perpX * (r * 0.65);
      const hipRY = p.y - perpY * (r * 0.65);
      const kneeRX = hipRX - perpX * (segLen * 0.62) - cosA * (swing * 0.7 - 1.4 * s);
      const kneeRY = hipRY - perpY * (segLen * 0.62) - sinA * (swing * 0.7 - 1.4 * s) - liftR * 0.5;
      const footRX = kneeRX - perpX * (segLen * 0.55) - cosA * (swing + 1.2 * s);
      const footRY = kneeRY - perpY * (segLen * 0.55) - sinA * (swing + 1.2 * s) - liftR;
      lr.setAttribute(
        'd',
        `M${hipRX.toFixed(1)} ${hipRY.toFixed(1)} L${kneeRX.toFixed(1)} ${kneeRY.toFixed(1)} L${footRX.toFixed(1)} ${footRY.toFixed(1)}`
      );
    }

    const head = pts[0];
    const tilt = Math.sin(t * 3) * 5;
    const headScale = Math.abs(s - 1) > 0.002 ? ` scale(${s.toFixed(2)})` : '';
    this.mukaHead.setAttribute(
      'transform',
      `translate(${head.x.toFixed(1)} ${head.y.toFixed(1)}) rotate(${tilt.toFixed(1)})${headScale}`
    );

    const aw = Math.sin(t * 4.5) * 2.2;
    this.mukaAL.setAttribute('d', `M-3 -7 C-6 -13, ${(-9 + aw).toFixed(1)} -14, ${(-9 + aw).toFixed(1)} -14`);
    this.mukaTL.setAttribute('cx', (-9 + aw).toFixed(1));
    this.mukaTL.setAttribute('cy', '-14');
    this.mukaAR.setAttribute('d', `M3 -7 C6 -13, ${(9 - aw).toFixed(1)} -14, ${(9 - aw).toFixed(1)} -14`);
    this.mukaTR.setAttribute('cx', (9 - aw).toFixed(1));
    this.mukaTR.setAttribute('cy', '-14');
  }

  public hitTestBaby(x: number, y: number): string | null {
    return hitTestBabyList(this.babies, x, y);
  }

  public hitTest(p: Vec): 'nene' | 'muka' | null {
    const s = this.avatarScale;
    // Per-segment radial hit-test avoids full-chain AABB click-swallowing when stretched diagonally.
    for (let i = 0; i < this.lastMukaPoints.length; i++) {
      const pt = this.lastMukaPoints[i];
      const radius = (i === 0 ? 14 : 12) * s;
      if (Math.hypot(p.x - pt.x, p.y - pt.y) <= radius) {
        return 'muka';
      }
    }
    // Analytical AABB from cached draw transform (zero layout reflow / getBoundingClientRect).
    if (this.hasDrawn) {
      const w = ACTOR_BOX.width;
      const h = ACTOR_BOX.height;
      const cx = this.lastNx + w * 0.5;
      const cy = this.lastNy + h * 0.5;
      const rad = (-this.lastRot * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const dx = p.x - cx;
      const dy = p.y - cy;
      const lx = dx * cosR - dy * sinR;
      const ly = dx * sinR + dy * cosR;
      if (Math.abs(lx) <= w * 0.5 * s && Math.abs(ly) <= h * 0.5 * s) {
        return 'nene';
      }
    }
    return null;
  }

  public destroy(): void {
    this.babies = [];
    this.babySvgPool.clear();
    this.babyPillPool.clear();
    this.activeBabyIds.clear();
    this.overflowPillEl = null;
    this.hasDrawn = false;
    if (this.host) {
      this.host.innerHTML = '';
      this.host = null;
    }
  }
}

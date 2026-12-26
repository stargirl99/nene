import {
  ACCESSORY_PALETTES,
  resolveHoodiePalette,
  resolveMukaSkinPalette,
  WARDROBE_PALETTES,
} from './wardrobe-palettes.mjs';

const OUTFIT_KEYS = ['head', 'face', 'neck', 'outerwear', 'hoodie', 'muka', 'desk', 'mukaSkin'];

const PAPER_BADGE_THEMES = {
  default: { bgTop: '#24222A', bgBot: '#17161C', border: '#D9A45B', glow: '#D9A45B' },
  ivory: { bgTop: '#F9F3E6', bgBot: '#EBE2CE', border: '#9F6A2B', glow: '#D9A45B' },
  matcha: { bgTop: '#EFF5ED', bgBot: '#DDE7DA', border: '#4C7A5C', glow: '#7EA88C' },
  midnight: { bgTop: '#1A2232', bgBot: '#0F1521', border: '#89A8D4', glow: '#7F97B8' },
  sakura: { bgTop: '#FBF0F3', bgBot: '#EEDCE1', border: '#B35D70', glow: '#DF889B' },
};

function cleanSlot(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function normalizeOutfitForAppearance(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {
    head: cleanSlot(src.head),
    face: cleanSlot(src.face),
    neck: cleanSlot(src.neck),
    outerwear: cleanSlot(src.outerwear),
    hoodie: cleanSlot(src.hoodie),
    muka: cleanSlot(src.muka),
    desk: cleanSlot(src.desk),
    mukaSkin: cleanSlot(src.mukaSkin),
  };
  if (out.neck === 'winter-coat') {
    if (!out.outerwear) out.outerwear = 'winter-coat';
    out.neck = null;
  } else if (!out.outerwear && src.coat === true) {
    out.outerwear = 'winter-coat';
  }
  if (out.head === 'glasses-round') {
    if (!out.face) out.face = 'glasses-round';
    out.head = null;
  }
  return out;
}

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function resolveEffectiveAppearance(prefs, _state = null, nowMs = Date.now()) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  const ts = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const outfit = normalizeOutfitForAppearance(p.outfit);
  const focusMode = Boolean(p.focusMode);
  const sprintEndsAt =
    typeof p.sprintEndsAt === 'number' && Number.isFinite(p.sprintEndsAt) ? p.sprintEndsAt : 0;
  const sprintPausedRemainingMs =
    typeof p.sprintPausedRemainingMs === 'number' && Number.isFinite(p.sprintPausedRemainingMs)
      ? Math.max(0, p.sprintPausedRemainingMs)
      : 0;
  const sprintPhase = p.sprintPhase === 'break' ? 'break' : 'focus';
  const sprintActive = Boolean(sprintEndsAt > ts && !sprintPausedRemainingMs);
  const headphones = Boolean((sprintActive && sprintPhase !== 'break') || focusMode);
  const hour = new Date(ts).getHours();
  const blanket = hour >= 1 && hour < 5;
  const rawTheme = typeof p.paperTheme === 'string' && p.paperTheme.trim() ? p.paperTheme.trim() : 'default';
  const paperTheme = rawTheme in PAPER_BADGE_THEMES ? rawTheme : 'default';

  const hashSeed = [
    ...OUTFIT_KEYS.map((k) => outfit[k] || ''),
    blanket ? '1' : '0',
    headphones ? '1' : '0',
    paperTheme,
  ].join('|');

  return {
    outfit,
    blanket,
    headphones,
    paperTheme,
    focusMode,
    sprintActive,
    outfitHash: fnv1aHex(hashSeed),
  };
}

export function renderToastAvatarSvg(appearance, mood = 'idle') {
  const ap =
    appearance && typeof appearance === 'object' && appearance.outfit
      ? appearance
      : resolveEffectiveAppearance(appearance || {});
  const o = normalizeOutfitForAppearance(ap.outfit);
  const safeMood =
    mood === 'done' || mood === 'error' || mood === 'approval' || mood === 'loop' || mood === 'unlock'
      ? mood
      : 'idle';

  const theme = PAPER_BADGE_THEMES[ap.paperTheme] || PAPER_BADGE_THEMES.default;
  const hoodiePal = resolveHoodiePalette(o);
  const coatPal = WARDROBE_PALETTES['winter-coat'];
  const cardiPal = WARDROBE_PALETTES['cardigan-knit'];
  const flannelPal = WARDROBE_PALETTES['flannel-plaid'];
  const mukaPal = resolveMukaSkinPalette(o);
  const acc = ACCESSORY_PALETTES;

  const coatOn = o.outerwear === 'winter-coat';
  const cardiganOn = o.outerwear === 'cardigan-knit';
  const flannelOn = o.outerwear === 'flannel-plaid';
  const scarfOn = o.neck === 'scarf';
  const blanketOn = Boolean(ap.blanket);
  const hpOn = Boolean(ap.headphones || safeMood === 'approval');
  const hpNeckOn = !hpOn && !scarfOn && !coatOn && !cardiganOn && !flannelOn;

  const catEarsOn = o.head === 'cat-ears';
  const beanieOn = o.head === 'beanie';
  const beretOn = o.head === 'beret';
  const ribbonOn = o.head === 'hair-ribbon';
  const starPinOn = o.head === 'star-pin' || o.head === 'star-clip';
  const glassesRoundOn = o.face === 'glasses-round';
  const glassesHalfOn = o.face === 'glasses-half';
  const bandaidOn = o.face === 'blush-bandaid';
  const showAhoge = !beanieOn && !beretOn;
  const showDefaultPin = !starPinOn && !beanieOn && !beretOn && !ribbonOn;

  const mukaBowtieOn = o.muka === 'muka-bowtie' || o.muka === 'bowtie';
  const mukaCrownOn = o.muka === 'muka-crown';
  const mukaBeanieOn = o.muka === 'muka-beanie';
  const mukaScarfOn = o.muka === 'muka-scarf';

  const isHappy = safeMood === 'done' || safeMood === 'unlock';
  const isError = safeMood === 'error';
  const isLoop = safeMood === 'loop';
  const isApproval = safeMood === 'approval';

  const borderColor = isError
    ? '#D2777F'
    : isApproval
      ? '#D9A45B'
      : isHappy
        ? '#7EA88C'
        : theme.border;

  const eyesSvg = isHappy
    ? `<path d="M40 62 Q47 54 54 62" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>
       <path d="M68 62 Q75 54 82 62" fill="none" stroke="#181620" stroke-width="2.7" stroke-linecap="round"/>`
    : isError
      ? `<path d="M41 57 L52 62 L41 67" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
         <path d="M81 57 L70 62 L81 67" fill="none" stroke="#181620" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
      : isLoop
        ? `<ellipse cx="47" cy="61" rx="7" ry="6.2" fill="#FFFDF9"/>
           <ellipse cx="75" cy="61" rx="7" ry="6.2" fill="#FFFDF9"/>
           <circle cx="48" cy="61.5" r="4.3" fill="url(#ta-iris)"/>
           <circle cx="48" cy="61.5" r="2.2" fill="#231917"/>
           <circle cx="76" cy="61.5" r="4.3" fill="url(#ta-iris)"/>
           <circle cx="76" cy="61.5" r="2.2" fill="#231917"/>
           <path d="M39 56 L54 58" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
           <path d="M68 58 L83 56" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>`
        : `<ellipse cx="47" cy="61" rx="7.2" ry="7.8" fill="#FFFDF9"/>
           <ellipse cx="75" cy="61" rx="7.2" ry="7.8" fill="#FFFDF9"/>
           <ellipse cx="47.4" cy="61.8" rx="5.4" ry="6.2" fill="url(#ta-iris)"/>
           <ellipse cx="47.4" cy="61.4" rx="2.8" ry="3.4" fill="#231917"/>
           <circle cx="45.2" cy="58.6" r="1.9" fill="#FFFFFF"/>
           <circle cx="49.4" cy="64.2" r="0.9" fill="#FFF4DE"/>
           <ellipse cx="74.6" cy="61.8" rx="5.4" ry="6.2" fill="url(#ta-iris)"/>
           <ellipse cx="74.6" cy="61.4" rx="2.8" ry="3.4" fill="#231917"/>
           <circle cx="72.4" cy="58.6" r="1.9" fill="#FFFFFF"/>
           <circle cx="76.6" cy="64.2" r="0.9" fill="#FFF4DE"/>
           <path d="M39 58 Q47 50 55 57" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>
           <path d="M67 57 Q75 50 83 58" fill="none" stroke="#181620" stroke-width="2.6" stroke-linecap="round"/>`;

  const mouthSvg = isHappy
    ? `<path d="M55 75 Q61 82 67 75" fill="none" stroke="#5A3932" stroke-width="1.9" stroke-linecap="round"/>`
    : isError
      ? `<path d="M55 78 Q58 75 61 77 Q64 79 67 76" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>`
      : isApproval
        ? `<ellipse cx="61" cy="77" rx="2.5" ry="3" fill="#C97A70" stroke="#5A3932" stroke-width="1.4"/>`
        : isLoop
          ? `<path d="M57 77 Q61 76 65 78" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>`
          : `<path d="M56 76 Q61 80 66 76" fill="none" stroke="#5A3932" stroke-width="1.8" stroke-linecap="round"/>`;

  const outerOverlaySvg = cardiganOn
    ? `<path d="M32 91 C24 99, 23 113, 26 122 L50 122 L53 96 L42 90 Z M90 91 C98 99, 99 113, 96 122 L72 122 L69 96 L80 90 Z" fill="${cardiPal.main}" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>`
    : flannelOn
      ? `<path d="M32 91 C24 99, 23 113, 26 122 L50 122 L53 96 L42 90 Z M90 91 C98 99, 99 113, 96 122 L72 122 L69 96 L80 90 Z" fill="${flannelPal.main}" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
         <path d="M29 106 L51 106 M71 106 L93 106 M39 93 L37 121 M83 93 L85 121" stroke="${flannelPal.trim || flannelPal.dark}" stroke-width="2.1" opacity="0.82"/>
         <path d="M29 109 L51 109 M71 109 L93 109" stroke="${flannelPal.stripe}" stroke-width="0.9" opacity="0.8"/>`
      : '';

  const torsoSvg = coatOn
    ? `<path d="M31 90 C22 98, 20 112, 23 122 L99 122 C102 112, 100 98, 91 90 C80 86, 42 86, 31 90 Z" fill="${coatPal.main}" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
       <path d="M47 90 L57 104 L61 95 L65 104 L75 90" fill="${coatPal.dark}" stroke="#141620" stroke-width="1.4" stroke-linejoin="round"/>
       <line x1="61" y1="96" x2="61" y2="120" stroke="${coatPal.seam}" stroke-width="1.5"/>
       <path d="M24 118 Q61 122 98 118" fill="none" stroke="${coatPal.trim}" stroke-width="3" stroke-linecap="round"/>`
    : `<path d="M35 91 C27 99, 25 113, 28 122 L94 122 C97 113, 95 99, 87 91 C77 87, 45 87, 35 91 Z" fill="url(#ta-hoodie)" stroke="#141620" stroke-width="2.2" stroke-linejoin="round"/>
       <path d="M52 91 Q61 100 70 91 Z" fill="${hoodiePal.innerTee || '#EAE0D0'}" stroke="#141620" stroke-width="1.3"/>
       <path d="M39 92 Q50 102 61 100 Q72 102 83 92 C80 87, 42 87, 39 92 Z" fill="${hoodiePal.collar}" stroke="#141620" stroke-width="1.4"/>
       ${outerOverlaySvg}`;

  const blanketSvg = blanketOn
    ? `<path d="M28 91 C21 101, 22 114, 29 121 Q61 126 93 121 C100 114, 101 101, 94 91 Q77 99 61 99 Q45 99 28 91 Z" fill="#3C445C" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
       <path d="M31 116 Q61 122 91 116" fill="none" stroke="#D9A45B" stroke-width="2" stroke-linecap="round"/>`
    : '';

  const scarfSvg = scarfOn
    ? `<path d="M37 89 Q61 102 85 89 C87 98, 80 104, 61 104 C42 104, 35 98, 37 89 Z" fill="#D9A45B" stroke="#141620" stroke-width="1.8" stroke-linejoin="round"/>
       <path d="M70 99 L79 100 L76 118 L68 116 Z" fill="#C98E45" stroke="#141620" stroke-width="1.5" stroke-linejoin="round"/>`
    : '';

  const hpNeckSvg = hpNeckOn
    ? `<path d="M43 94 Q61 105 79 94" fill="none" stroke="#484D60" stroke-width="3.2" stroke-linecap="round"/>
       <rect x="38" y="91" width="8" height="11.5" rx="3.5" fill="#3B3F50" stroke="#141620" stroke-width="1.6"/>
       <rect x="76" y="91" width="8" height="11.5" rx="3.5" fill="#3B3F50" stroke="#141620" stroke-width="1.6"/>`
    : '';

  const catEarsSvg = catEarsOn
    ? `<path d="M33 32 L27 12 L45 23 Z" fill="#35394A" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
       <path d="M34 28 L31 18 L41 24 Z" fill="#D9A45B"/>
       <path d="M89 32 L95 12 L77 23 Z" fill="#35394A" stroke="#141620" stroke-width="2" stroke-linejoin="round"/>
       <path d="M88 28 L91 18 L81 24 Z" fill="#D9A45B"/>`
    : '';

  const beanieSvg = beanieOn
    ? `<path d="M27 43 C28 19, 44 13, 61 13 C78 13, 94 19, 95 43 Z" fill="#C47B5E" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
       <circle cx="61" cy="11" r="4.8" fill="#D9A45B" stroke="#141620" stroke-width="1.6"/>
       <rect x="25" y="37" width="72" height="9.5" rx="4.6" fill="#D9A45B" stroke="#141620" stroke-width="1.8"/>`
    : '';

  const beretSvg = beretOn
    ? `<path d="M24 38 C26 18, 52 12, 76 15 C93 17, 100 28, 95 39 C84 42, 36 42, 24 38 Z" fill="${acc.beret.main}" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
       <path d="M66 14 L70 9" stroke="${acc.beret.stem}" stroke-width="2.2" stroke-linecap="round"/>`
    : '';

  const ribbonSvg = ribbonOn
    ? `<g transform="translate(82 39) rotate(-14)">
         <path d="M0 0 L-8 -5 L-7 5 Z M0 0 L8 -5 L7 5 Z" fill="${acc['hair-ribbon'].main}" stroke="#141620" stroke-width="1.3" stroke-linejoin="round"/>
         <circle cx="0" cy="0" r="2.2" fill="${acc['hair-ribbon'].knot}" stroke="#141620" stroke-width="1"/>
       </g>`
    : '';

  const pinSvg = starPinOn
    ? `<g transform="translate(80 40)"><polygon points="0,-6 1.8,-1.8 6.4,-1.8 2.7,1 4,5.2 0,2.7 -4,5.2 -2.7,1 -6.4,-1.8 -1.8,-1.8" fill="#E7B973" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/></g>`
    : showDefaultPin
      ? `<g transform="rotate(-14 80 40)"><rect x="75" y="38" width="10" height="2.2" rx="1.1" fill="#D9A45B" stroke="#181620" stroke-width="0.9"/><rect x="77" y="42" width="8.5" height="1.9" rx="0.9" fill="#C97A5C" stroke="#181620" stroke-width="0.9"/></g>`
      : '';

  const glassesHalfPal = acc['glasses-half'];
  const bandaidPal = acc['blush-bandaid'];
  const bandaidSvg = bandaidOn
    ? `<g transform="translate(61 68) rotate(-6)">
         <rect x="-8.5" y="-2.6" width="17" height="5.2" rx="2.4" fill="${bandaidPal.base}" stroke="#7A5A46" stroke-width="1"/>
         <rect x="-3" y="-2.1" width="6" height="4.2" rx="0.8" fill="${bandaidPal.pad}"/>
       </g>`
    : '';
  const glassesSvg = glassesRoundOn
    ? `<circle cx="47" cy="61.5" r="9.6" fill="#E9DEC9" fill-opacity="0.1" stroke="${acc['glasses-round'].bridge}" stroke-width="1.5"/>
       <circle cx="75" cy="61.5" r="9.6" fill="#E9DEC9" fill-opacity="0.1" stroke="${acc['glasses-round'].bridge}" stroke-width="1.5"/>
       <path d="M56.6 61 Q61 59 65.4 61" fill="none" stroke="${acc['glasses-round'].bridge}" stroke-width="1.5"/>`
    : glassesHalfOn
      ? `<rect x="37.5" y="55" width="19" height="12" rx="4" fill="${glassesHalfPal.lens}" fill-opacity="0.1"/>
         <rect x="65.5" y="55" width="19" height="12" rx="4" fill="${glassesHalfPal.lens}" fill-opacity="0.1"/>
         <path d="M37 56.5 Q47 54 56.5 56.5 M65.5 56.5 Q75 54 85 56.5" fill="none" stroke="${glassesHalfPal.frame}" stroke-width="2.1" stroke-linecap="round"/>
         <path d="M38.5 64.8 Q47 68 55.5 64.8 M66.5 64.8 Q75 68 83.5 64.8" fill="none" stroke="${glassesHalfPal.bridge}" stroke-width="1.15" stroke-linecap="round"/>
         <path d="M56.5 58 Q61 56.5 65.5 58" fill="none" stroke="${glassesHalfPal.bridge}" stroke-width="1.4"/>`
      : '';

  const hpOnSvg = hpOn
    ? `<path d="M26 55 C26 17, 96 17, 96 55" fill="none" stroke="#3F4457" stroke-width="5.2" stroke-linecap="round"/>
       <rect x="19" y="50" width="10" height="20" rx="4.5" fill="#35394A" stroke="#141620" stroke-width="2"/>
       <rect x="93" y="50" width="10" height="20" rx="4.5" fill="#35394A" stroke="#141620" stroke-width="2"/>
       <rect x="22" y="56" width="3" height="9" rx="1.4" fill="#C98E5B"/>
       <rect x="97" y="56" width="3" height="9" rx="1.4" fill="#C98E5B"/>`
    : '';

  const mukaFaceSvg = isHappy
    ? `<path d="M-6.4 1.5 Q-4.8 -0.6 -3.2 1.5 M-1.8 1.5 Q-0.2 -0.6 1.4 1.5" fill="none" stroke="#FFF4DE" stroke-width="1.3" stroke-linecap="round"/>`
    : isError
      ? `<path d="M-6 0.4 L-3.6 2.8 M-3.6 0.4 L-6 2.8 M-1.4 0.4 L1 2.8 M1 0.4 L-1.4 2.8" stroke="#FFF4DE" stroke-width="1.3" stroke-linecap="round"/>`
      : `<circle cx="-5" cy="1.3" r="1.4" fill="#18151C"/><circle cx="-0.4" cy="1.3" r="1.4" fill="#18151C"/>
         <circle cx="-5.4" cy="0.8" r="0.5" fill="#FFF7EB"/><circle cx="-0.8" cy="0.8" r="0.5" fill="#FFF7EB"/>`;

  const mukaHatSvg = mukaCrownOn
    ? `<path d="M-7 -5 L-5.5 -10.5 L-2.6 -7.2 L0 -11.5 L2.6 -7.2 L5.5 -10.5 L7 -5 Z" fill="${acc['muka-crown'].main}" stroke="#141620" stroke-width="1.1" stroke-linejoin="round" transform="translate(-2.7, 0)"/>`
    : mukaBeanieOn
      ? `<path d="M-9 -2 C-8 -9, 3 -9, 4 -2 Z" fill="${acc['muka-beanie'].dome}" stroke="#141620" stroke-width="1.2"/><rect x="-9.5" y="-3.5" width="14" height="3" rx="1.4" fill="${acc['muka-beanie'].brim}" stroke="#141620" stroke-width="1"/>`
      : '';

  const mukaScarfPal = acc['muka-scarf'] || { main: '#C97A5C', stripe: '#E7B973' };
  const mukaNeckSvg = mukaBowtieOn
    ? `<g transform="translate(-2.7, 8.8)"><polygon points="0,0 -4.8,-2.5 -4.8,2.5" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/><polygon points="0,0 4.8,-2.5 4.8,2.5" fill="#C97A5C" stroke="#16141A" stroke-width="0.9"/><circle cx="0" cy="0" r="1.4" fill="#D9A45B" stroke="#16141A" stroke-width="0.8"/></g>`
    : mukaScarfOn
      ? `<g transform="translate(-2.7, 8.2)"><rect x="-6.4" y="-1.8" width="12.8" height="3.6" rx="1.8" fill="${mukaScarfPal.main}" stroke="#16141A" stroke-width="0.9"/><path d="M2.2 1 L5.4 1.2 L4.6 6.2 L1.6 5.8 Z" fill="${mukaScarfPal.stripe}" stroke="#16141A" stroke-width="0.8"/></g>`
      : '';

  const moodAccentSvg = isApproval
    ? `<circle cx="105" cy="23" r="9.5" fill="#D9A45B" stroke="#141620" stroke-width="2"/><rect x="103.6" y="17.5" width="2.8" height="6.8" rx="1.2" fill="#141620"/><circle cx="105" cy="27.2" r="1.5" fill="#141620"/>`
    : isError
      ? `<path d="M98 20 C102 25, 102 31, 98 31 C94 31, 94 25, 98 20 Z" fill="#89A3C7" stroke="#141620" stroke-width="1.5"/>`
      : isHappy
        ? `<path d="M104 16 L106 21 L111 23 L106 25 L104 30 L102 25 L97 23 L102 21 Z" fill="#E7B973" stroke="#141620" stroke-width="1.2" stroke-linejoin="round"/>`
        : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <clipPath id="ta-clip"><rect x="6" y="6" width="116" height="116" rx="26"/></clipPath>
    <linearGradient id="ta-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.bgTop}"/>
      <stop offset="100%" stop-color="${theme.bgBot}"/>
    </linearGradient>
    <linearGradient id="ta-hair" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#363B50"/>
      <stop offset="100%" stop-color="#1A1D29"/>
    </linearGradient>
    <linearGradient id="ta-hoodie" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${hoodiePal.top}"/>
      <stop offset="100%" stop-color="${hoodiePal.bot}"/>
    </linearGradient>
    <linearGradient id="ta-iris" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#76492B"/>
      <stop offset="55%" stop-color="#C98A49"/>
      <stop offset="100%" stop-color="#E7B973"/>
    </linearGradient>
  </defs>
  <rect x="6" y="6" width="116" height="116" rx="26" fill="url(#ta-bg)" stroke="${borderColor}" stroke-width="3"/>
  <g clip-path="url(#ta-clip)">
    <path d="M29 53 C23 74, 24 94, 33 104 C44 109, 78 109, 89 104 C98 94, 99 74, 93 53 C88 25, 34 25, 29 53 Z" fill="url(#ta-hair)" stroke="#141620" stroke-width="2.2"/>
    ${torsoSvg}
    ${blanketSvg}
    ${scarfSvg}
    ${hpNeckSvg}
    <path d="M32 53 C32 30, 90 30, 90 53 C90 74, 81 87, 61 88 C41 87, 32 74, 32 53 Z" fill="#FDECE1" stroke="#141620" stroke-width="2.2"/>
    <path d="M36 51 Q61 56 86 51 L84 42 Q61 35 38 42 Z" fill="#F0D1C0" opacity="0.5"/>
    <g opacity="${isHappy || isError || bandaidOn ? '0.88' : '0.65'}">
      <ellipse cx="42" cy="71" rx="6" ry="3" fill="#DF887C"/>
      <ellipse cx="80" cy="71" rx="6" ry="3" fill="#DF887C"/>
    </g>
    ${eyesSvg}
    ${bandaidSvg}
    <circle cx="61" cy="68.5" r="0.8" fill="#BA8E7B"/>
    ${mouthSvg}
    <path d="M27 58 C25 25, 44 17, 61 17 C78 17, 97 25, 95 58 C91 45, 84 38, 75 36 C70 47, 67 53, 64 54 C62 45, 60 39, 58 35 C55 46, 52 53, 47 55 C45 46, 43 40, 39 37 C34 45, 30 51, 27 57 Z" fill="url(#ta-hair)" stroke="#141620" stroke-width="2.1" stroke-linejoin="round"/>
    <path d="M32 48 C26 63, 28 80, 35 90 C38 79, 38 65, 38 53 Z" fill="url(#ta-hair)" stroke="#141620" stroke-width="1.7"/>
    <path d="M90 48 C96 63, 94 80, 87 90 C84 79, 84 65, 84 53 Z" fill="url(#ta-hair)" stroke="#141620" stroke-width="1.7"/>
    ${glassesSvg}
    ${showAhoge ? `<path d="M60 18 C58 9, 67 6, 71 11 C66 12, 64 14, 63 18" fill="url(#ta-hair)" stroke="#141620" stroke-width="1.7" stroke-linecap="round"/>` : ''}
    ${catEarsSvg}
    ${beanieSvg}
    ${beretSvg}
    ${pinSvg}
    ${ribbonSvg}
    ${hpOnSvg}
    <g transform="translate(94, 106)">
      <path d="M11 8 L13 12 M5 9 L7 13 M-2 8 L0 12" fill="none" stroke="${mukaPal.legs}" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="12" cy="4" r="5.5" fill="${mukaPal.dark}" stroke="#141620" stroke-width="1.5"/>
      <circle cx="5" cy="5" r="6.5" fill="${mukaPal.body}" stroke="#141620" stroke-width="1.5"/>
      <path d="M2 1 Q5 -1 8 1" fill="none" stroke="${mukaPal.stripe}" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M-5 -4 Q-8 -10 -10 -9 M0 -4 Q3 -10 5 -9" fill="none" stroke="${mukaPal.legs}" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="-10" cy="-9" r="1.5" fill="${mukaPal.tip}"/>
      <circle cx="5" cy="-9" r="1.5" fill="${mukaPal.tip}"/>
      <circle cx="-2.7" cy="2" r="7.5" fill="${mukaPal.head}" stroke="#141620" stroke-width="1.7"/>
      <ellipse cx="-6.6" cy="4" rx="1.4" ry="0.8" fill="#E08478" opacity="0.75"/>
      <ellipse cx="1.2" cy="4" rx="1.4" ry="0.8" fill="#E08478" opacity="0.75"/>
      ${mukaFaceSvg}
      ${mukaHatSvg}
      ${mukaNeckSvg}
    </g>
    ${moodAccentSvg}
  </g>
</svg>`;
}

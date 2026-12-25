export const WARDROBE_PALETTES = {
  default: {
    main: '#3B4056',
    dark: '#2C3042',
    top: '#3A3E50',
    bot: '#262A38',
    collar: '#2F3343',
    sleeve: '#2D3140',
    sleepSleeve: '#323647',
  },
  'hoodie-sage': {
    main: '#3E5549',
    dark: '#2E4137',
    top: '#496356',
    bot: '#33483D',
    collar: '#2A3B32',
    sleeve: '#384D42',
    sleepSleeve: '#35493E',
  },
  'hoodie-cream': {
    main: '#D9CEBC',
    dark: '#BEB19C',
    top: '#E3D9C8',
    bot: '#C6B9A4',
    collar: '#B5A790',
    sleeve: '#CFC3B0',
    sleepSleeve: '#C9BCA8',
  },
  'hoodie-berry': {
    main: '#59384D',
    dark: '#412738',
    top: '#68425A',
    bot: '#4B2E41',
    collar: '#3E2536',
    sleeve: '#523347',
    sleepSleeve: '#4E3043',
  },
  'winter-coat': {
    main: '#4B3A3F',
    dark: '#35282C',
    top: '#544147',
    bot: '#3A2C30',
    collar: '#35282C',
    sleeve: '#4B3A3F',
    sleepSleeve: '#423338',
    trim: '#EAE0D0',
    seam: '#261D20',
  },
};

export function resolveHoodiePalette(outfit) {
  const key = outfit?.hoodie && outfit.hoodie in WARDROBE_PALETTES ? outfit.hoodie : 'default';
  return WARDROBE_PALETTES[key];
}

export function resolveSleeveColor(outfit) {
  if (outfit?.coat || outfit?.neck === 'winter-coat') {
    return WARDROBE_PALETTES['winter-coat'].sleeve;
  }
  return resolveHoodiePalette(outfit).sleeve;
}

export function resolveSleepSleeveColor(outfit) {
  if (outfit?.coat || outfit?.neck === 'winter-coat') {
    return WARDROBE_PALETTES['winter-coat'].sleepSleeve;
  }
  return resolveHoodiePalette(outfit).sleepSleeve;
}

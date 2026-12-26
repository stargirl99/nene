export type SnackId = 'pocky' | 'leaf' | 'matcha' | 'espresso' | 'boba' | 'ramen';
export type WardrobeIconId =
  | 'scarf'
  | 'cat-ears'
  | 'hoodie-sage'
  | 'beanie'
  | 'hoodie-cream'
  | 'muka-bowtie'
  | 'hoodie-berry'
  | 'hoodie-midnight'
  | 'hoodie-matcha'
  | 'star-pin'
  | 'beret'
  | 'glasses-round'
  | 'glasses-half'
  | 'blush-bandaid'
  | 'hair-ribbon'
  | 'winter-coat'
  | 'cardigan-knit'
  | 'flannel-plaid'
  | 'desk-cushion'
  | 'desk-lamp'
  | 'desk-fern'
  | 'desk-kettle'
  | 'desk-cat'
  | 'desk-vinyl'
  | 'muka-crown'
  | 'muka-beanie'
  | 'muka-scarf'
  | 'muka-jade'
  | 'muka-matcha'
  | 'muka-indigo'
  | 'muka-sakura'
  | 'muka-amber'
  | 'muka-espresso'
  | 'theme-ivory'
  | 'theme-matcha'
  | 'theme-midnight'
  | 'theme-sakura';
export type StickerIconId =
  | 'green-comeback'
  | 'night-owl'
  | 'squad-leader'
  | 'seven-day-streak'
  | 'zen-sprinter'
  | 'snack-connoisseur'
  | 'clean-run'
  | 'early-bird'
  | 'bookworm'
  | 'bug-squasher'
  | 'sticky-finisher'
  | 'cozy-caretaker';
export type MascotStateId =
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

export const STATE_GLYPH: Record<MascotStateId, string> = {
  idle: '·',
  thinking: '◇',
  reading: '▤',
  analyzing: '◎',
  coding: '◆',
  running: '▸',
  browsing: '↗',
  delegating: '⋔',
  error: '✕',
  celebrating: '✓',
  sleeping: 'z',
};

export function tickMeter(value: number, cells = 10): string {
  const safeCells = Math.max(1, Math.round(cells));
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  const filled = Math.round((clamped / 100) * safeCells);
  return '▮'.repeat(filled) + '▯'.repeat(safeCells - filled);
}

// 24x24 hand-drawn wobble icons: 1.5px currentColor stroke + single token accent detail.
export const SNACK_ICONS: Record<SnackId, string> = {
  matcha: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 10.4c.1 5.1 2.2 8.2 6.8 8.2 4.5 0 6.7-3.1 6.8-8.2H5.2Z"/><ellipse cx="12" cy="10.4" rx="6.6" ry="1.9" fill="var(--sage)" fill-opacity="0.45"/><path d="M8.7 19.6h6.6"/><path d="M9.6 6.2c-.5-1.1.7-1.9.2-3"/><path d="M14.1 6.4c-.5-1.1.7-1.8.2-2.9"/></svg>`,
  espresso: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 9.6h10.2l-.8 7.6c-.2 1.3-1.4 2.2-2.8 2.2H9.1c-1.4 0-2.6-.9-2.8-2.2l-.8-7.6Z"/><path d="M15.6 11.1h2.1c1.3 0 2.2.8 2.1 2-.1 1.3-1 2.1-2.3 2.1h-2.1"/><path d="M6.4 12.2h8.4" stroke="var(--amber)"/><path d="M8.6 6.6c.4-1.2-.5-1.9 0-3"/><path d="M12.2 6.4c.4-1.2-.5-1.8 0-2.8"/></svg>`,
  pocky: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 19.4 13.8 5.2"/><path d="M11.6 19.8 17.6 7.4"/><path d="M10.4 12.1 13.8 5.2" stroke="var(--terra)" stroke-width="2.4"/><path d="M14.8 13.2 17.6 7.4" stroke="var(--terra)" stroke-width="2.4"/></svg>`,
  leaf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.8 5.4C12.2 5.2 6.6 8.8 5.8 16.4c6.9.6 12.4-2.8 13-11Z" fill="var(--sage)" fill-opacity="0.3"/><path d="M5.2 18.8c2.6-3.1 6.1-6.5 11.4-10.2"/><path d="M9.6 12.6l.6-2.4"/><path d="M12.5 14.3l2.3-.5"/></svg>`,
  boba: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.2 8.8h9.6l-1.1 10.2c-.1 1-.9 1.6-1.9 1.6h-3.6c-1 0-1.8-.6-1.9-1.6L7.2 8.8Z" fill="var(--amber)" fill-opacity="0.22"/><path d="M6.4 8.8h11.2"/><path d="M13.2 8.8 14.8 3.6"/><circle cx="10.2" cy="17.6" r="1" fill="currentColor"/><circle cx="13.4" cy="17.8" r="1" fill="currentColor"/><circle cx="11.8" cy="15.4" r="1" fill="currentColor"/></svg>`,
  ramen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 11.6h14.8c-.4 4.6-3.1 7.2-7.4 7.2s-7-2.6-7.4-7.2Z" fill="var(--terra)" fill-opacity="0.24"/><path d="M8.6 19.6h6.8"/><path d="M13.2 11.6 19.2 6.2"/><path d="M15.4 11.6 20 8.2"/><path d="M8.2 8.4c-.4-1 .6-1.8.2-2.8"/><path d="M11.2 8.2c-.4-1 .6-1.8.2-2.8"/></svg>`,
};

export const WARDROBE_ICONS: Record<WardrobeIconId, string> = {
  scarf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 8.6c2.2 1.9 11 1.9 13.2 0 .5 1.8.2 3.8-1 4.8-2.6 1.2-8.6 1.2-11.2 0-1.2-1-1.5-3-1-4.8Z" fill="var(--amber)" fill-opacity="0.32"/><path d="M14.2 13.8 15.6 19.6l3-.8-1.4-5.4"/></svg>`,
  'cat-ears': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 17.4c1.2-4.6 4.4-6.8 7.2-6.8s6 2.2 7.2 6.8"/><path d="M6.4 13.2 5.2 6.2l5.2 4.1" fill="var(--amber)" fill-opacity="0.28"/><path d="M17.6 13.2 18.8 6.2l-5.2 4.1" fill="var(--amber)" fill-opacity="0.28"/></svg>`,
  'hoodie-sage': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.8c1.1 1.4 6.5 1.4 7.6 0l3.4 3.4-1.6 9.6H6.4L4.8 9.2l3.4-3.4Z" fill="var(--sage)" fill-opacity="0.42"/><path d="M9.6 6.2c.6 2 4.2 2 4.8 0"/><path d="M10.4 9.6v3.2"/><path d="M13.6 9.6v2.8"/></svg>`,
  beanie: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 14.4c.3-4.9 3.1-7.8 6.6-7.8s6.3 2.9 6.6 7.8" fill="var(--terra)" fill-opacity="0.3"/><rect x="4.4" y="14.2" width="15.2" height="3.6" rx="1.6"/><circle cx="12" cy="5.4" r="1.4"/></svg>`,
  'hoodie-cream': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.8c1.1 1.4 6.5 1.4 7.6 0l3.4 3.4-1.6 9.6H6.4L4.8 9.2l3.4-3.4Z" fill="var(--amber)" fill-opacity="0.26"/><path d="M9.6 6.2c.6 2 4.2 2 4.8 0"/><path d="M10.4 9.6v3.2"/><path d="M13.6 9.6v2.8"/></svg>`,
  'muka-bowtie': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 8.2 11 12 4.6 15.8V8.2Z" fill="var(--terra)" fill-opacity="0.35"/><path d="M19.4 8.2 13 12l6.4 3.8V8.2Z" fill="var(--terra)" fill-opacity="0.35"/><circle cx="12" cy="12" r="1.7"/></svg>`,
  'hoodie-berry': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.8c1.1 1.4 6.5 1.4 7.6 0l3.4 3.4-1.6 9.6H6.4L4.8 9.2l3.4-3.4Z" fill="var(--rose)" fill-opacity="0.38"/><path d="M9.6 6.2c.6 2 4.2 2 4.8 0"/><path d="M10.4 9.6v3.2"/><path d="M13.6 9.6v2.8"/></svg>`,
  'hoodie-midnight': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.8c1.1 1.4 6.5 1.4 7.6 0l3.4 3.4-1.6 9.6H6.4L4.8 9.2l3.4-3.4Z" fill="var(--slate)" fill-opacity="0.44"/><path d="M9.6 6.2c.6 2 4.2 2 4.8 0"/><path d="M10.4 9.6v3.2"/><path d="M13.6 9.6v2.8"/><circle cx="15.2" cy="14.2" r="0.9" fill="var(--amber)" stroke="none"/></svg>`,
  'hoodie-matcha': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.8c1.1 1.4 6.5 1.4 7.6 0l3.4 3.4-1.6 9.6H6.4L4.8 9.2l3.4-3.4Z" fill="var(--sage)" fill-opacity="0.54"/><path d="M9.6 6.2c.6 2 4.2 2 4.8 0"/><path d="M10.4 9.6v3.2"/><path d="M13.6 9.6v2.8"/><path d="M14.4 15.2c1.2-.2 2-.9 2.2-2.1-1.2.1-2 .8-2.2 2.1Z" fill="var(--amber)" fill-opacity="0.45"/></svg>`,
  'star-pin': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.4 14.1 9.1l5.1.5-3.8 3.4 1.1 5-4.5-2.6-4.5 2.6 1.1-5-3.8-3.4 5.1-.5L12 4.4Z" fill="var(--amber)" fill-opacity="0.38"/></svg>`,
  beret: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 14.4c.5-4.2 4-6.4 8.2-6.2 4.4.2 7.4 2.4 7.4 5.4 0 1.6-2.4 2.6-7.8 2.6-4.6 0-7.8-.6-7.8-1.8Z" fill="var(--rose)" fill-opacity="0.32"/><path d="M12.2 8.2 13 5.8"/><path d="M6.4 16.4c2.8.8 8.4.8 11.2 0"/></svg>`,
  'glasses-round': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12.6" r="3.8" fill="var(--amber)" fill-opacity="0.18"/><circle cx="16" cy="12.6" r="3.8" fill="var(--amber)" fill-opacity="0.18"/><path d="M11.8 12.2c.4-.5 1-.5 1.4 0"/><path d="M4.2 12.2 2.8 11.4"/><path d="M19.8 12.2 21.2 11.4"/></svg>`,
  'glasses-half': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 10.6h6.6v1.8c0 1.7-1.4 2.9-3.3 2.9s-3.3-1.2-3.3-2.9v-1.8Z" fill="var(--slate)" fill-opacity="0.22"/><path d="M13.2 10.6h6.6v1.8c0 1.7-1.4 2.9-3.3 2.9s-3.3-1.2-3.3-2.9v-1.8Z" fill="var(--slate)" fill-opacity="0.22"/><path d="M3.8 10.6h7.2" stroke-width="2.2"/><path d="M13 10.6h7.2" stroke-width="2.2"/><path d="M11 11.2h2"/></svg>`,
  'blush-bandaid': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.6" y="8.8" width="14.8" height="6.4" rx="3.2" transform="rotate(-18 12 12)" fill="var(--rose)" fill-opacity="0.34"/><path d="M9.6 9.8l1.8 5.2"/><path d="M12.6 8.8l1.8 5.2"/><circle cx="7.6" cy="13.4" r="0.6" fill="currentColor" stroke="none"/><circle cx="16.4" cy="10.6" r="0.6" fill="currentColor" stroke="none"/></svg>`,
  'hair-ribbon': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 11.2 5.4 7.6v7.2L12 11.2Z" fill="var(--rose)" fill-opacity="0.36"/><path d="M12 11.2 18.6 7.6v7.2L12 11.2Z" fill="var(--rose)" fill-opacity="0.36"/><circle cx="12" cy="11.2" r="1.7" fill="var(--amber)" fill-opacity="0.5"/><path d="M10.8 12.6 8.4 18.6"/><path d="M13.2 12.6 15.6 18.6"/></svg>`,
  'winter-coat': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.6 5.6 12 7.4l4.4-1.8 3 3.2-1.8 9.8H6.4L4.6 8.8l3-3.2Z" fill="var(--slate)" fill-opacity="0.28"/><path d="M12 7.4v11.2"/><path d="M6.4 16.4h11.2" stroke="var(--amber)"/></svg>`,
  'cardigan-knit': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.4 5.4 12 10.6l3.6-5.2 3.4 3.4-1.6 9.8H6.6L5 8.8l3.4-3.4Z" fill="var(--terra)" fill-opacity="0.32"/><path d="M12 10.6v8"/><circle cx="10.4" cy="13.2" r="0.7" fill="currentColor" stroke="none"/><circle cx="10.4" cy="16" r="0.7" fill="currentColor" stroke="none"/></svg>`,
  'flannel-plaid': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.4 12 8.2l3.8-2.8 3.4 3.4-1.6 9.8H6.4L4.8 8.8l3.4-3.4Z" fill="var(--terra)" fill-opacity="0.34"/><path d="M9.6 8.6v9.8" stroke="var(--amber)"/><path d="M14.4 8.6v9.8" stroke="var(--amber)"/><path d="M6.6 12.2h10.8" stroke="var(--rose)"/><path d="M6.8 15.6h10.4" stroke="var(--rose)"/></svg>`,
  'desk-cushion': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="14.2" rx="7.6" ry="4.4" fill="var(--terra)" fill-opacity="0.3"/><path d="M6.4 13.8c2.6 1.4 8.6 1.4 11.2 0"/><circle cx="12" cy="13.4" r="1.1" fill="currentColor"/></svg>`,
  'desk-lamp': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 5.4h5.8l2.8 5.2H6.4l1.8-5.2Z" fill="var(--amber)" fill-opacity="0.35"/><path d="M11.6 10.6v7.6"/><path d="M7.8 18.6h7.6"/></svg>`,
  'desk-fern': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.4 14.2h7.2l-1.1 5h-5l-1.1-5Z"/><path d="M12 14.2V6.4"/><path d="M12 11.6c-2.8-.6-4.4-2.2-4.8-4.2 2.4-.2 4.1.9 4.8 2.6" fill="var(--sage)" fill-opacity="0.36"/><path d="M12 10.6c2.8-.6 4.4-2.2 4.8-4.2-2.4-.2-4.1.9-4.8 2.6" fill="var(--sage)" fill-opacity="0.36"/></svg>`,
  'desk-kettle': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.2 10.2h8.6l1.2 8.2H6l1.2-8.2Z" fill="var(--slate)" fill-opacity="0.28"/><path d="M8.8 10.2c0-2.4 5.4-2.4 5.4 0"/><path d="M16 12.2h2.4c1.1 0 1.8.8 1.6 1.9-.2 1-.9 1.6-2 1.6h-1.6"/><path d="M6.8 13.4 4.2 11.2"/></svg>`,
  'desk-cat': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.6 18.4v-7l1.8-4.6 2.8 2.4h1.6l2.8-2.4 1.8 4.6v7H6.6Z" fill="var(--amber)" fill-opacity="0.26"/><circle cx="10.1" cy="12.8" r="0.8" fill="currentColor" stroke="none"/><circle cx="13.9" cy="12.8" r="0.8" fill="currentColor" stroke="none"/><path d="M11 14.8c.5.5 1.5.5 2 0"/></svg>`,
  'desk-vinyl': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="6.2" width="16" height="12" rx="1.8" fill="var(--slate)" fill-opacity="0.18"/><circle cx="10.4" cy="12.2" r="4.2" fill="var(--slate)" fill-opacity="0.36"/><circle cx="10.4" cy="12.2" r="1.4" fill="var(--amber)" fill-opacity="0.65"/><path d="M17.4 8.6v4.8l-2 1.4"/><circle cx="17.4" cy="8.6" r="0.9" fill="currentColor" stroke="none"/></svg>`,
  'muka-crown': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 16.8 4.2 8.6l4.6 3.4L12 6.8l3.2 5.2 4.6-3.4-1 8.2H5.2Z" fill="var(--amber)" fill-opacity="0.42"/><path d="M6.4 16.8h11.2"/></svg>`,
  'muka-beanie': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.2 14.8c.4-3.6 2.2-5.6 4.8-5.6s4.4 2 4.8 5.6" fill="var(--sage)" fill-opacity="0.38"/><rect x="6.4" y="14.6" width="11.2" height="3" rx="1.4"/><circle cx="12" cy="7.8" r="1.3" fill="var(--amber)" fill-opacity="0.6"/></svg>`,
  'muka-scarf': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.4 10c2 1.6 9.2 1.6 11.2 0 .5 1.5.2 3.1-.8 3.9-2.2 1-7.4 1-9.6 0-1-.8-1.3-2.4-.8-3.9Z" fill="var(--rose)" fill-opacity="0.38"/><path d="M14 14.2 15.2 19l2.4-.6-1.1-4.4" fill="var(--rose)" fill-opacity="0.28"/><path d="M8.8 11.8h6.4" stroke="var(--amber)"/></svg>`,
  'muka-jade': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--sage)" fill-opacity="0.45"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--sage)" fill-opacity="0.45"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--sage)" fill-opacity="0.45"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'muka-matcha': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--sage)" fill-opacity="0.45"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--sage)" fill-opacity="0.45"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--sage)" fill-opacity="0.45"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'muka-indigo': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--slate)" fill-opacity="0.45"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--slate)" fill-opacity="0.45"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--slate)" fill-opacity="0.45"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'muka-sakura': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--rose)" fill-opacity="0.42"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--rose)" fill-opacity="0.42"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--rose)" fill-opacity="0.42"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'muka-amber': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--amber)" fill-opacity="0.45"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--amber)" fill-opacity="0.45"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--amber)" fill-opacity="0.45"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'muka-espresso': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="13" r="3" fill="var(--terra)" fill-opacity="0.52"/><circle cx="12.6" cy="12.4" r="2.7" fill="var(--terra)" fill-opacity="0.52"/><circle cx="16.8" cy="13.2" r="2.3" fill="var(--terra)" fill-opacity="0.52"/><path d="M6.4 10.4 5 7.8"/><path d="M8.8 10 9.6 7.4"/></svg>`,
  'theme-ivory': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="4.4" width="13.6" height="15.2" rx="1.8" fill="var(--amber)" fill-opacity="0.18"/><path d="M8.4 9h7.2"/><path d="M8.4 12.4h5.4"/><path d="M8.4 15.8h6.4"/></svg>`,
  'theme-matcha': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="4.4" width="13.6" height="15.2" rx="1.8" fill="var(--sage)" fill-opacity="0.28"/><path d="M8.4 9h7.2"/><path d="M8.4 12.4h5.4"/><path d="M8.4 15.8h6.4"/></svg>`,
  'theme-midnight': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="4.4" width="13.6" height="15.2" rx="1.8" fill="var(--slate)" fill-opacity="0.32"/><path d="M8.4 9h7.2"/><path d="M8.4 12.4h5.4"/><path d="M8.4 15.8h6.4"/></svg>`,
  'theme-sakura': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.2" y="4.4" width="13.6" height="15.2" rx="1.8" fill="var(--rose)" fill-opacity="0.26"/><path d="M8.4 9h7.2"/><path d="M8.4 12.4h5.4"/><path d="M8.4 15.8h6.4"/></svg>`,
};

// Monochrome / duotone notebook stamp icons for achievement stickers.
export const STICKER_ICONS: Record<StickerIconId, string> = {
  'green-comeback': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="var(--sage)" fill-opacity="0.24"/><path d="M8.2 12.4 10.8 15l5.2-5.6"/></svg>`,
  'night-owl': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.4 14.8A6.6 6.6 0 0 1 9.2 7.6a6.8 6.8 0 1 0 7.2 7.2Z" fill="var(--slate)" fill-opacity="0.32"/><path d="M16.4 6.2v2.4"/><path d="M15.2 7.4h2.4"/></svg>`,
  'squad-leader': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7.4" r="2.4" fill="var(--amber)" fill-opacity="0.34"/><circle cx="6.8" cy="15.6" r="2.2"/><circle cx="17.2" cy="15.6" r="2.2"/><path d="M10.4 9.6 8 13.4"/><path d="M13.6 9.6 16 13.4"/></svg>`,
  'seven-day-streak': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.6" y="6.2" width="14.8" height="13.2" rx="1.8" fill="var(--amber)" fill-opacity="0.22"/><path d="M4.6 10.2h14.8"/><path d="M8.4 4.4v3.2"/><path d="M15.6 4.4v3.2"/><path d="M9.6 13.2h4.8l-3 4.2"/></svg>`,
  'zen-sprinter': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="6.8" fill="var(--sage)" fill-opacity="0.22"/><path d="M12 13V9.2"/><path d="M12 13l2.6 1.6"/><path d="M9.6 4.2h4.8"/></svg>`,
  'snack-connoisseur': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.6 10.8h10.4l-.9 6.6c-.2 1.2-1.2 2-2.4 2H8.9c-1.2 0-2.2-.8-2.4-2l-.9-6.6Z" fill="var(--terra)" fill-opacity="0.26"/><path d="M16 12.2h1.8c1.1 0 1.9.7 1.8 1.8-.1 1-.8 1.7-1.9 1.7H15.8"/><path d="M10.8 5.2 11.6 7l1.8.4-1.4 1.2.3 1.8-1.5-.9-1.5.9.3-1.8L8.2 7.4 10 7l.8-1.8Z"/></svg>`,
  'clean-run': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.2 18.4 7v5.2c0 4-2.6 6.8-6.4 7.8-3.8-1-6.4-3.8-6.4-7.8V7L12 4.2Z" fill="var(--sage)" fill-opacity="0.24"/><path d="M9.2 12.2 11.2 14.2 15 10"/></svg>`,
  'early-bird': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 16.6h15.2"/><path d="M7.4 16.6a4.6 4.6 0 0 1 9.2 0" fill="var(--amber)" fill-opacity="0.32"/><path d="M12 6.4v2.4"/><path d="M6.8 9.2 8.4 10.8"/><path d="M17.2 9.2 15.6 10.8"/></svg>`,
  bookworm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 7.2c2.8-.8 5.4-.4 7.4 1.2 2-1.6 4.6-2 7.4-1.2v10.6c-2.8-.8-5.4-.4-7.4 1.2-2-1.6-4.6-2-7.4-1.2V7.2Z" fill="var(--amber)" fill-opacity="0.2"/><path d="M12 8.4v10.6"/></svg>`,
  'bug-squasher': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="13.2" rx="4.4" ry="5.4" fill="var(--rose)" fill-opacity="0.24"/><path d="M9.2 8.6a2.8 2.8 0 0 1 5.6 0"/><path d="M7.6 11.4H4.8"/><path d="M19.2 11.4h-2.8"/><path d="M7.8 15.2H5.2"/><path d="M18.8 15.2h-2.6"/><path d="M12 8.6v10"/></svg>`,
  'sticky-finisher': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 5.4h13.2v9.4l-3.8 3.8H5.4V5.4Z" fill="var(--amber)" fill-opacity="0.24"/><path d="M14.8 18.6v-3.8h3.8"/><path d="M8.6 11.6 10.6 13.6 14.8 9.2"/></svg>`,
  'cozy-caretaker': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19.2s-6.6-4.2-6.6-8.6A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 6.6 2.6c0 4.4-6.6 8.6-6.6 8.6Z" fill="var(--rose)" fill-opacity="0.28"/></svg>`,
};

export const UI_ICONS = {
  pin: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 2.8h5.2l-.7 3.6 1.7 1.8H4.4l1.7-1.8-.7-3.6Z"/><path d="M8 8.2v5"/></svg>`,
  mini: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.4"/><rect x="7.8" y="7.8" width="4" height="3.6" rx="0.6" fill="currentColor" fill-opacity="0.25"/></svg>`,
  poses: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="5.4" r="2.2"/><path d="M4.2 13.2c.7-2.6 2.1-3.8 3.8-3.8s3.1 1.2 3.8 3.8"/></svg>`,
  focus: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 9.8A4.8 4.8 0 0 1 6.2 4.4a4.9 4.9 0 1 0 5.4 5.4Z"/></svg>`,
  closet: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4.2a1.4 1.4 0 1 1 1.2 2.1L8 7.2 2.6 11.4h10.8L8 7.2"/></svg>`,
  sprint: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="9" r="4.6"/><path d="M8 9V6.6"/><path d="M8 9l1.8 1"/><path d="M6.4 2.6h3.2"/></svg>`,
  ambient: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.2V6.8"/><path d="M5.6 11.2V4.8"/><path d="M8.2 12.6V3.4"/><path d="M10.8 10.4V5.6"/><path d="M13.2 8.8V7.2"/></svg>`,
  note: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 3.2h9.6v6.8l-2.8 2.8H3.2V3.2Z"/><path d="M10 12.8V10h2.8"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.4" y="5.4" width="7.4" height="7.8" rx="1.2"/><path d="M10.6 5.4V3.8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1.4"/></svg>`,
  toy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="4.8"/><path d="M4.8 5.8c2.2 1.2 4.4 2.4 6.4 4.6"/><path d="M4.2 9.4c2.4-1.6 4.8-2.6 7.4-3.2"/></svg>`,
  volume: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 6.4h2.4L8.6 3.6v8.8L5.2 9.6H2.8V6.4Z"/><path d="M11 6a3 3 0 0 1 0 4"/><path d="M12.8 4.4a5.4 5.4 0 0 1 0 7.2"/></svg>`,
  volumeMute: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 6.4h2.4L8.6 3.6v8.8L5.2 9.6H2.8V6.4Z"/><path d="M10.8 6.2 14 9.8"/><path d="M14 6.2 10.8 9.8"/></svg>`,
  preset: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.6" y="3.2" width="10.8" height="9.6" rx="1.4"/><path d="M5.4 3.2v3.2h5.2V3.2"/><path d="M5.4 10.2h5.2"/></svg>`,
  swarm: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="4.4" r="1.8" fill="var(--amber)" fill-opacity="0.35"/><circle cx="4.2" cy="11.4" r="1.6"/><circle cx="11.8" cy="11.4" r="1.6"/><path d="M7 6 5 9.8"/><path d="M9 6 11 9.8"/></svg>`,
  context: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.4a5 5 0 1 1 10 0"/><path d="M8 10.4 10.6 7"/></svg>`,
  pause: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.6 3.8v8.4"/><path d="M10.4 3.8v8.4"/></svg>`,
  play: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.6 12.2 8 5 12.4V3.6Z" fill="currentColor" fill-opacity="0.22"/></svg>`,
  timeline: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 3.2v9.6"/><circle cx="4.2" cy="4.6" r="1.1" fill="currentColor"/><circle cx="4.2" cy="8.2" r="1.1" fill="currentColor"/><circle cx="4.2" cy="11.8" r="1.1" fill="currentColor"/><path d="M7.2 4.6h5.6"/><path d="M7.2 8.2h4.4"/><path d="M7.2 11.8h5"/></svg>`,
  heart: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13s-4.6-2.9-4.6-5.9A2.6 2.6 0 0 1 8 5.4a2.6 2.6 0 0 1 4.6 1.7C12.6 10.1 8 13 8 13Z" fill="var(--rose)" fill-opacity="0.28"/></svg>`,
  muka: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.2" cy="9.2" r="2.1" fill="var(--terra)" fill-opacity="0.38"/><circle cx="8.6" cy="8.8" r="1.8" fill="var(--terra)" fill-opacity="0.38"/><circle cx="11.6" cy="9.4" r="1.5" fill="var(--terra)" fill-opacity="0.38"/><path d="M4.2 7.2 3.2 5.2"/><path d="M6 7 6.6 5"/></svg>`,
  reset: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 8a4.6 4.6 0 1 0 1.2-3.1"/><path d="M3.4 3.4v2.8h2.8"/></svg>`,
  update: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.6v6.8"/><path d="M5.4 7 8 9.6 10.6 7"/><path d="M3 12.2h10"/></svg>`,
  inspect: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 8c1.6-2.8 3.6-4.2 5.8-4.2S12.2 5.2 13.8 8c-1.6 2.8-3.6 4.2-5.8 4.2S3.8 10.8 2.2 8Z"/><circle cx="8" cy="8" r="1.9" fill="var(--amber)" fill-opacity="0.36"/></svg>`,
  close: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 4.4 11.6 11.6"/><path d="M11.6 4.4 4.4 11.6"/></svg>`,
};


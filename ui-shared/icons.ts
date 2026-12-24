export type SnackId = 'pocky' | 'leaf' | 'matcha' | 'espresso' | 'boba' | 'ramen';
export type WardrobeIconId =
  | 'scarf'
  | 'cat-ears'
  | 'hoodie-sage'
  | 'beanie'
  | 'hoodie-cream'
  | 'muka-bowtie'
  | 'hoodie-berry'
  | 'star-pin'
  | 'winter-coat';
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
  'star-pin': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.4 14.1 9.1l5.1.5-3.8 3.4 1.1 5-4.5-2.6-4.5 2.6 1.1-5-3.8-3.4 5.1-.5L12 4.4Z" fill="var(--amber)" fill-opacity="0.38"/></svg>`,
  'winter-coat': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.6 5.6 12 7.4l4.4-1.8 3 3.2-1.8 9.8H6.4L4.6 8.8l3-3.2Z" fill="var(--slate)" fill-opacity="0.28"/><path d="M12 7.4v11.2"/><path d="M6.4 16.4h11.2" stroke="var(--amber)"/></svg>`,
};

export const UI_ICONS = {
  pin: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 2.8h5.2l-.7 3.6 1.7 1.8H4.4l1.7-1.8-.7-3.6Z"/><path d="M8 8.2v5"/></svg>`,
  mini: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.4"/><rect x="7.8" y="7.8" width="4" height="3.6" rx="0.6" fill="currentColor" fill-opacity="0.25"/></svg>`,
  poses: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="5.4" r="2.2"/><path d="M4.2 13.2c.7-2.6 2.1-3.8 3.8-3.8s3.1 1.2 3.8 3.8"/></svg>`,
  focus: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 9.8A4.8 4.8 0 0 1 6.2 4.4a4.9 4.9 0 1 0 5.4 5.4Z"/></svg>`,
};


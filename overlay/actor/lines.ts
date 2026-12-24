import type { Daypart } from './daypart.ts';
import { INTRO_GREET_LINES } from './intro.ts';

export const GREETINGS: Record<Daypart, readonly string[]> = {
  morning: ['morning. coffee first?', 'early start, nice', 'sun is up, so are we'],
  day: [...INTRO_GREET_LINES],
  evening: ['evening shift, huh', 'one more feature?', 'lamps on, lets go'],
  late: ['late night session huh', 'still awake?', 'just one more bug, right'],
};

export const SALTY_LINES = [
  'hey, watch the hoodie',
  'rude.',
  'ow. okay.',
  'i felt that',
  'muka saw that',
] as const;

export const PERCH_LINES = ['nice view up here', 'comfy spot', 'i live here now'] as const;

export const COMBO_LINES = ['okay okay, hi', 'you missed me huh', 'muka is jealous'] as const;

export const SPRINT_LINES = {
  start: 'headphones on. 25 minutes.',
  done: 'sprint done. stretch?',
} as const;

export const WELCOME_LINE = 'welcome back';

export function pickLine(lines: readonly string[], rng: () => number): string {
  if (lines.length === 0) return '';
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * lines.length);
  return lines[idx];
}

export function greetingFor(d: Daypart, rng: () => number): string {
  return pickLine(GREETINGS[d] ?? GREETINGS.day, rng);
}

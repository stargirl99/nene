import type { Daypart, Season, WeekdayFlavor } from './daypart.ts';
import { INTRO_GREET_LINES } from './intro.ts';

export type NarrationMode = 'dev' | 'cozy';

export const GREETINGS: Record<Daypart, readonly string[]> = {
  morning: ['morning. coffee first?', 'early start, nice', 'sun is up, so are we'],
  day: [...INTRO_GREET_LINES],
  evening: ['evening shift, huh', 'one more feature?', 'lamps on, lets go'],
  late: ['late night session huh', 'still awake?', 'just one more bug, right'],
};

export const SEASONAL_LINES: Record<Season, readonly string[]> = {
  spring: ['petals drifting outside', 'fresh air, clean code', 'spring breeze feels nice'],
  summer: ['warm night, cold drink', 'fireflies out tonight', 'summer hum in the air'],
  autumn: ['crisp air, warm hoodie', 'maple leaves drifting by', 'good night for hot tea'],
  winter: ['snow outside, cozy desk', 'cold hands, warm mug', 'quiet winter night'],
};

export const WEEKDAY_LINES: Record<WeekdayFlavor, readonly string[]> = {
  monday: ['fresh week, slow start', 'monday coffee first'],
  friday: ['friday stretch, almost there', 'wrapping up the week?'],
  weekend: ['weekend side quest?', 'no rush today'],
  midweek: ['steady midweek rhythm', 'good pace today'],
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

export const BREAK_LINES = {
  start: 'five minute breather.',
  done: 'break over. ready again?',
} as const;

export const WELCOME_LINE = 'welcome back';

export const COZY_STATE_LABELS: Record<string, string> = {
  idle: 'hanging out',
  thinking: 'planning the next step',
  reading: 'checking your files',
  analyzing: 'looking through the project',
  coding: 'writing some changes',
  running: 'running a quick check',
  browsing: 'looking something up',
  delegating: 'calling in a helper',
  error: 'hit a little snag',
  celebrating: 'all wrapped up',
  sleeping: 'taking a quick nap',
};

const COZY_TOOL_RULES: ReadonlyArray<{ re: RegExp; gloss: string }> = [
  { re: /write_file|edit_file|replace_file|multi_replace|write_to_file/i, gloss: 'updating your project' },
  { re: /read_file|view_file|view_code/i, gloss: 'checking your files' },
  { re: /grep|find_by_name|list_dir/i, gloss: 'searching the project' },
  { re: /search_web|read_url|browser/i, gloss: 'looking something up online' },
  { re: /run_command|command|terminal|bash|exec|shell/i, gloss: 'running a quick check' },
  { re: /invoke_subagent|swarm|run_workflow/i, gloss: 'calling in a helper' },
  { re: /update_focus/i, gloss: 'planning the next step' },
];

export function pickLine(lines: readonly string[], rng: () => number): string {
  if (lines.length === 0) return '';
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * lines.length);
  return lines[idx];
}

export function greetingFor(d: Daypart, rng: () => number): string {
  return pickLine(GREETINGS[d] ?? GREETINGS.day, rng);
}

export function seasonalLineFor(s: Season, rng: () => number): string {
  return pickLine(SEASONAL_LINES[s] ?? SEASONAL_LINES.autumn, rng);
}

export function weekdayLineFor(flavor: WeekdayFlavor, rng: () => number): string {
  return pickLine(WEEKDAY_LINES[flavor] ?? WEEKDAY_LINES.midweek, rng);
}

export function sprintStartLine(preset: number): string {
  const mins = preset === 15 || preset === 25 || preset === 50 ? preset : 25;
  return `headphones on. ${mins} minutes.`;
}

export function cozyDetailFor(state: string, toolName = '', fallbackDetail = ''): string {
  const tool = String(toolName || '').trim();
  if (tool) {
    for (const rule of COZY_TOOL_RULES) {
      if (rule.re.test(tool)) return rule.gloss;
    }
  }
  const key = String(state || '').toLowerCase();
  if (key in COZY_STATE_LABELS) {
    return COZY_STATE_LABELS[key];
  }
  return String(fallbackDetail || '').toLowerCase().trim() || COZY_STATE_LABELS.idle;
}

export function narrateDetail(
  mode: NarrationMode,
  state: string,
  detail: string,
  toolName = ''
): string {
  if (mode === 'cozy') {
    return cozyDetailFor(state, toolName, detail);
  }
  return detail;
}

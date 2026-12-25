export const STICKER_BONUS_STARS = 25;

export const STICKERS = [
  {
    id: 'green-comeback',
    label: 'green comeback',
    desc: 'turn a failing test streak green',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) => Boolean(ctx.comeback) || Number(stats.comebacks || 0) >= 1,
  },
  {
    id: 'night-owl',
    label: 'night owl',
    desc: 'wrap up a task between midnight and 5am',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) => {
      const h = ctx.localHour;
      const done = Boolean(ctx.taskCompleted) || Number(stats.tasksCompleted || 0) > 0;
      return done && typeof h === 'number' && Number.isFinite(h) && h >= 0 && h < 5;
    },
  },
  {
    id: 'squad-leader',
    label: 'squad leader',
    desc: 'delegate to 3 or more helpers',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(Number(stats.subagentsSpawned || 0), Number(ctx.subagentsSpawned || 0)) >= 3,
  },
  {
    id: 'seven-day-streak',
    label: 'seven-day streak',
    desc: 'show up 7 days in a row',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(Number(stats.checkinStreak || 0), Number(ctx.diaryStreak || 0)) >= 7,
  },
  {
    id: 'zen-sprinter',
    label: 'zen sprinter',
    desc: 'complete 3 focus sprints',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(Number(stats.sprintsCompleted || 0), Number(ctx.sprintsCompleted || 0)) >= 3,
  },
  {
    id: 'snack-connoisseur',
    label: 'snack connoisseur',
    desc: 'share all 6 snacks with nene and muka',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) => {
      const seen = new Set([
        ...(Array.isArray(stats.snacksTried) ? stats.snacksTried : []),
        ...(Array.isArray(ctx.snacksTried) ? ctx.snacksTried : []),
      ]);
      return seen.size >= 6;
    },
  },
  {
    id: 'clean-run',
    label: 'clean run',
    desc: 'finish 10+ consecutive tools with zero errors',
    bonus: STICKER_BONUS_STARS,
    check: ({ diary, ctx }) => {
      const turnClean = Number(ctx.cleanTurnTools || 0) >= 10 && !ctx.cleanTurnErrors;
      const diaryClean = Number(diary?.longestStreak || 0) >= 10;
      return turnClean || diaryClean;
    },
  },
  {
    id: 'early-bird',
    label: 'early bird',
    desc: 'finish a task between 5am and 8am',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) => {
      const h = ctx.localHour;
      const done = Boolean(ctx.taskCompleted) || Number(stats.tasksCompleted || 0) > 0;
      return done && typeof h === 'number' && Number.isFinite(h) && h >= 5 && h < 8;
    },
  },
  {
    id: 'bookworm',
    label: 'bookworm',
    desc: 'read 25+ files across sessions',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(Number(stats.reads || 0), Number(ctx.reads || 0)) >= 25,
  },
  {
    id: 'bug-squasher',
    label: 'bug squasher',
    desc: 'survive 10+ errors and keep going',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(
        Number(stats.errorsRecovered || 0),
        Number(stats.errors || 0),
        Number(ctx.errorsRecovered || 0)
      ) >= 10,
  },
  {
    id: 'sticky-finisher',
    label: 'sticky finisher',
    desc: 'check off 5 pinned micro-notes',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats, ctx }) =>
      Math.max(Number(stats.notesCompleted || 0), Number(ctx.notesCompleted || 0)) >= 5,
  },
  {
    id: 'cozy-caretaker',
    label: 'cozy caretaker',
    desc: 'reach level 5 with nene and muka',
    bonus: STICKER_BONUS_STARS,
    check: ({ stats }) => Number(stats.level || 1) >= 5,
  },
];

const STICKER_BY_ID = new Map(STICKERS.map((s) => [s.id, s]));

export function getSticker(id) {
  const s = STICKER_BY_ID.get(id);
  if (!s) return null;
  return { id: s.id, label: s.label, desc: s.desc, bonus: s.bonus };
}

export function listStickers() {
  return STICKERS.map(({ id, label, desc, bonus }) => ({ id, label, desc, bonus }));
}

export function evaluateStickers({ stats = {}, diary = null, ctx = {} } = {}) {
  const safeStats = stats && typeof stats === 'object' ? stats : {};
  const safeCtx = ctx && typeof ctx === 'object' ? ctx : {};
  const existing = Array.isArray(safeStats.badges)
    ? safeStats.badges.filter((id) => typeof id === 'string' && STICKER_BY_ID.has(id))
    : [];
  const owned = new Set(existing);

  const newlyEarned = [];
  let bonusStars = 0;

  for (const sticker of STICKERS) {
    if (owned.has(sticker.id)) continue;
    if (sticker.check({ stats: safeStats, diary, ctx: safeCtx })) {
      owned.add(sticker.id);
      newlyEarned.push({
        id: sticker.id,
        label: sticker.label,
        desc: sticker.desc,
        bonus: sticker.bonus,
      });
      bonusStars += sticker.bonus;
    }
  }

  return {
    newlyEarned,
    nextBadges: Array.from(owned),
    bonusStars,
  };
}

export function applyStickersToStats(stats, evaluation) {
  const safeStats = stats && typeof stats === 'object' ? stats : {};
  const baseStars = Number.isFinite(safeStats.stars) ? Math.max(0, Math.floor(safeStats.stars)) : 50;
  const bonus = Math.max(0, Math.floor(Number(evaluation?.bonusStars) || 0));
  const nextBadges = Array.isArray(evaluation?.nextBadges)
    ? evaluation.nextBadges.slice()
    : Array.isArray(safeStats.badges)
      ? safeStats.badges.slice()
      : [];
  return {
    ...safeStats,
    badges: nextBadges,
    stars: baseStars + bonus,
  };
}

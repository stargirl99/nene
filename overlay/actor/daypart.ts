export type Daypart = 'morning' | 'day' | 'evening' | 'late';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type WeekdayFlavor = 'monday' | 'friday' | 'weekend' | 'midweek';

export function daypartOf(hour: number): Daypart {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h <= 10) return 'morning';
  if (h >= 11 && h <= 17) return 'day';
  if (h >= 18 && h <= 22) return 'evening';
  return 'late';
}

export function daypartEnergy(d: Daypart): number {
  switch (d) {
    case 'morning':
      return 1;
    case 'day':
      return 1;
    case 'evening':
      return 0.85;
    case 'late':
      return 0.6;
  }
}

export function seasonOf(date: Date = new Date()): Season {
  const safe = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const month = safe.getMonth(); // 0 = Jan, 11 = Dec
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function weekdayFlavorOf(date: Date = new Date()): WeekdayFlavor {
  const safe = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const dow = safe.getDay(); // 0 = Sun, 6 = Sat
  if (dow === 0 || dow === 6) return 'weekend';
  if (dow === 1) return 'monday';
  if (dow === 5) return 'friday';
  return 'midweek';
}

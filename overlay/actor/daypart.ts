export type Daypart = 'morning' | 'day' | 'evening' | 'late';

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

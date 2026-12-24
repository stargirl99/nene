import { topFiles } from './diary.mjs';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function shiftDateUtc(dateStr, deltaDays) {
  const m = DATE_RE.exec(dateStr);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diaryStreakDays(dates, today, todayActive) {
  if (typeof today !== 'string' || !DATE_RE.test(today.trim())) return 0;
  const baseDate = today.trim();
  const set = new Set(Array.isArray(dates) ? dates.filter((d) => typeof d === 'string') : []);

  let streak = 0;
  let step = 1;
  while (true) {
    const prev = shiftDateUtc(baseDate, -step);
    if (!prev || !set.has(prev)) break;
    streak += 1;
    step += 1;
  }

  return streak + (todayActive ? 1 : 0);
}

export function pickMemoryLine({
  streakDays = 0,
  yesterday = null,
  today = '',
  lastMemoryDate = '',
  roll = Math.random(),
} = {}) {
  if (!today || lastMemoryDate === today) return null;
  if (typeof roll !== 'number' || !Number.isFinite(roll) || roll >= 0.35) return null;

  const days = Number(streakDays || 0);
  if (Number.isFinite(days) && days >= 3) {
    return `${Math.floor(days)}-day streak going`;
  }

  if (yesterday && typeof yesterday === 'object') {
    if (Number(yesterday.edits || 0) >= 40 || Number(yesterday.tasks || 0) >= 8) {
      return 'big session yesterday';
    }
    const top = topFiles(yesterday, 1);
    if (top.length > 0) {
      const raw = String(top[0][0] || '').trim();
      const base = raw.split(/[\\/]/).pop() || '';
      if (base && base.length <= 24) {
        return `back to ${base}?`;
      }
    }
  }

  return null;
}

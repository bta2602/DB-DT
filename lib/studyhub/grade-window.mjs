import { campusDate } from './lesson-rules.mjs';

const day = 86400000;

// An academic week starts Monday at 00:00 in the campus time zone.
export function isHistoricalGradeDate(date, now = Date.now()) {
  if (!date) return false;
  const today = new Date(campusDate(now) + 'T00:00:00Z');
  const previousMonday = new Date(today.getTime() - (((today.getUTCDay() + 6) % 7) + 7) * day);
  return date < previousMonday.toISOString().slice(0, 10);
}

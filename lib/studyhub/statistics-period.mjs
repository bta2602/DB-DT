import { campusDate, lessonPeriod } from './lesson-rules.mjs';

export function offsetDay(day, delta) {
  const stamp = Date.parse(day + 'T00:00:00Z') + delta * 86400000;
  return new Date(stamp).toISOString().slice(0, 10);
}

export function statisticsPeriod(range = 'term', now = Date.now()) {
  const today = campusDate(now);
  const { academicYear, semester } = lessonPeriod(today);
  const termStart = semester === 1 ? academicYear + '-09-01' : academicYear + 1 + '-01-01';
  const termEnd = semester === 1 ? academicYear + '-12-31' : academicYear + 1 + '-08-31';
  const days = range === '7d' ? 7 : range === '28d' ? 28 : 0;
  const start = days ? [termStart, offsetDay(today, 1 - days)].sort()[1] : termStart;
  const end = days ? today : termEnd;
  return { today, academicYear, semester, start, end, range: days ? range : 'term' };
}

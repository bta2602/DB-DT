/** Convert a day-first typed date to the campus calendar format; preserve ISO input. */
export function parseDayFirstDate(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  const local = /^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/.exec(value);
  return local
    ? local[4] + '-' + local[3].padStart(2, '0') + '-' + local[1].padStart(2, '0')
    : value;
}

/** Calendar dates are independent of the browser timezone. */
export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

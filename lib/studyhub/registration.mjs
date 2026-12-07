import { campusDate } from './lesson-rules.mjs';

/** Dates from an HTML date input are calendar dates, independent of browser timezone. */
export function validBirthDate(value, today = campusDate()) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000') ||
    value > today
  )
    return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

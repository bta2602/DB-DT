import { campusDate } from './lesson-rules.mjs';
import { isCalendarDate } from './calendar-date.mjs';

export { parseDayFirstDate as birthDateValue } from './calendar-date.mjs';

export function validBirthDate(value, today = campusDate()) {
  return isCalendarDate(value) && value <= today;
}

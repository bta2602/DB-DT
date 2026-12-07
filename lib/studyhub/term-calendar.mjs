// Calendar overrides follow the enrolment year, so historical terms keep their original course.
export const calendarKey = ({ academicYear, semester }) => `calendar:${academicYear}:${semester}`;

export function groupCalendarKey(period, group) {
  const course = period.academicYear - Number(group.intake_year) + 1;
  if (!group.intake_year || !['school', 'college'].includes(group.admission_track))
    return calendarKey(period);
  return calendarKey(period) + ':course:' + course + ':' + group.admission_track;
}

export function readGroupCalendarSetting(db, period) {
  return db
    .prepare(
      `SELECT value FROM studyhub_settings WHERE key=? OR key=(
      SELECT ? || ':course:' || CAST(?-intake_year+1 AS TEXT) || ':' || admission_track
      FROM school_groups WHERE id=?)
    ORDER BY length(key) DESC LIMIT 1`,
    )
    .get(calendarKey(period), calendarKey(period), period.academicYear, period.groupId);
}

export function teachingDay(calendar, day) {
  return (
    !calendar.daysOff.includes(day) && calendar.weeks.some((w) => w.start <= day && day <= w.end)
  );
}

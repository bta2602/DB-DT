import { readSemesterJournal } from './semester-journal.mjs';

export function ratingChanges(period, journal, saved) {
  const byStudent = new Map(saved.map((row) => [row.student_id, row]));
  const changes = [];
  const hundredths = (score) => (score == null ? null : Math.round(score * 100));
  for (const { studentId, marks } of journal.students) {
    const old = byStudent.get(studentId);
    if (!old) continue;
    const r1 = hundredths(marks.r1),
      r2 = hundredths(marks.r2);
    if (r1 !== old.r1 || r2 !== old.r2) changes.push({ ...period, studentId, r1, r2 });
  }
  return changes;
}

// Called inside the same transaction as the grade, attendance or schedule edit.
export async function refreshPublishedRatings(db, groupId, subjectId, studentId = null) {
  const saved = await db
    .prepare(
      `SELECT student_id,academic_year,semester,r1,r2 FROM school_period_marks
    WHERE group_id=? AND subject_id=? AND (rk1 IS NOT NULL OR rk2 IS NOT NULL OR r1 IS NOT NULL OR r2 IS NOT NULL)
    ${studentId ? 'AND student_id=?' : ''}`,
    )
    .all(groupId, subjectId, ...(studentId ? [studentId] : []));
  const periods = new Map();
  for (const row of saved) {
    const key = row.academic_year + '/' + row.semester;
    if (!periods.has(key)) periods.set(key, []);
    periods.get(key).push(row);
  }
  for (const rows of periods.values()) {
    const period = {
      groupId,
      subjectId,
      academicYear: rows[0].academic_year,
      semester: rows[0].semester,
    };
    const journal = await readSemesterJournal(db, period, null, studentId);
    for (const row of ratingChanges(period, journal, rows)) {
      await db
        .prepare(
          `UPDATE school_period_marks SET r1=?,r2=?,version=version+1
        WHERE group_id=? AND subject_id=? AND student_id=? AND academic_year=? AND semester=?`,
        )
        .run(
          row.r1,
          row.r2,
          groupId,
          subjectId,
          row.studentId,
          period.academicYear,
          period.semester,
        );
    }
  }
}

// Read the same group calendar, roster and reviewed work that feed the semester journal.
export async function auditJournal(client) {
  const {
    rows: [bookings],
  } = await client.query(`
    WITH slots AS (SELECT * FROM school_lessons WHERE academic_year=2026 AND semester=1
      AND kind<>'srsp' AND status='scheduled' AND archived_at IS NULL)
    SELECT
      (SELECT count(*) FROM (SELECT teacher_id,starts_at FROM slots GROUP BY 1,2 HAVING count(*)>1)x) AS teacher_overlaps,
      (SELECT count(*) FROM (SELECT group_id,starts_at FROM slots GROUP BY 1,2 HAVING count(*)>1)x) AS group_overlaps,
      (SELECT count(*) FROM (SELECT room_id,starts_at FROM slots GROUP BY 1,2 HAVING count(*)>1)x) AS room_overlaps
  `);
  const {
    rows: [journal],
  } = await client.query(`
    WITH plan AS MATERIALIZED (
      SELECT group_id,subject_id FROM school_group_subjects WHERE academic_year=2026 AND semester=1
    ), calendar AS MATERIALIZED (
      SELECT g.id AS group_id,w.n::int week,(w.value->>'start')::date starts,(w.value->>'end')::date ends
      FROM school_groups g JOIN studyhub_settings base ON base.key='calendar:2026:1'
      LEFT JOIN studyhub_settings scoped ON scoped.key='calendar:2026:1:course:'||(2027-g.intake_year)||':'||g.admission_track
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(scoped.value,base.value)::jsonb->'weeks')
        WITH ORDINALITY AS w(value,n)
    ), lessons AS MATERIALIZED (
      SELECT l.id,l.group_id,l.subject_id,l.kind,l.teacher_id,l.room_id,l.slot_id,l.practice_id,c.week,
        l.starts_at,l.ends_at,base.kind AS practice_kind,base.group_id AS practice_group,base.subject_id AS practice_subject
      FROM school_lessons l LEFT JOIN school_lessons base ON base.id=l.practice_id
      LEFT JOIN calendar c ON c.group_id=l.group_id AND
        (coalesce(base.starts_at,l.starts_at)::timestamptz AT TIME ZONE 'Asia/Almaty')::date BETWEEN c.starts AND c.ends
      WHERE l.academic_year=2026 AND l.semester=1 AND l.status='scheduled' AND l.archived_at IS NULL
    ), expected AS MATERIALIZED (
      SELECT p.group_id,p.subject_id,w.week,k.kind,count(l.id) count
      FROM plan p CROSS JOIN generate_series(1,14) w(week)
      CROSS JOIN (VALUES ('lecture'),('practice'),('srsp')) k(kind)
      LEFT JOIN lessons l USING (group_id,subject_id,week,kind)
      GROUP BY p.group_id,p.subject_id,w.week,k.kind
    ), reviewed AS MATERIALIZED (
      SELECT a.lesson_id,s.student_id,round(avg(s.grade),2) AS grade
      FROM school_submissions s JOIN school_assignments a ON a.id=s.assignment_id
      WHERE s.status='reviewed' AND s.grade IS NOT NULL GROUP BY a.lesson_id,s.student_id
    ), marks AS MATERIALIZED (
      SELECT l.group_id,l.subject_id,l.week,u.id student_id,
        coalesce(r.grade,CASE WHEN g.status='graded' THEN g.grade END) numeric_grade,
        (r.grade IS NOT NULL OR (g.status='graded' AND g.grade IS NOT NULL) OR g.status IN ('absent','not_required')) IS TRUE AS filled
      FROM lessons l JOIN auth_users u ON u.group_id=l.group_id AND u.role='student'
      LEFT JOIN school_grades g ON g.student_id=u.id AND g.lesson_id=l.id
      LEFT JOIN reviewed r ON r.student_id=u.id AND r.lesson_id=l.id
    ), roster AS MATERIALIZED (
      SELECT u.id student_id,p.group_id,p.subject_id FROM auth_users u JOIN plan p ON p.group_id=u.group_id WHERE u.role='student'
    ), totals AS MATERIALIZED (
      SELECT student_id,subject_id,count(*) FILTER (WHERE numeric_grade IS NOT NULL) AS numeric_grades
      FROM marks WHERE week BETWEEN 1 AND 14 GROUP BY student_id,subject_id
    )
    SELECT
      (SELECT count(*) FROM auth_users) AS accounts,
      (SELECT count(*) FROM auth_users WHERE role='student' AND group_id IS NULL) AS awaiting_group,
      (SELECT count(DISTINCT student_id) FROM roster) AS enrolled_students,
      (SELECT count(DISTINCT group_id) FROM plan) AS groups,
      (SELECT count(*) FROM plan) AS offerings,
      (SELECT count(*) FROM expected WHERE count=0) AS missing_lesson_cells,
      (SELECT coalesce(sum(count-1),0) FROM expected WHERE count>1) AS duplicate_lesson_cells,
      (SELECT count(*) FROM roster)*42 AS expected_student_cells,
      (SELECT count(*) FROM marks WHERE week BETWEEN 1 AND 14 AND filled) AS filled_student_cells,
      (SELECT count(*) FROM marks WHERE week BETWEEN 1 AND 14 AND NOT filled) AS empty_marks_on_existing_lessons,
      (SELECT count(*) FROM roster LEFT JOIN totals USING(student_id,subject_id) WHERE coalesce(numeric_grades,0)=0) AS courses_without_average,
      (SELECT count(*) FROM marks WHERE week=15 AND filled) AS week_15_marks,
      (SELECT count(*) FROM roster r LEFT JOIN school_period_marks p ON (r.group_id,r.subject_id,r.student_id)=(p.group_id,p.subject_id,p.student_id)
        AND p.academic_year=2026 AND p.semester=1 WHERE p.rk1 IS NULL OR p.r1 IS NULL) AS missing_first_ratings,
      (SELECT count(*) FROM (SELECT group_id,subject_id,student_id,avg(numeric_grade) mean
        FROM marks WHERE week BETWEEN 1 AND 7 GROUP BY 1,2,3) m
        JOIN school_period_marks p USING(group_id,subject_id,student_id)
        WHERE p.academic_year=2026 AND p.semester=1 AND
        p.r1 IS DISTINCT FROM (round((m.mean+p.rk1::numeric/100)/2,2)*100)::int) AS rating_mismatches,
      (SELECT count(*) FROM school_grades g JOIN lessons l ON l.id=g.lesson_id
        WHERE g.status IN ('graded','not_required') AND EXISTS
        (SELECT 1 FROM school_assignments a WHERE a.lesson_id=l.id)) AS manual_assignment_marks,
      (SELECT count(*) FROM school_period_marks WHERE academic_year=2026 AND semester=1 AND
        (rk2 IS NOT NULL OR r2 IS NOT NULL OR exam_score IS NOT NULL)) AS excluded_final_marks,
      (SELECT count(*) FROM lessons WHERE kind='srsp' AND (practice_kind IS DISTINCT FROM 'practice' OR
        practice_group IS DISTINCT FROM group_id OR practice_subject IS DISTINCT FROM subject_id OR
        room_id IS NOT NULL OR starts_at IS NOT NULL OR slot_id IS NOT NULL)) AS invalid_srsp,
      (SELECT count(*) FROM lessons WHERE week IS NULL OR NOT EXISTS (SELECT 1 FROM plan p
        WHERE (p.group_id,p.subject_id)=(lessons.group_id,lessons.subject_id))) AS off_plan_lessons,
      (SELECT count(*) FROM school_assignments a LEFT JOIN school_lessons l ON l.id=a.lesson_id
        WHERE l.id IS NULL OR (a.group_id,a.teacher_id,a.subject_id) IS DISTINCT FROM (l.group_id,l.teacher_id,l.subject_id)) AS unlinked_assignments
  `);
  const {
    rows: [history],
  } = await client.query(`
    WITH expected AS (
      SELECT u.id student_id,c.id course_id FROM school_archived_courses c
      JOIN auth_users u ON u.group_id=c.group_id AND u.role='student'
    ) SELECT count(*) AS archived_expected,
      count(*) FILTER(WHERE r.student_id IS NULL OR r.current_score IS NULL OR r.r1 IS NULL OR r.r2 IS NULL OR r.exam_score IS NULL) AS archive_missing,
      (SELECT count(*) FROM school_archived_results r WHERE NOT EXISTS (
        SELECT 1 FROM expected e WHERE (e.course_id,e.student_id)=(r.course_id,r.student_id))) AS archive_unassigned
    FROM expected e LEFT JOIN school_archived_results r USING(student_id,course_id)
  `);
  return Object.fromEntries(
    Object.entries({ ...journal, ...history, ...bookings }).map(([k, v]) => [k, Number(v)]),
  );
}

export function verifyAudit(report) {
  for (const key of ['teacher_overlaps', 'group_overlaps', 'room_overlaps'])
    if (report[key] !== 0) throw new Error('Timetable conflict: ' + key);
  for (const key of [
    'missing_lesson_cells',
    'duplicate_lesson_cells',
    'empty_marks_on_existing_lessons',
    'courses_without_average',
    'week_15_marks',
    'missing_first_ratings',
    'rating_mismatches',
    'manual_assignment_marks',
    'excluded_final_marks',
    'invalid_srsp',
    'off_plan_lessons',
    'unlinked_assignments',
    'archive_missing',
    'archive_unassigned',
  ]) {
    if (report[key] !== 0) throw new Error(`Journal check failed: ${key}=${report[key]}`);
  }
  if (
    !report.offerings ||
    !report.enrolled_students ||
    report.filled_student_cells !== report.expected_student_cells
  )
    throw new Error('Journal cell total differs from the enrolment plan');
}

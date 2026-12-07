-- StudyHUB 2026/27 release data. Fill completed lessons for seeded students only.
-- The journal uses reviewed work in preference to a raw lesson grade.
WITH eligible_lessons AS MATERIALIZED (
  SELECT l.id, l.group_id
  FROM school_lessons l
  LEFT JOIN school_lessons practice ON practice.id = l.practice_id
  WHERE l.academic_year = 2026 AND l.semester = 1
    AND l.status = 'scheduled' AND l.archived_at IS NULL
    AND (coalesce(practice.ends_at,l.ends_at)::timestamptz AT TIME ZONE 'Asia/Almaty')::date
      < (now() AT TIME ZONE 'Asia/Almaty')::date
    AND EXISTS (SELECT 1 FROM studyhub_settings WHERE key = 'aiu_journal_2026')
), reviewed AS MATERIALIZED (
  SELECT DISTINCT a.lesson_id, s.student_id
  FROM school_assignments a
  JOIN school_submissions s ON s.assignment_id = a.id
  WHERE s.status = 'reviewed' AND s.grade IS NOT NULL
), filled AS (
  INSERT INTO school_grades(lesson_id, student_id, status, grade)
  SELECT l.id, u.id,
    CASE WHEN a.status = 'absent' THEN 'absent' ELSE 'graded' END,
    CASE WHEN a.status = 'absent' THEN NULL
      ELSE 50 + (('x' || substr(md5(l.id || '/' || u.id), 1, 7))::bit(28)::int % 46)
    END
  FROM eligible_lessons l
  JOIN auth_users u ON u.group_id = l.group_id AND u.role = 'student'
  LEFT JOIN school_grades g ON g.lesson_id = l.id AND g.student_id = u.id
  LEFT JOIN school_attendance a ON a.lesson_id = l.id AND a.student_id = u.id
  LEFT JOIN reviewed r ON r.lesson_id = l.id AND r.student_id = u.id
  WHERE (a.status = 'absent' OR NOT EXISTS (
    SELECT 1 FROM school_assignments assignment WHERE assignment.lesson_id = l.id
  ))
    AND u.id ~ '^(aiu-student-(ds|fin|geo|gd)-[1-4]-[0-9]{2}|x[12]-aiu-group-(ds|fin|geo|gd)-[1-4]-[0-9]+|u26-[0-9a-z]+)$'
    AND (g.status IS NULL OR g.status = 'unmarked') AND r.student_id IS NULL
  ON CONFLICT (lesson_id, student_id) DO UPDATE SET
    grade = excluded.grade, status = excluded.status, version = school_grades.version + 1
  WHERE school_grades.status = 'unmarked'
  RETURNING status
)
SELECT count(*)::int AS filled,
  count(*) FILTER (WHERE status = 'graded')::int AS grades,
  count(*) FILTER (WHERE status = 'absent')::int AS absences
FROM filled;

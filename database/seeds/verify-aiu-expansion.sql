-- Calculate R1 from the same three control types as the semester journal.
WITH scores AS (
  SELECT l.group_id,l.subject_id,g.student_id,g.grade FROM completed_controls l
  JOIN school_grades g ON g.lesson_id=l.id WHERE l.completed<'2026-10-19T00:00:00+05:00'
  UNION ALL
  SELECT w.group_id,w.subject_id,s.student_id,s.grade FROM expanded_work w
  JOIN school_submissions s ON s.assignment_id=w.id WHERE w.week<=7
), rating AS (
  SELECT group_id,subject_id,student_id,
    55+mod(hashtextextended(student_id||subject_id,68)&2147483647,43)::int rk,
    avg(grade) mean FROM scores GROUP BY 1,2,3
)
INSERT INTO school_period_marks(group_id,subject_id,student_id,academic_year,semester,rk1,r1)
SELECT group_id,subject_id,student_id,2026,1,rk*100,round(50*(rk+mean))::int FROM rating;

DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1 FROM completed_controls l JOIN expanded_people u ON u.group_id=l.group_id
    LEFT JOIN school_grades g ON g.student_id=u.id AND g.lesson_id=l.id AND g.status='graded'
    LEFT JOIN expanded_work w ON w.lesson_id=l.id
    LEFT JOIN school_submissions s ON s.student_id=u.id AND s.assignment_id=w.id AND s.status='reviewed'
    WHERE (g.grade IS NULL)=(s.grade IS NULL)
  ) THEN RAISE EXCEPTION 'Missing or duplicate mark on a completed control'; END IF;
  IF EXISTS (
    SELECT u.id FROM expanded_people u LEFT JOIN school_period_marks m ON m.student_id=u.id AND m.r1 IS NOT NULL
    WHERE u.role='student' GROUP BY u.id HAVING count(m.r1)<>4
  ) THEN RAISE EXCEPTION 'Missing R1 for a student or subject'; END IF;
  IF EXISTS (
    SELECT 1 FROM expanded_groups e JOIN school_groups g ON g.id=e.id
    WHERE g.name<>e.name OR g.intake_year<>e.year OR g.admission_track<>e.track OR
      (SELECT count(*) FROM expanded_work w WHERE w.group_id=e.id)<>60 OR
      (SELECT count(*) FROM expanded_lessons l WHERE l.group_id=e.id)<>180
  ) THEN RAISE EXCEPTION 'Unexpected group or incomplete teaching term'; END IF;
  IF EXISTS (
    SELECT 1 FROM expanded_lessons s LEFT JOIN expanded_lessons p ON p.id=s.practice_id
    WHERE s.kind='srsp' AND (s.room_id IS NOT NULL OR s.starts_at IS NOT NULL OR s.ends_at IS NOT NULL OR
      s.slot_id IS NOT NULL OR p.kind IS DISTINCT FROM 'practice' OR p.group_id<>s.group_id OR p.subject_id<>s.subject_id)
  ) THEN RAISE EXCEPTION 'Invalid SRSP practice link'; END IF;
  IF EXISTS (
    SELECT 1 FROM expanded_lessons l JOIN school_rooms r ON r.id=l.room_id
    WHERE r.capacity<(SELECT count(*) FROM expanded_people u WHERE u.group_id=l.group_id)
  ) THEN RAISE EXCEPTION 'Room capacity insufficient'; END IF;
END;
$verify$;

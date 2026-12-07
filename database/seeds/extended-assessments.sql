-- Only new teaching allocations and newly enrolled students receive historical marks.
CREATE TEMP TABLE cohort_controls ON COMMIT DROP AS
SELECT l.id,l.group_id,l.subject_id,l.kind,coalesce(l.ends_at,p.ends_at)::timestamptz AS finished,
       n.id IS NOT NULL AS new_lesson
FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
LEFT JOIN term_lessons n ON n.id=l.id
WHERE l.status='scheduled' AND l.archived_at IS NULL AND l.academic_year=2026 AND l.semester=1
AND (n.id IS NOT NULL OR (l.id ~ '^(x[12]-)?aiu26-' AND EXISTS
  (SELECT 1 FROM term_people u WHERE u.group_id=l.group_id)))
AND coalesce(l.ends_at,p.ends_at)::timestamptz<='2026-12-05T23:59:59+05:00';
CREATE INDEX ON cohort_controls(id);

CREATE TEMP TABLE cohort_scores ON COMMIT DROP AS
SELECT c.id lesson_id, u.id student_id, c.group_id,c.subject_id,c.kind,c.finished,a.id assignment_id,
   (54 + ((hashtextextended(u.id||c.subject_id,41)&2147483647)%29)
       + ((hashtextextended(c.id||u.id,27)&2147483647)%18))::int AS score
FROM cohort_controls c JOIN auth_users u ON u.group_id=c.group_id AND u.role='student'
LEFT JOIN school_assignments a ON a.lesson_id=c.id
WHERE c.new_lesson OR EXISTS(SELECT 1 FROM term_people n WHERE n.id=u.id);
CREATE UNIQUE INDEX ON cohort_scores(lesson_id,student_id);
ANALYZE cohort_scores;

INSERT INTO school_attendance(lesson_id,student_id,status)
SELECT lesson_id,student_id,CASE WHEN (hashtextextended(lesson_id||student_id,9)&2147483647)%41=0
  THEN 'late' ELSE 'present' END FROM cohort_scores WHERE kind<>'srsp';
INSERT INTO school_grades(lesson_id,student_id,status,grade)
SELECT lesson_id,student_id,'graded',score FROM cohort_scores WHERE assignment_id IS NULL;

CREATE TEMP TABLE cohort_deliveries ON COMMIT DROP AS
SELECT 'r'||substr(md5(s.assignment_id||'/'||s.student_id),1,22) id, s.assignment_id,s.student_id,s.score,
  to_char(s.finished AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') submitted_at,
  convert_to(a.title||chr(10)||coalesce(v.answer,t.answer),'UTF8') AS body
FROM cohort_scores s JOIN school_assignments a ON a.id=s.assignment_id
LEFT JOIN term_work t ON t.id=a.id
LEFT JOIN prior_solutions v ON v.assignment_id=a.id AND v.student_id=s.student_id;
INSERT INTO school_files(id,name,mime_type,contents,bytes)
SELECT 'f'||id,'Отчёт.txt','text/plain',body,octet_length(body) FROM cohort_deliveries;
INSERT INTO school_submissions(id,assignment_id,student_id,file_id,status,submitted_at,grade)
SELECT id,assignment_id,student_id,'f'||id,'reviewed',submitted_at,score FROM cohort_deliveries;

WITH first_period AS (
  SELECT group_id,subject_id,student_id,avg(score) mean,
  55+((hashtextextended(student_id||subject_id,68)&2147483647)%43)::int rk
  FROM cohort_scores WHERE finished<'2026-10-19T00:00:00+05:00' GROUP BY 1,2,3
)
INSERT INTO school_period_marks(group_id,subject_id,student_id,academic_year,semester,rk1,r1)
SELECT group_id,subject_id,student_id,2026,1,rk*100,round(50*(rk+mean))::int FROM first_period;

DO $verify$
BEGIN
  IF EXISTS(SELECT 1 FROM cohort_scores e
    LEFT JOIN school_grades g ON g.lesson_id=e.lesson_id AND g.student_id=e.student_id
    LEFT JOIN school_submissions s ON s.assignment_id=e.assignment_id AND s.student_id=e.student_id
    WHERE (g.grade IS NULL)=(s.grade IS NULL) OR coalesce(g.grade,s.grade)<>e.score)
    THEN RAISE EXCEPTION 'A completed class needs exactly one mark'; END IF;
  IF EXISTS(SELECT 1 FROM term_lessons n JOIN school_lessons l ON n.kind<>'srsp'
    AND l.status='scheduled' AND l.archived_at IS NULL AND l.id<>n.id
    AND l.starts_at<n.ends_at AND l.ends_at>n.starts_at
    AND (l.group_id=n.group_id OR l.teacher_id=n.teacher_id OR l.room_id=n.room_id))
    THEN RAISE EXCEPTION 'Overlapping timetables'; END IF;
  IF EXISTS(SELECT 1 FROM term_groups g LEFT JOIN school_group_subjects c
    ON c.group_id=g.id AND c.academic_year=2026 AND c.semester=1 GROUP BY g.id HAVING count(c.subject_id)<>8)
    THEN RAISE EXCEPTION 'Incomplete curriculum'; END IF;
END;
$verify$;

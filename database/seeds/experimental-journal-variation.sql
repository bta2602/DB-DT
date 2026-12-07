-- Project the existing 2026 demonstration journal. No synthetic students, classes,
-- files or work are added. The dry run and the transaction use this same plan.
WITH students AS MATERIALIZED (
  SELECT id,group_id,(hashtextextended(id,71)&2147483647)%100 AS standing,
    (hashtextextended(id,72)&2147483647)%100 AS regularity
  FROM auth_users WHERE role='student' AND email LIKE '%@studyhub.test' AND group_id=ANY($3::text[])
    AND id ~ '^(aiu-student-(ds|fin|geo|gd)-[1-4]-[0-9]{2}|x[12]-aiu-group-(ds|fin|geo|gd)-[1-4]-[0-9]+|u26-[0-9a-z]+)$'
), lessons AS MATERIALIZED (
  SELECT l.id,l.group_id,l.subject_id,l.teacher_id,l.kind,l.attendance_version,
    (coalesce(l.ends_at,p.ends_at)::timestamptz AT TIME ZONE 'Asia/Almaty')::date AS day,
    l.version=1 AND (p.id IS NULL OR (p.archived_at IS NULL AND p.status='scheduled' AND p.version=1)) AS seeded
  FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
  WHERE l.status='scheduled' AND l.archived_at IS NULL AND l.academic_year=2026 AND l.semester=1
    AND l.group_id=ANY($3::text[])
    AND coalesce(l.ends_at,p.ends_at)::timestamptz <= LEAST(now(),'2026-12-05 23:59:59+05'::timestamptz)
    AND l.id ~ '^((x[12]-)?aiu26-w[0-9]{2}-[0-9]{3}-(practice(-srsp)?|lecture)|w[0-9a-z]+-[1-9a-f][lps])$'
), records AS (
  SELECT l.*,u.id student_id,u.standing,u.regularity,g.status grade_status,g.version grade_version,
    v.status visit,s.id submission,s.version work_version,s.status work_status,s.comment,s.file_id,a.id assignment,
    g.grade AS direct_score,s.grade AS review_score,coalesce(s.grade,g.grade) score,
    l.id LIKE 'aiu26-%' AND u.id LIKE 'aiu-student-%' AS original,
    l.id LIKE 'x_-aiu26-%' AND u.id LIKE 'x_-aiu-group-%' AS wave,
    (hashtextextended(u.id||l.subject_id,41)&2147483647) AS subject_seed,
    (hashtextextended(l.id||u.id,27)&2147483647)%18 AS lesson_seed,
    (hashtextextended(u.id||l.day::text,73)&2147483647)%1000 AS day_roll,
    (hashtextextended(u.id||l.id,74)&2147483647)%1000 AS class_roll,
    (hashtextextended(u.id||l.subject_id,75)&2147483647)%9 AS affinity,
    count(a.id) OVER(PARTITION BY l.id,u.id) AS assignments
  FROM lessons l JOIN students u ON u.group_id=l.group_id
  LEFT JOIN school_grades g ON g.lesson_id=l.id AND g.student_id=u.id
  LEFT JOIN school_attendance v ON v.lesson_id=l.id AND v.student_id=u.id
  LEFT JOIN school_assignments a ON a.lesson_id=l.id
  LEFT JOIN school_submissions s ON s.assignment_id=a.id AND s.student_id=u.id
), source AS (
  SELECT r.*,
    -- The first roster used FNV for attendance and marks. Its exceptions are computed by
    -- the caller. Later expansions used these two PostgreSQL fingerprints.
    CASE WHEN kind='srsp' THEN visit IS NULL
      WHEN original THEN visit IN ('present','late') AND NOT ((id||'/'||student_id)=ANY($1::text[]))
      WHEN wave THEN visit=CASE WHEN (hashtextextended(id||student_id,812)&2147483647)%47=0 THEN 'late' ELSE 'present' END
      ELSE visit=CASE WHEN (hashtextextended(id||student_id,9)&2147483647)%41=0 THEN 'late' ELSE 'present' END END AS seeded_visit,
    CASE WHEN assignment IS NULL THEN grade_status='graded' AND grade_version=1
      AND CASE WHEN original THEN kind IN ('lecture','practice') AND visit IS NOT NULL
        AND NOT ((id||'/'||student_id)=ANY($1::text[]))
        ELSE direct_score=CASE WHEN wave THEN 55+subject_seed%28+lesson_seed ELSE 54+subject_seed%29+lesson_seed END END
    ELSE submission='r'||substr(md5(assignment||'/'||student_id),1,22)
      AND file_id='f'||submission AND work_version=1 AND work_status='reviewed'
      AND coalesce(comment,'')='' AND grade_status IS NULL AND review_score=54+subject_seed%29+lesson_seed
    END AS seeded_mark
  FROM records r
), scenarios AS (
  SELECT s.*,
    -- A missed day can affect several classes. Individual courses and students
    -- vary. Reviewed take-home work keeps its original attendance and grade if
    -- it carries feedback, and never receives a second classroom mark.
    CASE WHEN kind='srsp' OR assignment IS NOT NULL THEN visit
      WHEN (hashtextextended(student_id||date_trunc('week',day::timestamp)::date::text,76)&2147483647)%100<2 THEN 'excused'
      WHEN day_roll<CASE WHEN regularity<12 THEN 132 WHEN regularity<35 THEN 75 ELSE 29 END
        OR class_roll<CASE WHEN kind='lecture' THEN 27 ELSE 14 END THEN 'absent'
      WHEN class_roll BETWEEN 181 AND 199 THEN 'late' ELSE visit END AS planned_visit,
    -- Some lectures are deliberately unassessed for the entire class. A small
    -- share of other individual controls also carry the journal's “н.п.” mark.
    assignment IS NULL AND ((kind='lecture' AND (hashtextextended(id||teacher_id,77)&2147483647)%100<2)
      OR (hashtextextended(student_id||id,78)&2147483647)%200=0) AS unassessed,
    CASE WHEN standing<13 THEN -(11+affinity+class_roll%10)
         WHEN standing>89 THEN 3+affinity
         WHEN class_roll BETWEEN 250 AND 279 THEN -(8+affinity)
         ELSE 0 END AS adjustment,
    seeded AND attendance_version=1 AND seeded_visit AND seeded_mark AND assignments<=1
      AND NOT EXISTS (SELECT 1 FROM school_grade_permissions p WHERE p.student_id=s.student_id
        AND p.group_id=s.group_id AND p.subject_id=s.subject_id) AS eligible
  FROM source s
), planned AS MATERIALIZED (
  SELECT s.*,
    CASE WHEN eligible THEN planned_visit ELSE visit END AS new_visit,
    CASE WHEN eligible AND planned_visit IN ('absent','excused') THEN 'absent'
         WHEN eligible AND unassessed THEN 'not_required' ELSE grade_status END AS new_status,
    CASE WHEN eligible AND (planned_visit IN ('absent','excused') OR unassessed) THEN NULL
         WHEN eligible THEN greatest(22,least(100,score+adjustment)) ELSE score END AS new_score
  FROM scenarios s
), first_period AS (
  SELECT group_id,subject_id,student_id,avg(score) old_mean,avg(new_score) new_mean
  FROM planned WHERE day < $2::date GROUP BY group_id,subject_id,student_id
  HAVING bool_or(new_score IS DISTINCT FROM score) AND bool_and(assignments<=1 AND score IS NOT NULL)
), ratings AS (
  SELECT p.*,m.r1,round((m.rk1+100*p.new_mean)/2)::int AS new_rating
  FROM first_period p JOIN school_period_marks m USING(group_id,subject_id,student_id)
  WHERE m.academic_year=2026 AND m.semester=1 AND m.version=1 AND m.rk1 IS NOT NULL AND m.rk2 IS NULL
    AND m.exam_score IS NULL AND p.new_mean IS NOT NULL
    AND abs(m.r1-round((m.rk1+100*p.old_mean)/2))<=1
)
SELECT 'visit' AS record,id,student_id,subject_id,visit AS old_status,new_visit AS status,NULL::int AS old_score,NULL::int AS score
FROM planned WHERE new_visit IS DISTINCT FROM visit
UNION ALL SELECT 'grade',id,student_id,subject_id,grade_status,new_status,score,new_score FROM planned
WHERE assignment IS NULL AND (new_status IS DISTINCT FROM grade_status OR new_score IS DISTINCT FROM score)
UNION ALL SELECT 'work',submission,student_id,subject_id,work_status,work_status,score,new_score FROM planned
WHERE assignment IS NOT NULL AND new_score IS DISTINCT FROM score
UNION ALL SELECT 'rating',group_id,student_id,subject_id,NULL,NULL,r1,new_rating FROM ratings WHERE r1<>new_rating

-- Only the 2026 demo semester is eligible. Legacy submissions have a positive
-- fingerprint supplied by the seed runner. The extended cohorts used SQL hashes.
WITH records AS MATERIALIZED (
  SELECT s.id,s.assignment_id,s.student_id,s.file_id,s.grade,s.version,s.comment,s.submitted_at,
    a.teacher_id,a.group_id,a.lesson_id,a.subject_id,a.due_at::timestamptz due,
    (a.steps_json::jsonb->>-1) final_step,coalesce(l.ends_at,p.ends_at)::timestamptz opened,
    m.rk2,m.r2,m.exam_score,
    (hashtextextended(s.student_id,71)&2147483647)%100 standing,
    (hashtextextended(s.student_id,72)&2147483647)%100 regularity,
    (hashtextextended(s.student_id||a.subject_id,75)&2147483647)%9 affinity,
    (hashtextextended(s.student_id||l.id,74)&2147483647)%1000 class_roll,
    54+(hashtextextended(s.student_id||a.subject_id,41)&2147483647)%29+
      (hashtextextended(l.id||s.student_id,27)&2147483647)%18 base,
    legacy.id IS NOT NULL AS legacy,
    (hashtextextended(s.id,104)&2147483647)%1000 state_roll,
    (hashtextextended(s.id,122)&2147483647)%1000 late_roll,
    (hashtextextended(s.id,123)&2147483647)%1000 lag_roll
  FROM school_submissions s JOIN school_assignments a ON a.id=s.assignment_id
  JOIN auth_users u ON u.id=s.student_id AND u.role='student' AND u.group_id=a.group_id
  JOIN school_lessons l ON l.id=a.lesson_id AND l.group_id=a.group_id AND l.subject_id=a.subject_id
    AND l.teacher_id=a.teacher_id
  LEFT JOIN school_lessons p ON p.id=l.practice_id
  JOIN school_files f ON f.id=s.file_id
  LEFT JOIN unnest($1::text[]) legacy(id) ON s.id=legacy.id
  LEFT JOIN school_period_marks m ON m.group_id=a.group_id AND m.subject_id=a.subject_id
    AND m.student_id=s.student_id AND m.academic_year=2026 AND m.semester=1
  WHERE l.academic_year=2026 AND l.semester=1 AND l.status='scheduled' AND l.archived_at IS NULL AND l.version=1
    AND (p.id IS NULL OR (p.status='scheduled' AND p.archived_at IS NULL AND p.version=1))
    AND a.version=1 AND s.status='reviewed' AND s.grade IS NOT NULL AND u.email LIKE '%@studyhub.test'
    AND u.id ~ '^(aiu-student-(ds|fin|geo|gd)-[1-4]-[0-9]{2}|x[12]-aiu-group-(ds|fin|geo|gd)-[1-4]-[0-9]+|u26-[0-9a-z]+)$'
    AND coalesce(l.ends_at,p.ends_at)::timestamptz<=$3::timestamptz
    AND s.submitted_at::timestamptz<=$3::timestamptz
    AND (legacy.id IS NOT NULL OR (s.id='r'||substr(md5(a.id||'/'||u.id),1,22)
      AND s.file_id='f'||s.id AND f.name='Отчёт.txt' AND f.mime_type='text/plain'
      AND substring(f.contents from 1 for octet_length(a.title)+1)=convert_to(a.title||chr(10),'UTF8')
      AND s.submitted_at=coalesce(l.ends_at,p.ends_at) AND s.comment=''))
    AND NOT EXISTS(SELECT 1 FROM school_grade_permissions permissions WHERE permissions.student_id=s.student_id
      AND permissions.group_id=a.group_id AND permissions.subject_id=a.subject_id)
    AND NOT EXISTS(SELECT 1 FROM school_grades other WHERE other.lesson_id=l.id AND other.student_id=s.student_id)
    AND NOT EXISTS(SELECT 1 FROM school_assignments sibling WHERE sibling.lesson_id=l.id AND sibling.id<>a.id)
), eligible AS (
  SELECT r.*,
    opened>=$2::timestamptz AND rk2 IS NULL AND r2 IS NULL AND exam_score IS NULL AS open_period,
    -- Original case feedback contains its actual review timestamp. A shifted
    -- submission must still precede this review, and any frozen first rating.
    least($3::timestamptz - interval '30 minutes',
      CASE WHEN opened<$2::timestamptz THEN $2::timestamptz - interval '30 minutes' END,
      CASE WHEN id LIKE 'aiu-submission-%' THEN
        to_timestamp(substring(comment from 'Проверено ([0-9.]+ [0-9:]+) [(]Астана[)].$'),
          'DD.MM.YYYY HH24:MI') - interval '10 minutes' END) AS latest
  FROM records r
  WHERE legacy OR (version=1 AND grade=base) OR (version=2 AND grade<>base AND grade=greatest(22,least(100,base+
    CASE WHEN standing<13 THEN -(11+affinity+class_roll%10) WHEN standing>89 THEN 3+affinity
         WHEN class_roll BETWEEN 250 AND 279 THEN -(8+affinity) ELSE 0 END)))
), states AS (
  SELECT e.*, CASE
    WHEN open_period AND due>$3::timestamptz AND state_roll<430 THEN 'upcoming'
    WHEN open_period AND due<=$3::timestamptz AND state_roll <
      CASE WHEN regularity<12 THEN 132 WHEN regularity<35 THEN 76 ELSE 38 END THEN 'missing'
    WHEN open_period AND due>$3::timestamptz-interval '5 days' AND state_roll BETWEEN 780 AND 895 THEN 'submitted'
    WHEN open_period AND state_roll BETWEEN 301 AND
      321 + CASE WHEN due>$3::timestamptz-interval '14 days' THEN 40 ELSE 0 END +
      CASE WHEN grade<70 THEN 26 ELSE 0 END THEN 'revision'
    ELSE 'reviewed' END AS action
  FROM eligible e
), dates AS (
  SELECT s.*,CASE
    WHEN late_roll<CASE WHEN regularity<12 THEN 295 WHEN regularity<35 THEN 185 ELSE 102 END
      AND latest>due+interval '25 minutes'
      THEN due + interval '20 minutes'
        + least(interval '90 hours',latest-due-interval '20 minutes')*((lag_roll+1)/1001.0)
    WHEN NOT legacy AND latest>opened THEN opened + (least(due,latest)-opened)*((lag_roll+10)/1020.0)
    ELSE submitted_at::timestamptz END AS sent
  FROM states s
)
SELECT id,file_id,assignment_id,student_id,teacher_id,group_id,action,version,
  to_char(sent AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sent_at,
  CASE WHEN action='revision' THEN CASE lag_roll%3
    WHEN 0 THEN 'Добавьте промежуточные шаги решения и поясните, как вы проверили результат. Загрузите исправленную работу.'
    WHEN 1 THEN 'Поясните вывод своими словами и приложите проверку на примере из задания.'
    ELSE 'Уточните последний пункт задания: «'||left(rtrim(final_step,'.'),300)||'». Затем загрузите новый вариант.' END
    WHEN action='reviewed' THEN comment ELSE '' END AS feedback,
  CASE WHEN action NOT IN ('upcoming','missing') THEN sent>due END AS late
FROM dates WHERE action<>'reviewed'
  OR to_char(sent AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')<>submitted_at

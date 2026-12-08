export async function repairCurrentJournalMarks(db) {
  await db.query(`CREATE TEMP TABLE repair_eligible ON COMMIT DROP AS
 SELECT l.id,l.group_id,l.subject_id,w.n::int week FROM school_lessons l
 JOIN school_groups g ON g.id=l.group_id
 JOIN studyhub_settings b ON b.key='calendar:2026:1'
 LEFT JOIN studyhub_settings c ON c.key='calendar:2026:1:course:'||(2027-g.intake_year)||':'||g.admission_track
 LEFT JOIN school_lessons p ON p.id=l.practice_id
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(c.value,b.value)::jsonb->'weeks') WITH ORDINALITY w(value,n)
 WHERE l.academic_year=2026 AND l.semester=1 AND l.archived_at IS NULL AND l.status='scheduled'
 AND w.n<=14 AND (coalesce(p.starts_at,l.starts_at)::timestamptz AT TIME ZONE 'Asia/Almaty')::date
 BETWEEN (w.value->>'start')::date AND (w.value->>'end')::date`);
  await db.query('CREATE UNIQUE INDEX ON repair_eligible(id)');
  // An assignment-backed cell is graded through its submission, never a second
  // manual mark. Retain existing reviewed work and explicit absence/NP marks.
  await db.query(`CREATE TEMP TABLE repair_submission_fill ON COMMIT DROP AS
    SELECT DISTINCT ON (l.id,u.id) l.id lesson_id,u.id student_id,a.id assignment_id,
      coalesce(s.id,'jr26-work-'||md5(a.id||'/'||u.id)) id,
      coalesce(s.file_id,'jr26-file-'||md5(a.id||'/'||u.id)) file_id,
      s.id IS NULL new_submission,
      coalesce(t.grade,s.grade,50+(('x'||substr(md5(l.id||'/'||u.id),1,7))::bit(28)::int % 46)) grade,
      coalesce(s.submitted_at,a.due_at) submitted_at,
      convert_to('Демонстрационная работа StudyHub: '||a.title||E'\nУчебная запись для заполнения демонстрационного журнала.','UTF8') contents
    FROM repair_eligible l JOIN auth_users u ON u.group_id=l.group_id AND u.role='student'
    JOIN school_assignments a ON a.lesson_id=l.id
    LEFT JOIN school_grades g ON g.lesson_id=l.id AND g.student_id=u.id
    LEFT JOIN repair_transferred_marks t ON t.lesson_id=l.id AND t.student_id=u.id
    LEFT JOIN school_submissions s ON s.assignment_id=a.id AND s.student_id=u.id
    WHERE (g.status IS NULL OR g.status='unmarked') AND NOT EXISTS (
      SELECT 1 FROM school_assignments ar JOIN school_submissions sr ON sr.assignment_id=ar.id
      WHERE ar.lesson_id=l.id AND sr.student_id=u.id AND sr.status='reviewed' AND sr.grade IS NOT NULL)
    ORDER BY l.id,u.id,(s.id IS NOT NULL) DESC,a.id`);
  await db.query(`CREATE TABLE journal_backup_20261207.school_submissions_repaired AS
    SELECT s.* FROM school_submissions s JOIN repair_submission_fill f ON f.id=s.id`);
  await db.query(`INSERT INTO school_files(id,name,mime_type,contents,bytes)
    SELECT file_id,'studyhub-demo-work.txt','text/plain',contents,octet_length(contents)
    FROM repair_submission_fill WHERE new_submission`);
  const reviewed =
    await db.query(`INSERT INTO school_submissions(id,assignment_id,student_id,file_id,status,submitted_at,grade,comment)
    SELECT id,assignment_id,student_id,file_id,'reviewed',submitted_at,grade,
      'Демонстрационная оценка: журнал восстановлен до 14-й недели.' FROM repair_submission_fill
    ON CONFLICT(assignment_id,student_id) DO UPDATE SET status='reviewed',grade=excluded.grade,
      version=school_submissions.version+1`);
  const filled = await db.query(`INSERT INTO school_grades(lesson_id,student_id,status,grade)
 SELECT l.id,u.id,CASE WHEN a.status='absent' THEN 'absent' ELSE 'graded' END,
 CASE WHEN a.status='absent' THEN NULL ELSE 50+(('x'||substr(md5(l.id||'/'||u.id),1,7))::bit(28)::int % 46) END
 FROM repair_eligible l JOIN auth_users u ON u.group_id=l.group_id AND u.role='student'
 LEFT JOIN school_grades g ON g.lesson_id=l.id AND g.student_id=u.id
 LEFT JOIN school_attendance a ON a.lesson_id=l.id AND a.student_id=u.id
 WHERE (g.status IS NULL OR g.status='unmarked') AND NOT EXISTS(
 SELECT 1 FROM school_assignments t WHERE t.lesson_id=l.id)
 ON CONFLICT(lesson_id,student_id) DO UPDATE SET grade=excluded.grade,status=excluded.status,version=school_grades.version+1
 WHERE school_grades.status='unmarked'`);
  await db.query(`INSERT INTO school_attendance(lesson_id,student_id,status)
 SELECT l.id,u.id,CASE WHEN g.status='absent' THEN 'absent' ELSE 'present' END
 FROM repair_eligible l JOIN auth_users u ON u.group_id=l.group_id AND u.role='student'
 JOIN school_lessons base ON base.id=l.id
 LEFT JOIN school_grades g ON g.lesson_id=l.id AND g.student_id=u.id
 WHERE base.kind<>'srsp' ON CONFLICT(lesson_id,student_id) DO NOTHING`);
  const result = await db.query(`WITH reviews AS MATERIALIZED (
 SELECT a.lesson_id,s.student_id,round(avg(s.grade),2) score
 FROM school_assignments a JOIN school_submissions s ON s.assignment_id=a.id
 WHERE s.status='reviewed' AND s.grade IS NOT NULL GROUP BY a.lesson_id,s.student_id
 ), scores AS (
 SELECT l.group_id,l.subject_id,u.id student_id,
 coalesce(r.score,CASE WHEN g.status='graded' THEN g.grade END) score
 FROM repair_eligible l JOIN auth_users u ON u.group_id=l.group_id AND u.role='student'
 LEFT JOIN school_grades g ON g.lesson_id=l.id AND g.student_id=u.id
 LEFT JOIN reviews r ON r.lesson_id=l.id AND r.student_id=u.id WHERE l.week<=7
 ), averages AS (
 SELECT group_id,subject_id,student_id,avg(score) mean FROM scores GROUP BY group_id,subject_id,student_id
 ), computed AS (
 SELECT p.group_id,p.subject_id,p.student_id,round((a.mean+p.rk1::numeric/100)/2,2)*100 r1
 FROM school_period_marks p JOIN averages a USING(group_id,subject_id,student_id)
 WHERE p.academic_year=2026 AND p.semester=1 AND p.rk1 IS NOT NULL
 ) UPDATE school_period_marks p SET r1=c.r1::int,version=p.version+1 FROM computed c
 WHERE (p.group_id,p.subject_id,p.student_id)=(c.group_id,c.subject_id,c.student_id)
 AND p.academic_year=2026 AND p.semester=1 AND p.r1 IS DISTINCT FROM c.r1::int`);
  return { filled: filled.rowCount, reviewed: reviewed.rowCount, updatedRatings: result.rowCount };
}

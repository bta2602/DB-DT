import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeCase } from '../database/seeds/aiu-coursework.mjs';
import pg from 'pg';
import { archivedStudySchema } from '../database/archived-study.mjs';
import { archivedCurricula } from './aiu-archived-curricula.mjs';
import { experimentCalendars, repairTimetable } from './aiu-academic-calendar.mjs';

const args = process.argv.slice(2);
assert(
  args.length === 1 && ['--apply', '--check'].includes(args[0]),
  'Specify exactly --check (rollback) or --apply.',
);
const connection = new URL(process.env.DATABASE_URL);
assert.equal(connection.pathname, '/studyhub_experiment');
assert(
  connection.hostname.endsWith('.neon.tech') &&
    ['verify-full', 'require'].includes(connection.searchParams.get('sslmode')),
);
connection.searchParams.set('sslmode', 'verify-full');
const db = new pg.Client({ connectionString: connection.href, connectionTimeoutMillis: 15_000 });
const query = (sql, args) => db.query(sql, args);
const rows = async (sql, args) => (await query(sql, args)).rows;
const seededStudent = `u.role='student' AND u.email LIKE '%@studyhub.test'
  AND u.id ~ '^(aiu-student-|x[12]-aiu-group-|u26-[[:alnum:]]+$)'`;
const shiftDate = (field) =>
  `to_char((${field}::timestamptz + m.delta * interval '1 day') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const seededSubmission = `((s.id LIKE 'aiu-submission-%' AND s.file_id='aiu-work-file-'||substring(s.id from 16))
  OR (s.id='s-'||s.assignment_id||'-'||s.student_id AND s.file_id='f-'||s.assignment_id||'-'||s.student_id)
  OR (s.id='r'||substr(md5(s.assignment_id||'/'||s.student_id),1,22) AND s.file_id='f'||s.id))`;

// In these two historical windows the original generator always put its review 18 hours
// after the deadline. Check the entire generated prose and file fingerprint before editing it.
async function updateCaseReviewTimes() {
  const candidates =
    await rows(`SELECT s.id,s.student_id,s.file_id,s.comment,a.id AS task,a.subject_id,f.name,
      to_char((a.due_at::timestamptz+interval '18 hours') AT TIME ZONE 'Asia/Almaty','DD.MM.YYYY HH24:MI') stamp
    FROM school_submissions s JOIN school_assignments a ON a.id=s.assignment_id JOIN school_files f ON f.id=s.file_id
    JOIN school_lessons l ON l.id=a.lesson_id JOIN school_lessons b ON b.id=coalesce(l.practice_id,l.id)
    WHERE s.id LIKE 'aiu-submission-%' AND a.version>=2 AND s.status='reviewed' AND
      (left(b.starts_at,10) BETWEEN '2026-09-02' AND '2026-09-19' OR left(b.starts_at,10) BETWEEN '2026-10-27' AND '2026-10-31')
      AND s.comment LIKE '% Проверено % (Астана).' AND s.comment NOT LIKE
        '% Проверено '||to_char((a.due_at::timestamptz+interval '18 hours') AT TIME ZONE 'Asia/Almaty','DD.MM.YYYY HH24:MI')||' (Астана).'`);
  const updates = [];
  for (const r of candidates) {
    const digest = createHash('sha256')
      .update(r.task + '|' + r.student_id)
      .digest('hex')
      .slice(0, 22);
    if (r.id !== 'aiu-submission-' + digest || r.file_id !== 'aiu-work-file-' + digest) continue;
    const parts = /^Неделя-(\d+)-((?:ds|fin|geo|gd)-\d+)-вариант-(\d+)\.(?:txt|zip)$/u.exec(r.name);
    if (!parts || r.subject_id !== 'aiu-subject-' + parts[2]) continue;
    const task = makeCase(parts[2], Number(parts[3]), Number(parts[1]));
    const templates = [
      'Решение подтверждено проверкой. ' + task.check + ' В пояснении верно учтено ограничение.',
      'Основной результат и контрольная проверка верны. Для полного обоснования учтите следующее: ' +
        task.limit,
      'Основной результат принят. Добавьте отдельную проверку: ' +
        task.check +
        ' Укажите также границу применимости.',
    ];
    const prefix = r.comment.replace(
      / Проверено \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} \(Астана\)\.$/u,
      '',
    );
    if (templates.includes(prefix))
      updates.push({ id: r.id, comment: prefix + ' Проверено ' + r.stamp + ' (Астана).' });
  }
  return (
    await query(
      `UPDATE school_submissions s SET comment=c.comment,version=s.version+1
    FROM jsonb_to_recordset($1::jsonb) AS c(id text,comment text) WHERE s.id=c.id`,
      [JSON.stringify(updates)],
    )
  ).rowCount;
}

async function run() {
  await query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  const [target] =
    await rows(`SELECT current_database() AS db,current_setting('neon.project_id',true) project,
    current_setting('neon.branch_id',true) branch,EXISTS(SELECT FROM studyhub_settings WHERE key='aiu_journal_2026') seeded`);
  assert.equal(target.db, 'studyhub_experiment');
  assert.equal(target.project, 'spring-lab-59208673');
  assert.equal(target.branch, process.env.STUDYHUB_REHEARSAL_BRANCH || 'br-gentle-bread-bh2t27bb');
  assert.equal(target.seeded, true);
  await query("SET LOCAL statement_timeout='120s'");
  await query("SET LOCAL lock_timeout='7s'");
  await query("SELECT pg_advisory_xact_lock(hashtext('experiment-academic-history-2026'))");
  await query(
    'LOCK TABLE school_lessons,school_assignments,school_grade_permissions,school_submissions,school_grades,school_attendance,school_work_notifications IN SHARE ROW EXCLUSIVE MODE',
  );
  const lessons = await rows(`WITH scored AS (
    SELECT lesson_id FROM school_attendance
    UNION SELECT lesson_id FROM school_grades WHERE status<>'unmarked'
    UNION SELECT a.lesson_id FROM school_assignments a WHERE a.lesson_id IS NOT NULL
      AND EXISTS(SELECT FROM school_submissions s WHERE s.assignment_id=a.id)
  ), observed AS (
    SELECT DISTINCT coalesce(l.practice_id,l.id) id FROM scored s JOIN school_lessons l ON l.id=s.lesson_id
  )
    SELECT l.id,l.group_id,l.subject_id,l.teacher_id,l.kind,l.room_id,l.slot_id,l.starts_at,g.intake_year,b.building_id,
      s.id IS NOT NULL AS has_records
    FROM school_lessons l JOIN school_groups g ON g.id=l.group_id LEFT JOIN observed s ON s.id=l.id
    JOIN school_room_buildings b ON b.room_id=l.room_id
    WHERE l.kind<>'srsp' AND l.academic_year=2026 AND l.semester=1 AND l.archived_at IS NULL AND l.status='scheduled'`);
  const { changes, corrected, finalWeek } = repairTimetable(lessons);
  for (const [key, cal] of experimentCalendars())
    await query(
      `INSERT INTO studyhub_settings(key,value) VALUES($1,$2)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE studyhub_settings.value<>excluded.value`,
      [key, JSON.stringify(cal)],
    );
  await query(
    `CREATE TEMP TABLE calendar_moves ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset($1::jsonb)
    AS x(id text,starts_at text,ends_at text,slot_id text,old_day text,new_day text,delta integer)`,
    [JSON.stringify(changes)],
  );
  await query(`CREATE TEMP TABLE linked_moves ON COMMIT DROP AS SELECT id,old_day,new_day,delta FROM calendar_moves
    UNION ALL SELECT s.id,c.old_day,c.new_day,c.delta FROM school_lessons s JOIN calendar_moves c ON c.id=s.practice_id`);
  await query(`CREATE TEMP TABLE moved_work ON COMMIT DROP AS SELECT a.id,m.delta FROM school_assignments a
    JOIN linked_moves m ON m.id=a.lesson_id
    WHERE a.id ~ '^(aiu-|x[12]-|cw[[:alnum:]]+-)'`);
  const result = {};
  // Release old slots together so moving a senior class into a vacated first-year slot
  // does not depend on PostgreSQL's per-row update order. No intermediate state is committed.
  await query(
    "UPDATE school_lessons SET status='cancelled' WHERE id IN (SELECT id FROM calendar_moves)",
  );
  result.lessons = (
    await query(`UPDATE school_lessons l SET starts_at=m.starts_at,ends_at=m.ends_at,slot_id=m.slot_id,
    status='scheduled',version=l.version+1 FROM calendar_moves m WHERE m.id=l.id`)
  ).rowCount;
  await query(`UPDATE school_grade_permissions r SET target_day=m.new_day FROM linked_moves m
    WHERE r.target_key='lesson:'||m.id AND r.target_day=m.old_day AND r.status IN ('approved','pending')`);
  result.deadlines = (
    await query(`UPDATE school_assignments a SET due_at=${shiftDate('a.due_at')},
    version=a.version+1 FROM moved_work m WHERE a.id=m.id`)
  ).rowCount;
  result.submissions = (
    await query(`UPDATE school_submissions s SET submitted_at=${shiftDate('s.submitted_at')},
    version=s.version+1 FROM moved_work m WHERE s.assignment_id=m.id AND ${seededSubmission}`)
  ).rowCount;
  // Deadline offsets remain unchanged, including late work. A small number of
  // early seed uploads would otherwise precede the end of a newly later period.
  result.earlyUploads = (
    await query(`UPDATE school_submissions s SET submitted_at=to_char(
      least(a.due_at::timestamptz,b.ends_at::timestamptz + interval '10 minutes') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      version=s.version+1 FROM school_assignments a JOIN school_lessons l ON l.id=a.lesson_id
      JOIN school_lessons b ON b.id=coalesce(l.practice_id,l.id)
      WHERE s.assignment_id=a.id AND ${seededSubmission} AND a.version>=2
        AND (left(b.starts_at,10) BETWEEN '2026-09-02' AND '2026-09-19' OR left(b.starts_at,10) BETWEEN '2026-10-27' AND '2026-10-31')
        AND s.submitted_at::timestamptz<b.ends_at::timestamptz AND a.due_at::timestamptz>=b.ends_at::timestamptz`)
  ).rowCount;
  result.caseReviews = await updateCaseReviewTimes();
  await query(archivedStudySchema);
  result.courses = (
    await query(
      `WITH syllabus AS (
    SELECT * FROM jsonb_to_recordset($1::jsonb) AS c(program text,term int,slot int,ru text,kk text,en text)
  ) INSERT INTO school_archived_courses(id,group_id,academic_year,semester,title_ru,title_kk,title_en)
    SELECT 'aiu-archive:'||g.id||':'||c.term||':'||c.slot,g.id,g.intake_year+(c.term-1)/2,1+(c.term-1)%2,c.ru,c.kk,c.en
    FROM school_groups g JOIN syllabus c ON c.program=g.program AND c.term<=2*(2026-g.intake_year)
    WHERE g.intake_year BETWEEN 2023 AND 2025 AND EXISTS(SELECT FROM auth_users u WHERE u.group_id=g.id AND ${seededStudent})
    ON CONFLICT DO NOTHING`,
      [JSON.stringify(archivedCurricula)],
    )
  ).rowCount;
  result.results = (
    await query(`WITH inputs AS (
    SELECT c.id course_id,u.id student_id,62+((hashtextextended(u.id,1)&2147483647)%29)::int AS ability
    FROM school_archived_courses c JOIN auth_users u ON u.group_id=c.group_id
    WHERE c.id LIKE 'aiu-archive:%' AND ${seededStudent}
  ), estimates AS (
    SELECT *,ability+((hashtextextended(student_id||course_id,2)&2147483647)%15)::int-7 AS progress FROM inputs
  ) INSERT INTO school_archived_results(course_id,student_id,current_score,r1,r2,exam_score)
    SELECT course_id,student_id,progress,
      greatest(50,least(100,progress+((hashtextextended(student_id||course_id,3)&2147483647)%13)::int-6)),
      greatest(50,least(100,progress+((hashtextextended(student_id||course_id,4)&2147483647)%13)::int-6)),
      greatest(50,least(100,progress+((hashtextextended(student_id||course_id,5)&2147483647)%23)::int-11))
      FROM estimates ON CONFLICT DO NOTHING`)
  ).rowCount;
  const [archive] = await rows(`WITH expected AS (
    SELECT u.id,8*(2026-g.intake_year) n FROM auth_users u JOIN school_groups g ON g.id=u.group_id
    WHERE ${seededStudent} AND g.intake_year BETWEEN 2023 AND 2026
  ), stored AS (SELECT student_id,count(*) n FROM school_archived_results WHERE course_id LIKE 'aiu-archive:%' GROUP BY 1)
    SELECT count(*) FILTER(WHERE e.n<>coalesce(s.n,0))::int incorrect,
      count(*) FILTER (WHERE e.n>0)::int upperclassmen, coalesce(sum(s.n),0)::int results
    FROM expected e LEFT JOIN stored s ON s.student_id=e.id`);
  assert.equal(archive.incorrect, 0);
  assert(archive.upperclassmen > 0);
  const [check] = await rows(`WITH dated AS (SELECT l.group_id,g.intake_year,
      (l.starts_at::timestamptz AT TIME ZONE 'Asia/Almaty')::date AS d
    FROM school_lessons l JOIN school_groups g ON g.id=l.group_id
    WHERE l.academic_year=2026 AND l.semester=1 AND l.kind<>'srsp' AND l.archived_at IS NULL AND l.status='scheduled')
    SELECT count(*) FILTER(WHERE d < CASE WHEN intake_year=2026 THEN date '2026-09-07' ELSE date '2026-09-02' END OR
      d IN (date '2026-10-25',date '2026-10-26',date '2026-12-16') OR
      d > CASE WHEN intake_year=2026 THEN date '2026-12-19' ELSE date '2026-12-12' END)::int outside,
      count(DISTINCT group_id) FILTER(WHERE intake_year=2026)::int first_groups,
      count(DISTINCT group_id) FILTER(WHERE intake_year=2026 AND d>='2026-12-14')::int final_groups FROM dated`);
  assert.equal(check.outside, 0);
  assert.equal(check.final_groups, check.first_groups);
  const [digest] = await rows(`SELECT
    (SELECT md5(string_agg(md5(id||starts_at||ends_at||slot_id),'' ORDER BY id)) FROM school_lessons WHERE academic_year=2026 AND semester=1 AND starts_at IS NOT NULL) calendar,
    (SELECT md5(string_agg(md5(id||due_at),'' ORDER BY id)) FROM school_assignments) deadlines,
    (SELECT md5(string_agg(md5(id||submitted_at||status||coalesce(grade::text,'')||comment),'' ORDER BY id)) FROM school_submissions) submissions,
    (SELECT md5(string_agg(md5(row(c.*)::text),'' ORDER BY id)) FROM school_archived_courses c) courses,
    (SELECT md5(string_agg(md5(row(r.*)::text),'' ORDER BY course_id,student_id)) FROM school_archived_results r) results`);
  await query(args[0] === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(
    JSON.stringify({
      action: args[0],
      branch: target.branch,
      corrected,
      finalWeek,
      changes: result,
      archive,
      digest,
      calendar: check,
    }),
  );
}
try {
  await db.connect();
  await run();
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}

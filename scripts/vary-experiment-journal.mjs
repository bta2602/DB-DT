// Refresh the historical sample once. Both modes verify the same Neon project and branch.
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { target } from './aiu-experiment-access.mjs';
import { semesterCalendar } from '../lib/studyhub/semester-journal.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--apply', '--check'].includes(args[0]))
  throw Error('Use --check or --apply.');
const apply = args[0] === '--apply';
const url = new URL(process.env.DATABASE_URL);
if (
  !url.hostname.endsWith('.neon.tech') ||
  url.pathname !== '/studyhub_experiment' ||
  url.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Expected the verified experiment endpoint.');
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 20000 });
const marker = 'aiu_2026_journal_variation_v1';
const plan = await readFile(
  new URL('../database/seeds/experimental-journal-variation.sql', import.meta.url),
  'utf8',
);

// The original 16 cohorts used FNV and a final avalanche for both marks and visits.
function originalNoise(...fields) {
  let n = 2166136261;
  for (const ch of fields.join('|')) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function originalMark(student, subject, lesson, day) {
  const ability =
    48 + 31 * originalNoise('profile', student) + 16 * originalNoise('profile-2', student);
  const affinity = 16 * (originalNoise('affinity', subject, student) - 0.5);
  const difficulty = 7 * (originalNoise('difficulty', subject) - 0.5);
  const week = (Date.parse(day) - Date.parse('2026-09-01')) / (7 * 86_400_000);
  const trend = (week / 14) * (12 * originalNoise('progress', student, subject) - 4);
  const session = 7 * (originalNoise('session', lesson) - 0.5);
  const individual = 18 * (originalNoise('mark', student, lesson) - 0.5);
  return Math.max(
    28,
    Math.min(100, Math.round(ability + affinity + difficulty + trend + session + individual)),
  );
}

async function totals() {
  const rows = async (sql) => (await db.query(sql)).rows;
  const grades = (table) =>
    rows(`SELECT min(grade) AS min,max(grade) AS max,
    round(avg(grade),2) AS mean,count(*) FILTER (WHERE grade<50)::int AS below50,
    count(grade)::int AS numeric FROM ${table}`);
  return {
    visits: await rows(
      'SELECT status,count(*)::int AS n FROM school_attendance GROUP BY status ORDER BY status',
    ),
    gradeStatuses: await rows(
      'SELECT status,count(*)::int AS n FROM school_grades GROUP BY status ORDER BY status',
    ),
    lessonGrades: (await grades('school_grades'))[0],
    assignmentGrades: (await grades('school_submissions'))[0],
  };
}

async function run() {
  await db.connect();
  await db.query(apply ? 'BEGIN' : 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL lock_timeout='20s'; SET LOCAL statement_timeout='180s'");
  if (apply) await db.query('SELECT pg_advisory_xact_lock(62846321)');
  await target(db);
  const initialized = await db.query(
    "SELECT 1 FROM studyhub_settings WHERE key='aiu_2026_extended_curriculum_v2'",
  );
  if (!initialized.rowCount) throw Error('Expected the completed expanded 2026 AIU journal.');
  const installed = await db.query('SELECT value FROM studyhub_settings WHERE key=$1', [marker]);
  if (installed.rowCount) {
    console.log(JSON.stringify({ alreadyApplied: true, changed: 0, totals: await totals() }));
    await db.query('COMMIT');
    return;
  }

  // Keep requests and teaching edits consistent while preparing the one-time
  // rewrite. Ordinary SELECTs, including the online journal, continue to work.
  if (apply)
    await db.query(`LOCK TABLE school_grade_permissions,school_assignments,school_attendance,
    school_grades,school_lessons,school_period_marks,school_submissions IN SHARE ROW EXCLUSIVE MODE`);
  const before = await totals();
  const legacy = await db.query(`SELECT v.lesson_id,v.student_id,v.status,g.grade,l.subject_id,
    (l.ends_at::timestamptz AT TIME ZONE 'Asia/Almaty')::date::text AS day
    FROM school_attendance v JOIN school_lessons l ON l.id=v.lesson_id
    LEFT JOIN school_grades g ON g.lesson_id=v.lesson_id AND g.student_id=v.student_id
    WHERE v.lesson_id LIKE 'aiu26-%' AND v.student_id LIKE 'aiu-student-%'`);
  const preserved = legacy.rows
    .filter((r) => {
      const visit =
        originalNoise('attendance', r.student_id, r.lesson_id) < 0.024 ? 'late' : 'present';
      return (
        r.status !== visit ||
        r.grade !== originalMark(r.student_id, r.subject_id, r.lesson_id, r.day)
      );
    })
    .map((r) => r.lesson_id + '/' + r.student_id);
  const calendar = await db.query(
    "SELECT value FROM studyhub_settings WHERE key='calendar:2026:1'",
  );
  if (!calendar.rowCount) throw Error('Missing semester calendar.');
  const rk1Opens = semesterCalendar(
    { academicYear: 2026, semester: 1 },
    calendar.rows[0].value,
  ).rk1OpensOn;
  const { rows: groups } = await db.query(`SELECT id FROM school_groups WHERE id ~
    '^((x[12]-)?aiu-group-(ds|fin|geo|gd)-[1-4]|g26-(ad|ds|is|vtipo|gd|geo|eco|dm|fin)-[0-9]{2}[ab][sc][0-9]+)$' ORDER BY id`);
  const planned = {},
    transitions = {};
  if (apply)
    await db.query(`CREATE TEMP TABLE journal_changes(
    record text,id text,student_id text,subject_id text,old_status text,status text,old_score int,score int
  ) ON COMMIT DROP`);
  for (let i = 0; i < groups.length; i += 8) {
    const ids = groups.slice(i, i + 8).map((g) => g.id);
    const values = [preserved, rk1Opens, ids];
    // Batching whole groups bounds sort memory and still includes every score for each rating.
    const command = apply
      ? 'INSERT INTO journal_changes ' + plan
      : 'SELECT record,old_status,status,count(*)::int AS n FROM (' + plan + ') t GROUP BY 1,2,3';
    const result = await db.query(command, values);
    if (!apply) accumulate(result.rows);
  }
  function accumulate(rows) {
    for (const { record, old_status, status, n } of rows) {
      planned[record] = (planned[record] ?? 0) + n;
      if (old_status !== status) {
        const key = record + ' ' + old_status + ' -> ' + status;
        transitions[key] = (transitions[key] ?? 0) + n;
      }
    }
  }
  if (!apply) {
    console.log(
      JSON.stringify({
        alreadyApplied: false,
        mode: 'preview',
        groups: groups.length,
        legacyExceptions: preserved.length,
        before,
        planned,
        transitions,
      }),
    );
    await db.query('COMMIT');
    return;
  }
  await db.query('ANALYZE journal_changes');
  accumulate(
    (
      await db.query(
        'SELECT record,old_status,status,count(*)::int AS n FROM journal_changes GROUP BY 1,2,3',
      )
    ).rows,
  );
  if (!planned.visit || !planned.grade || !planned.work || !planned.rating)
    throw Error('The eligible historical sample is incomplete.');
  // Assert the visible journal contract on the exact plan that will be committed.
  // A missed class has one absence in the gradebook, while “н.п.” is an
  // unassessed class and carries no numeric score. Reviewed work stays graded.
  const invalid = await db.query(`SELECT 1 FROM journal_changes p
    WHERE p.record='visit' AND p.status IN ('absent','excused') AND NOT EXISTS (
      SELECT 1 FROM journal_changes g WHERE g.record='grade' AND g.id=p.id
        AND g.student_id=p.student_id AND g.status='absent' AND g.score IS NULL)
    UNION ALL SELECT 1 FROM journal_changes p WHERE (p.record='grade' AND CASE p.status
      WHEN 'graded' THEN p.score IS NULL OR p.score NOT BETWEEN 0 AND 100
      WHEN 'absent' THEN p.score IS NOT NULL
      WHEN 'not_required' THEN p.score IS NOT NULL
      ELSE TRUE END)
    OR (p.record='work' AND (p.score IS NULL OR p.score NOT BETWEEN 0 AND 100))
    OR (p.record='rating' AND (p.score IS NULL OR p.score NOT BETWEEN 0 AND 10000)) LIMIT 1`);
  if (invalid.rowCount) throw Error('The plan contains inconsistent attendance, marks or ratings.');
  const checkedUpdate = async (record, sql) => {
    const result = await db.query(sql);
    if (result.rowCount !== planned[record])
      throw Error('Changed ' + record + ' count differs from its plan.');
  };
  await checkedUpdate(
    'visit',
    `UPDATE school_attendance a SET status=p.status FROM journal_changes p
    WHERE p.record='visit' AND a.lesson_id=p.id AND a.student_id=p.student_id AND a.status=p.old_status`,
  );
  await db.query(`UPDATE school_lessons SET attendance_version=attendance_version+1
    WHERE id IN (SELECT id FROM journal_changes WHERE record='visit')`);
  await checkedUpdate(
    'grade',
    `UPDATE school_grades g SET grade=p.score,status=p.status,version=version+1 FROM journal_changes p
    WHERE p.record='grade' AND g.lesson_id=p.id AND g.student_id=p.student_id AND g.version=1
      AND g.status=p.old_status AND g.grade=p.old_score`,
  );
  await checkedUpdate(
    'work',
    `UPDATE school_submissions s SET grade=p.score,version=version+1 FROM journal_changes p
    WHERE p.record='work' AND s.id=p.id AND s.student_id=p.student_id AND s.grade=p.old_score AND s.version=1`,
  );
  await checkedUpdate(
    'rating',
    `UPDATE school_period_marks m SET r1=p.score,version=version+1 FROM journal_changes p
    WHERE p.record='rating' AND m.group_id=p.id AND m.student_id=p.student_id AND m.subject_id=p.subject_id
      AND m.academic_year=2026 AND m.semester=1 AND m.version=1 AND m.r1=p.old_score`,
  );
  const after = await totals();
  await db.query('INSERT INTO studyhub_settings(key,value) VALUES($1,$2)', [
    marker,
    JSON.stringify({ planned, transitions }),
  ]);
  await db.query('COMMIT');
  console.log(
    JSON.stringify({ alreadyApplied: false, mode: 'applied', planned, transitions, before, after }),
  );
}
try {
  await run();
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(
    e.code ?? e.name,
    String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}

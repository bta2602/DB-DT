import pg from 'pg';
import { diversifyDemoNames } from '../database/seeds/distinct-demo-names.mjs';
import { assembleSemesterJournal } from '../lib/studyhub/semester-journal.mjs';
import { calendarKey, groupCalendarKey } from '../lib/studyhub/term-calendar.mjs';
import { ratingChanges } from '../lib/studyhub/published-ratings.mjs';
import { refreshGroupReport } from '../database/migrations/group-cohorts.mjs';

const mode = process.argv[2];
if (!['--check', '--apply'].includes(mode)) throw Error('Choose --check or --apply.');
const url = new URL(process.env.DATABASE_URL);
if (
  url.pathname !== '/studyhub_experiment' ||
  !url.hostname.endsWith('.neon.tech') ||
  url.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Unexpected database URL');
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const get = async (sql, args = []) => (await db.query(sql, args)).rows;
const by = (rows, key) => {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
};
try {
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout='20s'");
  await db.query('SELECT pg_advisory_xact_lock(62846321)');
  const [target] =
    await get(`SELECT current_database() db, current_setting('neon.project_id',true) project,
    current_setting('neon.branch_id',true) branch, EXISTS(SELECT 1 FROM studyhub_settings WHERE key='aiu_journal_2026') demo`);
  const branch = process.env.STUDYHUB_REHEARSAL_BRANCH || 'br-gentle-bread-bh2t27bb';
  if (
    target.db !== 'studyhub_experiment' ||
    target.project !== 'spring-lab-59208673' ||
    target.branch !== branch ||
    !target.demo
  )
    throw Error('Unexpected Neon experiment');
  await refreshGroupReport({ dialect: 'postgres', exec: (sql) => db.query(sql) });
  const groups = await get(`SELECT g.id,g.intake_year,g.admission_track FROM school_groups g
    WHERE EXISTS(SELECT 1 FROM school_period_marks p WHERE p.group_id=g.id) ORDER BY g.id`);
  const settings = new Map(
    (await get("SELECT key,value FROM studyhub_settings WHERE key LIKE 'calendar:%'")).map((r) => [
      r.key,
      r.value,
    ]),
  );
  let checked = 0,
    updated = 0;
  for (const group of groups) {
    // One server round trip per stream. The journal and the migration use the same assessment rules.
    const [data] = await get(
      `SELECT
      (SELECT json_agg(u) FROM (SELECT id FROM auth_users WHERE role='student' AND group_id=$1) u) roster,
      (SELECT json_agg(x) FROM (SELECT l.id,l.subject_id,l.teacher_id,l.starts_at,l.kind,l.status,l.archived_at,
        p.starts_at AS practice_starts_at FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id WHERE l.group_id=$1) x) lessons,
      (SELECT json_agg(x) FROM (SELECT id,subject_id,teacher_id,lesson_id,type,title,due_at FROM school_assignments WHERE group_id=$1 ORDER BY due_at,id) x) assignments,
      (SELECT json_agg(x) FROM (SELECT l.subject_id,g.lesson_id,g.student_id,g.grade,g.status,g.version FROM school_grades g
        JOIN school_lessons l ON g.lesson_id=l.id WHERE l.group_id=$1) x) grades,
      (SELECT json_agg(x) FROM (SELECT a.subject_id,s.assignment_id,s.student_id,s.grade FROM school_submissions s
        JOIN school_assignments a ON a.id=s.assignment_id WHERE a.group_id=$1 AND s.status='reviewed') x) reviews,
      (SELECT json_agg(x) FROM (SELECT subject_id,student_id,academic_year,semester,rk1,r1,rk2,r2,exam_score,version FROM school_period_marks WHERE group_id=$1) x) saved`,
      [group.id],
    );
    const resources = Object.fromEntries(
      ['lessons', 'assignments', 'grades', 'reviews'].map((k) => [
        k,
        by(data[k] || [], 'subject_id'),
      ]),
    );
    const changes = [];
    for (const [subjectId, marks] of by(data.saved || [], 'subject_id')) {
      for (const rows of by(
        marks.map((m) => ({ ...m, term: m.academic_year + '/' + m.semester })),
        'term',
      ).values()) {
        const period = {
          groupId: group.id,
          subjectId,
          academicYear: rows[0].academic_year,
          semester: rows[0].semester,
        };
        const journal = assembleSemesterJournal({
          period,
          actorId: null,
          roster: data.roster || [],
          savedMarks: rows,
          calendarSetting:
            settings.get(groupCalendarKey(period, group)) ?? settings.get(calendarKey(period)),
          ...Object.fromEntries(
            Object.entries(resources).map(([k, index]) => [k, index.get(subjectId) || []]),
          ),
        });
        changes.push(...ratingChanges(period, journal, rows));
        checked += rows.length;
      }
    }
    if (changes.length) {
      const res = await db.query(
        `UPDATE school_period_marks p SET r1=x.r1,r2=x.r2,version=p.version+1 FROM
        jsonb_to_recordset($1::jsonb) x("studentId" text,"subjectId" text,"academicYear" int,semester int,r1 int,r2 int)
        WHERE p.student_id=x."studentId" AND p.group_id=$2 AND p.subject_id=x."subjectId" AND p.academic_year=x."academicYear" AND p.semester=x.semester`,
        [JSON.stringify(changes), group.id],
      );
      if (res.rowCount !== changes.length) throw Error('Checkpoint set changed');
      updated += res.rowCount;
    }
  }
  const demoNames = await diversifyDemoNames(db);
  const [counts] = await get(
    'SELECT (SELECT count(*) FROM school_cohorts) official,(SELECT count(*) FROM school_academic_groups) report',
  );
  if (counts.official !== counts.report)
    throw Error('Group report does not match official register');
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ mode, branch, checked, updated, demoNames, ...counts }));
} catch (e) {
  await db.query('ROLLBACK');
  throw e;
} finally {
  await db.end();
}

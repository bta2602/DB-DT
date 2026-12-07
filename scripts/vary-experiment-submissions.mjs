// Change only verified historical submissions in the 2026 experimental Neon branch.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { makeCase } from '../database/seeds/aiu-coursework.mjs';
import { originalMark } from '../database/seeds/aiu-original-marks.mjs';
import { semesterCalendar } from '../lib/studyhub/semester-journal.mjs';
import { target } from './aiu-experiment-access.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--check', '--apply'].includes(args[0]))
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
const marker = 'aiu_2026_submission_variation_v1';
const snapshot = '2026-12-05T12:00:00+05:00';
const plan = await readFile(
  new URL('../database/seeds/experimental-submission-variation.sql', import.meta.url),
  'utf8',
);

const seedHash = (...parts) => createHash('sha256').update(parts.join('|')).digest('hex');
const inAstana = (ms) => new Date(ms + 5 * 3600000).toISOString();
function originalComment(task, score, reviewed) {
  const [day, time] = inAstana(reviewed).split('T');
  const stamp = day.split('-').reverse().join('.') + ' ' + time.slice(0, 5);
  const text =
    score >= 90
      ? 'Решение подтверждено проверкой. ' + task.check + ' В пояснении верно учтено ограничение.'
      : score >= 75
        ? 'Основной результат и контрольная проверка верны. Для полного обоснования учтите следующее: ' +
          task.limit
        : 'Основной результат принят. Добавьте отдельную проверку: ' +
          task.check +
          ' Укажите также границу применимости.';
  return text + ' Проверено ' + stamp + ' (Астана).';
}

// Verify the two older seeds before touching their original comments. Actual
// uploads use separate file IDs; real grading increments the seed's version.
async function legacyIds() {
  const { rows } =
    await db.query(`SELECT s.id,s.file_id,s.version,s.student_id,s.submitted_at,s.grade,s.comment,
    f.name,a.id task,a.subject_id,a.lesson_id,a.due_at,coalesce(l.ends_at,p.ends_at) opened
    FROM school_submissions s JOIN school_assignments a ON a.id=s.assignment_id
    JOIN school_lessons l ON l.id=a.lesson_id LEFT JOIN school_lessons p ON p.id=l.practice_id
    JOIN school_files f ON f.id=s.file_id WHERE s.status='reviewed' AND s.grade IS NOT NULL
    AND a.subject_id ~ '^aiu-subject-(ds|fin|geo|gd)-[0-9]+$'
    AND (s.id LIKE 'aiu-submission-%' OR s.id LIKE 's-x%')`);
  const ids = [],
    cases = new Map();
  for (const r of rows) {
    const original = r.id.startsWith('aiu-submission-');
    const filename = original
      ? /^Неделя-(\d+)-((?:ds|fin|geo|gd)-\d+)-вариант-(\d+)\.(?:zip|txt)$/u
      : /^Работа-(\d+)-((?:ds|fin|geo|gd)-\d+)-(\d+)\.(?:zip|txt)$/u;
    const match = r.name.match(filename);
    if (!match || r.subject_id !== 'aiu-subject-' + match[2]) continue;
    const week = Number(match[1]),
      code = match[2],
      variant = Number(match[3]);
    if (week < 1 || week > 15 || variant < 1 || variant > 30) continue;
    const key = [code, week, variant].join('/');
    if (!cases.has(key)) cases.set(key, makeCase(code, variant, week));
    const task = cases.get(key),
      opened = Date.parse(r.opened),
      due = Date.parse(r.due_at);
    let expected, score, feedback;
    if (original) {
      const digest = seedHash(r.task, r.student_id).slice(0, 22);
      if (
        r.version !== 2 ||
        r.id !== 'aiu-submission-' + digest ||
        r.file_id !== 'aiu-work-file-' + digest
      )
        continue;
      score = originalMark(r.student_id, r.subject_id, r.lesson_id, inAstana(opened).slice(0, 10));
      const fraction = (30 + (parseInt(seedHash(r.student_id, r.task).slice(0, 5), 16) % 57)) / 100;
      expected = opened + Math.floor((due - opened) * fraction);
      const asOf = Date.parse('2026-12-05T00:00:00+05:00');
      const reviewed = Math.min(
        asOf - 60000,
        expected + Math.max(60000, Math.floor((asOf - expected) * 0.4)),
        due + 18 * 3600000,
      );
      feedback = originalComment(task, score, reviewed);
    } else {
      const identity = r.task + '-' + r.student_id;
      if (r.version !== 1 || r.id !== 's-' + identity || r.file_id !== 'f-' + identity) continue;
      score = 55 + ((variant * 7 + week * 3 + code.length) % 31) + ((variant + week) % 13);
      expected =
        opened +
        (Math.min(due, Date.parse('2026-12-05T23:59:59+05:00')) - opened) *
          (0.25 + 0.01 * (variant % 40));
      feedback =
        score >= 90
          ? 'Решение и независимая проверка приняты. ' + task.check
          : score >= 75
            ? 'Решение принято. При доработке учтите ограничение: ' + task.limit
            : 'Отразите в работе проверку результата: ' + task.check;
    }
    if (
      score === r.grade &&
      new Date(expected).toISOString() === r.submitted_at &&
      feedback === r.comment
    )
      ids.push(r.id);
  }
  return ids;
}

async function report() {
  const { rows } = await db.query(`SELECT count(*)::int received,
    count(*) FILTER (WHERE s.status='reviewed')::int reviewed,
    count(*) FILTER (WHERE s.status='revision')::int revision,
    count(*) FILTER (WHERE s.status='submitted')::int waiting,
    count(*) FILTER (WHERE s.submitted_at::timestamptz>a.due_at::timestamptz)::int late
    FROM school_submissions s JOIN school_assignments a ON a.id=s.assignment_id`);
  return rows[0];
}
try {
  await db.connect();
  await db.query(apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query(
    "SET LOCAL lock_timeout='20s'; SET LOCAL statement_timeout='180s'; SET LOCAL TIME ZONE 'Asia/Almaty'",
  );
  if (apply) await db.query('SELECT pg_advisory_xact_lock(62846321)');
  await target(db);
  const settings = await db.query(
    'SELECT key,value FROM studyhub_settings WHERE key=ANY($1::text[])',
    [[marker, 'aiu_2026_journal_variation_v1', 'calendar:2026:1']],
  );
  const values = new Map(settings.rows.map((r) => [r.key, r.value]));
  if (!values.has('aiu_2026_journal_variation_v1') || !values.has('calendar:2026:1'))
    throw Error('Expected the varied 2026 journal.');
  if (values.has(marker)) {
    console.log(JSON.stringify({ alreadyApplied: true, changed: 0, counts: await report() }));
    await db.query('COMMIT');
  } else {
    if (apply)
      await db.query(`LOCK TABLE school_submissions,school_assignments,school_files,school_assignment_files,
      school_materials,school_grade_permissions,school_period_marks,school_grades,school_lessons IN SHARE ROW EXCLUSIVE MODE`);
    const calendar = semesterCalendar(
      { academicYear: 2026, semester: 1 },
      values.get('calendar:2026:1'),
    );
    const cutoff = (await db.query('SELECT least(now(),$1::timestamptz) cutoff', [snapshot]))
      .rows[0].cutoff;
    const ids = await legacyIds();
    const params = [ids, calendar.rk1OpensOn + 'T00:00:00+05:00', cutoff];
    if (apply)
      await db.query('CREATE TEMP TABLE delivery_changes ON COMMIT DROP AS ' + plan, params);
    const source = apply ? 'delivery_changes' : '(' + plan + ')';
    const { rows: summary } = await db.query(
      `SELECT action,late,count(*)::int n,
      count(*) FILTER (WHERE student_id='aiu-student-ds-1-01')::int sample_student,
      count(*) FILTER (WHERE teacher_id='aiu-teacher-ds-1')::int sample_teacher,
      count(DISTINCT group_id)::int groups
      FROM ${source} p GROUP BY 1,2 ORDER BY 1,2`,
      apply ? [] : params,
    );
    if (
      !['reviewed', 'submitted', 'revision', 'missing'].every((action) =>
        summary.some((r) => r.action === action),
      ) ||
      !summary.some((r) => r.late && r.action === 'reviewed')
    )
      throw Error('Incomplete experiment delivery plan.');
    const before = await report();
    if (apply) {
      await db.query('CREATE UNIQUE INDEX ON delivery_changes(id); ANALYZE delivery_changes');
      const rowsFor = (actions) =>
        summary.filter((r) => actions.includes(r.action)).reduce((sum, r) => sum + r.n, 0);
      const removed = await db.query(`DELETE FROM school_submissions s USING delivery_changes p
        WHERE p.action IN ('missing','upcoming') AND s.id=p.id AND s.version=p.version AND s.file_id=p.file_id`);
      if (removed.rowCount !== rowsFor(['missing', 'upcoming']))
        throw Error('Missing-work count differs from plan.');
      // Keep any file referenced from a different submission, assignment or material.
      await db.query(`DELETE FROM school_files f WHERE EXISTS (SELECT 1 FROM delivery_changes p
        WHERE p.file_id=f.id AND p.action IN ('missing','upcoming'))
        AND NOT EXISTS(SELECT 1 FROM school_submissions s WHERE s.file_id=f.id)
        AND NOT EXISTS(SELECT 1 FROM school_materials m WHERE m.file_id=f.id)
        AND NOT EXISTS(SELECT 1 FROM school_assignment_files a WHERE a.file_id=f.id)`);
      const updated =
        await db.query(`UPDATE school_submissions s SET status=p.action,submitted_at=p.sent_at,
        comment=p.feedback,grade=CASE WHEN p.action='reviewed' THEN s.grade END,version=s.version+1
        FROM delivery_changes p WHERE p.action IN ('reviewed','submitted','revision') AND s.id=p.id
        AND s.version=p.version AND s.file_id=p.file_id`);
      if (updated.rowCount !== rowsFor(['reviewed', 'submitted', 'revision']))
        throw Error('Updated-work count differs from plan.');
      const invalid = await db.query(
        `SELECT 1 FROM delivery_changes p LEFT JOIN school_submissions s ON s.id=p.id
        JOIN school_assignments a ON a.id=p.assignment_id
        JOIN school_lessons l ON l.id=a.lesson_id LEFT JOIN school_lessons parent ON parent.id=l.practice_id
        WHERE (p.action IN ('missing','upcoming'))<>(s.id IS NULL)
        OR (p.action='missing' AND a.due_at::timestamptz>$1)
        OR (p.action='upcoming' AND a.due_at::timestamptz<=$1)
        OR (p.action<>'reviewed' AND coalesce(l.ends_at,parent.ends_at)::timestamptz<$2)
        OR (s.id IS NOT NULL AND (s.status<>p.action OR s.file_id<>p.file_id OR s.submitted_at::timestamptz>$1
          OR s.submitted_at::timestamptz<coalesce(l.ends_at,parent.ends_at)::timestamptz
          OR (s.status='reviewed')<>(s.grade IS NOT NULL) OR (s.status='revision' AND trim(s.comment)='')
          OR p.late<>(s.submitted_at::timestamptz>a.due_at::timestamptz))) LIMIT 1`,
        [cutoff, params[1]],
      );
      if (invalid.rowCount) throw Error('Submission outcome could not be verified.');
      await db.query('INSERT INTO studyhub_settings(key,value) VALUES($1,$2)', [
        marker,
        JSON.stringify({ cutoff, summary }),
      ]);
    }
    const after = apply ? await report() : undefined;
    await db.query('COMMIT');
    console.log(
      JSON.stringify({
        mode: apply ? 'applied' : 'preview',
        legacyVerified: ids.length,
        before,
        summary,
        after,
      }),
    );
  }
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(
    error.code ?? error.name,
    String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}

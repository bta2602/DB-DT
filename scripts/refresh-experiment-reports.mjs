// Refresh only untouched, plain-text sample uploads produced by extended-assessments.sql.
import pg from 'pg';
import { target } from './aiu-experiment-access.mjs';
import { recognizeTask, sampleReport } from '../database/seeds/sample-reports.mjs';

const mode = process.argv[2];
if (process.argv.length !== 3 || !['--check','--apply'].includes(mode)) throw Error('Use --check or --apply.');
const url = new URL(process.env.DATABASE_URL);
if (!url.hostname.endsWith('.neon.tech') || url.pathname !== '/studyhub_experiment' || url.searchParams.get('sslmode') !== 'verify-full') throw Error('Expected the experimental Neon database with verified TLS.');
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });

async function verifyBranch() {
  if (!process.env.STUDYHUB_REHEARSAL_BRANCH) return target(db);
  const { rows: [row] } = await db.query(`SELECT current_database() db,
    current_setting('neon.project_id') project, current_setting('neon.branch_id') branch,
    EXISTS(SELECT 1 FROM studyhub_settings WHERE key='aiu_2026_extended_curriculum_v2') seeded`);
  if (process.env.STUDYHUB_REHEARSAL_BRANCH !== 'br-icy-hall-bh7wil3g' ||
    row.branch !== process.env.STUDYHUB_REHEARSAL_BRANCH || row.project !== 'spring-lab-59208673' ||
    row.db !== 'studyhub_experiment' || !row.seeded) throw Error('Unexpected rehearsal branch or seed.');
}

try {
  await db.connect();
  await db.query(mode === '--apply' ? 'BEGIN' : 'BEGIN READ ONLY');
  await verifyBranch();
  if (mode === '--apply') {
    // Match the application's transaction lock. New submissions can only replace the file before or after this run.
    await db.query('SELECT pg_advisory_xact_lock(62846321)');
    await db.query('LOCK TABLE school_files, school_submissions, school_assignments, school_assignment_files, school_materials IN SHARE ROW EXCLUSIVE MODE');
  }
  const { rows: tasks } = await db.query(`SELECT a.id,a.subject_id,a.title,a.description,a.steps_json FROM school_assignments a
    JOIN school_lessons l ON l.id=a.lesson_id AND l.teacher_id=a.teacher_id AND l.group_id=a.group_id AND l.subject_id=a.subject_id
    WHERE a.id ~ '^cww[0-9a-z]+-[1-9a-f]$' AND l.academic_year=2026 AND l.semester=1`);
  const recognized = new Map();
  for (const row of tasks) {
    const task = recognizeTask(row);
    if (task) recognized.set(row.id, task);
  }
  const originals = Array.from(recognized, ([id, task]) => ({ id, original: task.original }));
  const { rows } = await db.query(`WITH source AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS a(id text,original text)
    ), numbered AS (
      SELECT s.*, row_number() OVER (PARTITION BY s.assignment_id ORDER BY s.student_id)::int AS variant
      FROM school_submissions s JOIN source ON source.id=s.assignment_id
    ), shares AS (SELECT file_id FROM school_submissions GROUP BY file_id HAVING count(*)>1)
    SELECT s.assignment_id,s.file_id,s.status,s.grade,s.variant
    FROM numbered s JOIN source t ON t.id=s.assignment_id JOIN school_files f ON f.id=s.file_id
    JOIN auth_users u ON u.id=s.student_id
    WHERE s.id='r'||substr(md5(s.assignment_id||'/'||s.student_id),1,22) AND s.file_id='f'||s.id
      AND u.id ~ '^(aiu-student-(ds|fin|geo|gd)-[1-4]-[0-9]{2}|x[12]-aiu-group-(ds|fin|geo|gd)-[1-4]-[0-9]+|u26-[0-9a-z]+)$'
      AND u.email LIKE '%@studyhub.test' AND u.role='student'
      AND f.name='Отчёт.txt' AND f.mime_type='text/plain'
      AND f.contents=convert_to(t.original,'UTF8') AND f.bytes=octet_length(f.contents)
      AND NOT EXISTS(SELECT 1 FROM shares x WHERE x.file_id=f.id)
      AND NOT EXISTS(SELECT 1 FROM school_assignment_files a WHERE a.file_id=f.id)
      AND NOT EXISTS(SELECT 1 FROM school_materials m WHERE m.file_id=f.id)
    ORDER BY s.assignment_id,s.variant`, [JSON.stringify(originals)]);
  let updated = 0;
  if (mode === '--apply') {
    for (let i = 0; i < rows.length; i += 750) {
      const batch = rows.slice(i,i+750).map((row) => ({
        id: row.file_id,
        report: sampleReport(recognized.get(row.assignment_id), row.variant, row.status, row.grade),
      }));
      const result = await db.query(`UPDATE school_files f
        SET contents=convert_to(r.report,'UTF8'), bytes=octet_length(convert_to(r.report,'UTF8'))
        FROM jsonb_to_recordset($1::jsonb) AS r(id text,report text) WHERE f.id=r.id`,[JSON.stringify(batch)]);
      if (result.rowCount !== batch.length) throw Error('Unexpected number of changed sample files.');
      updated += result.rowCount;
    }
  }
  await db.query('COMMIT');
  console.log(JSON.stringify({mode, verifiedAssignments: recognized.size, affectedAssignments:new Set(rows.map(r=>r.assignment_id)).size,
    eligibleFiles:rows.length, updated}));
} catch (error) {
  await db.query('ROLLBACK').catch(()=>{});
  console.error(error.code ?? error.name, String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'));
  process.exitCode = 1;
} finally {
  await db.end();
}

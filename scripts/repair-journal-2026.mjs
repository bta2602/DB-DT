import assert from 'node:assert/strict';
import pg from 'pg';
import { auditJournal, verifyAudit } from './audit-journal-2026.mjs';
import { repairLessons } from './journal-repair-lessons.mjs';
import { repairCurrentJournalMarks } from './journal-repair-marks.mjs';
import { assertMaintenanceTarget } from './postgres-target.mjs';

// Apply only to the seeded StudyHub release. Users can continue reading the journal
// while the transaction keeps grade writes and timetable edits in a consistent order.
const [mode, expectedHost, expectedBranch] = process.argv.slice(2);
assert.ok(
  ['--audit', '--rehearse', '--apply'].includes(mode) && expectedHost && expectedBranch,
  'Usage: node scripts/repair-journal-2026.mjs --audit|--rehearse|--apply <direct-host> <branch-id>',
);
const url = new URL(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);
assertMaintenanceTarget(url, expectedHost);
url.searchParams.set('sslmode', 'verify-full');
const db = new pg.Client({
  connectionString: url.href,
  connectionTimeoutMillis: 60000,
  application_name: 'studyhub_journal_2026',
});
await db.connect();
try {
  await db.query(mode === '--audit' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
  const {
    rows: [target],
  } = await db.query(`SELECT current_database() AS db,
    current_setting('neon.project_id') AS project,current_setting('neon.branch_id') AS branch,
    EXISTS (SELECT 1 FROM studyhub_settings WHERE key='aiu_journal_2026') AS released`);
  assert.equal(target.db, 'studyhub');
  assert.equal(target.project, 'wispy-lab-62051745');
  assert.equal(target.branch, expectedBranch);
  assert.equal(target.released, true);
  if (mode === '--audit') {
    console.log(JSON.stringify(await auditJournal(db)));
  } else {
    await db.query("SET LOCAL lock_timeout='15s'");
    await db.query(`LOCK TABLE auth_users,school_groups,school_group_subjects,school_rooms,
      school_lessons,school_assignments,school_attendance,school_grades,school_submissions,
      school_period_marks,school_teaching_assignments,studyhub_settings IN SHARE ROW EXCLUSIVE MODE`);
    const {
      rows: [roster],
    } =
      await db.query(`SELECT count(*)::int n FROM auth_users WHERE role='student' AND group_id IS NOT NULL
      AND id !~ '^(aiu-student-|x[12]-aiu-group-|u26-[[:alnum:]]+$)'`);
    assert.equal(
      roster.n,
      0,
      'Unexpected non-demo enrolment; review its evidence before generating grades.',
    );
    const archiveFingerprint = async () =>
      (
        await db.query(`SELECT count(*)::text AS rows,
        sum(hashtextextended(row_to_json(r)::text,0)::numeric)::text AS checksum
        FROM school_archived_results r`)
      ).rows[0];
    const archiveBefore = await archiveFingerprint();
    if (mode === '--apply') {
      // Reuse the pre-repair backup only if every complete row still matches.
      // Avoid duplicating the same backup on storage-constrained projects.
      const backup = 'journal_backup_20261207';
      for (const table of [
        'school_lessons',
        'school_grades',
        'school_attendance',
        'school_assignments',
        'school_period_marks',
      ]) {
        const { rows } = await db.query(`SELECT count(*)::text n,
          sum(hashtextextended(row_to_json(r)::text,0)::numeric)::text checksum FROM public.${table} r
          UNION ALL SELECT count(*)::text,
          sum(hashtextextended(row_to_json(r)::text,0)::numeric)::text checksum FROM ${backup}.${table} r`);
        assert.deepEqual(rows[0], rows[1], 'Refresh backup before applying: ' + table);
      }
      console.log('Verified backup schema', backup);
    }
    console.log('Course calendar', JSON.stringify(await repairLessons(db)));
    console.log('Course marks', JSON.stringify(await repairCurrentJournalMarks(db)));
    const report = await auditJournal(db);
    console.log('Journal verification', JSON.stringify(report));
    verifyAudit(report);
    assert.deepEqual(await archiveFingerprint(), archiveBefore, 'Archived results changed');
    console.log('Archived results preserved', archiveBefore.rows);
  }
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(mode === '--apply' ? 'Committed.' : 'Read/verification complete.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}

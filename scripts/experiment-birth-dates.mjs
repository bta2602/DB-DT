import pg from 'pg';
import { target } from './aiu-experiment-access.mjs';
import { isExperimentSample, sampleBirthDate } from '../database/seeds/experiment-birth-dates.mjs';
import { validBirthDate } from '../lib/studyhub/registration.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--apply', '--check'].includes(args[0])) {
  throw Error('Use --check or --apply.');
}
const apply = args[0] === '--apply';
const url = new URL(process.env.DATABASE_URL);
if (
  !url.hostname.endsWith('.neon.tech') ||
  url.pathname !== '/studyhub_experiment' ||
  url.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Expected verified TLS to the experimental database.');
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 20000 });
try {
  await db.connect();
  await db.query(apply ? 'BEGIN' : 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await target(db);
  const marker = await db.query(
    "SELECT 1 FROM studyhub_settings WHERE key='aiu_2026_extended_curriculum_v2'",
  );
  if (!marker.rowCount) throw Error('Expected the completed extended AIU seed.');
  // Serializes backfills and keeps a consistent roster until verification has completed.
  if (apply) await db.query('LOCK TABLE auth_users IN SHARE ROW EXCLUSIVE MODE');
  const snapshot =
    await db.query(`SELECT u.id, u.email, u.role, u.birth_date, g.intake_year, g.admission_track
    FROM auth_users u LEFT JOIN school_groups g ON g.id=u.group_id`);
  const changes = [];
  for (const row of snapshot.rows) {
    if (row.birth_date !== null) {
      if (!validBirthDate(row.birth_date))
        throw Error('Existing account has an invalid birth date; no changes applied.');
      continue;
    }
    if (!isExperimentSample(row)) continue;
    const birthDate = sampleBirthDate(row);
    if (!validBirthDate(birthDate)) throw Error('Invalid generated birth date.');
    changes.push({ id: row.id, dob: birthDate });
  }
  let updated = 0;
  if (apply && changes.length) {
    const result = await db.query(
      `UPDATE auth_users u SET birth_date=x.dob
      FROM jsonb_to_recordset($1::jsonb) AS x(id text, dob text)
      WHERE u.id=x.id AND u.birth_date IS NULL`,
      [JSON.stringify(changes)],
    );
    updated = result.rowCount;
    if (updated !== changes.length)
      throw Error('Updated count differs from eligible sample accounts.');
  }
  const report =
    await db.query(`SELECT role, count(*)::int AS total, count(birth_date)::int AS filled,
    count(*) FILTER(WHERE birth_date IS NULL)::int AS missing,
    count(*) FILTER(WHERE birth_date::date > (now() AT TIME ZONE 'Asia/Almaty')::date)::int AS future
    FROM auth_users GROUP BY role ORDER BY role`);
  if (report.rows.some((r) => r.future > 0)) throw Error('Future birth date found.');
  await db.query('COMMIT');
  console.log(JSON.stringify({ eligibleMissing: changes.length, updated, roles: report.rows }));
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}

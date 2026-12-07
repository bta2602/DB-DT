import { getDatabase, closeDatabase } from '../database/connection.mjs';
import { normalizeGroupCohorts } from '../database/migrations/group-cohorts.mjs';

const mode = process.argv[2];
if (process.argv.length !== 3 || !['--check', '--apply'].includes(mode))
  throw Error('Use --check or --apply.');
const url = new URL(process.env.DATABASE_URL);
if (
  url.pathname !== '/studyhub_experiment' ||
  !url.hostname.endsWith('.neon.tech') ||
  url.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Expected verified TLS to the experimental Neon database.');
url.hostname = url.hostname.replace('-pooler.', '.');
process.env.DATABASE_URL = url.href;
const preview = Symbol('preview');
try {
  const db = await getDatabase();
  await db.transaction(async (tx) => {
    if ((await tx.prepare('SELECT current_database() AS db').get()).db !== 'studyhub_experiment')
      throw Error('Unexpected database');
    const result = await normalizeGroupCohorts(tx);
    const overview = await tx
      .prepare(
        `SELECT (SELECT count(*) FROM school_cohorts) AS cohorts,
     (SELECT count(*) FROM school_group_streams) AS streams,
     (SELECT count(*) FROM auth_users WHERE role='student') AS students,
     (SELECT max(n) FROM (SELECT count(*) n FROM school_student_subgroups s LEFT JOIN school_group_streams m ON m.group_id=s.group_id
       GROUP BY COALESCE(m.cohort_id,s.group_id),s.subgroup) totals) AS largest_subgroup`,
      )
      .get();
    console.log(JSON.stringify({ mode, ...result, ...overview }));
    if (mode === '--check') throw preview;
  });
} catch (e) {
  if (e !== preview) throw e;
} finally {
  await closeDatabase();
}

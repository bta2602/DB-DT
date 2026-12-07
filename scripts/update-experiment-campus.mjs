import { generateAccountPassword } from './account-password.mjs';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { programTrackCodeSchema } from '../database/university-directory.mjs';
import { notificationsSchema } from '../database/notifications.mjs';
import { hashPassword } from '../lib/studyhub/auth-store.mjs';

const url = new URL(process.env.DATABASE_URL);
if (url.pathname !== '/studyhub_experiment' || !url.hostname.endsWith('.neon.tech')) {
  throw new Error('This seed is for the experimental StudyHub Neon database.');
}
const db = new pg.Client({ connectionString: url.href });
await db.connect();
try {
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(62846321)');
  const result = await db.query('SELECT current_database() AS db');
  if (result.rows[0].db !== 'studyhub_experiment') throw new Error('Unexpected database');
  await db.query(notificationsSchema);
  await db.query(programTrackCodeSchema);
  await db.query(
    await readFile(
      new URL('../database/seeds/experiment-campus-directory.sql', import.meta.url),
      'utf8',
    ),
  );
  // These fictional instructors are available to the spring planner in the demo.
  for (const [language, family, given, patronymic, birthday] of [
    ['kk', 'Төлегенов', 'Арман', 'Серікұлы', '1987-04-18'],
    ['ru', 'Ахметова', 'Дана', 'Ерлановна', '1990-09-23'],
  ]) {
    const id = 'aiu-demo-pe-' + language;
    const password = await hashPassword(generateAccountPassword(32));
    await db.query(
      `INSERT INTO auth_users(id,email,role,name,family_name,given_name,patronymic,birth_date,password_hash,created_at)
       VALUES ($1,$2,'teacher',$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING`,
      [
        id,
        'teacher.sport.' + language + '@studyhub.test',
        [family, given, patronymic].join(' '),
        family,
        given,
        patronymic,
        birthday,
        password,
        Date.now(),
      ],
    );
    await db.query(
      `INSERT INTO school_teacher_subjects(teacher_id,subject_id)
      SELECT $1,id FROM school_subjects WHERE name_key='физическая культура' ON CONFLICT DO NOTHING`,
      [id],
    );
    await db.query(
      'INSERT INTO school_teacher_languages(teacher_id,language) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [id, language],
    );
    await db.query(
      `INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
      SELECT $1,g.id,gs.subject_id FROM school_groups g JOIN school_group_subjects gs ON gs.group_id=g.id
      JOIN school_subjects s ON s.id=gs.subject_id WHERE s.name_key='физическая культура'
      AND g.language=$2 AND gs.academic_year=2026 AND gs.semester=2 ON CONFLICT DO NOTHING`,
      [id, language],
    );
  }
  const { rows } =
    await db.query(`SELECT b.name, b.address, COUNT(rb.room_id)::int AS rooms FROM school_buildings b
    LEFT JOIN school_room_buildings rb ON rb.building_id=b.id WHERE b.id LIKE 'aiu-building-%'
    GROUP BY b.id ORDER BY b.id`);
  if (rows.length !== 7 || rows.some((b) => !b.rooms)) throw new Error('Incomplete campus catalog');
  const dryRun = process.argv.includes('--dry-run');
  await db.query(dryRun ? 'ROLLBACK' : 'COMMIT');
  console.table(rows);
  console.log(dryRun ? 'Dry run complete.' : 'Experimental campus directory updated.');
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally {
  await db.end();
}

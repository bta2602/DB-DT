import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { closeDatabase, getDatabase, postgresSchema } from '../database/connection.mjs';
import { postgresDeanRoleUpgrade } from '../database/migrations/dean-role.mjs';
import { postgresStudyProgramsUpgrade } from '../database/migrations/study-programs.mjs';
import { academicSeedMapSchema } from '../database/schema.mjs';
import { planSubgroupAssignments, syncStudentSubgroups } from '../database/student-subgroups.mjs';
import { universityTables } from '../database/university-directory.mjs';
import { periodExamScoreUpgrade } from '../database/migrations/period-marks.mjs';
import {
  issuedHistoryIndex,
  issuedHistoryUpgrade,
  legacyRecordDay,
} from '../database/issued-records.mjs';
import {
  lessonArchiveIndexes,
  lessonArchiveMigrationKey,
} from '../database/migrations/lesson-archive.mjs';
import {
  academicMigrationKey,
  installPostgresAcademicDataObjects,
} from '../database/migrations/academic-data.mjs';

const markerKey = 'sqlite_import_v1';
const batchRows = 500;
const batchBytes = 4 * 1024 * 1024;
const importedTables = [
  'auth_users',
  'school_groups',
  'school_subjects',
  'school_rooms',
  'school_teacher_subjects',
  'school_teacher_languages',
  'school_group_subjects',
  'school_teaching_assignments',
  'school_lessons',
  'school_files',
  'school_assignments',
  'school_submissions',
  'school_grades',
  'school_attendance',
  'school_materials',
  'school_announcements',
  'school_demo_seeds',
  'studyhub_settings',
];
const requiredTemporaryTables = ['auth_sessions', 'auth_limits'];
const temporaryTables = [
  ...requiredTemporaryTables,
  'auth_session_modes',
  'auth_password_recovery',
  'school_schedule_drafts',
];
// Earlier backups predate these features. Personal profile links survive a transfer.
const optionalTables = [
  'school_issued_records',
  'auth_registration_consents',
  'auth_support_threads',
  'auth_support_turns',
  'school_group_notifications',
  'school_work_notifications',
  'auth_notification_reads',
  'auth_schedule_preferences',
  'school_group_streams',
  'school_stream_subgroups',
  'school_student_subgroups',
  'auth_profile_photos',
  'auth_deletion_requests',
  'auth_profile_corrections',
  'school_assignment_files',
  'school_grade_permissions',
  'school_academic_seed_map',
  'school_period_marks',
  'school_archived_courses',
  'school_archived_results',
  'auth_account_modes',
  ...universityTables,
];
const allTables = [...importedTables, ...optionalTables, ...temporaryTables];
const applicationViews = ['school_academic_lessons', 'school_academic_groups'];

function snapshotTableNames(tables) {
  return [...importedTables, ...optionalTables.filter((name) => tables[name])];
}

export class ImportError extends Error {}

function identifier(name) {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new ImportError('В исходной схеме найдено неподдерживаемое имя столбца.');
  }
  return `"${name}"`;
}

function normalizedValue(value, column) {
  if (value === null) return null;
  if (/INT/i.test(column.type)) {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) {
      throw new ImportError('Числовое значение выходит за допустимый диапазон.');
    }
    return number;
  }
  if (/BLOB/i.test(column.type)) {
    if (!(value instanceof Uint8Array)) {
      throw new ImportError('Двоичное содержимое файла не прошло проверку.');
    }
    return { base64: Buffer.from(value).toString('base64') };
  }
  return value;
}

function tableHash(rows, columns) {
  const values = rows.map((row) =>
    JSON.stringify(columns.map((column) => normalizedValue(row[column.name], column))),
  );
  // JavaScript sorting gives SQLite and PostgreSQL the same order regardless of locale.
  values.sort();
  const hash = createHash('sha256');
  hash.update(JSON.stringify(columns.map((column) => column.name)) + '\n');
  for (const row of values) hash.update(row + '\n');
  return hash.digest('hex');
}

function manifest(tables) {
  const counts = {};
  const hashes = {};
  for (const name of snapshotTableNames(tables)) {
    counts[name] = tables[name].rows.length;
    hashes[name] = tableHash(tables[name].rows, tables[name].columns);
  }
  return {
    version: 1,
    snapshotHash: createHash('sha256').update(JSON.stringify(hashes)).digest('hex'),
    counts,
    hashes,
  };
}

export async function readSqliteSnapshot(filename) {
  if (!isAbsolute(filename) || !(await stat(filename)).isFile()) {
    throw new ImportError('--source должен содержать абсолютный путь к файлу SQLite.');
  }
  const source = new DatabaseSync(filename, { readOnly: true });
  try {
    source.exec('PRAGMA query_only = ON; BEGIN;');
    const check = source.prepare('PRAGMA quick_check').all();
    if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') {
      throw new ImportError('Исходная SQLite-база не прошла проверку целостности.');
    }
    if (source.prepare('PRAGMA foreign_key_check').all().length) {
      throw new ImportError('В исходной базе нарушены связи между записями.');
    }
    const names = source
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => row.name);
    if (
      names.some((name) => !allTables.includes(name)) ||
      [...importedTables, ...requiredTemporaryTables].some((name) => !names.includes(name))
    ) {
      throw new ImportError('Состав таблиц исходной базы не соответствует текущей схеме StudyHUB.');
    }
    const tables = {};
    for (const name of [
      ...importedTables,
      ...optionalTables.filter((name) => names.includes(name)),
    ]) {
      const columns = source.prepare(`PRAGMA table_info(${identifier(name)})`).all();
      const selected = columns.map((column) => identifier(column.name)).join(',');
      tables[name] = {
        columns,
        rows: source.prepare(`SELECT ${selected} FROM ${identifier(name)}`).all(),
      };
    }
    if (!tables.school_grades.columns.some((column) => column.name === 'status')) {
      throw new ImportError(
        'Сначала обновите рабочую копию SQLite текущей версией приложения до шкалы 0–100. Исходную резервную копию сохраните; порядок описан в database/README.md.',
      );
    }
    if (tables.studyhub_settings.rows.some((row) => row.key === markerKey)) {
      throw new ImportError('В исходной базе уже есть служебный маркер облачного переноса.');
    }
    if (
      tables.studyhub_settings.rows.some((row) => row.key === academicMigrationKey) &&
      (!tables.school_academic_seed_map ||
        ['academic_year', 'semester'].some(
          (name) => !tables.school_lessons.columns.some((column) => column.name === name),
        ))
    ) {
      throw new ImportError('Маркер академической миграции не соответствует исходной схеме.');
    }
    if (
      tables.studyhub_settings.rows.some((row) => row.key === lessonArchiveMigrationKey) &&
      !tables.school_lessons.columns.some((column) => column.name === 'archived_at')
    ) {
      throw new ImportError('Маркер архива занятий не соответствует исходной схеме.');
    }
    const skipped = Object.fromEntries(
      temporaryTables
        .filter((name) => names.includes(name))
        .map((name) => [
          name,
          source.prepare(`SELECT count(*) AS count FROM ${identifier(name)}`).get().count,
        ]),
    );
    source.exec('COMMIT;');
    return { tables, manifest: manifest(tables), skipped };
  } finally {
    source.close();
  }
}

function* batches(rows, columns) {
  let batch = [];
  let bytes = 0;
  for (const row of rows) {
    const size = columns.reduce((total, column) => {
      const value = row[column.name];
      return total + (value instanceof Uint8Array ? value.byteLength : String(value).length * 2);
    }, 0);
    if (batch.length && (batch.length >= batchRows || bytes + size > batchBytes)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(row);
    bytes += size;
  }
  if (batch.length) yield batch;
}

async function insertTable(db, name, table) {
  const columns = table.columns.map((column) => column.name);
  const oldRecords = name === 'school_issued_records' && !columns.includes('issued_at');
  if (oldRecords) columns.push('issued_at');
  // Insert parent practices before linked SRSP records, including across batches.
  const orderedRows =
    name === 'school_lessons'
      ? [
          ...table.rows.filter((row) => row.kind !== 'srsp'),
          ...table.rows.filter((row) => row.kind === 'srsp'),
        ]
      : table.rows;
  for (const rows of batches(orderedRows, table.columns)) {
    const values = rows.flatMap((row) =>
      columns.map((column) => {
        if (oldRecords && column === 'issued_at') return legacyRecordDay(row.document);
        return name === 'auth_users' && column === 'group_id' ? null : row[column];
      }),
    );
    const placeholders = rows.map(() => `(${columns.map(() => '?').join(',')})`).join(',');
    await db
      .prepare(
        `INSERT INTO ${identifier(name)} (${columns.map(identifier).join(',')}) VALUES ${placeholders}`,
      )
      .run(...values);
  }
}

async function restoreUserGroups(db, rows) {
  const users = rows.filter((row) => row.group_id !== null);
  for (let offset = 0; offset < users.length; offset += batchRows) {
    const batch = users.slice(offset, offset + batchRows);
    const cases = batch.map(() => 'WHEN ? THEN ?').join(' ');
    await db
      .prepare(
        `UPDATE auth_users SET group_id=CASE id ${cases} END WHERE id IN (${batch.map(() => '?').join(',')})`,
      )
      .run(...batch.flatMap((row) => [row.id, row.group_id]), ...batch.map((row) => row.id));
  }
}

async function rowCounts(db) {
  const counts = {};
  for (const name of allTables) {
    counts[name] = Number(
      (await db.prepare(`SELECT count(*) AS count FROM ${identifier(name)}`).get()).count,
    );
  }
  return counts;
}

async function verifyTarget(db, snapshot) {
  const tables = {};
  for (const name of snapshotTableNames(snapshot.tables)) {
    const columns = snapshot.tables[name].columns;
    const selected = columns.map((column) => identifier(column.name)).join(',');
    const filter = name === 'studyhub_settings' ? ' WHERE key<>?' : '';
    tables[name] = {
      columns,
      rows: await db
        .prepare(`SELECT ${selected} FROM ${identifier(name)}${filter}`)
        .all(...(filter ? [markerKey] : [])),
    };
  }
  const target = manifest(tables);
  if (
    target.snapshotHash !== snapshot.manifest.snapshotHash ||
    JSON.stringify(target.counts) !== JSON.stringify(snapshot.manifest.counts)
  ) {
    throw new ImportError('Число или содержимое целевых записей отличается от исходного снимка.');
  }
  for (const name of optionalTables.filter((name) => !snapshot.tables[name])) {
    // Old snapshots did not record subgroups. Only the exact derived assignments may appear.
    if (name === 'school_student_subgroups') {
      const assignments = await db
        .prepare('SELECT student_id,group_id,subgroup,seat FROM school_student_subgroups')
        .all();
      if (!assignments.length) continue;
      const expected = new Set(
        planSubgroupAssignments(
          snapshot.tables.auth_users.rows.filter((row) => row.role === 'student' && row.group_id),
        ).map((row) => JSON.stringify(row)),
      );
      if (
        expected.size !== assignments.length ||
        assignments.some(
          (row) =>
            !expected.has(
              JSON.stringify([
                row.student_id,
                row.group_id,
                Number(row.subgroup),
                Number(row.seat),
              ]),
            ),
        )
      )
        throw new ImportError(
          'Состав подгрупп отличается от состава, рассчитанного по исходному снимку.',
        );
      continue;
    }
    if (
      Number((await db.prepare(`SELECT count(*) AS count FROM ${identifier(name)}`).get()).count)
    ) {
      throw new ImportError('В целевой базе появились данные, отсутствующие в снимке.');
    }
  }
  const periodSource = snapshot.tables.school_period_marks;
  if (periodSource && !periodSource.columns.some((column) => column.name === 'exam_score')) {
    const extra = await db
      .prepare('SELECT count(*) AS count FROM school_period_marks WHERE exam_score IS NOT NULL')
      .get();
    if (Number(extra.count))
      throw new ImportError('В целевой базе появились баллы экзамена, отсутствующие в снимке.');
  }
}

async function assertSupabaseSchema(db) {
  const unrelated = await db
    .prepare(
      `SELECT 1 AS unrelated
       FROM pg_catalog.pg_class AS relation
       JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid=relation.relnamespace
       WHERE namespace.nspname='public'
         AND relation.relkind NOT IN ('i','I','t')
         AND NOT (
           (relation.relkind='r' AND relation.relname=ANY(?::text[]))
           OR (relation.relkind='v' AND relation.relname=ANY(?::text[]))
         )
       LIMIT 1`,
    )
    .get(allTables, applicationViews);
  if (unrelated) {
    throw new ImportError(
      'Схема public содержит посторонние таблицы, представления или другие отношения, включая объекты расширений. Используйте отдельный пустой проект Supabase для StudyHUB.',
    );
  }
}

async function restrictSupabaseAccess(db) {
  await db.exec(`
    REVOKE ALL PRIVILEGES ON SCHEMA public FROM PUBLIC, anon, authenticated;
    REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated;
  `);
}

export async function importSqliteSnapshot(db, snapshot, { supabase = false } = {}) {
  if (db.dialect !== 'postgres') {
    throw new ImportError('Для переноса необходима PostgreSQL-база в DATABASE_URL.');
  }
  // CREATE IF NOT EXISTS adds schema objects; it never clears existing records.
  if (!supabase) await db.exec(postgresSchema);
  return db.transaction(async (tx) => {
    // Broad schema grants must never be changed on a shared project, including
    // extension-owned relations. Check repeats before making any schema changes too.
    if (supabase) await assertSupabaseSchema(tx);
    // The Supabase schema and its revoked grants become visible in the same commit.
    if (supabase) await tx.exec(postgresSchema);
    await tx.exec(periodExamScoreUpgrade);
    await tx.exec(issuedHistoryUpgrade);
    await tx.exec(issuedHistoryIndex);
    await tx.exec(academicSeedMapSchema);
    if (supabase) await restrictSupabaseAccess(tx);
    const marker = await tx
      .prepare('SELECT value FROM studyhub_settings WHERE key=?')
      .get(markerKey);
    if (marker) {
      let previous;
      try {
        previous = JSON.parse(marker.value);
      } catch {
        throw new ImportError('Служебный маркер переноса повреждён; повторный импорт отклонён.');
      }
      if (JSON.stringify(previous) !== JSON.stringify(snapshot.manifest)) {
        throw new ImportError('Эта база уже получила другой снимок; повторный импорт отклонён.');
      }
      await verifyTarget(tx, snapshot);
      // A target imported by the previous application already has a matching
      // marker, but its verified original documents still need their issue day.
      const sourceRecords = snapshot.tables.school_issued_records;
      if (sourceRecords && !sourceRecords.columns.some((column) => column.name === 'issued_at')) {
        const undated = await tx
          .prepare("SELECT token,document FROM school_issued_records WHERE issued_at=''")
          .all();
        const setDay = tx.prepare(
          "UPDATE school_issued_records SET issued_at=? WHERE token=? AND issued_at=''",
        );
        for (const { token, document } of undated) {
          const day = legacyRecordDay(document);
          if (day) await setDay.run(day, token);
        }
      }
      if (!snapshot.tables.school_student_subgroups) await syncStudentSubgroups(tx);
      return { imported: false, counts: await rowCounts(tx), skipped: snapshot.skipped };
    }

    const initialCounts = await rowCounts(tx);
    if (Object.values(initialCounts).some((count) => count !== 0)) {
      throw new ImportError('Целевая база не пуста; перенос без точного маркера запрещён.');
    }
    await tx.exec(postgresDeanRoleUpgrade);
    await tx.exec(postgresStudyProgramsUpgrade);
    // A previously initialized but empty backend schema may predate the data extension.
    // Add its nullable lesson fields only after verifying that this target is empty.
    await tx.exec(`
      ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS family_name TEXT;
      ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS given_name TEXT;
      ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS patronymic TEXT;
      ALTER TABLE school_lessons ADD COLUMN IF NOT EXISTS academic_year INTEGER CHECK(academic_year BETWEEN 1900 AND 9999);
      ALTER TABLE school_lessons ADD COLUMN IF NOT EXISTS semester INTEGER CHECK(semester IN (1,2));
      ALTER TABLE school_lessons ADD COLUMN IF NOT EXISTS archived_at TEXT;
    `);
    // The source may already contain the archive marker. Recreate its indexes
    // before copying that marker, just as academic triggers are installed below.
    await tx.exec(lessonArchiveIndexes);
    for (const name of snapshotTableNames(snapshot.tables)) {
      await insertTable(tx, name, snapshot.tables[name]);
      if (name === 'school_groups') await restoreUserGroups(tx, snapshot.tables.auth_users.rows);
    }
    if (!snapshot.tables.school_student_subgroups) await syncStudentSubgroups(tx);
    await verifyTarget(tx, snapshot);
    // Copy historical rows before enabling write-time rules; a copied migration marker
    // must never stand in for the views and triggers it describes on the source database.
    if (snapshot.tables.studyhub_settings.rows.some((row) => row.key === academicMigrationKey)) {
      await installPostgresAcademicDataObjects({ query: (sql) => tx.exec(sql) });
    }
    // Academic installation creates views after the initial table revocation.
    if (supabase) await restrictSupabaseAccess(tx);
    await tx
      .prepare('INSERT INTO studyhub_settings(key,value) VALUES (?,?)')
      .run(markerKey, JSON.stringify(snapshot.manifest));
    const counts = await rowCounts(tx);
    if (temporaryTables.some((name) => counts[name] !== 0)) {
      throw new ImportError(
        'Облачные сессии и ограничения входа должны начинаться с пустых таблиц.',
      );
    }
    return { imported: true, counts, skipped: snapshot.skipped };
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--source' || !isAbsolute(args[1])) {
    throw new ImportError(
      'Использование: node --env-file-if-exists=.env.local scripts/import-sqlite-to-postgres.mjs --source <абсолютный путь к SQLite>',
    );
  }
  if (!process.env.DATABASE_URL) {
    throw new ImportError('Задайте DATABASE_URL для целевой PostgreSQL-базы.');
  }
  const snapshot = await readSqliteSnapshot(args[1]);
  const result = await importSqliteSnapshot(await getDatabase(), snapshot);
  console.log(
    result.imported ? 'Перенос завершён.' : 'Этот снимок уже перенесён; записи не изменены.',
  );
  console.log(JSON.stringify({ ...result, snapshotHash: snapshot.manifest.snapshotHash }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    // Driver messages may contain email addresses, file names or connection details.
    console.error(
      error instanceof ImportError
        ? error.message
        : 'Перенос не завершён. Данные транзакции отменены; исходная SQLite-база не изменена.',
    );
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}

import { studyProgramCheck, studyProgramPrefixes } from '../../lib/studyhub/study-programs.mjs';
import { postgresAdmissionUpgrade } from './group-admission.mjs';

// Runs in the caller's transaction, on the same search_path as the other migrations.
export const postgresStudyProgramsUpgrade = `
  DO $study_programs$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid='school_groups'::regclass AND conname='school_groups_program_check'
        AND contype='c' AND convalidated
        ${Object.keys(studyProgramPrefixes)
          .map((code) => `AND pg_get_constraintdef(oid) LIKE '%''${code}''%'`)
          .join('\n        ')}
    ) THEN
      ALTER TABLE school_groups DROP CONSTRAINT IF EXISTS school_groups_program_check,
        ADD CONSTRAINT school_groups_program_check ${studyProgramCheck};
    END IF;
  END;
  $study_programs$;
  ${postgresAdmissionUpgrade}
`;

const oldCheck = /CHECK\s*\(\s*program\s+IN\s*\(\s*'[A-Z]+'(?:\s*,\s*'[A-Z]+')*\s*\)\s*\)/i;
const requiresUpgrade = (sql) => {
  const check = sql?.match(oldCheck)?.[0];
  if (!check) return false;
  const codes = Array.from(check.matchAll(/'([A-Z]+)'/gi), ([, code]) => code);
  // An unfamiliar code could belong to a custom installation. Preserve that constraint.
  return (
    codes.every((code) => Object.hasOwn(studyProgramPrefixes, code)) &&
    Object.keys(studyProgramPrefixes).some((code) => !codes.includes(code))
  );
};
const tableStart =
  /^CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"school_groups"|school_groups)(?=\s*\()/i;
const definition = (db) =>
  db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='school_groups'").get()
    ?.sql;

export function migrateSqliteStudyPrograms(db) {
  if (db.isTransaction) throw new Error('Study program migration requires its own transaction.');
  if (!requiresUpgrade(definition(db))) return { migrated: false };
  const { foreign_keys: foreignKeys } = db.prepare('PRAGMA foreign_keys').get();
  const { legacy_alter_table: legacyAlter } = db.prepare('PRAGMA legacy_alter_table').get();
  try {
    db.exec('PRAGMA foreign_keys=OFF; PRAGMA legacy_alter_table=ON; BEGIN IMMEDIATE;');
    const sql = definition(db);
    if (!requiresUpgrade(sql)) {
      db.exec('COMMIT');
      return { migrated: false };
    }
    if (!tableStart.test(sql)) throw new Error('Unrecognized school_groups table definition.');
    const properties = db
      .prepare(
        `
      SELECT sql FROM sqlite_schema WHERE tbl_name='school_groups'
        AND type IN ('index','trigger') AND sql IS NOT NULL ORDER BY rowid
    `,
      )
      .all();
    const columns = db
      .prepare('PRAGMA table_info(school_groups)')
      .all()
      .map(({ name }) => '"' + name.replaceAll('"', '""') + '"')
      .join(',');
    db.exec(
      sql
        .replace(tableStart, 'CREATE TABLE school_groups_programs_new')
        .replace(oldCheck, studyProgramCheck),
    );
    db.exec(`
      INSERT INTO school_groups_programs_new(${columns}) SELECT ${columns} FROM school_groups;
      DROP TABLE school_groups;
      ALTER TABLE school_groups_programs_new RENAME TO school_groups;
    `);
    for (const { sql: statement } of properties) db.exec(statement);
    if (db.prepare('PRAGMA foreign_key_check').get())
      throw new Error('Invalid group reference after study program migration.');
    db.exec('COMMIT');
    return { migrated: true };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec(`PRAGMA legacy_alter_table=${legacyAlter}; PRAGMA foreign_keys=${foreignKeys};`);
  }
}

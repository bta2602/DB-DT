import { authUserRoleCheck } from '../schema.mjs';
import {
  refreshPostgresTeachingRoleTriggers,
  sqliteTeachingRoleUpgrade,
} from './academic-data.mjs';

const roleCheck =
  /CHECK\s*\(\s*role\s+IN\s*\(\s*'student'\s*,\s*'teacher'\s*,\s*'admin'\s*(,\s*'dean'\s*)?\)\s*\)/i;
const userTable =
  /^CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:"auth_users"|auth_users)(?=\s*\()/i;

function sqliteRoleDefinition(db) {
  const { sql } =
    db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='auth_users'").get() ??
    {};
  const match = sql?.match(roleCheck);
  if (!match) throw new Error('Unrecognized auth_users role constraint.');
  return { sql, includesDean: Boolean(match[1]) };
}

export function migrateSqliteDeanRole(db) {
  if (db.isTransaction) throw new Error('Dean role migration requires its own transaction.');
  if (sqliteRoleDefinition(db).includesDean && !sqliteTeachingRoleUpgrade(db))
    return { migrated: false };

  const { foreign_keys: foreignKeys } = db.prepare('PRAGMA foreign_keys').get();
  const { legacy_alter_table: legacyAlter } = db.prepare('PRAGMA legacy_alter_table').get();
  // Keep incoming foreign keys, views and triggers referring to auth_users during the swap.
  try {
    db.exec('PRAGMA foreign_keys=OFF; PRAGMA legacy_alter_table=ON; BEGIN IMMEDIATE;');
    const { sql, includesDean } = sqliteRoleDefinition(db);
    if (!includesDean) {
      const create = sql.replace(userTable, 'CREATE TABLE auth_users_dean_new');
      if (create === sql) throw new Error('Unrecognized auth_users table definition.');
      const properties = db
        .prepare(
          "SELECT sql FROM sqlite_schema WHERE tbl_name='auth_users' AND type IN ('index','trigger') AND sql IS NOT NULL ORDER BY rowid",
        )
        .all();
      const columns = db
        .prepare('PRAGMA table_info(auth_users)')
        .all()
        .map(({ name }) => `"${name.replaceAll('"', '""')}"`)
        .join(',');
      db.exec(create.replace(roleCheck, authUserRoleCheck));
      db.exec(`
        INSERT INTO auth_users_dean_new(${columns}) SELECT ${columns} FROM auth_users;
        DROP TABLE auth_users;
        ALTER TABLE auth_users_dean_new RENAME TO auth_users;
      `);
      for (const property of properties) db.exec(property.sql);
      if (db.prepare('PRAGMA foreign_key_check').get())
        throw new Error('Foreign key check failed after the dean role migration.');
    }
    const teachingUpgrade = sqliteTeachingRoleUpgrade(db);
    if (teachingUpgrade) db.exec(teachingUpgrade);
    db.exec('COMMIT');
    return { migrated: !includesDean || Boolean(teachingUpgrade) };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec(`PRAGMA legacy_alter_table=${legacyAlter}; PRAGMA foreign_keys=${foreignKeys};`);
  }
}

// PostgreSQL names the role constraint from the original schema auth_users_role_check.
export const postgresDeanRoleUpgrade = `
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid='auth_users'::regclass
        AND conname='auth_users_role_check'
        AND contype='c'
        AND convalidated
        AND strpos(pg_get_constraintdef(oid), quote_literal('dean')) > 0
    ) THEN
      ALTER TABLE auth_users
        DROP CONSTRAINT IF EXISTS auth_users_role_check,
        ADD CONSTRAINT auth_users_role_check ${authUserRoleCheck};
    END IF;
  END;
  $$;
`;

/** PostgreSQL upgrades run through maintenance commands instead of server startup. */
export async function migratePostgresDeanRole(client) {
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout='10s'");
    await client.query('SELECT pg_advisory_xact_lock(62846321)');
    await client.query('LOCK TABLE auth_users IN ACCESS EXCLUSIVE MODE');
    await client.query(postgresDeanRoleUpgrade);
    await refreshPostgresTeachingRoleTriggers(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

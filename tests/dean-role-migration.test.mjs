import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  authSchema,
  authUserRoleCheck,
  schoolSchema,
  learningSchema,
} from '../database/schema.mjs';
import {
  migrateSqliteDeanRole,
  migratePostgresDeanRole,
  postgresDeanRoleUpgrade,
} from '../database/migrations/dean-role.mjs';
import { parseDeanTarget } from '../scripts/migrate-dean-role.mjs';

const legacyAuthSchema = authSchema.replace(
  authUserRoleCheck,
  "CHECK (role IN ('student','teacher','admin'))",
);

function openSchool(t, schema) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(schema + schoolSchema);
  db.exec('ALTER TABLE auth_users ADD COLUMN group_id TEXT REFERENCES school_groups(id)');
  db.exec(learningSchema);
  return db;
}

const insertUser =
  'INSERT INTO auth_users(id,email,name,password_hash,role,created_at) VALUES (?,?,?,?,?,?)';

test('Fresh SQLite accepts the dean role and continues to reject unknown roles', (t) => {
  const db = openSchool(t, authSchema);
  assert.deepEqual(migrateSqliteDeanRole(db), { migrated: false });
  db.prepare(insertUser).run('dean', 'dean@example.test', 'Dean', 'hash', 'dean', 10);
  assert.equal(db.prepare("SELECT role FROM auth_users WHERE id='dean'").get().role, 'dean');
  assert.throws(() => db.exec("UPDATE auth_users SET role='unknown'"), /CHECK/);
});

test('Legacy SQLite migration preserves auth, academic data, indexes, views and triggers', (t) => {
  const db = openSchool(t, legacyAuthSchema);
  db.prepare(insertUser).run('student', 'student@example.test', 'Student', 'hash', 'student', 10);
  db.prepare(insertUser).run('teacher', 'teacher@example.test', 'Teacher', 'hash', 'teacher', 10);
  db.exec(`
    ALTER TABLE auth_users ADD COLUMN local_note TEXT;
    INSERT INTO school_groups(id,name,name_key,course,curator_id) VALUES ('g','Group','group',1,'teacher');
    UPDATE auth_users SET group_id='g',version=4,local_note='keep' WHERE id='student';
    INSERT INTO auth_sessions VALUES ('token','student','csrf',999);
    INSERT INTO school_subjects(id,name,name_key) VALUES ('s','Subject','subject');
    INSERT INTO school_period_marks(group_id,subject_id,student_id,academic_year,semester,exam_score)
      VALUES ('g','s','student',2026,1,7000);
    CREATE TABLE user_audit (name TEXT);
    CREATE TRIGGER record_name AFTER UPDATE OF name ON auth_users
      BEGIN INSERT INTO user_audit VALUES (NEW.name); END;
    CREATE TRIGGER check_curator AFTER UPDATE OF curator_id ON school_groups
      BEGIN SELECT id FROM auth_users WHERE id=NEW.curator_id; END;
    CREATE VIEW current_students AS SELECT id FROM auth_users WHERE role='student';
  `);
  assert.throws(() => db.exec("UPDATE auth_users SET role='dean' WHERE id='teacher'"), /CHECK/);
  assert.deepEqual(migrateSqliteDeanRole(db), { migrated: true });
  assert.deepEqual(migrateSqliteDeanRole(db), { migrated: false });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA legacy_alter_table').get().legacy_alter_table, 0);
  assert.deepEqual(
    { ...db.prepare("SELECT * FROM auth_sessions WHERE token_hash='token'").get() },
    { token_hash: 'token', user_id: 'student', csrf_token: 'csrf', expires_at: 999 },
  );
  const student = db.prepare("SELECT * FROM auth_users WHERE id='student'").get();
  assert.equal(student.group_id, 'g');
  assert.equal(student.version, 4);
  assert.equal(student.local_note, 'keep');
  assert.equal(student.password_hash, 'hash');
  assert.equal(db.prepare('SELECT exam_score FROM school_period_marks').get().exam_score, 7000);
  assert.equal(db.prepare('SELECT id FROM current_students').get().id, 'student');
  assert.equal(db.prepare('SELECT curator_id FROM school_groups').get().curator_id, 'teacher');
  assert.ok(
    db
      .prepare('PRAGMA index_list(auth_users)')
      .all()
      .some(({ name }) => name === 'auth_users_group'),
  );
  db.exec(
    "UPDATE school_groups SET curator_id='teacher'; UPDATE auth_users SET name='Updated' WHERE id='student'",
  );
  assert.equal(db.prepare('SELECT name FROM user_audit').get().name, 'Updated');
  db.prepare(insertUser).run('dean', 'dean@example.test', 'Dean', 'hash', 'dean', 10);
  assert.throws(() => db.exec("UPDATE auth_sessions SET user_id='missing'"), /FOREIGN KEY/);
  db.exec(
    "INSERT INTO auth_sessions VALUES ('dean-token','dean','csrf',999); DELETE FROM auth_users WHERE id='dean'",
  );
  assert.equal(
    db.prepare("SELECT 1 FROM auth_sessions WHERE token_hash='dean-token'").get(),
    undefined,
  );
});

test('SQLite migration rolls back and restores foreign-key enforcement on inconsistent data', (t) => {
  const db = openSchool(t, legacyAuthSchema);
  db.prepare(insertUser).run('admin', 'admin@example.test', 'Admin', 'hash', 'admin', 10);
  db.exec(`
    PRAGMA foreign_keys=OFF;
    INSERT INTO auth_sessions VALUES ('token','missing','csrf',999);
    PRAGMA foreign_keys=ON;
  `);
  assert.throws(() => migrateSqliteDeanRole(db), /Foreign key check failed/);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA legacy_alter_table').get().legacy_alter_table, 0);
  assert.equal(db.prepare('SELECT user_id FROM auth_sessions').get().user_id, 'missing');
  assert.throws(() => db.exec("UPDATE auth_users SET role='dean'"), /CHECK/);
  assert.equal(db.isTransaction, false);
});

test('PostgreSQL command locks the table and applies the same upgrade as import', async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
    },
  };
  await migratePostgresDeanRole(client);
  assert.equal(queries[0], 'BEGIN');
  assert.ok(queries.includes('LOCK TABLE auth_users IN ACCESS EXCLUSIVE MODE'));
  assert.ok(queries.includes(postgresDeanRoleUpgrade));
  assert.equal(queries.at(-1), 'COMMIT');

  const failure = new Error('migration failure');
  const brokenClient = {
    async query(sql) {
      queries.push(sql);
      if (sql === postgresDeanRoleUpgrade) throw failure;
    },
  };
  await assert.rejects(migratePostgresDeanRole(brokenClient), failure);
  assert.equal(queries.at(-1), 'ROLLBACK');
});

test('PostgreSQL command verifies the direct host or the Supabase session project', () => {
  const projectHost = 'db.projectref.supabase.co';
  const pooler = 'aws-0-region.pooler.supabase.com';
  const args = ['--host', projectHost, '--apply'];
  const direct = `postgresql://postgres:private@${projectHost}:5432/postgres`;
  const session = `postgresql://postgres.projectref:private@${pooler}:5432/postgres`;

  assert.equal(parseDeanTarget(args, { DIRECT_DATABASE_URL: direct }), direct);
  assert.equal(parseDeanTarget(args, { DIRECT_DATABASE_URL: direct.replace(':5432', '') }), direct);
  assert.equal(parseDeanTarget(args, { DATABASE_URL_UNPOOLED: session }), session);
  for (const url of [
    direct.replace(':5432', ':6543'),
    session.replace(':5432', ':6543'),
    session.replace('postgres.projectref', 'postgres.otherproject'),
    `${session}?user=postgres.otherproject`,
    `${session}?host=other.example`,
    `${session}?port=6543`,
  ]) {
    assert.throws(
      () => parseDeanTarget(args, { DATABASE_URL_UNPOOLED: url }),
      /PostgreSQL URL|session pooler|совпадающим/,
    );
  }
  assert.throws(() => parseDeanTarget(args, { DATABASE_URL: direct }), /DATABASE_URL_UNPOOLED/);
  assert.throws(
    () => parseDeanTarget(args.slice(0, 2), { DIRECT_DATABASE_URL: direct }),
    /--apply/,
  );
});

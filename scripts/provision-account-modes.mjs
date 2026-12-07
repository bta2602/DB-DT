import { generateAccountPassword } from './account-password.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ensureAccountModesSchema } from '../database/account-modes.mjs';
import { closeDatabase, runTransaction } from '../database/connection.mjs';
import { provisionAdmin, saveAcademicConfig, saveDirectory } from '../lib/studyhub/auth-store.mjs';

async function createProfile(db, ownerId, role) {
  const id = randomUUID();
  await db
    .prepare(
      `
    INSERT INTO auth_users(id,email,name,family_name,given_name,patronymic,password_hash,role,created_at,is_demo)
    SELECT ?,?,name,family_name,given_name,patronymic,'profile-only',?,?,0 FROM auth_users WHERE id=?
  `,
    )
    .run(id, `${role}-${id}@profiles.invalid`, role, Date.now(), ownerId);
  return id;
}

async function enrollStudent(db, owner, studentId, groupId) {
  const profile = await db
    .prepare(
      'SELECT name, email, family_name, given_name, patronymic, group_id, version FROM auth_users WHERE id=?',
    )
    .get(studentId);
  if (profile.group_id === groupId) return;
  const names =
    profile.given_name && profile.family_name
      ? {
          familyName: profile.family_name,
          givenName: profile.given_name,
          patronymic: profile.patronymic,
        }
      : { name: profile.name };
  await saveDirectory(
    owner,
    'users',
    {
      ...names,
      email: profile.email,
      role: 'student',
      groupId,
      version: profile.version,
    },
    studentId,
  );
}

async function assignTeacher(db, owner, teacherId, groupId, subjectId) {
  const group = await db.prepare('SELECT language FROM school_groups WHERE id=?').get(groupId);
  if (!group?.language) throw new Error('Сначала укажите язык обучения группы в справочнике.');
  const subjects = await db
    .prepare('SELECT subject_id FROM school_teacher_subjects WHERE teacher_id=?')
    .all(teacherId);
  if (!subjects.some((row) => row.subject_id === subjectId)) {
    await saveAcademicConfig(owner, 'teacher-subjects', {
      teacherId,
      subjectIds: [...subjects.map((row) => row.subject_id), subjectId],
    });
  }
  const languages = await db
    .prepare('SELECT language FROM school_teacher_languages WHERE teacher_id=?')
    .all(teacherId);
  if (!languages.some((row) => row.language === group.language)) {
    await saveAcademicConfig(owner, 'teacher-languages', {
      teacherId,
      languages: [...languages.map((row) => row.language), group.language],
    });
  }
  await saveDirectory(owner, 'teaching-assignments', { teacherId, groupId, subjectId });
}

/** The owner logs in with one password. The linked users only own academic records. */
export async function provisionAccountModes({
  email,
  name,
  password,
  groupId,
  subjectId,
  onCreate,
}) {
  if (subjectId && !groupId) throw new Error('Для назначения предмета укажите группу.');
  if (process.env.STUDYHUB_DEMO_MODE === 'true')
    throw new Error('Выберите базу обычного режима StudyHUB.');
  return runTransaction(async (db) => {
    const demo = await db
      .prepare(
        "SELECT 1 FROM studyhub_settings WHERE key='dataset_mode' AND value='demo' UNION ALL SELECT 1 FROM auth_users WHERE is_demo=1 LIMIT 1",
      )
      .get();
    if (demo)
      throw new Error(
        'Личные аккаунты с тремя режимами создаются в базе обычного режима StudyHUB.',
      );
    await ensureAccountModesSchema(db);
    const { user, created } = await provisionAdmin({ email, name, password });
    let modes = await db
      .prepare(
        'SELECT student_id AS studentId, teacher_id AS teacherId FROM auth_account_modes WHERE account_id=?',
      )
      .get(user.id);
    if (!modes) {
      const studentId = await createProfile(db, user.id, 'student');
      const teacherId = await createProfile(db, user.id, 'teacher');
      await db
        .prepare('INSERT INTO auth_account_modes(account_id,student_id,teacher_id) VALUES (?,?,?)')
        .run(user.id, studentId, teacherId);
      modes = { studentId, teacherId };
    }
    if (groupId) await enrollStudent(db, user, modes.studentId, groupId);
    if (subjectId) await assignTeacher(db, user, modes.teacherId, groupId, subjectId);
    if (created && onCreate) await onCreate(user);
    return { user, created, ...modes };
  });
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { group: { type: 'string' }, subject: { type: 'string' } },
  });
  if (positionals.length !== 2) {
    throw new Error(
      'Использование: npm run account:modes -- email@example.com "Имя Фамилия" [--group ID] [--subject ID]',
    );
  }
  const [email, name] = positionals;
  const password = generateAccountPassword(24);
  const directory = join(homedir(), '.studyhub', 'access');
  const result = await provisionAccountModes({
    email,
    name,
    password,
    groupId: values.group,
    subjectId: values.subject,
    async onCreate(user) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const credentialsPath = join(directory, `account-${user.id}.txt`);
      await writeFile(credentialsPath, `StudyHUB\nПочта: ${user.email}\nПароль: ${password}\n`, {
        flag: 'wx',
        mode: 0o600,
      });
    },
  });
  console.log(`Три режима доступны для ${result.user.email}.`);
  const credentialsPath = join(directory, `account-${result.user.id}.txt`);
  if (await stat(credentialsPath, { throwIfNoEntry: false }))
    console.log(`Файл для входа: ${credentialsPath}`);
  else console.log('Используйте действующий пароль администратора.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Не удалось подготовить аккаунт.');
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}

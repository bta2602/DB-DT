import assert from 'node:assert/strict';
import { basename, dirname, isAbsolute, join } from 'node:path';
import test, { after } from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import {
  createGuestSession,
  bootstrapFor,
  isDemoEnabled,
  readSession,
  registerStudent,
  saveDirectory,
  seedDemoDataset,
  signIn,
  signInDemo,
} from '../lib/studyhub/auth-store.mjs';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';
import { createDemoData } from '../database/seeds/demo-data.mjs';

const directory = process.env.STUDYHUB_TEST_STORAGE_DIR;

after(async () => {
  await closeDatabase();
});

test(
  'An ordinary account database cannot be opened through demo role switching',
  {
    skip: !directory && 'Run through npm test to provide an isolated temporary directory.',
  },
  async () => {
    assert.ok(
      isAbsolute(directory) && basename(dirname(directory)).startsWith('studyhub-api-tests-'),
    );
    process.env.STUDYHUB_DATA_DIR = directory;
    process.env.STUDYHUB_DEMO_MODE = 'false';
    const guest = await createGuestSession();
    const session = await registerStudent(
      {
        name: 'Пользователь отдельной рабочей базы',
        email: 'isolated-real-account@example.test',
        privacyVersion: legalVersions.privacy,
        termsVersion: legalVersions.terms,
        birthDate: '2003-10-20',
        password: 'storage-test-Password-2026!',
        passwordConfirmation: 'storage-test-Password-2026!',
      },
      guest.token,
    );
    assert.equal(await isDemoEnabled(), false);
    const row = await (await getDatabase()).prepare('SELECT birth_date FROM auth_users WHERE email=?').get('isolated-real-account@example.test');
    assert.equal(row.birth_date, '2003-10-20');
    await assert.rejects(
      () => signInDemo('admin', session.token),
      (error) => error.code === 'DEMO_DISABLED',
    );

    process.env.STUDYHUB_DEMO_MODE = 'true';
    await assert.rejects(
      () => isDemoEnabled(),
      (error) => error.code === 'DEMO_REQUIRES_EMPTY_DATABASE',
    );
    await assert.rejects(
      () => signInDemo('admin', session.token),
      (error) => error.code === 'DEMO_REQUIRES_EMPTY_DATABASE',
    );

    process.env.STUDYHUB_DEMO_MODE = 'false';
    assert.equal((await readSession(session.token)).user.id, session.user.id);
    assert.equal((await readSession(session.token)).user.role, 'student');

    process.env.STUDYHUB_DEMO_MODE = 'true';
    delete process.env.STUDYHUB_DATA_DIR;
    await assert.rejects(
      () => isDemoEnabled(),
      (error) => error.code === 'DEMO_STORAGE_REQUIRED',
    );
  },
);

test(
  'Reserved fixtures stay usable by maintenance, with shared browser sessions and logins retired',
  {
    skip: !directory && 'Run through npm test to provide an isolated temporary directory.',
  },
  async () => {
    assert.ok(
      isAbsolute(directory) && basename(dirname(directory)).startsWith('studyhub-api-tests-'),
    );
    process.env.STUDYHUB_DATA_DIR = join(dirname(directory), 'protected-demo-roles');
    process.env.STUDYHUB_DEMO_MODE = 'true';
    const snapshot = createDemoData();
    const passwords = Object.fromEntries(
      snapshot.data.users.map((user) => [user.id, 'isolated-test-Password-2026!']),
    );
    await seedDemoDataset(snapshot, passwords);
    const admin = (await signInDemo('admin', (await createGuestSession()).token)).user;

    for (const role of ['admin', 'teacher', 'student']) {
      const legacySession = await signInDemo(role, '');
      const profile = legacySession.user;
      assert.equal(await readSession(legacySession.token), null);
      await assert.rejects(
        signIn({ email: profile.email, password: passwords[profile.id] }, ''),
        (error) => error.status === 401 && error.code === 'INVALID_CREDENTIALS',
      );
      const input = {
        name: profile.name,
        email: profile.email,
        role: role === 'student' ? 'teacher' : 'student',
        groupId: null,
        version: profile.version,
      };
      await assert.rejects(
        saveDirectory(admin, 'users', input, profile.id),
        (error) => error.status === 409 && error.code === 'DEMO_PROFILE_REQUIRED',
      );

      await saveDirectory(
        admin,
        'users',
        {
          ...input,
          email: `edited-${role}@example.test`,
          role,
          groupId: profile.groupId,
        },
        profile.id,
      );
      const switched = (await signInDemo(role, '')).user;
      assert.equal(switched.role, role);
      assert.equal(switched.name, profile.name);
      assert.equal(switched.email, `edited-${role}@example.test`);
    }

    await saveDirectory(admin, 'users', {
      name: 'Дополнительный учебный аккаунт',
      email: 'changeable-role@example.test',
      role: 'student',
      groupId: null,
      password: 'isolated-test-Password-2026!',
    });
    const ordinary = (await bootstrapFor(admin)).users.find(
      (user) => user.email === 'changeable-role@example.test',
    );
    assert.ok(ordinary);
    await saveDirectory(
      admin,
      'users',
      {
        name: ordinary.name,
        email: ordinary.email,
        role: 'teacher',
        groupId: null,
        version: ordinary.version,
      },
      ordinary.id,
    );
    assert.equal(
      (await bootstrapFor(admin)).users.find((user) => user.id === ordinary.id).role,
      'teacher',
    );
  },
);

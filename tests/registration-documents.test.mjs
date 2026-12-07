import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { registrationConsentsSchema } from '../database/schema.mjs';
import { registerStudent } from '../lib/studyhub/auth-store.mjs';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';

test('registration records both editions atomically and leaves legacy accounts untouched', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studyhub-consents-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = directory;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase();
    await db
      .prepare(
        "INSERT INTO auth_users(id,email,name,password_hash,role,created_at) VALUES ('legacy','legacy@example.test','Legacy','unused','student',1)",
      )
      .run();
    await db.exec(registrationConsentsSchema);
    assert.equal(
      (await db.prepare('SELECT count(*) AS n FROM auth_registration_consents').get()).n,
      0,
    );
    const password = randomUUID() + 'A9!';
    const input = {
      name: 'Тестовый Студент',
      birthDate: '2004-02-29',
      email: 'applicant@example.test',
      password,
      passwordConfirmation: password,
      privacyVersion: legalVersions.privacy,
      termsVersion: legalVersions.terms,
    };
    const start = Date.now();
    const session = await registerStudent(input, '');
    const record = await db
      .prepare('SELECT * FROM auth_registration_consents WHERE user_id=?')
      .get(session.user.id);
    assert.equal(record.privacy_version, legalVersions.privacy);
    assert.equal(record.terms_version, legalVersions.terms);
    assert.ok(
      Date.parse(record.accepted_at) >= start && Date.parse(record.accepted_at) <= Date.now(),
    );
    await db.exec(
      "CREATE TRIGGER fail_document_write BEFORE INSERT ON auth_registration_consents BEGIN SELECT RAISE(ABORT, 'fixture error'); END;",
    );
    await assert.rejects(
      () => registerStudent({ ...input, email: 'second@example.test' }, ''),
      /fixture error/,
    );
    assert.equal(
      (
        await db
          .prepare("SELECT count(*) AS n FROM auth_users WHERE email='second@example.test'")
          .get()
      ).n,
      0,
    );
    assert.equal(
      (await db.prepare('SELECT count(*) AS n FROM auth_registration_consents').get()).n,
      1,
    );
  } finally {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

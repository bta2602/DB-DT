import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';
import test from 'node:test';
import { closeDatabase } from '../database/connection.mjs';
import { provisionAccountModes } from '../scripts/provision-account-modes.mjs';
import { TestClient } from './http-client.mjs';

test('one personal login has three scoped profiles and a separate active mode per session', async (t) => {
  const baseUrl = process.env.TEST_BASE_URL;
  assert.ok(baseUrl && process.env.STUDYHUB_DEMO_MODE === 'false' && !process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseUrl).hostname));
  assert.ok(basename(dirname(process.env.STUDYHUB_DATA_DIR)).startsWith('studyhub-api-tests-'));
  t.after(closeDatabase);
  const email = `owner-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const input = { name: 'Айдар Тестов', email, password };
  const owner = await provisionAccountModes(input);
  const repeated = await provisionAccountModes({
    ...input,
    password: randomBytes(24).toString('base64url'),
  });
  assert.equal(repeated.studentId, owner.studentId);
  assert.equal(repeated.teacherId, owner.teacherId);

  const client = new TestClient(baseUrl);
  const otherSession = new TestClient(baseUrl);
  const ordinary = new TestClient(baseUrl);
  const setMode = (browser, role, status = 200) =>
    browser.call('/api/auth/mode', { method: 'POST', body: { role } }, status);
  await ordinary.session();
  await setMode(ordinary, 'admin', 401);
  await ordinary.call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Студент Тестовый',
      email: `student-${randomUUID()}@example.test`,
      password,
      passwordConfirmation: password,
    },
  });
  await setMode(ordinary, 'admin', 403);
  assert.equal((await ordinary.session()).user.role, 'student');

  const initial = await client.login(email, password);
  assert.equal(initial.user.role, 'admin');
  assert.deepEqual([...initial.availableModes].sort(), ['admin', 'student', 'teacher']);
  await otherSession.login(email, password);
  const subject = { method: 'POST', body: { name: `Предмет ${randomUUID()}` } };
  for (const [role, profileId] of [
    ['teacher', owner.teacherId],
    ['student', owner.studentId],
    ['admin', initial.user.id],
  ]) {
    const oldCsrf = client.csrf;
    await setMode(client, role);
    const session = await client.session();
    assert.notEqual(client.csrf, oldCsrf);
    assert.equal(session.accountEmail, email);
    assert.equal(session.user.role, role);
    assert.equal(session.user.id, profileId);
    if (role === 'teacher') {
      await client.call('/api/profile', {
        method: 'PATCH',
        body: { givenName: 'Айдар', familyName: 'Сериков', version: session.user.version },
      });
    }
    const otherUser = (await otherSession.session()).user;
    assert.equal(otherUser.role, 'admin');
    assert.equal(otherUser.familyName, 'Сериков');
    if (role !== 'teacher') assert.equal(session.user.familyName, 'Сериков');
    await client.call('/api/subjects', subject, role === 'admin' ? 200 : 403);
    const data = await client.bootstrap();
    if (role === 'student') assert.ok(data.grades.every((row) => row.studentId === profileId));
  }
  await client.call('/api/auth/logout', { method: 'POST', body: {} });
  assert.equal((await client.session()).user, null);
  await setMode(client, 'teacher', 401);
});

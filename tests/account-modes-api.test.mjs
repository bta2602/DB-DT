import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';
import test from 'node:test';
import { closeDatabase } from '../database/connection.mjs';
import { provisionAccountModes } from '../scripts/provision-account-modes.mjs';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';
import { TestClient } from './http-client.mjs';

test('one personal login has three scoped profiles and a separate active mode per session', async (t) => {
  const baseUrl = process.env.TEST_BASE_URL;
  assert.ok(baseUrl && process.env.STUDYHUB_DEMO_MODE === 'false' && !process.env.DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseUrl).hostname));
  assert.ok(basename(dirname(process.env.STUDYHUB_DATA_DIR)).startsWith('studyhub-api-tests-'));
  t.after(closeDatabase);
  const email = `owner-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString('base64url') + 'A9!';
  const input = { name: 'Айдар Тестов', email, password };
  const owner = await provisionAccountModes(input);
  const repeated = await provisionAccountModes({
    ...input,
    password: randomBytes(24).toString('base64url') + 'A9!',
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
      birthDate: '2003-10-20',
      privacyVersion: legalVersions.privacy,
      termsVersion: legalVersions.terms,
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
  await t.test(
    'deletion requests belong to the login account; only an active admin can review and reply',
    async () => {
      const endpoint = '/api/privacy/deletion',
        inbox = endpoint + '/inbox';
      const post = (body = {}) => ({ method: 'POST', body });
      const change = (body) => ({ method: 'PATCH', body });
      const guest = new TestClient(baseUrl);
      await guest.call(endpoint, {}, 401);
      await guest.call(inbox, {}, 401);
      await ordinary.call(inbox, {}, 403);
      await ordinary.call(endpoint, { ...post(), headers: { 'X-CSRF-Token': 'stale' } }, 403);
      await ordinary.call(endpoint, post({ accountId: initial.user.id }), 422);
      await setMode(client, 'student');
      const [one, two] = await Promise.all([
        client.call(endpoint, post()),
        otherSession.call(endpoint, post()),
      ]);
      const { id, version } = one.data.item;
      assert.equal(two.data.item.id, id);
      assert.equal((await ordinary.call(endpoint)).data.item, null);
      await client.call(inbox, {}, 403);
      await client.call(inbox, change({ id, version, status: 'reviewing' }), 403);
      const listed = (await otherSession.call(inbox)).data.items;
      assert.equal(listed.filter((item) => item.id === id).length, 1);
      assert.equal(listed.find((item) => item.id === id).email, email);
      await otherSession.call(inbox, change({ id, version, status: 'reviewing' }));
      await otherSession.call(
        inbox,
        change({ id, version, status: 'answered', response: 'Old version' }),
        409,
      );
      await setMode(client, 'teacher');
      const reviewed = (await client.call(endpoint)).data.item;
      assert.equal(reviewed.id, id);
      assert.equal(reviewed.status, 'reviewing');
      await otherSession.call(
        inbox,
        change({ id, version: reviewed.version, status: 'answered', response: ' ' }),
        422,
      );
      await otherSession.call(
        inbox,
        change({
          id,
          version: reviewed.version,
          status: 'answered',
          response: 'Проверяем сроки хранения архива.',
        }),
      );
      const answered = (await client.call(endpoint, post())).data.item;
      assert.equal(answered.id, id);
      assert.equal(answered.status, 'answered');
      assert.equal(answered.response, 'Проверяем сроки хранения архива.');
      assert.equal(
        (await ordinary.call(endpoint + '?accountId=' + initial.user.id)).data.item,
        null,
      );
      const relogin = new TestClient(baseUrl);
      await relogin.login(email, password);
      assert.equal((await relogin.call(endpoint)).data.item.response, answered.response);
      const newItem = (await relogin.call(endpoint, post({ previousId: id }))).data.item;
      assert.notEqual(newItem.id, id);
      assert.equal(
        (await relogin.call(endpoint, post({ previousId: id }))).data.item.id,
        newItem.id,
      );
      await relogin.call('/api/auth/logout', post());
      await setMode(client, 'admin');
    },
  );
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
      await client.call(
        '/api/profile',
        {
          method: 'PATCH',
          body: { givenName: 'Айдар', familyName: 'Сериков', version: session.user.version },
        },
        403,
      );
      const endpoint = '/api/profile/corrections',
        inbox = endpoint + '/inbox';
      const { current } = (await client.call(endpoint)).data;
      const desired = {
        ...current,
        familyName: 'Сериков',
        givenName: 'Айдар',
        birthDate: '1998-07-18',
      };
      const { item } = (await client.call(endpoint, { method: 'POST', body: desired })).data;
      const approve = { method: 'PATCH', body: { id: item.id, status: 'approved' } };
      assert.equal((await otherSession.call(endpoint)).data.items[0].id, item.id);
      assert.equal(
        (await otherSession.call(inbox)).data.items.find((row) => row.id === item.id).canReview,
        false,
      );
      await client.call(inbox, approve, 403);
      await otherSession.call(inbox, approve, 403);
      await otherSession.call(
        '/api/users/' + profileId,
        {
          method: 'PATCH',
          body: {
            ...desired,
            email: session.user.email,
            role,
            groupId: null,
            version: session.user.version,
          },
        },
        403,
      );
      const reviewerEmail = `reviewer-${randomUUID()}@example.test`;
      await otherSession.call('/api/users', {
        method: 'POST',
        body: {
          givenName: 'Ирина',
          familyName: 'Тестова',
          role: 'admin',
          email: reviewerEmail,
          groupId: null,
          password,
        },
      });
      const reviewer = new TestClient(baseUrl);
      await reviewer.login(reviewerEmail, password);
      await reviewer.call(inbox, approve);
      assert.deepEqual((await client.call(endpoint)).data.current, desired);
    }
    const otherUser = (await otherSession.session()).user;
    assert.equal(otherUser.role, 'admin');
    assert.equal(otherUser.familyName, 'Сериков');
    assert.equal((await client.call('/api/profile')).data.birthDate, '1998-07-18');
    assert.equal((await client.session()).ownBirthDate, '1998-07-18');
    if (role !== 'teacher') assert.equal(session.user.familyName, 'Сериков');
    await client.call('/api/subjects', subject, role === 'admin' ? 200 : 403);
    const data = await client.bootstrap();
    if (role === 'student') assert.ok(data.grades.every((row) => row.studentId === profileId));
  }
  await client.call('/api/auth/logout', { method: 'POST', body: {} });
  assert.equal((await client.session()).user, null);
  await setMode(client, 'teacher', 401);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';
import { TestClient } from './http-client.mjs';

import { recordVerificationUrl } from '../lib/studyhub/record-verification.mjs';

test('reprinted records from previous StudyHub sites retain the token on the configured public origin', () => {
  const old = 'https://db-dt-experiment.netlify.app';
  const current = 'https://studyhub-demo-dbdt.netlify.app';
  const token = 'verified-token';
  assert.equal(recordVerificationUrl(old, token, current + '/'), current + '/records/' + token);
  assert.equal(recordVerificationUrl(current, token, current), current + '/records/' + token);
  assert.equal(recordVerificationUrl(old, token, 'http://localhost:3000'), old + '/records/' + token);
  const primary = 'https://studyhub.example.edu';
  for (const source of [old, current]) {
    assert.equal(recordVerificationUrl(source, token, primary), primary + '/records/' + token);
    for (const invalid of [undefined, 'bad origin', 'http://studyhub.example.edu', primary + '/path', 'https://localhost:3000']) {
      assert.equal(recordVerificationUrl(source, token, invalid), source + '/records/' + token);
    }
  }
  assert.equal(recordVerificationUrl('https://other.example', token, current), 'https://other.example/records/' + token);
});

const baseUrl = process.env.TEST_BASE_URL;
const issuePath = '/api/documents/issue';

async function publicPage(url) {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  return { status: response.status, html: await response.text() };
}

test(
  'an issued certificate has a public, language-specific snapshot until its owner is deleted',
  { skip: !baseUrl && 'Run with npm test against its isolated server.' },
  async (t) => {
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseUrl).hostname));
    assert.ok(!process.env.DATABASE_URL);
    assert.equal(dirname(process.env.STUDYHUB_DATA_DIR), tmpdir());
    assert.ok(basename(process.env.STUDYHUB_DATA_DIR).startsWith('studyhub-api-tests-'));
    const admin = new TestClient(baseUrl);
    const guest = new TestClient(baseUrl);
    const student = new TestClient(baseUrl);
    const body = { type: 'enrollment', language: 'kk' };
    const post = (client, fields = body, status = 200) =>
      client.call(issuePath, { method: 'POST', body: fields }, status);
    await guest.session();
    await post(guest, body, 401);
    await admin.signInFixture('admin');
    await post(admin, body, 403);

    const suffix = randomUUID();
    const email = 'record-' + suffix + '@example.test';
    const password = randomUUID() + 'A9!';
    await student.session();
    await student.call('/api/auth/register', {
      method: 'POST',
      body: {
        familyName: 'Проверочный',
        givenName: 'Студент',
        birthDate: '2003-09-10',
        email,
        password,
        passwordConfirmation: password,
        privacyVersion: legalVersions.privacy,
        termsVersion: legalVersions.terms,
      },
    });
    const { user } = await student.session();
    const db = await getDatabase();
    const deleteOwner = db.prepare('DELETE FROM auth_users WHERE id=? AND email=?');
    t.after(async () => {
      try {
        await deleteOwner.run(user.id, email);
      } finally {
        await closeDatabase();
      }
    });
    const history = '/api/documents/history';
    async function checkPending(token) {
      assert.equal((await post(student, body, 403)).data.error.code, 'NO_GROUP');
      assert.equal((await student.call(history, {}, 403)).data.error.code, 'NO_GROUP');
      assert.equal(
        (await student.call(history + '/' + token, {}, 403)).data.error.code,
        'NO_GROUP',
      );
    }
    await checkPending('x'.repeat(32));
    const groups = (await admin.bootstrap()).groups;
    assert.ok(groups.length >= 2);
    async function transfer(group) {
      const current = (await student.session()).user;
      await admin.call('/api/users/' + user.id, {
        method: 'PATCH',
        body: { email, role: 'student', groupId: group?.id ?? '', version: current.version },
      });
    }
    await transfer(groups[0]);
    await student.call(issuePath, { method: 'POST', body, headers: { 'X-CSRF-Token': '' } }, 403);
    for (const invalid of [
      { ...body, type: 'unknown' },
      { ...body, language: 'es' },
      { ...body, term: 'spring' },
      { ...body, term: '2026-1' },
      { ...body, userId: user.id },
    ]) {
      await post(student, invalid, 422);
    }

    const [{ data: original }, { data: duplicate }] = await Promise.all([
      post(student),
      post(student),
    ]);
    assert.deepEqual(original, duplicate);
    const address = new URL(original.verificationUrl);
    assert.equal(address.origin, baseUrl);
    assert.match(address.pathname, /^\/records\/[\w-]+$/);
    assert.equal(address.search, '');
    assert.equal(original.language, 'kk');
    assert.ok(original.record.introduction.includes(user.name));
    assert.ok(original.record.introduction.includes(groups[0].name));
    assert.ok(original.record.enrollment.contract);
    const { data: otherLanguage } = await post(student, { ...body, language: 'en' });
    assert.notEqual(otherLanguage.verificationUrl, original.verificationUrl);
    assert.notEqual(otherLanguage.record.title, original.record.title);

    const token = address.pathname.split('/').at(-1);
    await guest.call(history, {}, 401);
    await admin.call(history, {}, 403);
    const { data: first } = await student.call(history);
    assert.equal(first.items.length, 2);
    assert.equal(first.nextCursor, null);
    const originalItem = first.items.find((item) => item.token === token);
    assert.equal(originalItem.title, original.record.title);
    assert.equal(originalItem.language, original.language);
    assert.equal(originalItem.date, original.record.date);
    assert.ok(Number.isFinite(Date.parse(originalItem.issuedAt)));
    assert.ok(!('record' in originalItem));
    const otherStudent = new TestClient(baseUrl);
    await otherStudent.signInFixture('student');
    assert.ok(!(await otherStudent.call(history)).data.items.some((item) => item.token === token));
    await otherStudent.call(history + '/' + token, {}, 404);
    await otherStudent.call(history + '?cursor=' + token, {}, 422);
    await student.call(history + '?cursor=invalid', {}, 422);
    await admin.call(history + '/' + token, {}, 403);
    await guest.call(history + '/' + token, {}, 401);

    async function checkSnapshot(issued) {
      const { status, html } = await publicPage(issued.verificationUrl);
      assert.equal(status, 200);
      assert.ok(html.includes('lang="' + issued.language + '"'));
      for (const text of [
        issued.record.title,
        issued.record.introduction,
        issued.record.enrollment.contract,
        issued.record.footer,
      ]) {
        assert.ok(html.includes(text), 'The public page must include the issued certificate text.');
      }
      assert.ok(!html.includes(email));
      assert.doesNotMatch(html, />(ОБРАЗЕЦ|ҮЛГІ|SAMPLE)</);
    }
    await checkSnapshot(original);
    await checkSnapshot(otherLanguage);
    await transfer(null);
    await checkPending(token);
    await checkSnapshot(original);
    await transfer(groups[1]);
    const { data: updated } = await post(student);
    assert.ok(updated.record.introduction.includes(groups[1].name));
    assert.notEqual(updated.verificationUrl, original.verificationUrl);
    assert.equal(updated.record.enrollment.contract, original.record.enrollment.contract);
    await checkSnapshot(original);
    await checkSnapshot(otherLanguage);
    await checkSnapshot(updated);
    assert.deepEqual((await student.call(history + '/' + token)).data, original);
    await post(student);
    const after = (await student.call(history)).data;
    assert.equal(after.items.length, 3);
    assert.equal(after.items.find((item) => item.token === token).issuedAt, originalItem.issuedAt);

    const fake =
      db.prepare(`INSERT INTO school_issued_records(token,user_id,digest,origin,document,issued_at)
      VALUES(?,?,?,?,?,?)`);
    for (let index = 0; index < 12; index++) {
      const legacy = randomUUID().replaceAll('-', '');
      await fake.run(
        legacy,
        user.id,
        legacy,
        baseUrl,
        JSON.stringify({
          type: original.type,
          language: original.language,
          record: original.record,
        }),
        '2020-01-01',
      );
    }
    const pageOne = (await student.call(history)).data;
    const pageTwo = (await student.call(history + '?cursor=' + pageOne.nextCursor)).data;
    assert.equal(pageOne.items.length, 12);
    assert.equal(pageTwo.items.length, 3);
    assert.equal(pageTwo.nextCursor, null);
    const all = [...pageOne.items, ...pageTwo.items];
    assert.equal(new Set(all.map((item) => item.token)).size, 15);
    assert.ok(all.slice(0, 3).every((item) => item.issuedAt));
    assert.ok(all.slice(3).every((item) => item.issuedAt === null));

    await t.test(
      'history filters combine before pagination and use the original campus date',
      async () => {
        const query = (filters) => history + '?' + new URLSearchParams(filters);
        const list = async (filters) => (await student.call(query(filters))).data;
        const insert = async (type, language, day) => {
          const token = randomUUID().replaceAll('-', '');
          await fake.run(
            token,
            user.id,
            token,
            baseUrl,
            JSON.stringify({ type, language, record: original.record }),
            day,
          );
          return token;
        };
        const prev = await insert('enrollment', 'kk', '2019-12-31T23:59:59.999+05:00');
        const early = await insert('enrollment', 'kk', '2020-01-01T00:00:00.000+05:00');
        const late = await insert('enrollment', 'kk', '2020-01-01T23:59:59.999+05:00');
        const next = await insert('enrollment', 'kk', '2020-01-02T00:00:00.000+05:00');
        const transcript = await insert('transcript', 'en', '2020-01-01');
        await insert('enrollment', 'en', '2020-01-01');
        const filters = {
          type: 'enrollment',
          language: 'kk',
          from: '2020-01-01',
          to: '2020-01-01',
        };
        const first = await list(filters);
        assert.equal(first.items.length, 12);
        assert.ok(first.nextCursor);
        const second = await list({ ...filters, cursor: first.nextCursor });
        assert.equal(second.nextCursor, null);
        const found = [...first.items, ...second.items];
        const legacy = all.filter((item) => !item.issuedAt).map((item) => item.token);
        assert.deepEqual(
          found.map((item) => item.token),
          [late, early, ...legacy],
        );
        assert.equal(found[1].issuedAt, '2019-12-31T19:00:00.000Z');
        assert.deepEqual(
          (await list({ type: 'transcript' })).items.map((item) => item.token),
          [transcript],
        );
        assert.deepEqual(
          (await list({ to: '2019-12-31' })).items.map((item) => item.token),
          [prev],
        );
        assert.ok((await list({ from: '2020-01-02' })).items.some((item) => item.token === next));
        assert.ok(!(await list({ from: '2020-01-02' })).items.some((item) => item.token === late));
        const english = (await list({ language: 'en' })).items;
        assert.equal(english.length, 3);
        assert.ok(english.every((item) => item.language === 'en'));
        assert.deepEqual(await list({ ...filters, type: 'transcript' }), {
          items: [],
          nextCursor: null,
        });

        // A cursor must belong to this student and to the current selection.
        await student.call(query({ ...filters, cursor: transcript }), {}, 422);
        assert.deepEqual((await otherStudent.call(query(filters))).data, {
          items: [],
          nextCursor: null,
        });
        for (const invalid of [
          { type: 'other' },
          { language: 'es' },
          { from: '2021-02-29' },
          { to: '2020-02-01T00:00:00Z' },
          { from: '2020-02-01', to: '2020-01-01' },
        ]) {
          assert.equal(
            (await student.call(query(invalid), {}, 422)).data.error.code,
            'INVALID_FILTER',
          );
        }
      },
    );

    assert.equal((await deleteOwner.run(user.id, email)).changes, 1);
    const remaining = await db
      .prepare('SELECT count(*) AS total FROM school_issued_records WHERE user_id=?')
      .get(user.id);
    assert.equal(remaining.total, 0);
    for (const issued of [original, otherLanguage, updated]) {
      const { status, html } = await publicPage(issued.verificationUrl);
      // With app/loading.tsx the shell may already have sent 200 when notFound() resolves.
      if (status === 200) assert.match(html, /NEXT_HTTP_ERROR_FALLBACK;404|StudyHUB · 404/);
      else assert.equal(status, 404);
      assert.ok(!html.includes(issued.record.enrollment.contract));
    }
  },
);

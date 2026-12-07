import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import png from 'pngjs';
import { getDatabase, closeDatabase } from '../database/connection.mjs';
import {
  updateOwnProfile,
  readOwnProfile,
  readProfilePhoto,
  bootstrapFor,
} from '../lib/studyhub/auth-store.mjs';
import { ownCorrections } from '../lib/studyhub/profile-corrections.mjs';
import { profileAvatarUrl } from '../lib/studyhub/profile-avatar.mjs';
import { cleanProfilePhoto } from '../lib/studyhub/profile-photo.mjs';

const color = Buffer.from([40, 140, 190, 255]);
const photo = png.PNG.sync.write({ width: 1, height: 1, data: color });

test('campus illustrations follow stable name/role pools and uploaded photos take precedence', () => {
  for (const [role, patronymic, series, min, max] of [
    ['student', 'Нурланқызы', 'f', 1, 12],
    ['student', 'Азаматұлы', 'm', 1, 12],
    ['dean', 'Армановна', 'f', 13, 16],
    ['teacher', 'Арманович', 'm', 13, 16],
  ]) {
    const person = { name: 'Иванова Ксения', role, patronymic };
    const selected = profileAvatarUrl(person);
    assert.ok(selected.startsWith('/avatars/' + series + '-'));
    const number = Number(selected.match(/(\d+)\.webp/)[1]);
    assert.ok(number >= min && number <= max);
    assert.equal(profileAvatarUrl({ ...person, id: 'irrelevant' }), selected);
    assert.equal(profileAvatarUrl({ ...person, photoId: 'a' }), '/api/profile/photos/a');
  }
  assert.equal(profileAvatarUrl({ name: 'Администратор' }), '/avatars/neutral.webp');
});
test('normalization rejects damaged, oversized and non-square images and discards source metadata', () => {
  for (const sample of [
    new Uint8Array(0),
    Buffer.from('text'),
    photo.subarray(0, 60),
    Buffer.alloc(524289),
  ])
    assert.equal(cleanProfilePhoto(sample), null);
  const tooWide = Buffer.from(photo);
  tooWide.writeUInt32BE(900, 16);
  assert.equal(cleanProfilePhoto(tooWide), null);
  const withMetadata = png.PNG.sync.write({ width: 1, height: 1, data: color, gamma: 0.45 });
  assert.ok(withMetadata.includes('gAMA'));
  const clean = cleanProfilePhoto(withMetadata);
  assert.ok(clean);
  assert.ok(!clean.includes('gAMA'));
  assert.deepEqual(png.PNG.sync.read(clean).data, color);
});
test('profile photos follow directory visibility, updates and role switching', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-photos-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase();
    const rows = [
      ['s', 'student'],
      ['peer', 'student'],
      ['t', 'teacher'],
      ['other', 'teacher'],
      ['admin', 'admin'],
      ['alt', 'student'],
      ['alt-t', 'teacher'],
    ];
    for (const [id, role] of rows)
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, id, id + '@example.test', 'unused', role, 0);
    await db.exec(`
      INSERT INTO school_groups(id,name,name_key,course,program,language) VALUES('g','G','g',1,'DS','kk');
      UPDATE auth_users SET group_id='g' WHERE id IN ('s','peer');
      INSERT INTO school_subjects(id,name,name_key) VALUES('b','B','b');
      INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES('t','g','b');
      INSERT INTO auth_account_modes(account_id,student_id,teacher_id) VALUES('admin','alt','alt-t');
      UPDATE auth_users SET birth_date='1980-06-01' WHERE id='admin';
      UPDATE auth_users SET birth_date='2002-02-16' WHERE id='alt';
    `);
    assert.equal((await readOwnProfile('alt')).birthDate, '1980-06-01');
    assert.equal((await ownCorrections('alt')).current.birthDate, '1980-06-01');
    const actor = (id) => ({
      id,
      role: rows.find(([key]) => key === id)[1],
      groupId: ['s', 'peer'].includes(id) ? 'g' : null,
    });
    const readId = async (id) =>
      (await db.prepare('SELECT photo_id FROM auth_profile_photos WHERE user_id=?').get(id))
        ?.photo_id;
    const saved = await updateOwnProfile('s', {}, 1, photo);
    const id = await readId('s');
    assert.ok(id);
    assert.deepEqual(saved, { id: 's', photoId: id, version: 2 });
    for (const who of ['s', 't', 'admin'])
      assert.ok((await readProfilePhoto(actor(who), id)).byteLength > 0);
    for (const who of ['other', 'peer'])
      await assert.rejects(() => readProfilePhoto(actor(who), id), { status: 404 });
    assert.equal((await bootstrapFor(actor('t'))).users.find((u) => u.id === 's').photoId, id);
    await assert.rejects(() => updateOwnProfile('s', {}, 1, photo), { status: 409 });
    await assert.rejects(() => updateOwnProfile('s', {}, 2, Buffer.from('bad')), { status: 422 });
    assert.equal(await readId('s'), id);
    await assert.rejects(
      () =>
        updateOwnProfile(
          's',
          { givenName: 'Алина', familyName: 'Касымова', patronymic: '' },
          2,
          photo,
        ),
      { status: 403 },
    );
    assert.equal(await readId('s'), id);
    assert.deepEqual(await updateOwnProfile('s', {}, 2, null), {
      id: 's', photoId: null, version: 3,
    });
    await assert.rejects(() => readProfilePhoto(actor('s'), id), { status: 404 });
    const alternate = await updateOwnProfile('alt', {}, 1, photo);
    for (const who of ['admin', 'alt', 'alt-t']) assert.ok(await readId(who));
    assert.equal(alternate.photoId, await readId('alt'));
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

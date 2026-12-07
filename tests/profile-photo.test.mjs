import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import png from 'pngjs';
import { getDatabase, closeDatabase } from '../database/connection.mjs';
import {
  registerStudent,
  updateOwnProfile,
  readOwnProfile,
  readProfilePhoto,
  bootstrapFor,
} from '../lib/studyhub/auth-store.mjs';
import { randomUUID } from 'node:crypto';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';
import { ownCorrections } from '../lib/studyhub/profile-corrections.mjs';
import { profileAvatarUrl } from '../lib/studyhub/profile-avatar.mjs';
import { cleanProfilePhoto } from '../lib/studyhub/profile-photo.mjs';

const color = Buffer.from([40, 140, 190, 255]);
const photo = png.PNG.sync.write({ width: 1, height: 1, data: color });

test('new profiles use the StudyHub mark, seeded campus profiles keep their illustrations, and custom photos take precedence', () => {
  for (const [role, patronymic, series, min, max] of [
    ['student', 'Нурланқызы', 'f', 1, 12],
    ['student', 'Азаматұлы', 'm', 1, 12],
    ['dean', 'Армановна', 'f', 13, 16],
    ['teacher', 'Арманович', 'm', 13, 16],
  ]) {
    const person = { id: 'aiu-student-1', name: 'Иванова Ксения', role, patronymic };
    const selected = profileAvatarUrl(person);
    assert.ok(selected.startsWith('/avatars/' + series + '-'));
    const number = Number(selected.match(/(\d+)\.webp/)[1]);
    assert.ok(number >= min && number <= max);
    assert.equal(profileAvatarUrl({ ...person, id: 't26-ds-1' }), selected);
    assert.equal(profileAvatarUrl({ ...person, id: randomUUID() }), '/icon.svg');
    assert.equal(profileAvatarUrl({ ...person, photoId: 'a' }), '/api/profile/photos/a');
  }
  assert.equal(profileAvatarUrl({ name: 'Администратор' }), '/icon.svg');
  assert.equal(profileAvatarUrl({ id: 'aiu-admin', name: 'Демо' }), '/avatars/neutral.webp');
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
    await db.exec(`
      INSERT INTO school_faculties(id,name,abbreviation) VALUES('s-it','IT','IT');
      INSERT INTO school_programs(code,official_code,name,faculty_id) VALUES ('VTIPO','6B06101','Computer engineering','s-it');
      INSERT INTO school_program_track_codes(program_code,admission_track,official_code) VALUES ('VTIPO','college','6B06104');
      INSERT INTO school_groups(id,name,name_key,course,program,language,admission_track)
        VALUES ('vt-school','V1','v1',1,'VTIPO','kk','school'),('vt-college','V2','v2',2,'VTIPO','kk','college');
    `);
    const pwd = randomUUID() + 'A9!';
    const session = await registerStudent(
      {
        email: 'fresh@student.example',
        givenName: 'Алина',
        familyName: 'Касымова',
        patronymic: 'Армановна',
        password: pwd,
        passwordConfirmation: pwd,
        birthDate: '2004-06-07',
        privacyVersion: legalVersions.privacy,
        termsVersion: legalVersions.terms,
      },
      '',
    );
    assert.equal(profileAvatarUrl(session.user), '/icon.svg');
    assert.equal(session.user.groupId, null);
    await db.prepare("UPDATE auth_users SET group_id='vt-college' WHERE id=?").run(session.user.id);
    const adminGroups = (await bootstrapFor({ id: 'admin', role: 'admin', groupId: null })).groups;
    assert.equal(adminGroups.find((g) => g.id === 'vt-college').officialProgramCode, '6B06104');
    assert.equal(adminGroups.find((g) => g.id === 'vt-school').officialProgramCode, '6B06101');
    const fresh = { id: session.user.id, role: 'student', groupId: 'vt-college' };
    const academic = (await bootstrapFor(fresh)).groups.find((g) => g.id === 'vt-college');
    assert.equal(academic.course, 2);
    assert.equal(academic.name, 'V2');
    assert.equal(academic.officialProgramCode, '6B06104');
    const uploaded = await updateOwnProfile(fresh.id, {}, session.user.version, photo);
    const currentPhoto = (await bootstrapFor(fresh)).users.find((u) => u.id === fresh.id);
    assert.equal(profileAvatarUrl(currentPhoto), '/api/profile/photos/' + uploaded.photoId);
    assert.ok((await readProfilePhoto(fresh, uploaded.photoId)).byteLength > 0);
    await updateOwnProfile(fresh.id, {}, uploaded.version, null);
    assert.equal(
      profileAvatarUrl((await bootstrapFor(fresh)).users.find((u) => u.id === fresh.id)),
      '/icon.svg',
    );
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
      id: 's',
      photoId: null,
      version: 3,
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

test('teacher profile summarizes distinct schools, groups and subjects for the active profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-teaching-profile-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase();
    for (const [id, role] of [
      ['owner', 'admin'],
      ['student-mode', 'student'],
      ['teacher-mode', 'teacher'],
      ['colleague', 'teacher'],
    ]) {
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, id, id + '@example.test', 'unused', role, 0);
    }
    await db.exec(`
      INSERT INTO auth_account_modes(account_id,student_id,teacher_id)
        VALUES ('owner','student-mode','teacher-mode');
      INSERT INTO school_faculties(id,name,abbreviation)
        VALUES ('it','Information Technology','IT'), ('sci','Sciences','SCI');
      INSERT INTO school_programs(code,official_code,name,faculty_id)
        VALUES ('IS','6B06101','Information Systems','it'), ('GEO','6B05201','Geography','sci');
      INSERT INTO school_groups(id,name,name_key,course,program,language)
        VALUES ('is-a','IS A','is a',1,'IS','kk'), ('is-b','IS B','is b',1,'IS','ru'),
               ('geo-a','GEO A','geo a',1,'GEO','kk');
      INSERT INTO school_subjects(id,name,name_key)
        VALUES ('math','Mathematics','math'), ('sql','SQL','sql'),
               ('lab','Laboratory','lab'), ('optics','Optics','optics');
      INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
        VALUES ('colleague','geo-a','optics');
    `);
    assert.deepEqual((await readOwnProfile('teacher-mode')).teaching, {
      schoolNames: [],
      groupCount: 0,
      subjectCount: 0,
    });
    await db.exec(`
      INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
        VALUES ('teacher-mode','is-a','math'), ('teacher-mode','is-a','sql'),
               ('teacher-mode','is-b','math');
    `);
    assert.deepEqual((await readOwnProfile('teacher-mode')).teaching, {
      schoolNames: ['Information Technology'],
      groupCount: 2,
      subjectCount: 2,
    });
    await db.exec(`
      INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
        VALUES ('teacher-mode','geo-a','math'), ('teacher-mode','geo-a','lab');
    `);
    assert.deepEqual((await readOwnProfile('teacher-mode')).teaching, {
      schoolNames: ['Information Technology', 'Sciences'],
      groupCount: 3,
      subjectCount: 3,
    });
    assert.deepEqual((await readOwnProfile('colleague')).teaching, {
      schoolNames: ['Sciences'],
      groupCount: 1,
      subjectCount: 1,
    });
    for (const id of ['student-mode', 'owner']) {
      assert.equal(Object.hasOwn(await readOwnProfile(id), 'teaching'), false);
    }
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

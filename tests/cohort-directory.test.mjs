import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { extendedRoster } from '../database/seeds/extended-roster.mjs';
import { extendedPrograms } from '../database/seeds/extended-curricula.mjs';
import { planSubgroupAssignments, syncStudentSubgroups } from '../database/student-subgroups.mjs';
import { saveDirectory } from '../lib/studyhub/auth-store.mjs';
import { campusDate, lessonPeriod } from '../lib/studyhub/lesson-rules.mjs';

test('fresh experimental enrollment keeps both historical batches in one cohort and divides large cohorts into subgroups', () => {
  const existing = [];
  for (const program of ['DS', 'GD', 'GEO', 'FIN']) {
    for (const prefix of ['', 'x1-', 'x2-']) {
      for (let i = 1; i <= 4; i++) {
        existing.push({
          id: prefix + 'aiu-group-' + program.toLowerCase() + '-' + i,
          program,
          size: 25,
          intake_year: (i <= 2 ? 2026 : 2025) - (prefix === 'x1-' ? 2 : 0),
          language: i % 2 ? 'kk' : 'ru',
          admission_track: prefix === 'x2-' ? 'college' : 'school',
        });
      }
    }
  }
  const { groups, people } = extendedRoster(extendedPrograms, existing);
  const finalGroups = [...existing, ...groups];
  const key = (g) => [g.program, g.intake_year, g.language, g.admission_track].join('/');
  assert.equal(new Set(finalGroups.map(key)).size, finalGroups.length);
  assert.ok(groups.every((g) => g.section_no === 1 && !/-\d+(?: ТиПО)?$/.test(g.name)));
  const students = people.filter((p) => p.role === 'student');
  assert.ok(students.length + 1200 > 2000);
  assert.equal(new Set(people.map((p) => p.email)).size, people.length);
  const ds = students.filter((p) => p.email.includes('enrollment.g26-ds-23as2.'));
  assert.ok(ds.length >= 28);
  assert.ok(ds.every((p) => p.group_id === 'x1-aiu-group-ds-3'));
  const seats = planSubgroupAssignments([
    ...ds,
    ...Array.from({ length: 25 }, (_, i) => ({ id: 'original-' + i, group_id: ds[0].group_id })),
  ]);
  const sizes = new Map();
  for (const [, , n] of seats) sizes.set(n, (sizes.get(n) ?? 0) + 1);
  assert.equal(sizes.size, 3);
  assert.ok(Math.max(...sizes.values()) <= 25);
  assert.ok(Math.max(...sizes.values()) - Math.min(...sizes.values()) <= 1);
});

test('directory enforces one official cohort and assigns a student to a suitable existing stream', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'studyhub-cohort-admin-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = temp;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase(),
      admin = { id: 'admin' };
    const add = (id, group = null, role = 'student') =>
      db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,group_id,created_at) VALUES (?,?,?,?,?,?,0)',
        )
        .run(id, 'Тест Тестов', id + '@example.test', 'unused', role, group);
    await add('admin', null, 'admin');
    await add('teacher', null, 'teacher');
    const year = lessonPeriod(campusDate()).academicYear - 1;
    const base = {
      name: 'Черновое название',
      program: 'DS',
      intakeYear: year,
      language: 'kk',
      admissionTrack: 'school',
      course: 2,
    };
    await saveDirectory(admin, 'groups', base);
    const cohort = await db.prepare('SELECT * FROM school_groups WHERE program=?').get('DS');
    assert.equal(cohort.name, 'DS-' + String(year).slice(-2) + 'А');
    await assert.rejects(
      () => saveDirectory(admin, 'groups', { ...base, name: 'Произвольный текст' }),
      { code: 'GROUP_COHORT_TAKEN' },
    );
    for (const patch of [
      { ...base, sectionNo: 2 },
      { name: 'DS-23А-2', course: 2 },
    ]) {
      await assert.rejects(() => saveDirectory(admin, 'groups', patch), {
        code: 'GROUP_SECTION_UNSUPPORTED',
      });
    }
    await saveDirectory(admin, 'groups', { ...base, admissionTrack: 'college' });
    const college = await db
      .prepare("SELECT * FROM school_groups WHERE admission_track='college'")
      .get();
    assert.equal(college.name, cohort.name + ' ТиПО');
    await assert.rejects(
      () => saveDirectory(admin, 'groups', { ...base, version: 1 }, college.id),
      { code: 'GROUP_COHORT_TAKEN' },
    );
    await db
      .prepare(
        'INSERT INTO school_groups(id,name,name_key,course,program,intake_year,language,section_no) VALUES (?,?,?,?,?,?,?,2)',
      )
      .run('stream', cohort.name + '-2', cohort.name.toLowerCase() + '-2', 2, 'DS', year, 'kk');
    await db
      .prepare('INSERT INTO school_group_streams(group_id,cohort_id) VALUES (?,?),(?,?)')
      .run(cohort.id, cohort.id, 'stream', cohort.id);
    await db
      .prepare(
        'INSERT INTO school_stream_subgroups(group_id,cohort_id,subgroup) VALUES (?,?,1),(?,?,2)',
      )
      .run(cohort.id, cohort.id, 'stream', cohort.id);
    await assert.rejects(
      () => saveDirectory(admin, 'groups', { ...base, language: 'ru', version: 1 }, cohort.id),
      { code: 'GROUP_COHORT_IN_USE' },
    );
    await assert.rejects(() => saveDirectory(admin, 'groups', { ...base, version: 1 }, 'stream'), {
      code: 'GROUP_STREAM_READ_ONLY',
    });
    for (const [id, group] of [
      ['orig1', cohort.id],
      ['orig2', cohort.id],
      ['orig3', 'stream'],
      ['fresh', null],
      ['second', null],
    ])
      await add(id, group);
    await syncStudentSubgroups(db);
    const edit = (id, version, patch = { groupId: cohort.id }) =>
      saveDirectory(
        admin,
        'users',
        { email: id + '@example.test', role: 'student', version, ...patch },
        id,
      );
    const where = async (id) =>
      (await db.prepare('SELECT group_id FROM auth_users WHERE id=?').get(id)).group_id;
    await edit('fresh', 1);
    assert.equal(await where('fresh'), 'stream');
    await edit('fresh', 2);
    await edit('fresh', 3, {});
    assert.equal(await where('fresh'), 'stream');
    const seat = await db
      .prepare('SELECT subgroup FROM school_student_subgroups WHERE student_id=?')
      .get('fresh');
    assert.equal(seat.subgroup, 2);
    await db
      .prepare("INSERT INTO school_rooms(id,name,name_key,capacity) VALUES ('r','R','r',2)")
      .run();
    await db.prepare("INSERT INTO school_subjects(id,name,name_key) VALUES ('s','S','s')").run();
    await db
      .prepare(
        "INSERT INTO school_lessons(id,subject_id,teacher_id,room_id,kind,status,group_id,starts_at,ends_at) VALUES ('l','s','teacher','r','lecture','scheduled',?,'2099-01-01T04:00:00.000Z','2099-01-01T05:00:00.000Z')",
      )
      .run(cohort.id);
    await edit('second', 1);
    assert.equal(await where('second'), 'stream');
  } finally {
    await closeDatabase();
    await rm(temp, { recursive: true, force: true });
  }
});

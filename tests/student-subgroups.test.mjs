import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { journalSubgroups, subjectStreams } from '../lib/studyhub/journal-subgroups.ts';
import { syncStudentSubgroups } from '../database/student-subgroups.mjs';

test('subgroup selection composes with search, CSV rows, reviews and a changed group', () => {
  const roster = Array.from({ length: 39 }, (_, i) => ({ id: String(i), subgroup: (i % 2) + 1 }));
  const all = journalSubgroups(roster);
  assert.deepEqual(all.choices, [
    [1, 20],
    [2, 19],
  ]);
  assert.deepEqual(all.students, roster);
  const reviewedStudent = roster[3];
  const filtered = journalSubgroups(roster, reviewedStudent.subgroup).students;
  assert.equal(filtered.length, 19);
  assert.ok(filtered.includes(reviewedStudent));
  assert.deepEqual(
    filtered.filter((s) => s.id === roster[2].id),
    [],
  );
  assert.deepEqual(journalSubgroups(roster, 3).students, roster);
  const small = roster.slice(0, 25);
  // A staff member may teach only a small stream of a larger official group.
  assert.deepEqual(
    journalSubgroups(small, 2).students,
    small.filter((s) => s.subgroup === 2),
  );
  assert.deepEqual(journalSubgroups(small.map((s) => ({ ...s, subgroup: null }))).choices, []);
});

test('whole-group and subgroup gradebooks contain only streams assigned for the selected subject', () => {
  const streams = ['main', 'parallel', 'other'].map((id) => ({ id }));
  const assignments = [
    { groupId: 'main', subjectId: 'design' },
    { groupId: 'parallel', subjectId: 'sql' },
    { groupId: 'parallel', subjectId: 'design' },
  ];
  const users = [
    { id: 'a', groupId: 'main', subgroup: 1 },
    { id: 'b', groupId: 'parallel', subgroup: 3 },
    { id: 'c', groupId: 'other', subgroup: 4 },
  ];
  const roster = (subject) =>
    subjectStreams(streams, assignments, subject).flatMap((group) =>
      users.filter((user) => user.groupId === group.id),
    );
  assert.deepEqual(
    journalSubgroups(roster('design')).students.map((u) => u.id),
    ['a', 'b'],
  );
  assert.deepEqual(
    journalSubgroups(roster('design'), 3).students.map((u) => u.id),
    ['b'],
  );
  assert.deepEqual(
    journalSubgroups(roster('sql'), 0).students.map((u) => u.id),
    ['b'],
  );
  assert.deepEqual(roster('unassigned'), []);
});

test('real roster enrollments preserve subgroup membership and seat caps across transfers and restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studyhub-subgroups-'));
  process.env.STUDYHUB_DATA_DIR = directory;
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DEMO_MODE = 'false';
  const { getDatabase, closeDatabase } = await import('../database/connection.mjs');
  const { saveDirectory, bootstrapFor, getSemesterJournal, saveGrade } =
    await import('../lib/studyhub/auth-store.mjs');
  const { readSqliteSnapshot } = await import('../scripts/import-sqlite-to-postgres.mjs');
  const admin = { id: 'admin' };
  try {
    let db = await getDatabase();
    const snapshot = () =>
      db
        .prepare(
          'SELECT student_id,group_id,subgroup,seat FROM school_student_subgroups ORDER BY student_id',
        )
        .all();
    const sizes = async (id) =>
      (
        await db
          .prepare(
            'SELECT count(*) AS n FROM school_student_subgroups WHERE group_id=? GROUP BY subgroup ORDER BY subgroup',
          )
          .all(id)
      ).map((r) => r.n);
    const addUser = (id, group, role = 'student') =>
      db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,group_id,created_at) VALUES (?,?,?,?,?,?,?)',
        )
        .run(id, 'First Last', id + '@test.local', 'placeholder', role, group, 0);
    for (const id of ['a', 'b', 'c'])
      await db
        .prepare('INSERT INTO school_groups(id,name,name_key,course) VALUES (?,?,?,?)')
        .run(id, id, id, 1);
    await addUser('admin', null, 'admin');
    await addUser('teacher', null, 'teacher');
    await db.prepare("INSERT INTO school_subjects(id,name,name_key) VALUES ('s','s','s')").run();
    await db
      .prepare(
        "INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES ('teacher','a','s')",
      )
      .run();
    for (const [group, size] of [
      ['a', 39],
      ['b', 25],
      ['c', 52],
    ])
      for (let i = 0; i < size; i++) await addUser(group + String(i).padStart(2, '0'), group);
    assert.equal(await db.transaction(syncStudentSubgroups), 91);
    assert.deepEqual(await sizes('a'), [20, 19]);
    assert.deepEqual(await sizes('b'), []);
    assert.deepEqual(await sizes('c'), [18, 17, 17]);
    const original = await snapshot();
    const update = (id, groupId, version = 1, name = 'First Last', role = 'student') =>
      saveDirectory(
        admin,
        'users',
        { name, email: id + '@test.local', role, groupId, version },
        id,
      );
    await update('a07', 'a', 1);
    assert.deepEqual(await snapshot(), original);
    for (const id of ['new1', 'new2']) await addUser(id, null);
    await Promise.all([update('new1', 'a'), update('new2', 'a')]);
    assert.deepEqual(await sizes('a'), [21, 20]);
    assert.deepEqual(
      (await snapshot()).filter((r) => !r.student_id.startsWith('new')),
      original,
    );
    await update('a07', 'b', 2);
    assert.deepEqual(await sizes('b'), [13, 13]);
    assert.equal((await snapshot()).find((r) => r.student_id === 'a07').group_id, 'b');
    await update('new2', null, 2, 'First Last', 'teacher');
    assert.ok(!(await snapshot()).some((r) => r.student_id === 'new2'));
    await assert.rejects(
      db.prepare('UPDATE school_student_subgroups SET seat=26 WHERE student_id=?').run('a01'),
    );
    await assert.rejects(
      db.prepare('UPDATE school_student_subgroups SET seat=1.5 WHERE student_id=?').run('a01'),
    );
    const teacher = await bootstrapFor({ id: 'teacher', role: 'teacher' });
    const students = teacher.users.filter((r) => r.role === 'student');
    assert.ok(
      students.length > 25 &&
        students.every((u) => u.groupId === 'a' && [1, 2].includes(u.subgroup)),
    );
    const actor = { id: 'teacher' };
    const period = { groupId: 'a', subjectId: 's', academicYear: 2026, semester: 1 };
    const journal = await getSemesterJournal(actor, period);
    assert.deepEqual(
      new Set(journal.students.map((row) => row.studentId)),
      new Set(students.map((s) => s.id)),
    );
    await assert.rejects(getSemesterJournal(actor, { ...period, groupId: 'b' }), {
      code: 'FORBIDDEN',
    });
    await db
      .prepare("INSERT INTO school_rooms(id,name,name_key) VALUES ('room','room','room')")
      .run();
    await db
      .prepare(
        `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status)
      VALUES ('lesson','a','s','teacher','room',?,?,'practice','scheduled')`,
      )
      .run(
        new Date(Date.now() - 7200000).toISOString(),
        new Date(Date.now() - 3600000).toISOString(),
      );
    const mark = { grade: 70, status: 'graded', version: null };
    await saveGrade(actor, 'lesson', students[0].id, mark);
    await assert.rejects(saveGrade(actor, 'lesson', 'b00', mark), { code: 'INVALID_STUDENT' });
    assert.equal(
      (await db.prepare("SELECT count(*) AS n FROM school_grades WHERE lesson_id='lesson'").get())
        .n,
      1,
    );
    const beforeClose = await snapshot();
    await closeDatabase();
    db = await getDatabase();
    assert.deepEqual(await snapshot(), beforeClose);
    assert.equal(await db.transaction(syncStudentSubgroups), 0);
    const source = await readSqliteSnapshot(join(directory, 'auth.sqlite'));
    assert.equal(source.tables.school_student_subgroups.rows.length, beforeClose.length);
  } finally {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

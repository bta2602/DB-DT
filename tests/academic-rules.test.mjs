import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import {
  lessonSlots,
  lessonInterval,
  lessonPeriod,
  validateLessonDate,
  campusDate,
  findLessonConflict,
} from '../lib/studyhub/lesson-rules.mjs';

test('Fixed pairs, calendar validation and interval boundaries', () => {
  assert.equal(lessonSlots.length, 12);
  assert.equal(lessonInterval('2026-11-10', 'p1').startsAt, '2026-11-10T03:00:00.000Z');
  assert.equal(lessonSlots[3].start, '10:55');
  assert.equal(lessonSlots[6].start, '13:50');
  assert.equal(validateLessonDate('2028-02-29'), '2028-02-29');
  for (const date of ['2026-02-29', '2026-02-31', '2026-13-01', '2026-2-01', null])
    assert.throws(() => validateLessonDate(date));
  assert.equal(lessonSlots[9].start, '16:45');
  assert.equal(lessonInterval('2026-11-10', 'p10').startsAt, '2026-11-10T11:45:00.000Z');
  assert.equal(lessonInterval('2026-11-10', 'p11').startsAt, '2026-11-10T12:40:00.000Z');
  assert.equal(lessonInterval('2026-11-10', 'p12').endsAt, '2026-11-10T14:25:00.000Z');
  assert.throws(() => lessonInterval('2026-11-10', 'p13'));
  assert.deepEqual(lessonPeriod('2026-08-31'), { academicYear: 2025, semester: 2 });
  assert.deepEqual(lessonPeriod('2026-09-01'), { academicYear: 2026, semester: 1 });
  assert.deepEqual(lessonPeriod('2027-01-01'), { academicYear: 2026, semester: 2 });
  assert.equal(campusDate('2026-11-09T20:00:00Z'), '2026-11-10');
  const base = {
    id: 'a',
    groupId: 'g',
    teacherId: 't',
    roomId: 'r',
    kind: 'practice',
    status: 'scheduled',
    ...lessonInterval('2026-11-10', 'p1'),
  };
  assert.equal(findLessonConflict(base, [base]), undefined);
  assert.equal(
    findLessonConflict(base, [
      { ...base, id: 'b', startsAt: base.endsAt, endsAt: '2026-11-10T05:00:00Z' },
    ]),
    undefined,
  );
  assert.ok(findLessonConflict(base, [{ ...base, id: 'b' }]));
  assert.equal(findLessonConflict(base, [{ ...base, id: 'b', status: 'cancelled' }]), undefined);
});

test('Academic rules protect real storage and retain historical records', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'studyhub-academic-rules-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = directory;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  const { getDatabase, closeDatabase } = await import('../database/connection.mjs');
  const {
    archiveLesson,
    bootstrapFor,
    getRoomAvailability,
    saveAcademicConfig,
    saveAssignment,
    saveDirectory,
    saveGrade,
    saveLesson,
  } = await import('../lib/studyhub/auth-store.mjs');
  const admin = { id: 'admin' };
  try {
    const db = await getDatabase();
    for (const [id, role] of [
      ['admin', 'admin'],
      ['dean', 'dean'],
      ['teacher', 'teacher'],
      ['teacher2', 'teacher'],
      ['student', 'student'],
      ['student2', 'student'],
      ['outsider', 'student'],
    ])
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES (?,?,?,?,?,?)',
        )
        .run(id, id, id + '@test.example', 'unused-test-hash', role, 0);
    for (const id of ['g', 'g2'])
      await db
        .prepare('INSERT INTO school_groups(id,name,name_key,course,language) VALUES (?,?,?,?,?)')
        .run(id, id, id, 1, 'kk');
    await db.prepare("UPDATE auth_users SET group_id='g' WHERE id IN ('student','student2')").run();
    await db.prepare("UPDATE auth_users SET group_id='g2' WHERE id='outsider'").run();
    for (const id of ['s', 's2', 's3', 's4'])
      await db
        .prepare('INSERT INTO school_subjects(id,name,name_key) VALUES (?,?,?)')
        .run(id, id, id);
    for (const [id, capacity] of [
      ['r', 25],
      ['r2', 25],
      ['small', 1],
    ])
      await db
        .prepare('INSERT INTO school_rooms(id,name,name_key,capacity) VALUES (?,?,?,?)')
        .run(id, id, id, capacity);
    for (const teacherId of ['teacher', 'teacher2']) {
      await saveAcademicConfig(admin, 'teacher-subjects', {
        teacherId,
        subjectIds: ['s', 's2', 's3'],
      });
      await saveAcademicConfig(admin, 'teacher-languages', { teacherId, languages: ['kk'] });
    }
    for (const groupId of ['g', 'g2'])
      await saveAcademicConfig(admin, 'group-subjects', {
        groupId,
        academicYear: 2090,
        semester: 1,
        subjectIds: ['s'],
      });
    const ordinary = {
      groupId: 'g',
      subjectId: 's',
      teacherId: 'teacher',
      roomId: 'r',
      date: '2090-11-05',
      slotId: 'p1',
      kind: 'lecture',
    };
    await assert.rejects(() => saveLesson(admin, ordinary), {
      code: 'TEACHING_ASSIGNMENT_REQUIRED',
    });
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS total FROM school_teaching_assignments').get()).total,
      0,
    );
    await saveDirectory(admin, 'teaching-assignments', {
      groupId: 'g',
      subjectId: 's',
      teacherId: 'teacher',
      date: ordinary.date,
    });
    await saveDirectory(admin, 'teaching-assignments', {
      groupId: 'g2',
      subjectId: 's',
      teacherId: 'teacher2',
      date: ordinary.date,
    });

    await t.test('Capabilities, language, slot and capacity are checked', async () => {
      await assert.rejects(
        () =>
          saveAcademicConfig(admin, 'teacher-subjects', {
            teacherId: 'teacher',
            subjectIds: ['s', 's2', 's3', 's4'],
          }),
        { code: 'INVALID_ACADEMIC_LIST' },
      );
      await assert.rejects(
        () =>
          saveAcademicConfig({ id: 'student' }, 'teacher-subjects', {
            teacherId: 'teacher',
            subjectIds: [],
          }),
        { code: 'FORBIDDEN' },
      );
      await assert.rejects(() => saveLesson(admin, { ...ordinary, subjectId: 's2' }), {
        code: 'SUBJECT_NOT_IN_CURRICULUM',
      });
      await assert.rejects(() => saveLesson(admin, { ...ordinary, slotId: 'p13' }), {
        code: 'INVALID_INTERVAL',
      });
      await assert.rejects(
        () => saveLesson(admin, { ...ordinary, date: undefined, slotId: undefined }),
        { code: 'INVALID_INTERVAL' },
      );
      await assert.rejects(() => saveLesson(admin, { ...ordinary, roomId: 'small' }), {
        code: 'ROOM_CAPACITY',
      });
      await saveAcademicConfig(admin, 'teacher-languages', {
        teacherId: 'teacher',
        languages: ['ru'],
      });
      await assert.rejects(() => saveLesson(admin, ordinary), {
        code: 'TEACHER_LANGUAGE_NOT_ALLOWED',
      });
      await saveAcademicConfig(admin, 'teacher-languages', {
        teacherId: 'teacher',
        languages: ['kk'],
      });
    });

    await t.test('Concurrent saves cannot double-book a room', async () => {
      const first = { ...ordinary, note: 'winner-1' };
      const second = { ...ordinary, groupId: 'g2', teacherId: 'teacher2', note: 'winner-2' };
      const outcomes = await Promise.allSettled([
        saveLesson(admin, first),
        saveLesson(admin, second),
      ]);
      assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1);
      assert.equal(
        outcomes.find((item) => item.status === 'rejected').reason.code,
        'SCHEDULE_CONFLICT',
      );
      const availability = await getRoomAvailability(
        { id: 'outsider' },
        { date: ordinary.date, slotId: 'p1', groupId: 'g2' },
      );
      assert.equal(availability.rooms.find((room) => room.roomId === 'r').available, false);
      assert.deepEqual(
        Object.keys(availability.rooms[0]).sort(),
        ['available', 'busyUntil', 'capacityOk', 'roomId'].sort(),
      );
      await assert.rejects(
        () =>
          getRoomAvailability(
            { id: 'student' },
            { date: ordinary.date, slotId: 'p1', groupId: 'g2' },
          ),
        { code: 'FORBIDDEN' },
      );
      await assert.rejects(
        () =>
          saveAcademicConfig(admin, 'teacher-subjects', { teacherId: 'teacher', subjectIds: [] }),
        { code: 'ACADEMIC_ASSIGNMENT_IN_USE' },
      );
    });

    await t.test(
      'SRSP follows practice without reserving a room or losing its own status',
      async () => {
        await saveLesson(admin, {
          ...ordinary,
          kind: 'practice',
          slotId: 'p3',
          note: 'parent-practice',
        });
        let practice = await db
          .prepare("SELECT * FROM school_lessons WHERE note='parent-practice'")
          .get();
        const srsp = {
          groupId: 'g',
          subjectId: 's',
          teacherId: 'teacher',
          kind: 'srsp',
          practiceId: practice.id,
          note: 'linked-srsp',
        };
        await assert.rejects(() => saveLesson(admin, { ...srsp, roomId: 'r' }), {
          code: 'SRSP_INHERITS_PRACTICE',
        });
        await saveLesson(admin, srsp);
        const child = await db
          .prepare("SELECT * FROM school_lessons WHERE note='linked-srsp'")
          .get();
        assert.equal(child.room_id, null);
        assert.equal(child.starts_at, null);
        assert.equal(child.slot_id, null);
        await assert.rejects(
          () => saveLesson(admin, { kind: 'lecture', version: practice.version }, practice.id),
          { code: 'PRACTICE_IN_USE' },
        );
        await saveLesson(
          admin,
          { date: '2090-11-06', slotId: 'p4', version: practice.version },
          practice.id,
        );
        practice = await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(practice.id);
        let visible = (await bootstrapFor(admin)).lessons.find((item) => item.id === child.id);
        assert.equal(visible.date, '2090-11-06');
        assert.equal(visible.status, 'scheduled');
        await saveLesson(admin, { status: 'cancelled', version: practice.version }, practice.id);
        visible = (await bootstrapFor(admin)).lessons.find((item) => item.id === child.id);
        assert.equal(visible.status, 'cancelled');
        assert.equal(
          (await db.prepare('SELECT status FROM school_lessons WHERE id=?').get(child.id)).status,
          'scheduled',
        );
        practice = await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(practice.id);
        await saveLesson(admin, { status: 'scheduled', version: practice.version }, practice.id);
        assert.equal(
          (await bootstrapFor(admin)).lessons.find((item) => item.id === child.id).status,
          'scheduled',
        );
      },
    );

    await t.test('Linked legacy lesson can move without changing its semantic type', async () => {
      await db
        .prepare(
          `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status)
        VALUES ('legacy-linked','g','s','teacher','r','2090-11-07T03:00:00.000Z','2090-11-07T03:50:00.000Z','Практика','scheduled')`,
        )
        .run();
      await db
        .prepare(
          `INSERT INTO school_assignments(id,group_id,subject_id,teacher_id,title,type,description,steps_json,due_at,lesson_id)
        VALUES ('legacy-task','g','s','teacher','Existing work','Практическая работа','Keep this work','[]','2090-12-01T10:00:00.000Z','legacy-linked')`,
        )
        .run();
      await saveLesson(admin, { date: '2090-11-08', slotId: 'p5', version: 1 }, 'legacy-linked');
      assert.equal(
        (await db.prepare("SELECT kind FROM school_lessons WHERE id='legacy-linked'").get()).kind,
        'practice',
      );
      assert.equal(
        (await db.prepare("SELECT due_at FROM school_assignments WHERE id='legacy-task'").get())
          .due_at,
        '2090-12-01T10:00:00.000Z',
      );
    });

    await t.test(
      'Ongoing lessons and linked SRSP protect capabilities, language and room capacity',
      async () => {
        for (const id of ['current-teacher', 'current-child-teacher']) {
          await db
            .prepare(
              'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES (?,?,?,?,?,?)',
            )
            .run(id, id, id + '@test.example', 'unused-test-hash', 'teacher', 0);
          await saveAcademicConfig(admin, 'teacher-subjects', {
            teacherId: id,
            subjectIds: ['s4'],
          });
          await saveAcademicConfig(admin, 'teacher-languages', {
            teacherId: id,
            languages: ['kk'],
          });
        }
        await db
          .prepare(
            "INSERT INTO school_groups(id,name,name_key,course,language,intake_year) VALUES ('current-group','current-group','current-group',1,'kk',?)",
          )
          .run(lessonPeriod(campusDate()).academicYear - 1);
        const period = lessonPeriod(campusDate());
        await saveAcademicConfig(admin, 'group-subjects', {
          groupId: 'current-group',
          ...period,
          subjectIds: ['s4'],
        });
        const now = Date.now();
        await db
          .prepare(
            `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status)
        VALUES ('ongoing','current-group','s4','current-teacher','small',?,?,'Практика','scheduled')`,
          )
          .run(new Date(now - 60000).toISOString(), new Date(now + 60000).toISOString());
        await db
          .prepare(
            `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,practice_id)
        VALUES ('ongoing-srsp','current-group','s4','current-child-teacher',NULL,NULL,NULL,'srsp','scheduled','ongoing')`,
          )
          .run();
        await assert.rejects(
          () =>
            saveAcademicConfig(admin, 'teacher-subjects', {
              teacherId: 'current-child-teacher',
              subjectIds: [],
            }),
          { code: 'ACADEMIC_ASSIGNMENT_IN_USE' },
        );
        await assert.rejects(
          () =>
            saveAcademicConfig(admin, 'teacher-languages', {
              teacherId: 'current-child-teacher',
              languages: ['ru'],
            }),
          { code: 'ACADEMIC_ASSIGNMENT_IN_USE' },
        );
        await assert.rejects(
          () =>
            saveAcademicConfig(admin, 'group-subjects', {
              groupId: 'current-group',
              ...period,
              subjectIds: [],
            }),
          { code: 'ACADEMIC_ASSIGNMENT_IN_USE' },
        );
        await assert.rejects(
          () =>
            saveDirectory(
              admin,
              'groups',
              { name: 'current-group', course: 2, curatorId: null, language: 'ru', version: 1 },
              'current-group',
            ),
          { code: 'GROUP_LANGUAGE_IN_USE' },
        );
        await saveDirectory(
          admin,
          'users',
          {
            email: 'outsider@test.example',
            role: 'student',
            groupId: 'current-group',
            version: 1,
          },
          'outsider',
        );
        await assert.rejects(
          () =>
            saveDirectory(
              admin,
              'users',
              {
                email: 'student@test.example',
                role: 'student',
                groupId: 'current-group',
                version: 1,
              },
              'student',
            ),
          { code: 'GROUP_ROOM_CAPACITY' },
        );
        assert.equal(
          (await bootstrapFor(admin)).groups.find((group) => group.id === 'current-group').course,
          2,
        );
      },
    );

    await t.test('Historical arbitrary intervals remain readable and cancellable', async () => {
      await db
        .prepare(
          `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status)
        VALUES ('historical','g','s','teacher','r','2024-01-01T03:30:00.000Z','2024-01-01T04:50:00.000Z','Лекция','scheduled')`,
        )
        .run();
      await saveLesson(admin, { status: 'cancelled', version: 1 }, 'historical');
      assert.equal(
        (await bootstrapFor(admin)).lessons.find((item) => item.id === 'historical').endsAt,
        '2024-01-01T04:50:00.000Z',
      );
    });

    await t.test(
      'A dean reads the schedule and adds lessons only in the first semester',
      async () => {
        const dean = { id: 'dean' };
        const practice = { ...ordinary, kind: 'practice', date: '2090-12-01', slotId: 'p2' };
        const secondSemester = { ...practice, date: '2091-01-10' };
        await saveAcademicConfig(admin, 'group-subjects', {
          groupId: practice.groupId,
          ...lessonPeriod(secondSemester.date),
          subjectIds: [practice.subjectId],
        });
        await assert.rejects(() => saveLesson(dean, secondSemester), {
          code: 'DEAN_FIRST_SEMESTER_ONLY',
        });
        await saveLesson(admin, { ...secondSemester, note: 'second-semester-practice' });
        const second = await db
          .prepare("SELECT id FROM school_lessons WHERE note='second-semester-practice'")
          .get();
        const first = { ...practice, note: 'dean-practice' };
        await assert.rejects(() => saveLesson(dean, first), { code: 'DEAN_BUILDING_ONLY' });
        await db.exec(`
          INSERT INTO school_buildings VALUES ('home','Home campus','Home address'),('other','Other campus','Other address');
          INSERT INTO school_faculties VALUES ('faculty','Faculty','F','dean');
          INSERT INTO school_programs VALUES ('IS','test-is','Information systems','faculty');
          UPDATE school_groups SET program='IS' WHERE id='g';
          INSERT INTO school_faculty_buildings VALUES ('faculty','home');
          INSERT INTO school_room_buildings VALUES ('r','home'),('r2','other');
        `);
        await assert.rejects(() => saveLesson(dean, { ...first, roomId: 'r2' }), {
          code: 'DEAN_BUILDING_ONLY',
        });
        await assert.rejects(() => saveLesson(dean, { ...first, groupId: 'g2' }), {
          code: 'DEAN_SCHOOL_ONLY',
        });
        await assert.rejects(
          () =>
            getRoomAvailability(dean, {
              date: practice.date,
              slotId: practice.slotId,
              groupId: 'g2',
            }),
          { code: 'FORBIDDEN' },
        );
        await assert.rejects(() => saveLesson(admin, { ...first, buildingId: 'other' }), {
          code: 'ROOM_BUILDING_MISMATCH',
        });
        await saveLesson(dean, first);
        const saved = await db
          .prepare("SELECT id, version FROM school_lessons WHERE note='dean-practice'")
          .get();
        const srsp = {
          groupId: practice.groupId,
          subjectId: practice.subjectId,
          teacherId: practice.teacherId,
          kind: 'srsp',
          practiceId: saved.id,
        };
        await saveLesson(dean, srsp);
        await assert.rejects(() => saveLesson(dean, { ...srsp, practiceId: second.id }), {
          code: 'DEAN_FIRST_SEMESTER_ONLY',
        });
        await assert.rejects(
          () => saveLesson(dean, { note: 'Edit', version: saved.version }, saved.id),
          {
            code: 'FORBIDDEN',
          },
        );
        await assert.rejects(() => archiveLesson(dean, saved.id, { version: saved.version }), {
          code: 'FORBIDDEN',
        });
        const availability = await getRoomAvailability(dean, {
          groupId: practice.groupId,
          date: practice.date,
          slotId: practice.slotId,
        });
        assert.deepEqual(
          availability.rooms.map((room) => room.roomId),
          [first.roomId],
        );
        assert.equal(
          availability.rooms.find((room) => room.roomId === practice.roomId).available,
          false,
        );
        const data = await bootstrapFor(dean);
        assert.ok(
          data.lessons.some(
            (lesson) => lesson.practiceId === saved.id && lesson.date === practice.date,
          ),
        );
        assert.ok(data.lessons.some((lesson) => lesson.id === second.id));
        assert.ok(data.users.some((user) => user.role === 'teacher'));
        assert.ok(
          data.users.every(
            (user) => user.id === dean.id || (user.role === 'teacher' && !user.email),
          ),
        );
        assert.ok((await bootstrapFor(admin)).assignments.length > 0);
        for (const field of [
          'assignments',
          'submissions',
          'grades',
          'periodMarks',
          'attendance',
          'materials',
          'announcements',
        ]) {
          assert.deepEqual(data[field], []);
        }
        await archiveLesson(admin, saved.id, { version: saved.version });
        const visible = await bootstrapFor(dean);
        assert.ok(
          visible.lessons.every(
            (lesson) => lesson.id !== saved.id && lesson.practiceId !== saved.id,
          ),
        );
      },
    );

    await t.test('A teaching dean sees and grades only their own coursework', async (ctx) => {
      ctx.mock.timers.enable({ apis: ['Date'], now: Date.parse('2024-12-02T23:59:00+05:00') });
      const dean = { id: 'dean' };
      await saveAcademicConfig(admin, 'teacher-subjects', {
        teacherId: dean.id,
        subjectIds: ['s'],
      });
      await saveAcademicConfig(admin, 'teacher-languages', {
        teacherId: dean.id,
        languages: ['kk'],
      });
      await saveAcademicConfig(admin, 'group-subjects', {
        groupId: 'g',
        ...lessonPeriod('2024-12-02'),
        subjectIds: ['s'],
      });
      await saveDirectory(admin, 'teaching-assignments', {
        teacherId: dean.id,
        groupId: 'g',
        subjectId: 's',
        date: '2024-12-02',
      });
      await saveLesson(dean, {
        ...ordinary,
        kind: 'practice',
        teacherId: dean.id,
        date: '2024-12-02',
        note: 'dean-teaching',
      });
      const lesson = (await bootstrapFor(dean)).lessons.find(
        (item) => item.note === 'dean-teaching',
      );
      await saveGrade(dean, lesson.id, 'student', { grade: 97, version: null });
      const input = {
        teacherId: dean.id,
        groupId: 'g',
        subjectId: 's',
        lessonId: lesson.id,
        title: 'Работа декана',
        description: 'Условия задания',
        steps: [],
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      };
      await saveAssignment(dean, input);
      await saveLesson(dean, {
        groupId: 'g',
        subjectId: 's',
        teacherId: dean.id,
        kind: 'srsp',
        practiceId: lesson.id,
      });
      const linked = await db
        .prepare('SELECT id FROM school_lessons WHERE practice_id=?')
        .get(lesson.id);
      ctx.mock.timers.setTime(Date.parse('2024-12-03T00:01:00+05:00'));
      for (const lessonId of [lesson.id, linked.id])
        await assert.rejects(() => saveAssignment(dean, { ...input, lessonId }), {
          code: 'PAST_LESSON',
        });
      await assert.rejects(
        () => saveGrade(dean, 'historical', 'student', { grade: 90, version: null }),
        {
          code: 'FORBIDDEN',
        },
      );
      await assert.rejects(
        () => saveGrade(dean, lesson.id, 'outsider', { grade: 90, version: null }),
        {
          code: 'INVALID_STUDENT',
        },
      );
      const data = await bootstrapFor(dean);
      assert.equal(data.assignments.length, 1);
      assert.equal(data.assignments[0].teacherId, dean.id);
      assert.deepEqual(
        data.grades.map((grade) => [grade.lessonId, grade.grade]),
        [[lesson.id, 97]],
      );
      assert.ok(data.users.some((user) => user.id === 'student' && !user.email));
      assert.ok(!data.users.some((user) => user.id === 'outsider' || user.id === 'admin'));
      assert.ok(data.lessons.some((item) => item.id === 'historical'));
      const student = await bootstrapFor({ id: 'student' });
      assert.ok(student.users.some((user) => user.id === dean.id));
      assert.ok(student.assignments.some((assignment) => assignment.teacherId === dean.id));
      for (const teacherId of [ordinary.teacherId, dean.id])
        await saveDirectory(admin, 'teaching-assignments', {
          groupId: 'g2',
          subjectId: 's',
          teacherId,
          date: '2090-12-08',
        });
      await saveLesson(admin, {
        ...ordinary,
        groupId: 'g2',
        kind: 'practice',
        date: '2090-12-08',
        slotId: 'p9',
        note: 'foreign-in-home-building',
      });
      await saveLesson(admin, {
        ...ordinary,
        groupId: 'g2',
        teacherId: dean.id,
        kind: 'practice',
        date: '2090-12-08',
        slotId: 'p10',
        roomId: 'r2',
        note: 'personal-outside-school',
      });
      const calendar = await bootstrapFor(dean);
      assert.ok(calendar.lessons.some((item) => item.note === 'personal-outside-school'));
      assert.ok(calendar.lessons.every((item) => item.note !== 'foreign-in-home-building'));
      assert.equal(calendar.groups.find((group) => group.id === 'g').inDeanSchool, true);
      assert.equal(calendar.groups.find((group) => group.id === 'g2').inDeanSchool, false);
    });
  } finally {
    await closeDatabase();
    assert.equal(dirname(directory), tmpdir());
    assert.ok(basename(directory).startsWith('studyhub-academic-rules-'));
    await rm(directory, { recursive: true, force: true });
  }
});

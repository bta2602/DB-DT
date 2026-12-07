import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { legalVersions } from '../lib/studyhub/legal-versions.mjs';
import { TestClient, upload } from './http-client.mjs';
import { checkCampusData } from './campus-checks.mjs';
import { campusDate, lessonInterval, lessonPeriod } from '../lib/studyhub/lesson-rules.mjs';

const baseUrl = process.env.TEST_BASE_URL || 'http://127.0.0.1:3101';
assert.ok(
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseUrl).hostname),
  'Integration tests must use an isolated local server.',
);

test('StudyHUB: API, permissions, forms and page routes', async (t) => {
  const suffix = randomUUID().slice(0, 8);
  const password = `${randomUUID()}A9!`;
  const lessonDay = campusDate(Date.now() - 2 * 86400000);
  const admin = new TestClient(baseUrl);
  const teacher = new TestClient(baseUrl);
  const student = new TestClient(baseUrl);
  const peer = new TestClient(baseUrl);
  let teacherUser, studentUser, group, subject, room, lesson, assignment, submission;

  await t.test('Guest session, cookie flags and private API protection', async () => {
    const { data, response } = await admin.call('/api/session');
    assert.equal(data.user, null);
    assert.equal(data.demoEnabled, false);
    assert.deepEqual(data.demoRoles, []);
    assert.match(data.csrfToken, /^[A-Za-z0-9_-]{43}$/);
    const cookie = response.headers.getSetCookie().join(';');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(response.headers.get('cache-control'), /no-store/);
    await admin.call('/api/bootstrap', {}, 401);
    await admin.call('/api/profile', {}, 401);
  });

  await t.test(
    'Private sign-in rotates sessions and the former demo route stays closed',
    async () => {
      const old = new TestClient(baseUrl);
      old.cookie = admin.cookie;
      const previousCookie = admin.cookie;
      const previousCsrf = admin.csrf;
      const session = await admin.signInFixture('admin');
      assert.equal(session.user.role, 'admin');
      assert.notEqual(admin.cookie, previousCookie);
      assert.notEqual(admin.csrf, previousCsrf);
      await old.call('/api/bootstrap', {}, 401);
      for (const role of ['student', 'teacher', 'admin', 'dean']) {
        const { data } = await admin.call(
          '/api/auth/demo',
          { method: 'POST', body: { role } },
          404,
        );
        assert.equal(data.error.code, 'DEMO_DISABLED');
      }
      assert.equal((await admin.session()).user.role, 'admin');
    },
  );

  await t.test(
    'A loopback alias accepts its own origin on the configured port',
    { skip: new URL(baseUrl).hostname !== '127.0.0.1' },
    async () => {
      const url = new URL(baseUrl);
      url.hostname = 'localhost';
      const local = new TestClient(url.origin);
      await local.session();
      const path = '/api/auth/login';
      const request = { method: 'POST', body: local.fixtureAccount('student') };
      const differentPort = url.port === '3000' ? '3001' : '3000';
      for (const origin of [baseUrl, `http://localhost:${differentPort}`]) {
        const rejected = await local.call(path, { ...request, headers: { Origin: origin } }, 403);
        assert.equal(rejected.data.error.code, 'INVALID_ORIGIN');
      }
      const missingCsrf = await local.call(
        path,
        { ...request, headers: { 'X-CSRF-Token': '' } },
        403,
      );
      assert.equal(missingCsrf.data.error.code, 'INVALID_CSRF');
      assert.equal((await local.signInFixture('student')).user.role, 'student');
      await local.call('/api/auth/logout', { method: 'POST', body: {} });
    },
  );

  await t.test('Fixture accounts have persisted and scoped data', async () => {
    const studentSession = await student.signInFixture('student');
    const teacherSession = await teacher.signInFixture('teacher');
    assert.equal(studentSession.user.role, 'student');
    assert.equal(teacherSession.user.role, 'teacher');
    const data = await admin.bootstrap();
    for (const key of [
      'users',
      'groups',
      'subjects',
      'rooms',
      'teachingAssignments',
      'lessons',
      'assignments',
      'submissions',
      'grades',
      'attendance',
      'materials',
      'announcements',
    ]) {
      assert.ok(Array.isArray(data[key]), `Missing collection: ${key}`);
      assert.ok(data[key].length, `Demo collection is empty: ${key}`);
    }
    checkCampusData(data);
    const privateKeys = /password|token|secret|contents/i;
    for (const user of data.users)
      assert.ok(!Object.keys(user).some((key) => privateKeys.test(key)));
    const scoped = await student.bootstrap();
    assert.ok(scoped.grades.every((row) => row.studentId === studentSession.user.id));
    assert.ok(scoped.submissions.every((row) => row.studentId === studentSession.user.id));
    assert.ok(scoped.lessons.every((row) => row.groupId === studentSession.user.groupId));
  });

  await t.test('Schedule preferences follow the account across fresh sessions', async () => {
    const path = '/api/schedule-preferences';
    const guest = new TestClient(baseUrl);
    await guest.call(path, {}, 401);
    const profileId = (await student.session()).user.id;
    const update = { method: 'PATCH', body: { profileId, key: 'layout', value: 'list' } };
    await student.call(path, { ...update, headers: { 'X-CSRF-Token': '' } }, 403);
    await student.call(path, update);
    await student.call(path, { ...update, body: { profileId, key: 'period', value: 'day' } });
    const second = new TestClient(baseUrl);
    await second.signInFixture('student');
    assert.deepEqual((await second.call(path)).data, { layout: 'list', period: 'day', scope: null });
    assert.equal((await teacher.call(path)).data.layout, null);
    await second.call('/api/auth/logout', { method: 'POST', body: {} });
  });

  await t.test('Workspace bootstrap keeps the admin register and student records', async () => {
    const full = await admin.bootstrap();
    const { data: workspace } = await admin.call('/api/bootstrap?view=workspace');
    const compressed = await fetch(baseUrl + '/api/bootstrap?view=workspace&encoding=gzip', {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers.get('content-type'), 'application/gzip');
    const unpacked = new Response(compressed.body.pipeThrough(new DecompressionStream('gzip')));
    assert.deepEqual(await unpacked.json(), workspace);
    for (const key of Object.keys(full)) {
      const skipped = [
        'assignments',
        'submissions',
        'grades',
        'periodMarks',
        'attendance',
        'materials',
      ];
      assert.deepEqual(workspace[key], skipped.includes(key) ? [] : full[key], key);
    }
    assert.ok(full.grades.length && full.submissions.length);
    const { data: studentWorkspace } = await student.call('/api/bootstrap?view=workspace');
    assert.deepEqual(studentWorkspace, await student.bootstrap());
  });

  await t.test('Every navigation route returns a usable HTML page', async () => {
    const guest = new TestClient(baseUrl);
    const routes = [
      [guest, ['/', '/about', '/login', '/register']],
      [student, ['/today', '/schedule', '/subjects', '/tasks', '/profile']],
      [teacher, ['/journal', '/review', '/assignments', '/schedule', '/profile']],
      [admin, ['/overview', '/people', '/rooms', '/schedule', '/profile']],
    ];
    for (const [client, paths] of routes) {
      for (const path of paths) {
        const { response, data } = await client.call(path);
        assert.match(response.headers.get('content-type'), /text\/html/);
        assert.match(data, /StudyHUB/i, `Missing application content at ${path}`);
        if (path === '/about' && new URL(response.url).pathname !== '/') {
          // An async layout may start streaming before redirect() emits its refresh tag.
          assert.match(data, /<meta[^>]+http-equiv="refresh"[^>]+content="[^"]*url=\/"/i);
        }
      }
    }
    await guest.call('/page-that-does-not-exist', {}, 404);
    await guest.call('/studyhub/index.html');
  });

  await t.test('Admin creates teacher, group, subject, room and students', async () => {
    await admin.call('/api/users', {
      method: 'POST',
      body: {
        name: `Преподаватель ${suffix}`,
        email: `teacher-${suffix}@example.test`,
        role: 'teacher',
        groupId: null,
        password,
      },
    });
    teacherUser = (await admin.bootstrap()).users.find(
      (user) => user.email === `teacher-${suffix}@example.test`,
    );
    assert.ok(teacherUser);
    await admin.call('/api/groups', {
      method: 'POST',
      body: {
        name: `Группа ${suffix}`,
        course: 2,
        curatorId: teacherUser.id,
        language: 'ru',
      },
    });
    await admin.call('/api/subjects', { method: 'POST', body: { name: `Предмет ${suffix}` } });
    await admin.call('/api/rooms', {
      method: 'POST',
      body: { name: `Аудитория ${suffix}`, capacity: 24 },
    });
    let data = await admin.bootstrap();
    group = data.groups.find((row) => row.name === `Группа ${suffix}`);
    subject = data.subjects.find((row) => row.name === `Предмет ${suffix}`);
    room = data.rooms.find((row) => row.name === `Аудитория ${suffix}`);
    for (const prefix of ['student', 'peer']) {
      await admin.call('/api/users', {
        method: 'POST',
        body: {
          name: `${prefix} ${suffix}`,
          email: `${prefix}-${suffix}@example.test`,
          role: 'student',
          groupId: group.id,
          password,
        },
      });
    }
    data = await admin.bootstrap();
    studentUser = data.users.find((user) => user.email === `student-${suffix}@example.test`);
    assert.equal(studentUser.groupId, group.id);
    await admin.call('/api/academic/teacher-subjects', {
      method: 'PUT',
      body: { teacherId: teacherUser.id, subjectIds: [subject.id] },
    });
    await admin.call('/api/academic/teacher-languages', {
      method: 'PUT',
      body: { teacherId: teacherUser.id, languages: ['ru'] },
    });
    // The selected lesson can be in the preceding semester around New Year/September.
    const periods = new Map(
      [lessonDay, campusDate()].map((date) => {
        const period = lessonPeriod(date);
        return [`${period.academicYear}:${period.semester}`, period];
      }),
    );
    for (const period of periods.values()) {
      await admin.call('/api/academic/group-subjects', {
        method: 'PUT',
        body: { groupId: group.id, subjectIds: [subject.id], ...period },
      });
    }
    await admin.call('/api/teaching-assignments', {
      method: 'PUT',
      body: {
        teacherId: teacherUser.id,
        groupId: group.id,
        subjectId: subject.id,
      },
    });
    await teacher.login(teacherUser.email, password);
    await student.login(studentUser.email, password);
    await peer.login(`peer-${suffix}@example.test`, password);
  });

  await t.test(
    'Semester journal scopes the roster and enforces independent checkpoints',
    async () => {
      const period = { academicYear: lessonPeriod(campusDate()).academicYear - 2, semester: 1 };
      const journalQuery = { groupId: group.id, subjectId: subject.id, ...period };
      const value = {
        ...journalQuery,
        studentId: studentUser.id,
        phase: 'rk1',
        score: 80,
        version: 0,
      };
      const put = (client, body, status = 200) =>
        client.call('/api/period-marks', { method: 'PUT', body }, status);
      const permit = async (target) => {
        const { data: request } = await teacher.call('/api/grade-requests', {
          method: 'POST',
          body: { ...target, student: studentUser.id, reason: 'Correction of historical fixture' },
        });
        await admin.call('/api/grade-requests/' + request.id, {
          method: 'PATCH',
          body: { decision: 'approved' },
        });
      };
      const permitStage = (phase) =>
        permit({
          group: group.id,
          subject: subject.id,
          year: period.academicYear,
          semester: 1,
          phase,
        });
      const get = (client, status = 200) =>
        client.call('/api/period-marks?' + new URLSearchParams(journalQuery), {}, status);
      await put(student, value, 403);
      await put(admin, value, 403);
      const otherTeacher = new TestClient(baseUrl);
      await otherTeacher.signInFixture('teacher');
      await put(otherTeacher, value, 403);
      await get(otherTeacher, 403);
      const guest = new TestClient(baseUrl);
      await guest.session();
      await put(guest, value, 401);
      await get(guest, 401);
      for (const score of ['90', -1, 100.01, 90.001]) await put(teacher, { ...value, score }, 422);
      await put(teacher, { ...value, r1: 100 }, 422);
      await put(teacher, { ...value, version: null }, 422);
      await put(teacher, { ...value, studentId: 'wrong-student' }, 422);
      const empty = (await get(teacher)).data;
      assert.equal(empty.weeks.length, 15);
      assert.equal(empty.students.length, 2);
      assert.ok(empty.students.every((row) => row.entries.length === 0));
      assert.equal((await get(student)).data.students.length, 1);

      await admin.call('/api/academic/group-subjects', {
        method: 'PUT',
        body: { groupId: group.id, subjectIds: [subject.id], ...period },
      });
      const markLesson = async (week, mark) => {
        const { date, slotId } = lessonInterval(empty.weeks[week - 1].start, 'p1');
        await admin.call('/api/lessons', {
          method: 'POST',
          body: {
            groupId: group.id,
            subjectId: subject.id,
            teacherId: teacherUser.id,
            roomId: room.id,
            date,
            slotId,
            kind: 'lecture',
            status: 'scheduled',
            note: `Journal ${suffix}`,
          },
        });
        const journalLesson = (await teacher.bootstrap()).lessons.find(
          (row) => row.groupId === group.id && row.date === date,
        );
        const locked = await put(teacher, { ...value, phase: week === 1 ? 'rk1' : 'rk2' }, 422);
        assert.equal(locked.data.error.code, 'JOURNAL_STAGE_LOCKED');
        await permit({ lesson: journalLesson.id });
        await teacher.call(`/api/lessons/${journalLesson.id}/grades/${studentUser.id}`, {
          method: 'PUT',
          body: { grade: mark, status: 'graded', version: null },
        });
      };
      await markLesson(1, 80);
      await markLesson(8, 90);
      const future = await put(teacher, { ...value, academicYear: period.academicYear + 3 }, 422);
      assert.equal(future.data.error.code, 'JOURNAL_STAGE_LOCKED');

      assert.equal((await put(teacher, value, 403)).data.error.code, 'GRADE_PERMISSION_REQUIRED');
      await permitStage('rk1');
      await put(teacher, value);
      await put(teacher, value, 409);
      const first = (await get(student)).data.students[0].marks;
      assert.equal(first.r1, 80);
      assert.equal(first.r2, null);
      assert.equal(first.stages.examScore.reason, 'needs-ratings');

      await permitStage('rk2');
      const race = await Promise.all([
        put(teacher, { ...value, phase: 'rk2', score: 88, version: 1 }, [200, 409]),
        put(teacher, { ...value, phase: 'rk2', score: 92, version: 1 }, [200, 409]),
      ]);
      assert.deepEqual(race.map(({ response }) => response.status).sort(), [200, 409]);
      const second = (await get(student)).data.students[0].marks;
      assert.equal(second.rk1, 80);
      assert.equal(second.r1, 80);
      assert.equal(second.r2, (second.rk2 + 90) / 2);
      assert.equal(second.admissionRating, (80 + 90 + 80 + second.rk2) / 4);
      await permitStage('examScore');
      await put(teacher, { ...value, phase: 'examScore', score: 49, version: 2 });
      assert.equal((await get(student)).data.students[0].marks.finalGrade, null);
      await permitStage('examScore');
      await put(teacher, { ...value, phase: 'examScore', score: 70, version: 3 });
      const final = (await get(student)).data.students[0].marks;
      assert.equal(final.examScore, 70);
      assert.equal(final.finalGrade, Number(((first.r1 + second.r2) * 0.3 + 28).toFixed(3)));
      const peerView = (await get(peer)).data.students;
      assert.equal(peerView.length, 1);
      assert.notEqual(peerView[0].studentId, studentUser.id);
      assert.equal(peerView[0].marks.examScore, null);

      // The transcript and advisor read persisted marks, while the journal computes them.
      const oldEntry = (await get(student)).data.students[0].entries.find(row => row.week === 1);
      await permit({ lesson: oldEntry.lessonId });
      await teacher.call(`/api/lessons/${oldEntry.lessonId}/grades/${studentUser.id}`, {
        method: 'PUT',
        body: { grade: 70, status: 'graded', version: oldEntry.version },
      });
      const recalculated = (await get(student)).data.students[0].marks;
      const persisted = (await student.bootstrap()).periodMarks.find(row =>
        row.groupId === group.id && row.subjectId === subject.id && row.academicYear === period.academicYear);
      assert.equal(recalculated.r1, 75);
      assert.equal(persisted.r1, recalculated.r1);
      assert.equal(persisted.r2, second.r2);
      assert.equal(persisted.rk1, 80);
    },
  );

  await t.test('Directory editing validates values and detects stale versions', async () => {
    await admin.call(`/api/groups/${group.id}`, {
      method: 'PATCH',
      body: {
        name: group.name,
        course: 3,
        curatorId: teacherUser.id,
        version: group.version,
      },
    });
    await admin.call(
      `/api/groups/${group.id}`,
      {
        method: 'PATCH',
        body: {
          name: group.name,
          course: 4,
          curatorId: teacherUser.id,
          version: group.version,
        },
      },
      409,
    );
    await admin.call(`/api/subjects/${subject.id}`, {
      method: 'PATCH',
      body: {
        name: `${subject.name} — обновлён`,
        version: subject.version,
      },
    });
    await admin.call(`/api/rooms/${room.id}`, {
      method: 'PATCH',
      body: {
        name: room.name,
        capacity: 30,
        version: room.version,
      },
    });
    await admin.call(
      '/api/rooms',
      { method: 'POST', body: { name: `Плохая ${suffix}`, capacity: 0 } },
      422,
    );
    await admin.call(
      '/api/groups',
      { method: 'POST', body: { name: `Плохая ${suffix}`, course: 9 } },
      422,
    );
    await admin.call(
      '/api/subjects',
      { method: 'POST', body: { name: `${subject.name} — обновлён` } },
      409,
    );
    await student.call(
      '/api/subjects',
      { method: 'POST', body: { name: 'Недоступно студенту' } },
      403,
    );
    await teacher.call(
      '/api/rooms',
      { method: 'POST', body: { name: 'Недоступно преподавателю' } },
      403,
    );
    const data = await admin.bootstrap();
    group = data.groups.find((row) => row.id === group.id);
    subject = data.subjects.find((row) => row.id === subject.id);
    room = data.rooms.find((row) => row.id === room.id);
    assert.equal(group.course, 3);
    assert.equal(room.capacity, 30);
  });

  await t.test('Admin edits account roles and active sessions use the new role', async () => {
    let user = (await admin.bootstrap()).users.find(
      (row) => row.email === `peer-${suffix}@example.test`,
    );
    await admin.call(`/api/users/${user.id}`, {
      method: 'PATCH',
      body: {
        name: user.name,
        email: user.email,
        role: 'teacher',
        groupId: null,
        version: user.version,
      },
    });
    assert.equal((await peer.session()).user.role, 'teacher');
    await admin.call(
      `/api/users/${user.id}`,
      {
        method: 'PATCH',
        body: {
          name: user.name,
          email: user.email,
          role: 'student',
          groupId: group.id,
          version: user.version,
        },
      },
      409,
    );
    user = (await admin.bootstrap()).users.find((row) => row.id === user.id);
    await admin.call(`/api/users/${user.id}`, {
      method: 'PATCH',
      body: {
        name: user.name,
        email: user.email,
        role: 'student',
        groupId: group.id,
        version: user.version,
      },
    });
    assert.equal((await peer.session()).user.role, 'student');
  });

  await t.test('Schedule creation, conflict prevention, cancellation and restoration', async () => {
    const first = lessonInterval(lessonDay, 'p1');
    const input = {
      groupId: group.id,
      subjectId: subject.id,
      teacherId: teacherUser.id,
      roomId: room.id,
      startsAt: first.startsAt,
      endsAt: first.endsAt,
      kind: 'practice',
      status: 'scheduled',
      note: `Проверка ${suffix}`,
    };
    await admin.call('/api/lessons', { method: 'POST', body: input });
    await admin.call('/api/lessons', { method: 'POST', body: input }, 409);
    await admin.call(
      '/api/lessons',
      { method: 'POST', body: { ...input, endsAt: input.startsAt } },
      422,
    );
    lesson = (await admin.bootstrap()).lessons.find((row) => row.note === input.note);
    assert.ok(lesson);
    await admin.call(`/api/lessons/${lesson.id}`, {
      method: 'PATCH',
      body: {
        status: 'cancelled',
        version: lesson.version,
      },
    });
    await admin.call(
      `/api/lessons/${lesson.id}`,
      {
        method: 'PATCH',
        body: {
          status: 'scheduled',
          version: lesson.version,
        },
      },
      409,
    );
    lesson = (await admin.bootstrap()).lessons.find((row) => row.id === lesson.id);
    assert.equal(lesson.status, 'cancelled');
    await admin.call(`/api/lessons/${lesson.id}`, {
      method: 'PATCH',
      body: {
        status: 'scheduled',
        version: lesson.version,
      },
    });
    await admin.call('/api/lessons', {
      method: 'POST',
      body: {
        ...input,
        startsAt: lessonInterval(lessonDay, 'p2').startsAt,
        endsAt: lessonInterval(lessonDay, 'p2').endsAt,
        note: 'Следующая пара',
      },
    });
    lesson = (await teacher.bootstrap()).lessons.find((row) => row.id === lesson.id);
    assert.equal(lesson.status, 'scheduled');
  });

  await t.test('Grade saves, optimistic locking, removal and student privacy', async () => {
    const path = `/api/lessons/${lesson.id}/grades/${studentUser.id}`;
    await teacher.call(path, { method: 'PUT', body: { grade: 0, version: null } });
    await teacher.call(path, { method: 'PUT', body: { grade: 50, version: null } }, 409);
    let grade = (await student.bootstrap()).grades.find((row) => row.lessonId === lesson.id);
    assert.equal(grade.grade, 0);
    assert.equal(grade.status, 'graded');
    await teacher.call(path, { method: 'PUT', body: { grade: null, version: grade.version } });
    grade = (await student.bootstrap()).grades.find((row) => row.lessonId === lesson.id);
    assert.equal(grade.grade, null);
    assert.equal(grade.status, 'unmarked');
    assert.equal(grade.version, 2);
    for (const status of ['not_required', 'absent', 'unmarked']) {
      const previousVersion = grade.version;
      await teacher.call(path, {
        method: 'PUT',
        body: { grade: null, status, version: previousVersion },
      });
      await teacher.call(
        path,
        { method: 'PUT', body: { grade: 10, status: 'graded', version: previousVersion } },
        409,
      );
      grade = (await student.bootstrap()).grades.find((row) => row.lessonId === lesson.id);
      assert.equal(grade.status, status);
      assert.equal(grade.grade, null);
      assert.equal(grade.version, previousVersion + 1);
    }
    for (const value of [-1, 101, 10.5, '50'])
      await teacher.call(
        path,
        { method: 'PUT', body: { grade: value, status: 'graded', version: grade.version } },
        422,
      );
    await teacher.call(
      path,
      { method: 'PUT', body: { grade: 0, status: 'not_required', version: grade.version } },
      422,
    );
    await teacher.call(
      path,
      { method: 'PUT', body: { grade: null, status: 'graded', version: grade.version } },
      422,
    );
    await teacher.call(path, {
      method: 'PUT',
      body: { grade: 100, status: 'graded', version: grade.version },
    });
    grade = (await student.bootstrap()).grades.find((row) => row.lessonId === lesson.id);
    assert.equal(grade.grade, 100);
    await student.call(
      path,
      { method: 'PUT', body: { grade: 100, status: 'graded', version: grade.version } },
      403,
    );
    assert.ok(!(await peer.bootstrap()).grades.some((row) => row.studentId === studentUser.id));
  });

  await t.test('Attendance saves atomically and stale changes are rejected', async () => {
    const path = `/api/lessons/${lesson.id}/attendance`;
    await teacher.call(
      path,
      {
        method: 'PUT',
        body: {
          entries: [{ studentId: studentUser.id, status: 'absent' }],
          version: lesson.attendanceVersion,
        },
      },
      409,
    );
    lesson = (await teacher.bootstrap()).lessons.find((row) => row.id === lesson.id);
    const input = {
      entries: [{ studentId: studentUser.id, status: 'absent' }],
      version: lesson.attendanceVersion,
    };
    await teacher.call(path, { method: 'PUT', body: input });
    await teacher.call(path, { method: 'PUT', body: input }, 409);
    let data = await student.bootstrap();
    assert.equal(data.attendance.find((row) => row.lessonId === lesson.id).status, 'absent');
    assert.equal(data.grades.find((row) => row.lessonId === lesson.id).grade, 100);
    const updated = (await teacher.bootstrap()).lessons.find((row) => row.id === lesson.id);
    await teacher.call(path, {
      method: 'PUT',
      body: {
        entries: [{ studentId: studentUser.id, status: null }],
        version: updated.attendanceVersion,
      },
    });
    data = await student.bootstrap();
    assert.ok(!data.attendance.some((row) => row.lessonId === lesson.id));
    assert.equal(data.grades.find((row) => row.lessonId === lesson.id).grade, 100);
    await student.call(path, { method: 'PUT', body: input }, 403);

    const grade = data.grades.find((row) => row.lessonId === lesson.id);
    await teacher.call(`/api/lessons/${lesson.id}/grades/${studentUser.id}`, {
      method: 'PUT',
      body: { grade: null, status: 'unmarked', version: grade.version },
    });
    let attendanceVersion = (await teacher.bootstrap()).lessons.find(
      (row) => row.id === lesson.id,
    ).attendanceVersion;
    for (const [status, journalStatus] of [
      ['absent', 'absent'],
      ['excused', 'absent'],
      ['present', 'unmarked'],
    ]) {
      await teacher.call(path, {
        method: 'PUT',
        body: { entries: [{ studentId: studentUser.id, status }], version: attendanceVersion++ },
      });
      data = await student.bootstrap();
      const mark = data.grades.find((row) => row.lessonId === lesson.id);
      assert.equal(mark.status, journalStatus);
      assert.equal(mark.grade, null);
    }
    const unmarked = data.grades.find((row) => row.lessonId === lesson.id);
    await teacher.call(`/api/lessons/${lesson.id}/grades/${studentUser.id}`, {
      method: 'PUT',
      body: { grade: null, status: 'not_required', version: unmarked.version },
    });
    await teacher.call(
      path,
      {
        method: 'PUT',
        body: {
          entries: [{ studentId: studentUser.id, status: 'absent' }],
          version: attendanceVersion,
        },
      },
      409,
    );
    attendanceVersion = (await teacher.bootstrap()).lessons.find(
      (row) => row.id === lesson.id,
    ).attendanceVersion;
    for (const status of ['absent', 'excused', 'present', null]) {
      await teacher.call(path, {
        method: 'PUT',
        body: { entries: [{ studentId: studentUser.id, status }], version: attendanceVersion++ },
      });
      const mark = (await student.bootstrap()).grades.find((row) => row.lessonId === lesson.id);
      assert.equal(mark.status, 'not_required');
      assert.equal(mark.grade, null);
    }
  });

  await t.test('Teacher publishes an assignment and student sees it', async () => {
    const pastLesson = lesson;
    await admin.call('/api/lessons', {
      method: 'POST',
      body: {
        groupId: group.id,
        subjectId: subject.id,
        teacherId: teacherUser.id,
        roomId: room.id,
        kind: 'practice',
        date: campusDate(),
        slotId: 'p1',
        note: 'publish-' + suffix,
      },
    });
    lesson = (await teacher.bootstrap()).lessons.find((row) => row.note === 'publish-' + suffix);
    const input = {
      title: `Лабораторная ${suffix}`,
      lessonId: lesson.id,
      description: 'Создайте таблицу студентов и напишите SELECT.',
      steps: ['Создать таблицу', 'Добавить запрос'],
      subjectId: subject.id,
      groupId: group.id,
      teacherId: teacherUser.id,
      dueAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    };
    const rejected = await teacher.call(
      '/api/assignments',
      { method: 'POST', body: { ...input, lessonId: pastLesson.id } },
      422,
    );
    assert.equal(rejected.data.error.code, 'PAST_LESSON');
    await teacher.call('/api/assignments', { method: 'POST', body: input });
    await student.call('/api/assignments', { method: 'POST', body: input }, 403);
    await teacher.call(
      '/api/assignments',
      {
        method: 'POST',
        body: {
          ...input,
          dueAt: new Date(Date.now() - 86400000).toISOString(),
        },
      },
      422,
    );
    assignment = (await student.bootstrap()).assignments.find((row) => row.title === input.title);
    assert.equal(assignment.teacherId, teacherUser.id);
    assert.equal(assignment.lessonId, lesson.id);
    assert.equal(assignment.type, 'practice');
    assert.equal(assignment.attachment, null);
    const fields = { ...input, title: 'Вложение ' + suffix, steps: JSON.stringify(input.steps) };
    await teacher.call(
      '/api/assignments',
      { method: 'POST', body: upload('bad.pdf', 'invalid', fields) },
      422,
    );
    assert.ok(!(await teacher.bootstrap()).assignments.some((row) => row.title === fields.title));
    const content = 'Материал для группы';
    await teacher.call('/api/assignments', {
      method: 'POST',
      body: upload('conditions.txt', content, fields),
    });
    const handout = (await student.bootstrap()).assignments.find(
      (row) => row.title === fields.title,
    );
    assert.equal(handout.attachment.name, 'conditions.txt');
    assert.equal(handout.attachment.bytes, Buffer.byteLength(content));
    const filePath = '/api/files/' + handout.attachment.id;
    assert.equal((await teacher.call(filePath)).data, content);
    assert.equal((await student.call(filePath)).data, content);
    assert.equal((await peer.call(filePath)).data, content);
    const otherTeacher = new TestClient(baseUrl);
    await otherTeacher.signInFixture('teacher');
    await otherTeacher.call(filePath, {}, 403);
    await new TestClient(baseUrl).call(filePath, {}, 401);
    assert.ok(
      !(await teacher.bootstrap()).submissions.some(
        (row) => row.assignmentId === assignment.id && row.studentId === studentUser.id,
      ),
    );
  });

  await t.test('File upload checks formats and stores actual SQL contents', async () => {
    const path = `/api/assignments/${assignment.id}/submission`;
    await student.call(path, { method: 'POST', body: upload('work.exe', 'not executable') }, 422);
    await student.call(path, { method: 'POST', body: upload('work.pdf', 'not a PDF') }, 422);
    await student.call(path, { method: 'POST', body: upload('work.sql', '') }, 422);
    await student.call(path, { method: 'POST', body: upload('work.sql', 'SELECT 1;\n') });
    submission = (await teacher.bootstrap()).submissions.find(
      (row) => row.assignmentId === assignment.id,
    );
    assert.equal(submission.status, 'submitted');
    const file = await teacher.call(`/api/files/${submission.file.id}`);
    assert.equal(file.data, 'SELECT 1;\n');
    assert.equal(file.response.headers.get('x-content-type-options'), 'nosniff');
    await peer.call(`/api/files/${submission.file.id}`, {}, [403, 404]);
    const guest = new TestClient(baseUrl);
    await guest.call(`/api/files/${submission.file.id}`, {}, 401);
  });

  await t.test('Revision, repeat submission and teacher review complete the workflow', async () => {
    const path = `/api/submissions/${submission.id}/review`;
    await teacher.call(path, {
      method: 'PATCH',
      body: {
        action: 'return',
        grade: null,
        comment: 'Добавьте CREATE TABLE.',
        version: submission.version,
      },
    });
    let work = (await student.bootstrap()).submissions.find((row) => row.id === submission.id);
    assert.equal(work.status, 'revision');
    const oldFileId = work.file.id;
    await student.call(`/api/assignments/${assignment.id}/submission`, {
      method: 'POST',
      body: upload('work.sql', 'CREATE TABLE students (id INTEGER PRIMARY KEY);\nSELECT 1;\n'),
    });
    work = (await teacher.bootstrap()).submissions.find((row) => row.id === submission.id);
    assert.notEqual(work.file.id, oldFileId);
    assert.equal(work.status, 'submitted');
    await student.call(`/api/files/${oldFileId}`, {}, [403, 404]);
    await student.call(
      path,
      {
        method: 'PATCH',
        body: {
          action: 'grade',
          grade: 100,
          comment: 'Попытка изменить свою оценку',
          version: work.version,
        },
      },
      403,
    );
    await teacher.call(path, {
      method: 'PATCH',
      body: {
        action: 'grade',
        grade: 0,
        comment: 'Работа выполнена верно.',
        version: work.version,
      },
    });
    await teacher.call(
      path,
      {
        method: 'PATCH',
        body: {
          action: 'grade',
          grade: 60,
          comment: 'Устаревшая форма',
          version: work.version,
        },
      },
      409,
    );
    work = (await student.bootstrap()).submissions.find((row) => row.id === submission.id);
    assert.equal(work.status, 'reviewed');
    assert.equal(work.grade, 0);
    assert.equal(work.comment, 'Работа выполнена верно.');
    const reviewedLesson = (await student.bootstrap()).grades.find(
      (row) => row.lessonId === lesson.id,
    );
    assert.equal(reviewedLesson.grade, 0);
    await teacher.call(
      `/api/lessons/${lesson.id}/grades/${studentUser.id}`,
      { method: 'PUT', body: { status: 'graded', grade: 78, version: reviewedLesson.version } },
      Date.parse(lesson.startsAt) <= Date.now() ? 409 : 422,
    );
    for (const grade of [-1, 101, 50.5]) {
      await teacher.call(
        path,
        { method: 'PATCH', body: { action: 'grade', grade, comment: '', version: work.version } },
        422,
      );
    }
    await teacher.call(path, {
      method: 'PATCH',
      body: { action: 'grade', grade: 100, comment: work.comment, version: work.version },
    });
    work = (await student.bootstrap()).submissions.find((row) => row.id === submission.id);
    assert.equal(work.grade, 100);
    await student.call(
      `/api/assignments/${assignment.id}/submission`,
      {
        method: 'POST',
        body: upload('work.sql', 'SELECT 2;'),
      },
      409,
    );
  });

  await t.test('Materials and announcements are published through the database', async () => {
    const title = `Материал ${suffix}`;
    await teacher.call('/api/materials', {
      method: 'POST',
      body: upload('guide.txt', 'Памятка по SQL', {
        subjectId: subject.id,
        title,
      }),
    });
    const material = (await student.bootstrap()).materials.find((row) => row.title === title);
    assert.ok(material);
    assert.equal((await student.call(`/api/files/${material.fileId}`)).data, 'Памятка по SQL');
    await student.call(
      '/api/materials',
      {
        method: 'POST',
        body: upload('guide.txt', 'Запрещено', {
          subjectId: subject.id,
          title,
        }),
      },
      403,
    );
    await student.call(`/api/materials/${material.id}`, { method: 'DELETE', body: {} }, 403);
    await teacher.call(`/api/materials/${material.id}`, { method: 'DELETE', body: {} });
    assert.ok(!(await student.bootstrap()).materials.some((row) => row.id === material.id));
    await student.call(`/api/files/${material.fileId}`, {}, [403, 404]);
    const notice = { title: `Объявление ${suffix}`, body: 'Следующее занятие по расписанию.' };
    await admin.call('/api/announcements', { method: 'POST', body: notice });
    const announcement = (await student.bootstrap()).announcements.find(
      (row) => row.title === notice.title,
    );
    assert.ok(announcement);
    await teacher.call('/api/announcements', { method: 'POST', body: notice }, 403);
    await teacher.call(
      `/api/announcements/${announcement.id}`,
      { method: 'DELETE', body: {} },
      403,
    );
    await admin.call(`/api/announcements/${announcement.id}`, { method: 'DELETE', body: {} });
    assert.ok(!(await student.bootstrap()).announcements.some((row) => row.id === announcement.id));
  });

  await t.test('Only admin review changes protected profile details', async () => {
    const session = await student.session();
    const endpoint = '/api/profile/corrections',
      inbox = endpoint + '/inbox';
    const post = (body) => ({ method: 'POST', body }),
      patch = (body) => ({ method: 'PATCH', body });
    const guest = new TestClient(baseUrl);
    await guest.call(endpoint, {}, 401);
    await teacher.call(inbox, {}, 403);
    await student.call(
      '/api/profile',
      patch({ name: 'Новая Фамилия', version: session.user.version }),
      403,
    );
    await student.call(
      '/api/profile',
      patch({ birthDate: '2001-11-30', version: session.user.version }),
      403,
    );
    const { current } = (await student.call(endpoint)).data;
    const desired = {
      ...current,
      familyName: 'Новая',
      givenName: 'Айгерим',
      birthDate: '2001-11-30',
    };
    await admin.call(
      '/api/users/' + session.user.id,
      patch({
        familyName: desired.familyName,
        role: 'student',
        version: session.user.version,
        email: session.user.email,
        groupId: session.user.groupId,
      }),
      403,
    );
    await student.call(endpoint, post(current), 422);
    await student.call(endpoint, post({ ...desired, birthDate: '2000-02-30' }), 422);
    await student.call(endpoint, post({ ...desired, ownerId: session.user.id }), 422);
    await student.call(endpoint, { ...post(desired), headers: { 'X-CSRF-Token': 'stale' } }, 403);
    const { item } = (await student.call(endpoint, post(desired))).data;
    assert.deepEqual(item.previous, current);
    assert.equal((await student.call(endpoint, post(desired))).data.item.id, item.id);
    await student.call(endpoint, post({ ...desired, givenName: 'Анна' }), 409);
    assert.deepEqual((await student.call(endpoint)).data.current, current);
    assert.ok(!(await teacher.call(endpoint)).data.items.some((row) => row.id === item.id));
    await student.call(inbox, patch({ id: item.id, status: 'approved' }), 403);
    await admin.call(
      inbox,
      patch({ id: item.id, status: 'rejected', comment: 'Уточните написание' }),
    );
    assert.deepEqual((await student.call(endpoint)).data.current, current);
    assert.equal((await student.call(endpoint)).data.items[0].comment, 'Уточните написание');
    await admin.call(inbox, patch({ id: item.id, status: 'approved' }), 409);
    const next = (await student.call(endpoint, post(desired))).data.item;
    assert.ok(
      (await admin.call(inbox)).data.items.some((row) => row.id === next.id && row.canReview),
    );
    await admin.call(inbox, patch({ id: next.id, status: 'approved' }));
    await admin.call(inbox, patch({ id: next.id, status: 'rejected' }), 409);
    assert.deepEqual((await student.call(endpoint)).data.current, desired);
    assert.equal((await student.session()).user.familyName, desired.familyName);
    assert.equal((await student.call('/api/profile')).data.birthDate, desired.birthDate);
  });

  await t.test('Registration, login and logout keep role assignment on the server', async () => {
    const account = new TestClient(baseUrl);
    await account.session();
    const input = {
      name: `Регистрация ${suffix}`,
      email: `registered-${suffix}@example.test`,
      birthDate: '2004-02-29',
      privacyVersion: legalVersions.privacy,
      termsVersion: legalVersions.terms,
      password,
      passwordConfirmation: password,
    };
    await account.call(
      '/api/auth/register',
      { method: 'POST', body: { ...input, role: 'admin' } },
      422,
    );
    await account.call(
      '/api/auth/register',
      { method: 'POST', body: { ...input, passwordConfirmation: 'wrong' } },
      422,
    );
    const weak = 'example123!';
    const rejected = await account.call('/api/auth/register', {
      method: 'POST', body: { ...input, password: weak, passwordConfirmation: weak }
    }, 422);
    assert.equal(rejected.data.error.code, 'INVALID_PASSWORD');
    for (const birthDate of [undefined, '2025-02-29', '9999-12-31']) {
      const invalid = await account.call(
        '/api/auth/register',
        { method: 'POST', body: { ...input, birthDate } },
        422,
      );
      assert.ok(invalid.data.error.fields.birthDate);
    }
    for (const [key, value] of [
      ['privacyVersion', undefined], ['termsVersion', undefined],
      ['privacyVersion', true], ['termsVersion', '2020-01-01'],
    ]) {
      const invalid = await account.call(
        '/api/auth/register',
        { method: 'POST', body: { ...input, [key]: value } },
        422,
      );
      assert.equal(invalid.data.error.code, 'REGISTRATION_DOCUMENTS_REQUIRED');
      assert.ok(invalid.data.error.fields[key]);
      assert.equal((await account.session()).user, null);
    }
    const created = await account.call('/api/auth/register', { method: 'POST', body: input });
    assert.equal(created.data.ownBirthDate, input.birthDate);
    let session = await account.session();
    assert.equal(session.user.role, 'student');
    assert.equal(session.user.groupId, null);
    assert.equal(Object.hasOwn(session.user, 'birthDate'), false);
    assert.equal(Object.hasOwn(session.user, 'birth_date'), false);
    assert.equal(session.ownBirthDate, input.birthDate);
    const ownProfile = await account.call('/api/profile');
    assert.deepEqual(ownProfile.data, { birthDate: input.birthDate });
    assert.match(ownProfile.response.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await admin.call('/api/profile?userId=' + session.user.id)).data, {
      birthDate: null,
    });
    const registered = (await admin.bootstrap()).users.find(
      (person) => person.id === session.user.id,
    );
    assert.ok(registered);
    assert.equal(Object.hasOwn(registered, 'birthDate'), false);
    assert.equal(Object.hasOwn(registered, 'birth_date'), false);
    assert.equal((await account.bootstrap()).assignments.length, 0);
    const previous = new TestClient(baseUrl);
    previous.cookie = account.cookie;
    await account.call('/api/auth/logout', { method: 'POST', body: {} });
    await previous.call('/api/bootstrap', {}, 401);
    session = await account.session();
    assert.equal(session.user, null);
    await account.call(
      '/api/auth/login',
      { method: 'POST', body: { email: input.email, password: 'incorrect-password' } },
      401,
    );
    session = await account.login(input.email, password);
    assert.equal(session.user.name, input.name);
    await account.call('/api/auth/logout', { method: 'POST', body: {} });
    await account.session();
    await account.call('/api/auth/register', { method: 'POST', body: input }, 409);
  });
});

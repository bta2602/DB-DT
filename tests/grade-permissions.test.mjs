import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHistoricalGradeDate } from '../lib/studyhub/grade-window.mjs';
import { getDatabase, closeDatabase } from '../database/connection.mjs';
import {
  createGradePermission,
  decideGradePermission,
  listGradePermissions,
  saveGrade,
  reviewSubmission,
  saveAttendance,
} from '../lib/studyhub/auth-store.mjs';

test('the immediately preceding Monday–Sunday stays editable across campus midnight and New Year', () => {
  const before = Date.parse('2027-01-03T18:59:59Z'),
    after = before + 1000;
  assert.equal(isHistoricalGradeDate('2026-12-21', before), false);
  assert.equal(isHistoricalGradeDate('2026-12-27', after), true);
  assert.equal(isHistoricalGradeDate('2026-12-28', after), false);
  assert.equal(isHistoricalGradeDate('2027-01-04', after), false);
});
test('one faculty-scoped decision authorizes exactly one score, including SRSP reviews and attendance-derived marks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-grade-permissions-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  const teacher = { id: 't' },
    dean = { id: 'd' },
    foreign = { id: 'other-dean' },
    admin = { id: 'a' },
    student = { id: 's' };
  try {
    const db = await getDatabase();
    for (const [id, role] of [
      ['t', 'teacher'],
      ['a', 'admin'],
      ['d', 'dean'],
      ['other-dean', 'dean'],
      ['s', 'student'],
      ['peer', 'student'],
    ])
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, id, id + '@example.test', 'unused', role, 0);
    await db.exec(`
    INSERT INTO school_groups(id,name,name_key,course,program,language) VALUES('g','G','g',1,'DS','kk');
    UPDATE auth_users SET group_id='g' WHERE role='student';
    INSERT INTO school_subjects(id,name,name_key) VALUES('sub','Subject','subject');
    INSERT INTO school_faculties(id,name,abbreviation,dean_id) VALUES ('f','Faculty','F','d'),('f2','Another','A','other-dean');
    INSERT INTO school_programs(code,official_code,name,faculty_id) VALUES ('DS','123','Program','f');
    INSERT INTO school_rooms(id,name,name_key,capacity) VALUES('room','Room','room',30);
    INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES('t','sub');
    INSERT INTO school_teacher_languages(teacher_id,language) VALUES('t','kk');
    INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES ('t','g','sub');
    INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status)
      VALUES('l','g','sub','t','room','2020-09-10T03:00:00Z','2020-09-10T03:50:00Z','Практика','scheduled');
    INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,practice_id,kind,status) VALUES('srsp','g','sub','t','l','srsp','scheduled');
    INSERT INTO school_files(id,name,mime_type,contents,bytes) VALUES('file','a.txt','text/plain',X'61',1);
    INSERT INTO school_assignments(id,group_id,subject_id,teacher_id,lesson_id,title,type,description,steps_json,due_at)
      VALUES('hw','g','sub','t','srsp','Assignment','srsp','Description','[]','2020-09-11T16:00:00Z');
    INSERT INTO school_submissions(id,assignment_id,student_id,file_id,status,submitted_at,grade)
      VALUES('response','hw','s','file','reviewed','2020-09-10T16:00:00Z',75);
  `);
    const reason = 'Correct the archived journal entry';
    const ask = (lesson, s = 's') => createGradePermission(teacher, { lesson, student: s, reason });
    const grant = async (lesson, actor = dean, s = 's') => {
      const req = await ask(lesson, s);
      await decideGradePermission(actor, req.id, 'approved');
      return req;
    };
    const mark = () => saveGrade(teacher, 'l', 's', { grade: 72, status: 'graded', version: null });
    await assert.rejects(mark, { code: 'GRADE_PERMISSION_REQUIRED' });
    const pending = await ask('l');
    assert.equal((await ask('l')).id, pending.id);
    assert.equal((await listGradePermissions(teacher))[0].edit, null);
    assert.equal((await listGradePermissions(foreign)).length, 0);
    await assert.rejects(() => listGradePermissions(student), { code: 'FORBIDDEN' });
    await assert.rejects(() => decideGradePermission(foreign, pending.id, 'approved'), {
      code: 'FORBIDDEN',
    });
    await assert.rejects(() => decideGradePermission(teacher, pending.id, 'approved'), {
      code: 'FORBIDDEN',
    });
    await decideGradePermission(dean, pending.id, 'denied');
    await assert.rejects(mark, { code: 'GRADE_PERMISSION_REQUIRED' });
    const lessonRequest = await grant('l');
    const ownRequests = () => listGradePermissions(teacher);
    const editable = (await ownRequests()).find((row) => row.id === lessonRequest.id);
    assert.deepEqual(editable.edit, { kind: 'lesson', id: 'l' });
    assert.deepEqual([editable.studentId, editable.groupId, editable.subjectId], ['s', 'g', 'sub']);
    assert.equal(
      (await listGradePermissions(admin)).find((r) => r.id === lessonRequest.id).edit,
      null,
    );
    await mark();
    assert.equal((await ownRequests()).find((r) => r.id === lessonRequest.id).edit, null);
    await assert.rejects(() => saveGrade(teacher, 'l', 's', { grade: 80, version: 1 }), {
      code: 'GRADE_PERMISSION_REQUIRED',
    });
    const review = () =>
      reviewSubmission(teacher, 'response', {
        action: 'grade',
        grade: 88,
        comment: 'Correction',
        version: 1,
      });
    await assert.rejects(review, { code: 'GRADE_PERMISSION_REQUIRED' });
    const linked = await createGradePermission(teacher, { assignment: 'hw', student: 's', reason });
    await decideGradePermission(admin, linked.id, 'approved');
    assert.deepEqual((await ownRequests()).find((row) => row.id === linked.id).edit, {
      kind: 'lesson',
      id: 'srsp',
    });
    await review();
    const att = () =>
      saveAttendance(teacher, 'l', {
        version: 2,
        entries: [{ studentId: 'peer', status: 'absent' }],
      });
    await assert.rejects(att, { code: 'GRADE_PERMISSION_REQUIRED' });
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS count FROM school_attendance').get()).count,
      0,
    );
    await grant('l', dean, 'peer');
    await att();
    const rows = await listGradePermissions(dean);
    assert.deepEqual(rows.map((r) => r.status).sort(), ['denied', 'used', 'used', 'used']);
    assert.ok(rows.every((r) => r.decidedBy));
    assert.ok((await ownRequests()).every((r) => !r.edit));

    await db.exec(`INSERT INTO school_assignments(id,group_id,subject_id,teacher_id,title,type,description,steps_json,due_at)
      VALUES('solo','g','sub','t','Standalone','practice','Description','[]','2020-10-01T14:00:00Z')`);
    for (const [target, expected] of [
      [{ assignment: 'solo' }, { kind: 'assignment', id: 'solo' }],
      [
        { group: 'g', subject: 'sub', year: 2020, semester: 1, phase: 'rk1' },
        { kind: 'period', academicYear: 2020, semester: 1, phase: 'rk1' },
      ],
    ]) {
      const request = await createGradePermission(teacher, { ...target, student: 's', reason });
      await decideGradePermission(dean, request.id, 'approved');
      assert.deepEqual((await ownRequests()).find((row) => row.id === request.id).edit, expected);
    }
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

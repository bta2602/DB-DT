import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { statisticsPeriod } from '../lib/studyhub/statistics-period.mjs';
import { studentStatistics } from '../lib/studyhub/student-statistics.mjs';
import { workspaceStatistics } from '../lib/studyhub/workspace-statistics.mjs';

const now = Date.parse('2026-12-05T08:00:00Z');

test('campus windows are inclusive and stop at the semester boundary', () => {
  assert.deepEqual(statisticsPeriod('7d', Date.parse('2026-08-31T20:30:00Z')), {
    today: '2026-09-01',
    academicYear: 2026,
    semester: 1,
    start: '2026-09-01',
    end: '2026-09-01',
    range: '7d',
  });
  assert.equal(statisticsPeriod('28d', now).start, '2026-11-08');
});

test('student trend keeps a graded zero, excludes other people, future and old periods, and bases attendance on actual records', () => {
  const lesson = {
    id: 'l',
    subjectId: 's',
    groupId: 'g',
    date: '2026-12-01',
    kind: 'lecture',
    status: 'scheduled',
  };
  const data = {
    subjects: [{ id: 's', name: 'Math' }],
    groupSubjects: [],
    lessons: [
      lesson,
      { ...lesson, id: 'old', date: '2026-03-14' },
      { ...lesson, id: 'future', date: '2026-12-06' },
      { ...lesson, id: 'independent', kind: 'srsp' },
      { ...lesson, id: 'without-score', date: '2026-12-02' },
      { ...lesson, id: 'excused', date: '2026-12-03' },
    ],
    grades: [
      ['l', 'me', 0, 'graded'],
      ['old', 'me', 95, 'graded'],
      ['future', 'me', 91, 'graded'],
      ['l', 'other', 98, 'graded'],
      ['without-score', 'me', null, 'not_required'],
      ['excused', 'me', null, 'absent'],
    ].map(([lessonId, studentId, grade, status]) => ({ lessonId, studentId, grade, status })),
    attendance: [
      ['l', 'me', 'late'],
      ['without-score', 'me', 'present'],
      ['excused', 'me', 'excused'],
      ['future', 'me', 'absent'],
      ['independent', 'me', 'absent'],
      ['l', 'other', 'absent'],
    ].map(([lessonId, studentId, status]) => ({ lessonId, studentId, status })),
  };
  const report = studentStatistics(data, { id: 'me', groupId: 'g' }, now);
  assert.equal(report.count, 1);
  assert.equal(report.points, 0);
  assert.equal(report.weeks.at(-1).count, 1);
  assert.equal(report.subjects[0].visits, 3);
  assert.equal(report.subjects[0].attended, 2);
});

test('staff report respects scope, time windows and assignment status without multiplying submissions', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
 CREATE TABLE school_faculties(id TEXT,dean_id TEXT);
 CREATE TABLE school_programs(code TEXT,faculty_id TEXT);
 CREATE TABLE school_groups(id TEXT,name TEXT,program TEXT);
 CREATE TABLE school_group_streams(group_id TEXT PRIMARY KEY,cohort_id TEXT);
 CREATE TABLE school_teaching_assignments(teacher_id TEXT,group_id TEXT,subject_id TEXT);
 CREATE TABLE auth_users(id TEXT,name TEXT,role TEXT,group_id TEXT);
 CREATE TABLE school_lessons(id TEXT,teacher_id TEXT,group_id TEXT,kind TEXT,starts_at TEXT,ends_at TEXT,practice_id TEXT,status TEXT,archived_at TEXT);
 CREATE TABLE school_assignments(id TEXT,teacher_id TEXT,group_id TEXT,lesson_id TEXT,due_at TEXT);
 CREATE TABLE school_attendance(lesson_id TEXT,student_id TEXT,status TEXT);
 CREATE TABLE school_submissions(id TEXT,assignment_id TEXT,student_id TEXT,status TEXT,grade INTEGER,submitted_at TEXT);
 INSERT INTO school_faculties VALUES ('school','d');
 INSERT INTO school_programs VALUES ('p','school');
 INSERT INTO school_groups VALUES ('g','Alpha','p'),('h','Bravo','outside');
 INSERT INTO school_teaching_assignments VALUES ('t','g','a'),('t','g','b'),('other','h','b');
 INSERT INTO auth_users VALUES ('t','Tutor','teacher',NULL),('other','Out','teacher',NULL),('s','A','student','g'),('ss','B','student','g');
 INSERT INTO school_lessons VALUES ('l','t','g','practice','2026-12-01T03:00:00.000Z','2026-12-01T03:50:00.000Z',NULL,'scheduled',NULL),('sr','t','g','srsp',NULL,NULL,'l','scheduled',NULL),('hidden','t','g','practice','2026-12-02T03:00:00.000Z','2026-12-02T04:00:00.000Z',NULL,'cancelled',NULL);
 INSERT INTO school_lessons VALUES ('suppressed-srsp','t','g','srsp',NULL,NULL,'hidden','scheduled',NULL);
 INSERT INTO school_attendance VALUES ('l','s','late'),('l','ss','absent'),('sr','s','absent');
 INSERT INTO school_assignments VALUES ('x','t','g','l','2026-12-01T10:00:00.000Z'),('y','t','g',NULL,'2026-11-12T10:00:00.000Z'),('published','t','g','hidden','2026-12-01T10:00:00.000Z'),('future','t','g',NULL,'2026-12-05T16:00:00.000Z');
 INSERT INTO school_submissions VALUES ('1','x','s','reviewed',0,'2026-12-02T00:00:00.000Z'),('2','x','ss','submitted',NULL,'2026-12-01T09:00:00.000Z'),('3','y','ss','revision',NULL,'2026-11-11T21:00:00.000Z');
 `);
    const week = (await workspaceStatistics(db, { role: 'teacher', id: 't' }, '7d', now)).rows;
    assert.equal(week.length, 1);
    const [row] = week;
    assert.equal(row.lessons, 2);
    assert.equal(row.students, 2);
    assert.equal(row.tasks, 3);
    assert.equal(row.missing, 2, 'both students still owe the published work from the cancelled class');
    assert.equal(row.marked, 1);
    assert.equal(row.low, 1);
    assert.equal(row.points, 0);
    assert.equal(row.waiting, 1);
    assert.equal(row.received, 2);
    assert.equal(row.punctual, 1);
    assert.equal(row.attendance, 2);
    assert.equal(row.attended, 1);
    const month = (await workspaceStatistics(db, { role: 'dean', id: 'd' }, '28d', now)).rows;
    assert.equal(month.length, 1);
    assert.equal(month[0].tasks, 4);
    assert.equal(month[0].revision, 1);
    assert.equal(month[0].missing, 3, 'a revision is a submission and future deadlines are not overdue');
    const all = (await workspaceStatistics(db, { role: 'admin', id: 'admin' }, 'term', now)).rows;
    assert.equal(all.length, 2);
    assert.equal(all.find((r) => r.teacherId === 'other').received, 0);
    db.exec(`
      INSERT INTO school_groups VALUES ('g-stream','Alpha','p');
      INSERT INTO school_group_streams VALUES ('g','g'),('g-stream','g');
      INSERT INTO school_teaching_assignments VALUES ('t','g-stream','a'),('other','g-stream','b');
      INSERT INTO auth_users VALUES ('new','C','student','g-stream');
      INSERT INTO school_assignments VALUES ('split','t','g-stream',NULL,'2026-12-01T10:00:00.000Z');
    `);
    const streams = (await workspaceStatistics(db, { role: 'teacher', id: 't' }, '7d', now)).rows;
    assert.deepEqual(streams.map((r) => r.cohortId), ['g','g']);
    assert.equal(streams.reduce((n, r) => n + r.students, 0), 3);
    assert.equal(streams.reduce((n, r) => n + r.received, 0), 2);
    assert.equal(streams.find((r) => r.groupId === 'g-stream').missing, 1);
    const colleague = (await workspaceStatistics(db, { role: 'teacher', id: 'other' }, '7d', now)).rows;
    assert.deepEqual(colleague.filter((r) => r.cohortId === 'g').map((r) => r.groupId), ['g-stream']);
  } finally {
    db.close();
  }
});

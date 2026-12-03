import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { authSchema, schoolSchema, periodMarksSchema } from '../database/schema.mjs';
import {
  migrateSqlitePeriodMarks,
  migratePostgresPeriodMarks,
  periodExamScoreUpgrade,
} from '../database/migrations/period-marks.mjs';
import { validatePeriodMarks } from '../lib/studyhub/period-marks.mjs';
import { assembleSemesterJournal, semesterCalendar } from '../lib/studyhub/semester-journal.mjs';
import { main as migrateCommand } from '../scripts/migrate-period-marks.mjs';

const entry = {
  groupId: 'group',
  subjectId: 'subject',
  studentId: 'student',
  academicYear: 2026,
  semester: 1,
  phase: 'rk1',
  score: 0,
  version: 0,
};

test('Period marks accept one phase and preserve zero, hundredths and unset scores', () => {
  assert.deepEqual(validatePeriodMarks(entry), entry);
  assert.equal(validatePeriodMarks({ ...entry, score: 0.29 }).score, 0.29);
  for (const phase of ['rk1', 'rk2', 'examScore']) {
    for (const value of [-0.01, 100.01, 70.001, '80', '', undefined, NaN, Infinity, true])
      assert.throws(
        () => validatePeriodMarks({ ...entry, phase, score: value }),
        (error) => error.status === 422,
      );
    assert.equal(validatePeriodMarks({ ...entry, phase, score: 0 }).score, 0);
    assert.equal(validatePeriodMarks({ ...entry, phase, score: 99.99 }).score, 99.99);
    assert.equal(validatePeriodMarks({ ...entry, phase, score: null }).score, null);
  }
  assert.throws(() => validatePeriodMarks({ ...entry, phase: 'r1' }));
  assert.throws(() => validatePeriodMarks({ ...entry, r1: 90 }));
  for (const value of [-1, 1.1, null, '0'])
    assert.throws(() => validatePeriodMarks({ ...entry, version: value }));
  assert.throws(() => validatePeriodMarks({ ...entry, semester: 3 }));
  assert.throws(() => validatePeriodMarks({ ...entry, academicYear: '2026' }));
  assert.throws(() => validatePeriodMarks({ ...entry, studentId: '' }));
});

test('Semester journal waits for each period and counts one linked assessment once', () => {
  const period = { groupId: 'group', subjectId: 'subject', academicYear: 2025, semester: 1 };
  const calendar = semesterCalendar(period);
  const lesson = (id, index, kind = 'lecture', status = 'scheduled') => ({
    id,
    teacher_id: 'teacher',
    kind,
    status,
    starts_at: `${calendar.weeks[index].start}T10:00:00+05:00`,
  });
  const record = (lesson_id, grade, status = 'graded') => ({
    lesson_id,
    student_id: 'student',
    grade,
    status,
    version: 1,
  });
  const input = {
    period,
    actorId: 'teacher',
    roster: [{ id: 'student' }],
    lessons: [
      lesson('lecture', 0),
      lesson('practice', 2, 'practice'),
      lesson('late', 7),
      lesson('excused', 9),
      lesson('cancelled', 10, 'lecture', 'cancelled'),
    ],
    assignments: [
      { id: 'work', teacher_id: 'teacher', lesson_id: 'practice', title: 'Work', type: 'practice' },
    ],
    grades: [
      record('lecture', 90),
      record('practice', 60),
      record('excused', null, 'not_required'),
    ],
    reviews: [{ assignment_id: 'work', student_id: 'student', grade: 60 }],
    savedMarks: [{ student_id: 'student', rk1: 8500, rk2: 9500, exam_score: 7000, version: 3 }],
  };
  const render = (when, additional = []) =>
    assembleSemesterJournal({
      ...input,
      grades: [...input.grades, ...additional],
      now: Date.parse(when),
    }).students[0];
  const before = render('2025-09-30T12:00:00Z');
  assert.equal(before.marks.stages.rk1.reason, 'waiting');
  const afterFirst = render('2025-10-20T12:00:00Z');
  assert.equal(afterFirst.marks.current1, 75);
  assert.equal(afterFirst.marks.r1, 80);
  assert.equal(afterFirst.marks.stages.rk2.reason, 'waiting');
  const incomplete = render('2025-12-25T12:00:00Z');
  assert.equal(incomplete.marks.stages.rk2.reason, 'incomplete');
  assert.equal(incomplete.marks.stages.rk2.missing, 1);
  assert.equal(incomplete.marks.stages.examScore.reason, 'incomplete');
  const complete = render('2025-12-25T12:00:00Z', [record('late', 95)]);
  assert.equal(complete.marks.r2, 95);
  assert.equal(complete.marks.admissionRating, 85);
  assert.equal(complete.marks.finalGrade, 80.5);
  assert.equal(complete.entries.find((item) => item.id === 'work').week, 3);
  assert.equal(
    complete.entries.some((item) => item.id === 'cancelled'),
    false,
  );
  const zero = render('2025-12-25T12:00:00Z', [record('late', 0)]);
  assert.equal(zero.marks.current2, 0);
  assert.equal(zero.marks.stages.rk2.reason, null);
  assert.equal(zero.marks.admissionRating, 66);
});

test('Co-instructors see their own activity details and the same course checkpoint as the student', () => {
  const period = { groupId: 'shared', subjectId: 'subject', academicYear: 2025, semester: 1 };
  const at = '2025-09-03T12:00:00+05:00';
  const input = {
    period,
    now: Date.parse('2025-12-25T12:00:00Z'),
    roster: [{ id: 'student' }],
    lessons: [
      { id: 'lecture', teacher_id: 'first', kind: 'lecture', status: 'scheduled', starts_at: at },
    ],
    assignments: [
      { id: 'task', teacher_id: 'second', type: 'practice', title: 'Task', due_at: at },
    ],
    grades: [
      { lesson_id: 'lecture', student_id: 'student', grade: 80, status: 'graded', version: 1 },
    ],
    reviews: [
      { assignment_id: 'task', student_id: 'student', grade: 60, comment: 'Review feedback' },
    ],
    savedMarks: [{ student_id: 'student', rk1: 9000, version: 1 }],
  };
  const view = (actorId) => assembleSemesterJournal({ ...input, actorId }).students[0];
  const first = view('first');
  const second = view('second');
  const student = view(null);
  assert.deepEqual(
    first.entries.map((entry) => entry.id),
    ['lecture'],
  );
  assert.deepEqual(
    second.entries.map((entry) => entry.id),
    ['task'],
  );
  assert.equal(second.entries[0].comment, 'Review feedback');
  assert.deepEqual(
    student.entries.map((entry) => entry.id),
    ['lecture', 'task'],
  );
  assert.deepEqual(first.marks, second.marks);
  assert.deepEqual(first.marks, student.marks);
  assert.equal(first.marks.r1, 80);
});

test('Legacy SQLite upgrade is additive and repeatable and stores exact hundredths', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(authSchema + schoolSchema);
    db.exec(`CREATE TABLE preserved_history (value TEXT);
      INSERT INTO preserved_history VALUES ('original');
      INSERT INTO auth_users(id,email,name,password_hash,role,created_at)
      VALUES ('student','student@example.test','Student','hash','student',0);
      INSERT INTO school_groups(id,name,name_key,course) VALUES ('group','Group','group',1);
      INSERT INTO school_subjects(id,name,name_key) VALUES ('subject','Subject','subject');`);
    assert.deepEqual(migrateSqlitePeriodMarks(db), { created: true });
    db.prepare(
      `INSERT INTO school_period_marks(group_id,subject_id,student_id,academic_year,semester,rk1,r1,rk2,r2)
      VALUES ('group','subject','student',2026,1,0,8225,10000,NULL)`,
    ).run();
    db.exec('ALTER TABLE school_period_marks DROP COLUMN exam_score');
    assert.deepEqual(migrateSqlitePeriodMarks(db), { created: false });
    assert.equal(db.prepare('SELECT exam_score FROM school_period_marks').get().exam_score, null);
    db.exec('UPDATE school_period_marks SET exam_score=0');
    assert.deepEqual(migrateSqlitePeriodMarks(db), { created: false });
    assert.equal(db.prepare('SELECT exam_score FROM school_period_marks').get().exam_score, 0);
    assert.equal(db.prepare('SELECT value FROM preserved_history').get().value, 'original');
    assert.deepEqual(
      { ...db.prepare('SELECT rk1,r1,rk2,r2,version FROM school_period_marks').get() },
      {
        rk1: 0,
        r1: 8225,
        rk2: 10000,
        r2: null,
        version: 1,
      },
    );
    assert.throws(() => db.prepare('UPDATE school_period_marks SET r1=2.5').run(), /CHECK/);
    assert.throws(() => db.prepare('UPDATE school_period_marks SET rk1=10001').run(), /CHECK/);
    assert.throws(
      () => db.prepare('UPDATE school_period_marks SET exam_score=10001').run(),
      /CHECK/,
    );
  } finally {
    db.close();
  }
});

test('PostgreSQL migration uses the shared schema and commits or rolls back explicitly', async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      return { rows: [{ existing: null }] };
    },
  };
  assert.deepEqual(await migratePostgresPeriodMarks(client), { created: true });
  assert.equal(queries[0], 'BEGIN');
  assert.ok(queries.includes(periodMarksSchema));
  assert.ok(queries.includes(periodExamScoreUpgrade));
  assert.equal(queries.at(-1), 'COMMIT');
  const failure = new Error('migration failure');
  client.query = async (sql) => {
    queries.push(sql);
    if (sql === periodMarksSchema) throw failure;
    return { rows: [{ existing: 'school_period_marks' }] };
  };
  await assert.rejects(migratePostgresPeriodMarks(client), failure);
  assert.equal(queries.at(-1), 'ROLLBACK');
});

test('PostgreSQL migration command rejects missing consent or a mismatched direct host', async () => {
  await assert.rejects(migrateCommand([], {}), /--host/);
  await assert.rejects(
    migrateCommand(['--host', 'qa.example', '--apply'], {}),
    /DATABASE_URL_UNPOOLED/,
  );
  await assert.rejects(
    migrateCommand(['--host', 'qa.example', '--apply'], {
      DIRECT_DATABASE_URL: 'postgresql://test:secret@production.example/test',
    }),
    /совпадающим/,
  );
  await assert.rejects(
    migrateCommand(['--host', 'qa-pooler.example', '--apply'], {
      DIRECT_DATABASE_URL: 'postgresql://test:secret@qa-pooler.example/test',
    }),
    /прямой/,
  );
});

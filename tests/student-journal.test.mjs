import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './client-utils' && context.parentURL?.endsWith('/student-journal.ts'))
      return nextResolve('./client-utils.ts', context);
    return nextResolve(specifier, context);
  },
});
const { buildStudentJournal, studentJournalPeriods } =
  await import('../lib/studyhub/student-journal.ts');
hooks.deregister();

const student = { id: 'student', groupId: 'group' };
const subjectId = 'subject';
const period = { academicYear: 2026, semester: 1 };
const subject = { groupId: 'group', subjectId };
const lesson = (id, date, kind, extra = {}) => ({
  id,
  date,
  kind,
  status: 'scheduled',
  ...subject,
  ...extra,
});
const grade = (lessonId, status, value = null, studentId = student.id) => ({
  lessonId,
  status,
  grade: value,
  studentId,
});
const marks = (extra = {}) => ({
  ...subject,
  ...period,
  studentId: student.id,
  r1: null,
  r2: null,
  ...extra,
});
const empty = {
  lessons: [],
  assignments: [],
  submissions: [],
  grades: [],
  periodMarks: [],
  groupSubjects: [],
};

test('the semester calendar keeps 15 weeks and separates records outside the teaching weeks', () => {
  const data = {
    ...empty,
    lessons: [
      lesson('early', '2026-09-02', 'lecture'),
      lesson('start', '2026-09-07', 'lecture'),
      lesson('end-first', '2026-10-25', 'practice'),
      lesson('start-second', '2026-10-26', 'practice'),
      lesson('end', '2026-12-20', 'lecture'),
      lesson('late', '2026-12-21', 'lecture'),
      lesson('other-term', '2027-01-04', 'lecture'),
    ],
  };
  const journal = buildStudentJournal(data, student, subjectId, period);
  assert.equal(journal.weeks.length, 15);
  for (const [n, id] of [
    [1, 'start'],
    [7, 'end-first'],
    [8, 'start-second'],
    [15, 'end'],
  ]) {
    const week = journal.weeks[n - 1];
    assert.equal(week.number, n);
    assert.deepEqual(
      week.entries.map((entry) => entry.id),
      [`lesson-${id}`],
    );
  }
  assert.equal(journal.weeks[0].start, '2026-09-07');
  assert.equal(journal.weeks[14].end, '2026-12-20');
  assert.equal(journal.weeks[1].entries.length, 0);
  assert.deepEqual(
    journal.outside.map((entry) => entry.id),
    ['lesson-early', 'lesson-late'],
  );
  assert.deepEqual(studentJournalPeriods(data, student, subjectId, period), [
    { academicYear: 2026, semester: 2 },
    period,
  ]);
  assert.equal(
    buildStudentJournal(data, student, subjectId, { ...period, semester: 2 }).weeks[0].start,
    '2027-01-04',
  );
});

test('the journal keeps the student’s marks and uses the practice date for linked SRSP and assignments', () => {
  const data = {
    ...empty,
    lessons: [
      lesson('future', '', 'lecture', { startsAt: '2026-09-06T21:00:00Z' }),
      lesson('practice', '2026-09-07', 'practice'),
      lesson('srsp', '2026-09-09', 'srsp', { practiceId: 'practice' }),
      lesson('cancelled', '2026-09-07', 'practice', { status: 'cancelled' }),
      lesson('archived', '2026-09-07', 'Лабораторная', { archivedAt: '2026-09-09' }),
      lesson('archived-unmarked', '2026-09-07', 'practice', { archivedAt: '2026-09-09' }),
      lesson('other-group', '2026-09-07', 'lecture', { groupId: 'other' }),
    ],
    grades: [
      grade('future', 'graded', 90, 'other-student'),
      grade('practice', 'graded', 0),
      grade('cancelled', 'absent'),
      grade('archived', 'not_required'),
      grade('archived-unmarked', 'unmarked'),
    ],
    assignments: [
      {
        id: 'task',
        ...subject,
        lessonId: 'srsp',
        title: 'Task',
        dueAt: '2027-01-15T11:00:00Z',
        type: 'srsp',
      },
      {
        id: 'legacy',
        ...subject,
        title: 'Legacy',
        dueAt: '2026-09-06T20:00:00Z',
        type: 'Самостоятельная работа',
      },
    ],
    submissions: [
      {
        assignmentId: 'task',
        status: 'reviewed',
        studentId: student.id,
        grade: 78,
        comment: 'Feedback',
      },
      {
        assignmentId: 'legacy',
        status: 'reviewed',
        studentId: 'other',
        grade: 99,
        comment: 'Private',
      },
    ],
    periodMarks: [marks({ studentId: 'other', r1: 100, r2: 100 }), marks({ r1: 0, r2: 83.25 })],
  };
  const journal = buildStudentJournal(data, student, subjectId, period);
  const expected = [
    ['lesson-future', 'lecture', null],
    ['lesson-cancelled', 'practice', 'Н'],
    ['lesson-practice', 'practice', 0],
    ['lesson-archived', 'srsp', 'н.п.'],
    ['lesson-srsp', 'srsp', null],
    ['work-legacy', 'srsp', null],
    ['work-task', 'srsp', 78],
  ];
  assert.deepEqual(
    journal.weeks[0].entries.map((entry) => [entry.id, entry.category, entry.mark]),
    expected,
  );
  assert.ok(journal.weeks[0].entries.every((entry) => entry.date === '2026-09-07'));
  assert.equal(journal.weeks[0].entries.at(-1).comment, 'Feedback');
  assert.equal(journal.marks.r1, 0);
  assert.equal(journal.admissionRating, 41.625);
  assert.equal(
    buildStudentJournal({ ...data, periodMarks: [marks({ r1: 0 })] }, student, subjectId, period)
      .admissionRating,
    null,
  );
  assert.deepEqual(studentJournalPeriods(data, student, subjectId, period), [period]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleSemesterJournal } from '../lib/studyhub/semester-journal.mjs';
import { lessonGradesWithReviews } from '../lib/studyhub/assessment-controls.mjs';
import { gradeOutlook } from '../lib/studyhub/grade-outlook.mjs';

test('one SRSP mark uses its practice day and reviewed work, including legacy multiple submissions', () => {
  const date = '2026-09-10T08:00:00+05:00';
  const work = (id, grade) => ({
    assignment_id: id,
    student_id: 'student',
    status: 'reviewed',
    grade,
    comment: id,
  });
  const reviews = [
    work('first', 0),
    work('second', 90),
    { ...work('first', 3), student_id: 'peer' },
  ];
  const assignments = ['first', 'second'].map((id) => ({
    id,
    lesson_id: 'srsp',
    type: 'srsp',
    teacher_id: 'teacher',
    title: id,
  }));
  const result = assembleSemesterJournal({
    period: { groupId: 'group', subjectId: 'subject', academicYear: 2026, semester: 1 },
    roster: [{ id: 'student' }],
    now: Date.parse('2026-12-05'),
    assignments,
    reviews,
    savedMarks: [],
    lessons: [
      {
        id: 'practice',
        kind: 'practice',
        starts_at: date,
        teacher_id: 'teacher',
        status: 'scheduled',
      },
      {
        id: 'srsp',
        kind: 'srsp',
        starts_at: null,
        practice_starts_at: date,
        teacher_id: 'teacher',
        status: 'scheduled',
      },
    ],
    grades: [{ lesson_id: 'srsp', student_id: 'student', status: 'graded', grade: 78, version: 1 }],
  });
  const entries = result.students[0].entries;
  assert.equal(entries.length, 2);
  const entry = entries.find((row) => row.category === 'srsp');
  assert.equal(entry.date, '2026-09-10');
  assert.deepEqual(entry.assignmentIds, ['first', 'second']);
  assert.equal(entry.mark, 45);
  assert.equal(entry.editable, false);
  assert.match(entry.comment, /second/);
  const marks = lessonGradesWithReviews(
    [{ lessonId: 'srsp', studentId: 'student', grade: 78, status: 'graded', version: 1 }],
    assignments,
    reviews,
  );
  assert.equal(marks.length, 2);
  assert.equal(marks.find((row) => row.studentId === 'student').grade, entry.mark);
  assert.equal(marks.find((row) => row.studentId === 'peer').grade, 3);
});

test('forecast works before R1, respects zero, and applies the official final formula', () => {
  const forecast = (marks, entries = []) => gradeOutlook({ marks, entries });
  assert.equal(forecast({}).status, 'waiting');
  assert.equal(forecast({ examScore: 0 }).status, 'exam_recorded');
  assert.equal(forecast({ r1: 43, admissionRating: 45 }).status, 'no_admission');
  assert.equal(forecast({}, [{ week: 1, mark: 0 }]).status, 'exam_below_50');
  assert.equal(
    forecast({}, [
      { week: 1, mark: 60 },
      { week: 3, mark: 80 },
      { week: 10, mark: null },
    ]).finalGrade,
    70,
  );
  assert.equal(forecast({ r1: 70, r2: 90 }).finalGrade, 80);
  assert.equal(forecast({ r1: 70 }, [{ week: 10, mark: 90 }]).examScore, 80);
});

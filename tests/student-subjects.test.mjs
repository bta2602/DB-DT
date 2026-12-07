import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentStudentSubjectAverage,
  currentStudentSubjectIds,
} from '../lib/studyhub/student-subjects.mjs';

const period = { academicYear: 2026, semester: 1 };
const studentId = 'student-1';
const groupId = 'group-1';

function data(overrides = {}) {
  return {
    groupSubjects: [],
    lessons: [],
    assignments: [],
    submissions: [],
    grades: [],
    periodMarks: [],
    ...overrides,
  };
}

test('student subject cards use the current term instead of future curriculum rows', () => {
  const ids = currentStudentSubjectIds(
    data({
      groupSubjects: [
        { groupId, subjectId: 'fall-subject', academicYear: 2026, semester: 1 },
        { groupId, subjectId: 'spring-only-subject', academicYear: 2026, semester: 2 },
        { groupId: 'other-group', subjectId: 'other-subject', academicYear: 2026, semester: 1 },
      ],
      lessons: [
        { id: 'current-lesson', groupId, subjectId: 'current-lesson-subject', date: '2026-10-07' },
        { id: 'future-lesson', groupId, subjectId: 'future-lesson-subject', date: '2027-02-03' },
      ],
      assignments: [
        {
          id: 'current-work',
          groupId,
          subjectId: 'current-work-subject',
          dueAt: '2026-11-12T12:00:00.000Z',
        },
        {
          id: 'future-work',
          groupId,
          subjectId: 'future-work-subject',
          dueAt: '2027-02-12T12:00:00.000Z',
        },
      ],
      periodMarks: [
        { groupId, subjectId: 'current-marks-subject', studentId, ...period },
        {
          groupId,
          subjectId: 'future-marks-subject',
          studentId,
          academicYear: 2026,
          semester: 2,
        },
      ],
    }),
    studentId,
    groupId,
    period,
  );

  assert.deepEqual(
    [...ids].sort(),
    [
      'current-lesson-subject',
      'current-marks-subject',
      'current-work-subject',
      'fall-subject',
    ].sort(),
  );
});

test('subject averages count current graded lessons and standalone reviewed work once', () => {
  const records = data({
    lessons: [
      { id: 'graded-lesson', groupId, subjectId: 'subject', date: '2026-10-01' },
      { id: 'absent-lesson', groupId, subjectId: 'subject', date: '2026-10-08' },
      { id: 'not-required-lesson', groupId, subjectId: 'subject', date: '2026-10-15' },
      { id: 'future-lesson', groupId, subjectId: 'subject', date: '2027-02-03' },
    ],
    grades: [
      { lessonId: 'graded-lesson', studentId, status: 'graded', grade: 80 },
      { lessonId: 'absent-lesson', studentId, status: 'absent', grade: null },
      { lessonId: 'not-required-lesson', studentId, status: 'not_required', grade: null },
      { lessonId: 'future-lesson', studentId, status: 'graded', grade: 100 },
    ],
    assignments: [
      {
        id: 'linked-work',
        groupId,
        subjectId: 'subject',
        lessonId: 'graded-lesson',
        dueAt: '2026-10-01T12:00:00.000Z',
      },
      {
        id: 'standalone-work',
        groupId,
        subjectId: 'subject',
        lessonId: null,
        dueAt: '2026-10-12T12:00:00.000Z',
      },
      {
        id: 'future-work',
        groupId,
        subjectId: 'subject',
        lessonId: null,
        dueAt: '2027-02-12T12:00:00.000Z',
      },
    ],
    submissions: [
      { assignmentId: 'linked-work', studentId, status: 'reviewed', grade: 70 },
      { assignmentId: 'standalone-work', studentId, status: 'reviewed', grade: 90 },
      { assignmentId: 'future-work', studentId, status: 'reviewed', grade: 100 },
    ],
  });

  assert.equal(currentStudentSubjectAverage(records, studentId, groupId, 'subject', period), 85);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeBand, studentGpa } from '../lib/studyhub/grade-scale.mjs';

test('letter scale preserves decimal boundaries, failing scores and missing results', () => {
  assert.equal(gradeBand(95)?.letter, 'A');
  assert.equal(gradeBand(94.99)?.points, 3.67);
  assert.equal(gradeBand(50)?.letter, 'D');
  assert.equal(gradeBand(49.99)?.letter, 'FX');
  assert.equal(gradeBand(0)?.points, 0);
  assert.equal(gradeBand(null), null);
  assert.equal(gradeBand(101), null);
});

test('profile GPA counts each completed subject per term once and only for the student', () => {
  const course = { studentId: 'me', subjectId: 'math', academicYear: 2025, semester: 1 };
  const archive = [{ ...course, r1: 80, r2: 80, examScore: 80 }];
  const marks = [
    { ...course, finalGrade: 95 },
    { ...course, semester: 2, finalGrade: 70 },
    { ...course, subjectId: 'other', finalGrade: null },
    { ...course, subjectId: 'other', studentId: 'another', finalGrade: 100 },
  ];
  assert.equal(studentGpa('me', marks, archive), (4 + 2.33) / 2);
  assert.equal(studentGpa('me', [], archive), 3);
  assert.equal(studentGpa('missing', marks, archive), null);
});

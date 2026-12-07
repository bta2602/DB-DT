import assert from 'node:assert/strict';
import test from 'node:test';
import { academicCoachAdvice, academicCoachIntent } from '../lib/studyhub/academic-coach.mjs';
import { finalGradeFor } from '../lib/studyhub/final-grade.mjs';

const now = Date.parse('2026-12-05T07:00:00Z');
const student = { id: 's', groupId: 'group', role: 'student' };
const identity = { groupId: 'group', subjectId: 'math' };
const term = { academicYear: 2026, semester: 1 };
const lesson = (id, date, extras = {}) => ({
  ...identity,
  id,
  date,
  kind: 'practice',
  status: 'scheduled',
  archivedAt: null,
  endsAt: date + 'T08:00:00Z',
  ...extras,
});
const assignment = (id, date, extras = {}) => ({
  ...identity,
  id,
  title: id,
  dueAt: date + 'T16:00:00Z',
  lessonId: null,
  ...extras,
});
const grade = (lessonId, value, extras = {}) => ({
  studentId: 's',
  lessonId,
  grade: value,
  status: 'graded',
  version: 1,
  ...extras,
});
const submission = (assignmentId, v, extras = {}) => ({
  studentId: 's',
  assignmentId,
  grade: v,
  status: 'reviewed',
  submittedAt: '2026-11-30T16:00:00Z',
  ...extras,
});
function makeData(changes = {}) {
  return {
    subjects: [
      { id: 'math', name: 'Математика' },
      { id: 'bio', name: 'Биология' },
    ],
    groupSubjects: [{ ...identity, ...term }],
    lessons: [],
    assignments: [],
    submissions: [],
    grades: [],
    attendance: [],
    periodMarks: [],
    ...changes,
  };
}
function answer(data, intent = 'progress', locale = 'ru', question = '') {
  return academicCoachAdvice(student, data, locale, intent, question, now);
}
test('recognizes personal study questions in RU, KK and EN while leaving navigation to the help guide', () => {
  for (const q of [
    'Как сохранить стипендию?',
    'Шәкіртақымды қалай сақтаймын?',
    'Can I keep my scholarship?',
  ])
    assert.equal(academicCoachIntent(q), 'scholarship');
  for (const q of [
    'Попаду ли я на летний семестр?',
    'Риск летнего семестра',
    'Жазғы семестрге қаламын ба?',
    'Will I have to retake the subject?',
  ])
    assert.equal(academicCoachIntent(q), 'summer');
  for (const q of [
    'Что мне подтянуть?',
    'Мои оценки',
    'Бағаларымды қалай көтерем?',
    'How am I doing?',
  ])
    assert.equal(academicCoachIntent(q), 'progress');
  for (const q of [
    'Как сдать задание?',
    'How do I open the calculator?',
    'Как посчитать итоговую оценку?',
  ])
    assert.equal(academicCoachIntent(q), null);
});
test('published work still needs attention after cancelling its class', () => {
  const data = makeData({
    lessons: [lesson('cancelled', '2026-11-24', { status: 'cancelled' })],
    assignments: [assignment('case study', '2026-12-01', { lessonId: 'cancelled' })],
    submissions: [submission('case study', null, { status: 'revision' })],
  });
  assert.match(answer(data, 'progress', 'en').text, /case study/);
});

test('uses this student, current group, current term and completed classes; linked reviews count once and null is not zero', () => {
  const d = makeData({
    lessons: [
      lesson('p', '2026-11-17'),
      lesson('blank', '2026-11-18'),
      lesson('abs', '2026-11-19'),
      lesson('exc', '2026-11-20'),
      lesson('future', '2026-12-08'),
      lesson('today-later', '2026-12-05'),
      lesson('old', '2026-05-01'),
      lesson('cancel', '2026-11-24', { status: 'cancelled' }),
      lesson('other-group', '2026-11-24', { groupId: 'g2' }),
    ],
    grades: [
      grade('p', 0),
      grade('exc', null, { status: 'not_required' }),
      grade('future', 4),
      grade('today-later', 6),
      grade('old', 3),
      grade('other-group', 99),
      grade('blank', 100, { studentId: 'another' }),
    ],
    attendance: [{ studentId: 's', lessonId: 'abs', status: 'absent' }],
    assignments: [
      assignment('linked', '2026-12-03', { lessonId: 'p' }),
      assignment('standalone', '2026-11-30'),
      assignment('legacy overdue', '2026-12-04'),
      assignment('old task', '2026-05-10'),
    ],
    submissions: [
      submission('linked', 0),
      submission('standalone', 80),
      submission('legacy overdue', 100, { studentId: 'another' }),
    ],
  });
  const result = answer(d);
  assert.match(result.text, /40 из 100 \(оценок: 2\)/);
  assert.match(result.text, /без отметки: 1/);
  assert.match(result.text, /пропуски: 1/);
  assert.match(result.text, /legacy overdue/);
  assert.doesNotMatch(result.text, /old task/);
  assert.equal(result.link.path, '/tasks');
});
test('no grades yet, submitted work awaiting review, no curriculum, non-student and locale handling', () => {
  const d = makeData({
    assignments: [assignment('already submitted', '2026-12-02')],
    submissions: [submission('already submitted', null, { status: 'submitted' })],
  });
  assert.match(answer(d, 'progress', 'en').text, /No numeric marks/);
  assert.doesNotMatch(answer(d, 'progress', 'en').text, /already submitted|0\/100/);
  assert.match(answer(d, 'scholarship', 'kk').text, /екі рейтинг/);
  assert.match(
    answer(makeData({ groupSubjects: [] }), 'summer', 'en').text,
    /No subjects with records/,
  );
  assert.equal(
    academicCoachAdvice({ ...student, role: 'dean' }, d, 'en', 'progress', '', now),
    null,
  );
});
test('uses the official current ratings and integer exam minimum for conditional targets', () => {
  const marks = {
    ...term,
    ...identity,
    studentId: 's',
    r1: 81.4,
    r2: 66.2,
    examScore: null,
    finalGrade: null,
  };
  const d = makeData({
    periodMarks: [
      { ...marks, academicYear: 2025, r1: 100, r2: 100 },
      { ...marks, studentId: 'other', r1: 22, r2: 22 },
      marks,
    ],
  });
  const msg = answer(d, 'scholarship', 'en');
  assert.match(msg.text, /R1 is 81\.4 and R2 is 66\.2/);
  assert.match(msg.text, /at least 65\/100/);
  assert.ok(
    finalGradeFor({ ...marks, examScore: 65 }) >= 70 &&
      finalGradeFor({ ...marks, examScore: 64 }) < 70,
  );
  assert.equal(msg.link.path, '/subjects?tools=grades');
  assert.match(msg.text, /Courses still awaiting a final mark: 1/);
  assert.equal(academicCoachIntent('Нужен итог 80'), 'progress');
  assert.match(answer(d, 'progress', 'ru', 'Нужен итог 80').text, /не ниже 90/);
  assert.match(
    answer(makeData({ periodMarks: [{ ...marks, r1: 99, r2: 99 }] }), 'summer', 'en').text,
    /at least 50\/100/,
  );
  assert.match(
    answer(makeData({ periodMarks: [{ ...marks, r1: 20, r2: 20 }] }), 'scholarship', 'en').text,
    /out of reach/,
  );
  assert.match(
    answer(makeData({ periodMarks: [{ ...marks, r1: 80, r2: null }] }), 'scholarship', 'en').text,
    /Both ratings/,
  );
});
test('distinguishes a failed exam from pending exams, recorded finals and a summer enrollment decision', () => {
  const marks = {
    ...term,
    ...identity,
    studentId: 's',
    r1: 80,
    r2: 75,
    examScore: 49,
    finalGrade: null,
  };
  const failed = answer(makeData({ periodMarks: [marks] }), 'summer', 'en');
  assert.match(failed.text, /49\/100/);
  assert.match(failed.text, /resit/);
  assert.doesNotMatch(failed.text, /you (will|must) (attend|enroll)/i);
  const final = answer(
    makeData({ periodMarks: [{ ...marks, examScore: 70, finalGrade: 74.5 }] }),
    'scholarship',
    'en',
  );
  assert.match(final.text, /1 of 1/);
  assert.match(final.text, /74\.5/);
  assert.doesNotMatch(final.text, /you (will|must) receive/i);
});
test('names a concrete next task, and respects a named subject over the priority course', () => {
  const d = makeData({
    lessons: [
      lesson('math-work', '2026-11-20'),
      lesson('bio-work', '2026-11-18', { subjectId: 'bio' }),
    ],
    grades: [grade('math-work', 66), grade('bio-work', 82)],
    assignments: [
      assignment('field report', '2026-12-02', { subjectId: 'bio' }),
      assignment('field visit', '2026-12-12', { subjectId: 'bio' }),
      assignment('first proof', '2026-12-09'),
    ],
    submissions: [submission('field report', null, { status: 'revision' })],
  });
  assert.match(answer(d, 'progress', 'en').text, /first proof/);
  const specific = answer(d, 'progress', 'ru', 'Как мне подтянуть биологию?');
  assert.match(specific.text, /Биология/);
  assert.match(specific.text, /«field report» возвращена/);
  assert.doesNotMatch(specific.text, /first proof/);
});

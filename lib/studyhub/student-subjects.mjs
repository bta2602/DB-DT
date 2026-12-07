import { campusDate, lessonPeriod } from './lesson-rules.mjs';

function isInPeriod(value, period) {
  if (!value) return false;
  try {
    const date = typeof value === 'string' ? campusDate(value) : value;
    const actual = lessonPeriod(date);
    const semester = actual.semester === 1 ? 1 : 2;
    return actual.academicYear === period.academicYear && semester === period.semester;
  } catch {
    return false;
  }
}

export function currentStudentSubjectIds(data, studentId, groupId, period) {
  if (!studentId || !groupId) return new Set();
  const ids = new Set(
    data.groupSubjects
      .filter(
        (item) =>
          item.groupId === groupId &&
          item.academicYear === period.academicYear &&
          item.semester === period.semester,
      )
      .map((item) => item.subjectId),
  );
  const currentLessons = data.lessons.filter(
    (item) => item.groupId === groupId && isInPeriod(item.date, period),
  );
  for (const item of currentLessons) ids.add(item.subjectId);
  for (const item of data.assignments) {
    if (item.groupId === groupId && isInPeriod(item.dueAt, period)) ids.add(item.subjectId);
  }
  for (const item of data.periodMarks) {
    if (
      item.groupId === groupId &&
      item.studentId === studentId &&
      item.academicYear === period.academicYear &&
      item.semester === period.semester
    ) {
      ids.add(item.subjectId);
    }
  }
  return ids;
}

export function currentStudentSubjectAverage(data, studentId, groupId, subjectId, period) {
  if (!studentId || !groupId) return null;
  const lessonIds = new Set(
    data.lessons
      .filter(
        (item) =>
          item.groupId === groupId && item.subjectId === subjectId && isInPeriod(item.date, period),
      )
      .map((item) => item.id),
  );
  const standaloneAssignments = new Set(
    data.assignments
      .filter(
        (item) =>
          item.groupId === groupId &&
          item.subjectId === subjectId &&
          item.lessonId === null &&
          isInPeriod(item.dueAt, period),
      )
      .map((item) => item.id),
  );
  const scores = [];
  for (const mark of data.grades) {
    if (
      mark.studentId === studentId &&
      lessonIds.has(mark.lessonId) &&
      mark.status === 'graded' &&
      typeof mark.grade === 'number'
    ) {
      scores.push(mark.grade);
    }
  }
  for (const submission of data.submissions) {
    if (
      submission.studentId === studentId &&
      submission.status === 'reviewed' &&
      typeof submission.grade === 'number' &&
      standaloneAssignments.has(submission.assignmentId)
    ) {
      scores.push(submission.grade);
    }
  }
  return scores.length
    ? Math.round((scores.reduce((sum, value) => sum + value, 0) / scores.length) * 100) / 100
    : null;
}

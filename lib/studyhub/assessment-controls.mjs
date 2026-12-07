// Reviews are the source of the mark for linked work. Multiple pieces of work
// attached to one class contribute their mean to that single journal cell.
export function reviewedMean(scores) {
  return scores.length
    ? Math.round((100 * scores.reduce((sum, score) => sum + score, 0)) / scores.length) / 100
    : null;
}

export function lessonGradesWithReviews(grades, assignments, submissions) {
  const lessonIds = new Map(assignments.map((item) => [item.id, item.lesson_id]));
  const byStudentLesson = new Map();
  for (const work of submissions) {
    const lessonId = lessonIds.get(work.assignment_id);
    if (!lessonId || work.status !== 'reviewed' || typeof work.grade !== 'number') continue;
    const key = JSON.stringify([lessonId, work.student_id]);
    if (!byStudentLesson.has(key))
      byStudentLesson.set(key, { lessonId, studentId: work.student_id, scores: [] });
    byStudentLesson.get(key).scores.push(work.grade);
  }
  const result = grades.map((row) => {
    const key = JSON.stringify([row.lessonId, row.studentId]);
    const review = byStudentLesson.get(key);
    if (!review) return row;
    byStudentLesson.delete(key);
    return { ...row, status: 'graded', grade: reviewedMean(review.scores) };
  });
  for (const { lessonId, studentId, scores } of byStudentLesson.values())
    result.push({ lessonId, studentId, status: 'graded', grade: reviewedMean(scores), version: 0 });
  return result;
}

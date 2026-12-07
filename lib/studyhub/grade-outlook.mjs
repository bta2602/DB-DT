import { finalGradeFor, isPeriodScore } from './final-grade.mjs';
import { reviewedMean } from './assessment-controls.mjs';

/** Use marks from this subject only. Missing ratings and the exam are estimates. */
export function gradeOutlook({ marks, entries }) {
  if (isPeriodScore(marks.examScore)) return { status: 'exam_recorded' };
  if (isPeriodScore(marks.admissionRating) && marks.admissionRating < 50)
    return { status: 'no_admission' };
  const scores = entries.filter((item) => item.week != null && isPeriodScore(item.mark));
  const first = reviewedMean(scores.filter((item) => item.week <= 7).map((item) => item.mark));
  const second = reviewedMean(scores.filter((item) => item.week > 7).map((item) => item.mark));
  const r1 = marks.r1 ?? first ?? marks.r2 ?? second;
  const r2 = marks.r2 ?? second ?? r1;
  if (r1 == null || r2 == null) return { status: 'waiting' };
  const examScore = reviewedMean([r1, r2]);
  const finalGrade = finalGradeFor({ r1, r2, examScore });
  if (finalGrade == null) return { status: 'exam_below_50', examScore, method: 'journal' };
  return {
    status: 'estimated',
    method: 'journal',
    stage: marks.r2 == null ? 'early' : 'late',
    examScore,
    finalGrade,
  };
}

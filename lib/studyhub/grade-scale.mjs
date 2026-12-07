import { finalGradeFor } from './final-grade.mjs';

const gradeBands = [
  { min: 95, letter: 'A', points: 4 },
  { min: 90, letter: 'A−', points: 3.67 },
  { min: 85, letter: 'B+', points: 3.33 },
  { min: 80, letter: 'B', points: 3 },
  { min: 75, letter: 'B−', points: 2.67 },
  { min: 70, letter: 'C+', points: 2.33 },
  { min: 65, letter: 'C', points: 2 },
  { min: 60, letter: 'C−', points: 1.67 },
  { min: 55, letter: 'D+', points: 1.33 },
  { min: 50, letter: 'D', points: 1 },
  { min: 25, letter: 'FX', points: 0.5 },
  { min: 0, letter: 'F', points: 0 },
];

/** @param {unknown} score */
export function gradeBand(score) {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) return null;
  return gradeBands.find((band) => score >= band.min) ?? null;
}

/**
 * StudyHub has no course credits. Each completed course in a term has equal weight.
 * The current journal takes precedence if the same result is also in the archive.
 * @param {string} studentId
 * @param {import('./api-contract').PeriodMarks[]} marks
 * @param {import('./api-contract').Bootstrap['archivedResults']} archive
 */
export function studentGpa(studentId, marks, archive = []) {
  const results = new Map();
  for (const row of [...archive, ...marks]) {
    if (row.studentId !== studentId) continue;
    const band = gradeBand('finalGrade' in row ? row.finalGrade : finalGradeFor(row));
    if (band) results.set(`${row.academicYear}/${row.semester}/${row.subjectId}`, band.points);
  }
  if (!results.size) return null;
  return [...results.values()].reduce((sum, points) => sum + points, 0) / results.size;
}

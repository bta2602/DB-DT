import type { NextRequest } from 'next/server';
import { getDatabase } from '@/database/connection.mjs';
import {
  AuthError,
  getSemesterJournal,
  readSession,
  runAuthRequest,
} from '@/lib/studyhub/auth-store.mjs';
import { gradeOutlook } from '@/lib/studyhub/grade-outlook.mjs';
import { finalGradeFor } from '@/lib/studyhub/final-grade.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
}

function isScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

async function previousAverage(studentId: string, academicYear: number, semester: number) {
  const db = await getDatabase();
  const rows: Array<{ r1: number | null; r2: number | null; exam_score: number }> = await db
    .prepare(
      `
    SELECT r1, r2, exam_score FROM school_period_marks
    WHERE student_id=? AND exam_score>=5000 AND rk1 IS NOT NULL AND rk2 IS NOT NULL
      AND (academic_year<? OR (academic_year=? AND semester<?))
  `,
    )
    .all(studentId, academicYear, academicYear, semester);
  const grades = rows.flatMap((row) => {
    if (row.r1 == null || row.r2 == null) return [];
    const final = finalGradeFor({
      r1: Number(row.r1) / 100,
      r2: Number(row.r2) / 100,
      examScore: Number(row.exam_score) / 100,
    });
    return isScore(final) ? [final] : [];
  });
  return grades.length ? grades.reduce((total, grade) => total + grade, 0) / grades.length : null;
}

export function GET(request: NextRequest) {
  return runAuthRequest(async () => {
    try {
      const session = await readSession(request.cookies.get('studyhub_session')?.value || '');
      if (!session?.user)
        return reply({ error: { message: 'Войдите в аккаунт, чтобы продолжить.' } }, 401);
      const student = session.user;
      if (student.role !== 'student' || !student.groupId) {
        return reply({ error: { message: 'Недостаточно прав для этого действия.' } }, 403);
      }

      const params = request.nextUrl.searchParams;
      const subjectId = params.get('subjectId');
      const year = params.get('academicYear') || '';
      const academicYear = Number(year);
      const semester = Number(params.get('semester'));
      if (
        !subjectId ||
        subjectId.length > 100 ||
        !/^[0-9]{4}$/.test(year) ||
        (semester !== 1 && semester !== 2)
      ) {
        return reply({ error: { message: 'Некорректные параметры журнала.' } }, 422);
      }

      const journal = await getSemesterJournal(student, {
        groupId: student.groupId,
        subjectId,
        academicYear,
        semester,
      });
      const row = journal.students.find(({ studentId }) => studentId === student.id);
      if (!row) return reply({ status: 'waiting' });
      const fallback = gradeOutlook(row);
      const { marks } = row;
      if (!['estimated', 'exam_below_50'].includes(fallback.status)) return reply(fallback);
      const serviceUrl = process.env.STUDYHUB_FORECAST_URL;
      if (!serviceUrl || !isScore(marks.r1)) return reply(fallback);
      try {
        const endpoint = new URL('/v1/forecast', serviceUrl);
        if (!['https:', 'http:'].includes(endpoint.protocol)) return reply(fallback);
        const priorAverage = await previousAverage(student.id, academicYear, semester);
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ r1: marks.r1, r2: marks.r2 ?? null, prior_average: priorAverage }),
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(3500),
        });
        if (!response.ok) return reply(fallback);
        const forecast = await response.json();
        if (forecast?.status === 'exam_below_50' && isScore(forecast.exam_score))
          return reply({
            status: 'exam_below_50',
            examScore: forecast.exam_score,
            method: 'model',
          });
        if (forecast?.status === 'estimated' && isScore(forecast.final_grade))
          return reply({
            status: 'estimated',
            method: 'model',
            stage: isScore(marks.r2) ? 'late' : 'early',
            examScore: isScore(forecast.exam_score) ? forecast.exam_score : null,
            finalGrade: forecast.final_grade,
          });
      } catch {
        // The optional model must not prevent estimation from actual course marks.
      }
      return reply(fallback);
    } catch (error) {
      if (error instanceof AuthError)
        return reply({ error: { message: error.message, code: error.code } }, error.status);
      return reply({ status: 'unavailable' });
    }
  });
}

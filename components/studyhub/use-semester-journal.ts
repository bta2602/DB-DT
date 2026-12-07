'use client';

import { useEffect, useState } from 'react';
import type { JournalPeriod, SemesterJournal } from '@/lib/studyhub/api-contract';
import { useStudyHub } from './context';

export function useSemesterJournal(period: JournalPeriod | null, streamIds?: string[]) {
  const { user, data, request } = useStudyHub();
  const queries =
    period && period.groupId && period.subjectId
      ? [...new Set(streamIds ?? [period.groupId])].sort().map((groupId) =>
          new URLSearchParams({
            groupId,
            subjectId: period.subjectId,
            academicYear: String(period.academicYear),
            semester: String(period.semester),
          }).toString(),
        )
      : [];
  const query = queries.length ? JSON.stringify(queries) : '';
  const userId = user?.id;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    userId: string;
    journal?: SemesterJournal;
    error?: string;
  } | null>(null);
  useEffect(() => {
    if (!query || !userId) return;
    let active = true;
    const queries: string[] = JSON.parse(query);
    Promise.all(
      queries.map((params) => request<SemesterJournal>(`/api/period-marks?${params}`)),
    ).then(
      (journals) => {
        if (active)
          setResult({
            key: query,
            userId,
            journal: {
              weeks: journals[0].weeks,
              students: journals.flatMap((item) => item.students),
            },
          });
      },
      (error: unknown) => {
        if (active)
          setResult({
            key: query,
            userId,
            error: error instanceof Error ? error.message : 'Не удалось обновить данные.',
          });
      },
    );
    return () => {
      active = false;
    };
  }, [query, userId, data, request, attempt]);
  const current = result?.key === query && result?.userId === userId ? result : null;
  return {
    journal: current?.journal,
    error: current?.error,
    retry: () => setAttempt((value) => value + 1),
  };
}

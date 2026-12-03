'use client';

import { useEffect, useState } from 'react';
import type { JournalPeriod, SemesterJournal } from '@/lib/studyhub/api-contract';
import { useStudyHub } from './context';

export function useSemesterJournal(period: JournalPeriod | null) {
  const { user, data, request } = useStudyHub();
  const query =
    period && period.groupId && period.subjectId
      ? new URLSearchParams({
          groupId: period.groupId,
          subjectId: period.subjectId,
          academicYear: String(period.academicYear),
          semester: String(period.semester),
        }).toString()
      : '';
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
    request<SemesterJournal>(`/api/period-marks?${query}`).then(
      (journal) => {
        if (active) setResult({ key: query, userId, journal });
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

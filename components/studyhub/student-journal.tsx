'use client';

import { useId, useState } from 'react';
import { buildStudentJournal, studentJournalPeriods } from '@/lib/studyhub/student-journal';
import { useStudyHub } from './context';
import { GradeForecast } from './grade-forecast';
import { journalPeriodOf, periodKey, periodLabel, StudentSemesterResults } from './period-marks';
import { useI18n } from './preferences';
import { EmptyState } from './shared';
import { JournalFeedback, JournalMatrix, JournalTabs, type JournalView } from './semester-journal';
import { useSemesterJournal } from './use-semester-journal';
import styles from './student-journal.module.css';

export function StudentJournal({
  subjectId,
  openTools = false,
}: {
  subjectId: string;
  openTools?: boolean;
}) {
  const { data, user, now } = useStudyHub();
  const { t } = useI18n();
  const headingId = useId();
  const semesterId = useId();
  const [selectedKey, setSelectedKey] = useState('');
  const [view, setView] = useState<JournalView>(openTools ? 'results' : 'weekly');

  const current = journalPeriodOf(now);
  const groupId = user?.groupId || '';
  const periods = user ? studentJournalPeriods(data, user, subjectId, current) : [current];
  const selected = periods.find((period) => periodKey(period) === selectedKey);
  const hasCurrentCourse = data.groupSubjects.some(
    (item) =>
      item.groupId === groupId &&
      item.subjectId === subjectId &&
      periodKey(item) === periodKey(current),
  );
  const fallback =
    !selected && !hasCurrentCourse && user
      ? [current, ...periods.filter((period) => periodKey(period) !== periodKey(current))].find(
          (period) => {
            const journal = buildStudentJournal(data, user, subjectId, period);
            return (
              journal.marks ||
              journal.outside.length ||
              journal.weeks.some((week) => week.entries.length)
            );
          },
        )
      : undefined;
  const period = selected ?? fallback ?? current;
  const { journal, error, retry } = useSemesterJournal(
    groupId && subjectId ? { groupId, subjectId, ...period } : null,
  );
  const row = journal?.students.find((student) => student.studentId === user?.id);
  if (!user) return null;

  return (
    <section className={styles.journal} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId}>{t('Журнал')}</h2>
        <div className="field">
          <label htmlFor={semesterId}>{t('Семестр')}</label>
          <select
            id={semesterId}
            value={periodKey(period)}
            onChange={(event) => setSelectedKey(event.target.value)}
          >
            {periods.map((period) => (
              <option value={periodKey(period)} key={periodKey(period)}>
                {periodLabel(period, t('Семестр'))}
              </option>
            ))}
          </select>
        </div>
      </div>
      <JournalTabs value={view} onChange={setView} />
      {!groupId || (journal && !row) ? (
        <EmptyState
          title={t('Журнал пока недоступен')}
          description={t('Он появится после назначения предмета вашей группе.')}
        />
      ) : !journal || !row ? (
        <JournalFeedback error={error} retry={retry} />
      ) : view === 'weekly' ? (
        <JournalMatrix
          weeks={journal.weeks}
          students={[{ id: row.studentId, entries: row.entries }]}
        />
      ) : (
        <>
          <StudentSemesterResults marks={row.marks} />
          <GradeForecast
            openTools={openTools}
            subjectId={subjectId}
            academicYear={period.academicYear}
            semester={period.semester}
            r1={row.marks.r1}
            r2={row.marks.r2}
            examScore={row.marks.examScore}
          />
        </>
      )}
    </section>
  );
}

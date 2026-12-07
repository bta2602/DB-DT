'use client';

import { Select } from './select';
import { useId, useState } from 'react';
import { studentJournalCalendar } from '@/lib/studyhub/student-journal';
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
  const [showLetters, setShowLetters] = useState(false);
  const [view, setView] = useState<JournalView>(openTools ? 'results' : 'weekly');

  const current = journalPeriodOf(now);
  const groupId = user?.groupId || '';
  const { periods, defaultPeriod } = user
    ? studentJournalCalendar(data, user, subjectId, current)
    : { periods: [current], defaultPeriod: current };
  const period = periods.find((item) => periodKey(item) === selectedKey) ?? defaultPeriod;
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
          <Select
            id={semesterId}
            value={periodKey(period)}
            onChange={(event) => setSelectedKey(event.target.value)}
          >
            {periods.map((period) => (
              <option value={periodKey(period)} key={periodKey(period)}>
                {periodLabel(period, t('Семестр'))}
              </option>
            ))}
          </Select>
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
        <>
          <label className="mini-filter-checkbox">
            <input
              type="checkbox"
              checked={showLetters}
              onChange={(event) => setShowLetters(event.target.checked)}
            />
            {t('Показывать буквенные оценки')}
          </label>
          <JournalMatrix
            weeks={journal.weeks}
            students={[{ id: row.studentId, entries: row.entries }]}
            showLetters={showLetters}
          />
        </>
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

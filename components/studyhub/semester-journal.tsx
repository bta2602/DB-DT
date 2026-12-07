'use client';

import type { Ref } from 'react';
import type {
  PeriodMarks,
  SemesterJournal,
  SemesterJournalEntry,
} from '@/lib/studyhub/api-contract';
import { journalDate } from '@/lib/studyhub/journal-columns';
import { dateKey } from '@/lib/studyhub/client-utils';
import { gradeBand } from '@/lib/studyhub/grade-scale.mjs';
import { academicTypeLabel } from '@/lib/studyhub/teacher-filters';
import { useI18n } from './preferences';
import { useStudyHub } from './context';
import styles from './student-journal.module.css';

export type JournalView = 'weekly' | 'results';
export type JournalPeriod = Pick<PeriodMarks, 'academicYear' | 'semester'>;

export function JournalTabs({
  value,
  onChange,
}: {
  value: JournalView;
  onChange: (value: JournalView) => void;
}) {
  const { t } = useI18n();
  const labels = { weekly: 'Журнал занятий', results: 'Рейтинги и сессия' } as const;
  return (
    <div className={styles.tabs} role="group" aria-label={t('Вид журнала')}>
      {(['weekly', 'results'] as const).map((view) => (
        <button
          type="button"
          aria-pressed={view === value}
          key={view}
          onClick={() => onChange(view)}
        >
          {t(labels[view])}
        </button>
      ))}
    </div>
  );
}

export function JournalFeedback({ error, retry }: { error?: string; retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className={styles.feedback}>
      {error ? (
        <>
          <p role="alert">{t(error)}</p>
          <button type="button" className="button" onClick={retry}>
            {t('Повторить')}
          </button>
        </>
      ) : (
        <p role="status">{t('Загружаем журнал…')}</p>
      )}
    </div>
  );
}

export type MatrixStudent = {
  id: string;
  name?: string;
  entries: SemesterJournalEntry[];
};

export type EntryAction = {
  run: () => void;
  detail?: string;
};
export type Highlight = {
  assignmentId: string;
  studentId: string;
  active: boolean;
  ref: Ref<HTMLDivElement>;
};

const categories = ['lecture', 'practice', 'srsp'] as const;

function Entry({
  entry,
  student,
  action,
  highlight,
  showLetters = false,
}: {
  entry: SemesterJournalEntry;
  student: MatrixStudent;
  action?: EntryAction;
  highlight?: Highlight;
  showLetters?: boolean;
}) {
  const { locale, t } = useI18n();
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const matches =
    entry.kind === 'assignment' &&
    highlight &&
    (entry.id === highlight.assignmentId ||
      entry.assignmentIds?.includes(highlight.assignmentId)) &&
    student.id === highlight.studentId;
  const letter = showLetters ? gradeBand(entry.mark)?.letter : undefined;
  const label = typeof entry.mark === 'number'
    ? [format.format(entry.mark), letter].filter(Boolean).join(' · ')
    : t(entry.mark ?? '—');
  const date = journalDate(entry.date);
  const category = academicTypeLabel(entry.category, locale);
  const title = entry.title || category;
  return (
    <div
      className={styles.entry}
      data-highlight={matches && highlight.active ? true : undefined}
      data-graded={typeof entry.mark === 'number' || undefined}
      ref={matches ? highlight.ref : undefined}
      tabIndex={matches ? -1 : undefined}
    >
      <time className={styles.date} dateTime={entry.date}>
        {date}
      </time>
      {action ? (
        <button
          type="button"
          className={styles.mark}
          data-absent={entry.mark === 'Н' || undefined}
          aria-label={[student.name, title, date, label, action.detail].filter(Boolean).join(' · ')}
          aria-haspopup="dialog"
          onClick={action.run}
        >
          {label}
        </button>
      ) : (
        <span className={styles.mark} data-absent={entry.mark === 'Н' || undefined}>
          {label}
        </span>
      )}
      {entry.title && <span className={styles.entryTitle}>{entry.title}</span>}
      {action?.detail && <span className={styles.entryNote}>{action.detail}</span>}
      {entry.comment && (
        <details className={styles.entryComment}>
          <summary>{t('Комментарий')}</summary>
          <p className={styles.entryNote}>{entry.comment}</p>
        </details>
      )}
    </div>
  );
}

export function JournalMatrix({
  weeks,
  students,
  showLetters = false,
}: {
  weeks: SemesterJournal['weeks'];
  students: MatrixStudent[];
  showLetters?: boolean;
}) {
  const { locale, t } = useI18n();
  const { now } = useStudyHub();
  const today = dateKey(new Date(now));
  const currentWeek = weeks.find((week) => week.start <= today && today <= week.end)?.number;
  return (
    <>
      <div
        className={styles.matrixScroll}
        role="region"
        aria-label={t('Журнал занятий')}
        tabIndex={0}
      >
        <table className={styles.matrix}>
          <colgroup>
            <col className={styles.kindColumn} />
            {weeks.map((week) => (
              <col key={week.number} className={styles.weekColumn} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t('Тип занятия')}</th>
              {weeks.map((week) => (
                <th key={week.number} scope="col">
                  <span
                    className={styles.weekLabel}
                    aria-current={week.number === currentWeek ? 'date' : undefined}
                  >
                    <strong>{t('Неделя {number}', { number: week.number })}</strong>
                    <span className={styles.date}>
                      {journalDate(week.start)}–{journalDate(week.end)}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {students.map((student) => (
            <tbody key={student.id}>
              {categories.map((category) => (
                <tr key={category}>
                  <th className={styles.kind} scope="row">
                    {academicTypeLabel(category, locale)}
                  </th>
                  {weeks.map((week) => {
                    const entries = student.entries.filter(
                      (entry) => entry.category === category && entry.week === week.number,
                    );
                    return (
                      <td
                        key={week.number}
                        data-current={week.number === currentWeek || undefined}
                        className={
                          week.number === Math.floor(weeks.length / 2) + 1
                            ? styles.sectionBreak
                            : undefined
                        }
                      >
                        {entries.length ? (
                          entries.map((entry) => (
                            <Entry
                              key={entry.kind + ':' + entry.id}
                              entry={entry}
                              student={student}
                              showLetters={showLetters}
                            />
                          ))
                        ) : (
                          <span className={styles.empty}>—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <JournalFootnotes students={students} showLetters={showLetters} />
    </>
  );
}

export function JournalFootnotes({
  students,
  actionFor,
  highlight,
  showLetters = false,
}: {
  students: MatrixStudent[];
  actionFor?: (student: MatrixStudent, entry: SemesterJournalEntry) => EntryAction;
  highlight?: Highlight;
  showLetters?: boolean;
}) {
  const { locale, t } = useI18n();
  const outside = students.flatMap((student) =>
    student.entries.filter((entry) => entry.week === null).map((entry) => ({ student, entry })),
  );
  return (
    <>
      {!!outside.length && (
        <details
          className={styles.outside}
          open={
            outside.some(
              ({ student, entry }) =>
                entry.kind === 'assignment' &&
                highlight &&
                (entry.id === highlight.assignmentId ||
                  entry.assignmentIds?.includes(highlight.assignmentId)) &&
                student.id === highlight.studentId,
            ) || undefined
          }
        >
          <summary>{t('Записи вне учебных недель')}</summary>
          <ul>
            {outside.map(({ student, entry }) => (
              <li key={student.id + ':' + entry.kind + ':' + entry.id}>
                <span>
                  {[student.name, academicTypeLabel(entry.category, locale)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <Entry
                  entry={entry}
                  student={student}
                  action={actionFor?.(student, entry)}
                  highlight={highlight}
                  showLetters={showLetters}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
      <ul className={styles.legend}>
        {t('Шкала 0–100 · Н — отсутствие · н.п. — оценка не предусмотрена · «—» — нет отметки')
          .split(/\s*·\s*/u)
          .map((term) => (
            <li key={term}>{term}</li>
          ))}
      </ul>
    </>
  );
}

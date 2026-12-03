'use client';

import { useId, useState } from 'react';
import type { User } from '@/lib/studyhub/api-contract';
import { useSemesterJournal } from './use-semester-journal';
import { journalDate } from '@/lib/studyhub/journal-columns';
import { buildStudentJournal, studentJournalPeriods } from '@/lib/studyhub/student-journal';
import { useStudyHub } from './context';
import { journalPeriodOf, periodKey, periodLabel } from './period-marks';
import { useI18n } from './preferences';
import styles from './student-journal.module.css';

type Journal = ReturnType<typeof buildStudentJournal>;
type Week = Journal['weeks'][number];
type Entry = Week['entries'][number];

const categories = { lecture: 'Лекция', practice: 'Практика', srsp: 'СРСП' } as const;

function JournalDate({ value }: { value: string }) {
  return <time dateTime={value}>{journalDate(value)}</time>;
}

function JournalEntries({ entries }: { entries: Entry[] }) {
  const { locale, t } = useI18n();
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (!entries.length) return <p className={styles.empty}>{t('Занятий пока нет')}</p>;

  return (
    <ul className={styles.entries}>
      {entries.map((entry) => (
        <li className={styles.entry} key={entry.id}>
          <span className={styles.date}>
            <JournalDate value={entry.date} />
          </span>
          <div className={styles.entryDescription}>
            <span className={styles.category} data-category={entry.category}>
              {t(categories[entry.category])}
            </span>
            {entry.title && <strong>{entry.title}</strong>}
            {entry.comment && <small>{entry.comment}</small>}
          </div>
          <span className={styles.mark} data-absent={entry.mark === 'Н' || undefined}>
            {typeof entry.mark === 'number' ? format.format(entry.mark) : t(entry.mark ?? '—')}
          </span>
        </li>
      ))}
    </ul>
  );
}

function JournalWeek({ week }: { week: Week }) {
  const { t } = useI18n();
  return (
    <li className={styles.week}>
      <div className={styles.weekLabel}>
        <h4>{t('Неделя {number}', { number: week.number })}</h4>
        <span className={styles.date}>
          <JournalDate value={week.start} />–<JournalDate value={week.end} />
        </span>
      </div>
      <JournalEntries entries={week.entries} />
    </li>
  );
}

function JournalScores({
  scores,
  final = false,
}: {
  scores: readonly (readonly [label: string, score: number | null | undefined])[];
  final?: boolean;
}) {
  const { locale, t } = useI18n();
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  return (
    <dl className={styles.scores}>
      {scores.map(([label, score], index) => (
        <div className={styles.score} key={label} data-final={final && index === scores.length - 1}>
          <dt>{t(label)}</dt>
          <dd>{score == null ? '—' : format.format(score)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StudentJournal({ subjectId }: { subjectId: string }) {
  const { user } = useStudyHub();
  return user?.groupId ? <StudentPeriodJournal subjectId={subjectId} user={user} /> : null;
}

function StudentPeriodJournal({ subjectId, user }: { subjectId: string; user: User }) {
  const { data, now } = useStudyHub();
  const { t } = useI18n();
  const headingId = useId();
  const semesterId = useId();
  const [selectedKey, setSelectedKey] = useState('');

  const current = journalPeriodOf(now);
  const periods = studentJournalPeriods(data, user, subjectId, current);
  const selectedPeriod = periods.find((period) => periodKey(period) === selectedKey);
  const hasRecords = (journal: Journal) =>
    journal.marks || journal.outside.length || journal.weeks.some((week) => week.entries.length);
  let period = selectedPeriod ?? current;
  let journal = buildStudentJournal(data, user, subjectId, period);
  if (!selectedPeriod && !hasRecords(journal)) {
    for (const previous of periods) {
      if (periodKey(previous) === periodKey(current)) continue;
      const candidate = buildStudentJournal(data, user, subjectId, previous);
      if (hasRecords(candidate)) {
        period = previous;
        journal = candidate;
        break;
      }
    }
  }
  const {
    journal: semester,
    error,
    retry,
  } = useSemesterJournal({ groupId: user.groupId!, subjectId, ...period });
  const student = semester?.students.find((row) => row.studentId === user.id);
  const entries = (student?.entries ?? []).map((entry) => ({
    ...entry,
    id: entry.kind + '-' + entry.id,
  }));
  const weeks = (semester?.weeks ?? []).map((week) => ({
    ...week,
    entries: entries.filter((entry) => entry.week === week.number),
  }));
  const outside = entries.filter((entry) => entry.week === null);
  const marks = student?.marks;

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

      {error ? (
        <p role="alert" className="form-error">
          {t(error)}{' '}
          <button className="button small" type="button" onClick={retry}>
            {t('Повторить')}
          </button>
        </p>
      ) : !semester ? (
        <p role="status">{t('Загрузка раздела…')}</p>
      ) : (
        <>
          <section className={styles.panel}>
            <h3>{t('Недели 1–7')}</h3>
            <ol className={styles.weeks}>
              {weeks.slice(0, 7).map((week) => (
                <JournalWeek key={week.number} week={week} />
              ))}
            </ol>
            <JournalScores
              scores={[
                ['РК1', marks?.rk1],
                ['Р1', marks?.r1],
              ]}
            />
          </section>

          <section className={styles.panel}>
            <h3>{t('Недели 8–15')}</h3>
            <ol className={styles.weeks} start={8}>
              {weeks.slice(7).map((week) => (
                <JournalWeek key={week.number} week={week} />
              ))}
            </ol>
            <JournalScores
              scores={[
                ['РК2', marks?.rk2],
                ['Р2', marks?.r2],
              ]}
            />
          </section>

          <div className={styles.panel}>
            <JournalScores
              final
              scores={[
                ['Рейтинг допуска', marks?.admissionRating],
                ['Оценка за экзамен', marks?.examScore],
                ['Итоговая оценка', marks?.finalGrade],
              ]}
            />
          </div>

          {outside.length > 0 && (
            <section className={styles.panel}>
              <h3>{t('Записи за пределами 15 недель')}</h3>
              <JournalEntries entries={outside} />
            </section>
          )}
          <p className={styles.legend}>
            {t('Шкала 0–100 · Н — отсутствие · н.п. — оценка не предусмотрена · «—» — нет отметки')}
          </p>
        </>
      )}
    </section>
  );
}

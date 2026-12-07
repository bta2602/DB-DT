'use client';

import { gradeBand } from '@/lib/studyhub/grade-scale.mjs';
import { studentArchiveTerms } from '@/lib/studyhub/student-journal';
import { useStudyHub } from './context';
import { journalPeriodOf, periodKey, periodLabel } from './period-marks';
import { useI18n } from './preferences';
import styles from './student-journal.module.css';

export function StudentArchive() {
  const { data, user, now } = useStudyHub();
  const { t, locale } = useI18n();
  if (!user?.groupId || user.role !== 'student') return null;
  const terms = studentArchiveTerms(data.archivedResults, user.id, journalPeriodOf(now), locale);
  if (!terms.length) return null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return (
    <details className={styles.archive}>
      <summary>{t('Архив успеваемости')}</summary>
      {terms.map((term) => {
        const label = periodLabel(term, t('Семестр'));
        return (
          <details key={periodKey(term)} className={styles.archiveTerm}>
            <summary>{label}</summary>
            <div className={styles.archiveScroll} role="region" aria-label={label} tabIndex={0}>
              <table aria-label={label}>
                <thead>
                  <tr>
                    {['Предмет', 'Р1', 'Р2', 'Экзамен', 'Итоговая оценка', 'Буквенная оценка'].map(
                      (key) => (
                        <th key={key} scope="col">
                          {t(key)}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {term.rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.title}</th>
                      {[row.r1, row.r2, row.exam, row.final].map((mark, i) => (
                        <td key={i}>{mark === null ? '—' : number.format(mark)}</td>
                      ))}
                      <td>{gradeBand(row.final)?.letter ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </details>
  );
}

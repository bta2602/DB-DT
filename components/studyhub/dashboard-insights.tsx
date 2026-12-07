'use client';

import Link from 'next/link';
import type { Lesson } from '@/lib/studyhub/api-contract';
import { formatDate, formatWeekday } from '@/lib/studyhub/client-utils';
import { campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { statisticsLabels } from '@/lib/studyhub/statistics-labels';
import { offsetDay } from '@/lib/studyhub/statistics-period.mjs';
import { studentStatistics } from '@/lib/studyhub/student-statistics.mjs';
import { useI18n } from './preferences';
import { useStudyHub } from './context';
import styles from './statistics.module.css';

type Bar = { label: string; date: string; value: number | null; description: string };

function Bars({ items, max, locale }: { items: Bar[]; max: number; locale: string }) {
  return (
    <div className={styles.bars}>
      {items.map((item) => (
        <div
          className={styles.barItem}
          key={item.date}
          title={item.description}
          aria-label={item.description}
        >
          <strong>
            {item.value == null
              ? '—'
              : item.value.toLocaleString(locale, { maximumFractionDigits: 1 })}
          </strong>
          <div className={styles.barBox} aria-hidden="true">
            {item.value != null && (
              <i style={{ height: Math.max(2, (item.value * 100) / max) + '%' }} />
            )}
          </div>
          <small>
            <time dateTime={item.date}>{item.label}</time>
          </small>
        </div>
      ))}
    </div>
  );
}

export function StudentInsights({ result }: { result: ReturnType<typeof studentStatistics> }) {
  const { locale } = useI18n();
  const copy = statisticsLabels[locale];
  const fmt = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const points = result.weeks.map((w) => ({
    date: w.start,
    label: w.start.slice(8) + '.' + w.start.slice(5, 7),
    value: w.count ? w.points / w.count : null,
    description: formatDate(w.start, locale) + ' · ' + copy.samples + ' ' + w.count,
  }));
  return (
    <>
      <section className={styles.panel}>
        <div className={styles.heading}>
          <h2>{copy.performance}</h2>
        </div>
        <small className={styles.sub}>{copy.sixWeeks}</small>
        <Bars items={points} max={100} locale={locale} />
        <p className={styles.weekFoot}>
          <span>
            {copy.classMarks} · {result.count}
          </span>
          <Link href="/subjects?tools=grades">{copy.journal} →</Link>
        </p>
      </section>
      <section className={styles.panel}>
        <div className={styles.heading}>
          <h2>{copy.subjects}</h2>
          <small className={styles.sub}>
            {copy.term} {result.semester}
          </small>
        </div>
        {result.subjects.length ? (
          <table className={styles.subjects}>
            <thead>
              <tr>
                <th>{locale === 'ru' ? 'Предмет' : locale === 'kk' ? 'Пән' : 'Subject'}</th>
                <th>{copy.average}</th>
                <th>{copy.attendance}</th>
              </tr>
            </thead>
            <tbody>
              {result.subjects.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.name}</th>
                  <td>{s.count ? fmt(s.points / s.count) : '—'}</td>
                  <td>{s.visits ? s.attended + ' / ' + s.visits : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={styles.note}>{copy.noMarks}</p>
        )}
        {!!result.subjects.length && <p className={styles.note}>{copy.attendedHint}</p>}
      </section>
    </>
  );
}

export function ScheduleLoad({ lessons }: { lessons: Lesson[] }) {
  const { now } = useStudyHub();
  const { locale } = useI18n(),
    copy = statisticsLabels[locale];
  const first = campusDate(now);
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: offsetDay(first, i),
    contact: 0,
    srsp: 0,
  }));
  const byDay = new Map(days.map((day) => [day.date, day]));
  for (const lesson of lessons) {
    const day = byDay.get(lesson.date);
    if (day && !lesson.archivedAt && lesson.status !== 'cancelled')
      day[lesson.kind === 'srsp' ? 'srsp' : 'contact']++;
  }
  const items = days.map((day) => ({
    label: formatWeekday(day.date, locale),
    date: day.date,
    value: day.contact + day.srsp,
    description:
      formatDate(day.date, locale) +
      ' · ' +
      copy.contact +
      ' ' +
      day.contact +
      ' · ' +
      copy.srsp +
      ' ' +
      day.srsp,
  }));
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>{copy.load}</h2>
        <Link href="/statistics">{copy.stats} →</Link>
      </div>
      <small className={styles.sub}>
        {formatDate(first, locale)} – {formatDate(days[6].date, locale)}
      </small>
      <Bars items={items} max={Math.max(1, ...items.map((item) => item.value))} locale={locale} />
      <div className={styles.weekFoot}>
        <span>
          {copy.contact} <b>{days.reduce((sum, day) => sum + day.contact, 0)}</b>
        </span>
        <span>
          {copy.srsp} <b>{days.reduce((sum, day) => sum + day.srsp, 0)}</b>
        </span>
      </div>
    </section>
  );
}

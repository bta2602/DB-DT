'use client';

import { useEffect, useMemo, useState } from 'react';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { EmptyState, PageHeading } from './shared';

type Row = {
  groupId: string;
  groupName: string;
  teacherId: string;
  teacher: string;
  students: number;
  lessons: number;
  tasks: number;
  received: number;
  reviewed: number;
  marked: number;
  points: number;
};
type Report = { academicYear: number; semester: number; rows: Row[] };

export function StatisticsPage() {
  const { request, user, data } = useStudyHub();
  const { t, locale } = useI18n();
  const [by, setBy] = useState<'group' | 'teacher'>('group');
  const [query, setQuery] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    request<Report>('/api/statistics')
      .then((value) => {
        if (active) {
          setReport(value);
          setError('');
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [request, user?.id, data, retry]);
  const rows = useMemo(() => {
    const buckets = new Map<
      string,
      {
        name: string;
        students: number;
        groups: Set<string>;
        lessons: number;
        tasks: number;
        received: number;
        reviewed: number;
        marked: number;
        points: number;
      }
    >();
    for (const row of report?.rows || []) {
      const id = by === 'group' ? row.groupId : row.teacherId;
      const item = buckets.get(id) || {
        name: by === 'group' ? row.groupName : row.teacher,
        students: 0,
        groups: new Set<string>(),
        lessons: 0,
        tasks: 0,
        received: 0,
        reviewed: 0,
        marked: 0,
        points: 0,
      };
      if (!item.groups.has(row.groupId)) {
        item.students += row.students;
        item.groups.add(row.groupId);
      }
      for (const key of ['lessons', 'tasks', 'received', 'reviewed', 'marked', 'points'] as const)
        item[key] += row[key];
      buckets.set(id, item);
    }
    const search = query.trim().toLocaleLowerCase(locale);
    return [...buckets.values()]
      .filter((item) => item.name.toLocaleLowerCase(locale).includes(search))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [by, report, query, locale]);
  const groups = new Map(report?.rows.map((row) => [row.groupId, row.students]));
  const teachers = new Set(report?.rows.map((row) => row.teacherId));
  return (
    <div className="campus-reports">
      <PageHeading
        title={t('Статистика')}
        description={
          report
            ? report.academicYear +
              '–' +
              (report.academicYear + 1) +
              ' · ' +
              t('Семестр') +
              ' ' +
              report.semester
            : undefined
        }
      />
      {error && (
        <p role="alert">
          {t(error)}{' '}
          <button className="text-link" onClick={() => setRetry(retry + 1)}>
            {t('Повторить')}
          </button>
        </p>
      )}
      {!report && !error && <p role="status">{t('Загрузка раздела…')}</p>}
      {report && (
        <>
          <div className="report-metrics">
            {[
              [t('Студенты'), [...groups.values()].reduce((a, b) => a + b, 0)],
              [t('Группы'), groups.size],
              [t('Преподаватели'), teachers.size],
            ].map(([label, value]) => (
              <div className="card card-pad" key={label}>
                <small>{label}</small>
                <strong>{Number(value).toLocaleString(locale)}</strong>
              </div>
            ))}
          </div>
          <section className="card card-pad report-detail">
            <div className="report-controls">
              <div className="report-tabs" role="group" aria-label={t('Статистика')}>
                <button type="button" aria-pressed={by === 'group'} onClick={() => setBy('group')}>
                  {t('По группам')}
                </button>
                <button
                  type="button"
                  aria-pressed={by === 'teacher'}
                  onClick={() => setBy('teacher')}
                >
                  {t('По преподавателям')}
                </button>
              </div>
              <input
                aria-label={t('Поиск')}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Поиск')}
              />
            </div>
            {!rows.length ? (
              <EmptyState
                title={t('Нет данных')}
                description={t('По выбранным условиям нет записей.')}
              />
            ) : (
              <div className="report-table-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      {[
                        by === 'group' ? 'Группа' : 'Преподаватель',
                        'Студенты',
                        'Занятия',
                        'Задания',
                        'Сдано работ',
                        'Проверено',
                        'Средний балл за работы',
                      ].map((label) => (
                        <th key={label} scope="col">
                          {t(label)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={i}>
                        <th scope="row">{row.name}</th>
                        <td>{row.students}</td>
                        <td>{row.lessons}</td>
                        <td>{row.tasks}</td>
                        <td>{row.received}</td>
                        <td>{row.reviewed}</td>
                        <td>
                          {row.marked
                            ? (row.points / row.marked).toLocaleString(locale, {
                                maximumFractionDigits: 1,
                              })
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

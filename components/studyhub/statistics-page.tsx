'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { groupSearchKey } from '@/lib/studyhub/group-cohorts.mjs';
import { statisticsLabels } from '@/lib/studyhub/statistics-labels';
import { formatDate } from '@/lib/studyhub/client-utils';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { EmptyState, Icon, PageHeading } from './shared';
import { CompactFilters } from './compact-filters';
import { ReportSelect } from './report-select';
import styles from './statistics.module.css';

const measures = [
  'lessons',
  'tasks',
  'received',
  'reviewed',
  'waiting',
  'revision',
  'punctual',
  'missing',
  'marked',
  'points',
  'low',
  'pass',
  'good',
  'high',
  'attendance',
  'attended',
] as const;
type Totals = Record<(typeof measures)[number], number>;
type Row = Totals & {
  groupId: string;
  cohortId: string;
  groupName: string;
  teacherId: string;
  teacher: string;
  students: number;
};
type Range = 'term' | '28d' | '7d';
type Report = {
  academicYear: number;
  semester: number;
  start: string;
  end: string;
  range: Range;
  roster?: { total: number; enrolled: number };
  rows: Row[];
};

function total(rows: Row[]) {
  const sums = Object.fromEntries(measures.map((key) => [key, 0])) as Totals;
  const rosters = new Map<string, number>();
  const groups = new Set<string>();
  const teachers = new Set<string>();
  for (const row of rows) {
    rosters.set(row.groupId, row.students);
    groups.add(row.cohortId);
    teachers.add(row.teacherId);
    for (const key of measures) sums[key] += row[key];
  }
  return {
    ...sums,
    students: [...rosters.values()].reduce((a, b) => a + b, 0),
    groups: groups.size,
    teachers: teachers.size,
  };
}

export function StatisticsPage() {
  const { request, user, refreshVersion } = useStudyHub();
  const { t, locale } = useI18n();
  const copy = statisticsLabels[locale];
  const [by, setBy] = useState<'group' | 'teacher'>('group');
  const [range, setRange] = useState<Range>('term');
  const [group, setGroup] = useState(''),
    [teacher, setTeacher] = useState('');
  const [sort, setSort] = useState('queue'),
    [query, setQuery] = useState('');
  const [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    request<Report>('/api/statistics?range=' + range)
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
  }, [request, user?.id, refreshVersion, range, retry]);

  const scoped = useMemo(
    () =>
      (report?.rows ?? []).filter(
        (row) => (!group || row.cohortId === group) && (!teacher || row.teacherId === teacher),
      ),
    [report, teacher, group],
  );
  const combined = useMemo(() => total(scoped), [scoped]);
  const detail = useMemo(() => {
    const buckets = new Map<string, Row[]>();
    for (const row of scoped) {
      const id = by === 'group' ? row.cohortId : row.teacherId;
      const list = buckets.get(id) ?? [];
      list.push(row);
      buckets.set(id, list);
    }
    const normalize = by === 'group' ? groupSearchKey : (text: string) => text.trim().toLocaleLowerCase(locale);
    const find = normalize(query);
    return [...buckets]
      .map(([id, list]) => ({
        id,
        name: by === 'group' ? list[0].groupName : list[0].teacher,
        ...total(list),
      }))
      .filter((item) => normalize(item.name).includes(find))
      .sort((a, b) => {
        const diff =
          sort === 'queue'
            ? b.waiting - a.waiting
            : sort === 'score'
              ? (a.marked ? a.points / a.marked : Infinity) -
                (b.marked ? b.points / b.marked : Infinity)
              : 0;
        return diff || a.name.localeCompare(b.name, locale);
      });
  }, [by, scoped, sort, query, locale]);
  const number = (n: number, digits = 0) =>
    n.toLocaleString(locale, { maximumFractionDigits: digits });
  const percent = (part: number, all: number) =>
    all
      ? new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
          part / all,
        )
      : '—';
  const groups = new Map(report?.rows.map((row) => [row.cohortId, row.groupName]));
  const teachers = new Map(report?.rows.map((row) => [row.teacherId, row.teacher]));
  const options = (entries: Map<string, string>) =>
    [...entries]
      .sort((a, b) => a[1].localeCompare(b[1], locale))
      .map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ));
  const pipeline = [
    { label: copy.waiting, count: combined.waiting, tone: 'pending' },
    { label: copy.revision, count: combined.revision, tone: 'revision' },
    { label: copy.reviewed, count: combined.reviewed, tone: 'reviewed' },
  ];
  const scoreBins = [
    ['0–49', combined.low],
    ['50–69', combined.pass],
    ['70–89', combined.good],
    ['90–100', combined.high],
  ] as const;
  const universityRoster = !group && !teacher && user?.role === 'admin' ? report?.roster : undefined;
  const current = report?.range === range;
  const roleLabel =
    user?.role === 'admin' ? copy.university : user?.role === 'dean' ? copy.faculty : copy.personal;
  return (
    <div className="campus-reports">
      <PageHeading
        title={t('Статистика')}
        description={
          report
            ? roleLabel +
              ' · ' +
              report.academicYear +
              '–' +
              (report.academicYear + 1) +
              ' · ' +
              t('Семестр') +
              ' ' +
              report.semester
            : roleLabel
        }
      />
      <section className={styles.filterPanel} aria-label={copy.filters}>
        <div className={styles.controls}>
          <CompactFilters>
            <fieldset className={styles.field}>
              <legend className={styles.caption}>{copy.period}</legend>
              <div className={styles.segmented}>
                {(['term', '28d', '7d'] as const).map((key, i) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={range === key}
                    onClick={() => {
                      setError('');
                      setRange(key);
                    }}
                  >
                    {[copy.term, copy.month, copy.week][i]}
                  </button>
                ))}
              </div>
            </fieldset>
            <ReportSelect label={t('Группа')} icon="users" value={group} onChange={setGroup}>
              <option value="">{copy.allGroups}</option>
              {options(groups)}
            </ReportSelect>
            {user?.role !== 'teacher' && (
              <ReportSelect
                label={t('Преподаватель')}
                icon="user"
                value={teacher}
                onChange={setTeacher}
              >
                <option value="">{copy.allTeachers}</option>
                {options(teachers)}
              </ReportSelect>
            )}
          </CompactFilters>
        </div>
        {current && report && (
          <p className={styles.period}>
            <span className={styles.dateRange}>
              <Icon name="calendar" />
              <strong>
                {formatDate(report.start, locale)} – {formatDate(report.end, locale)}
              </strong>
            </span>
            <span>{copy.periodNote}</span>
          </p>
        )}
      </section>
      {error && (
        <p role="alert">
          {t(error)}{' '}
          <button
            className="text-link"
            onClick={() => {
              setError('');
              setRetry(retry + 1);
            }}
          >
            {t('Повторить')}
          </button>
        </p>
      )}
      {!current && !error && <p role="status">{t('Загрузка раздела…')}</p>}
      {current && report && (
        <>
          <dl className={styles.metrics}>
            {[
              [
                copy.students,
                number(universityRoster?.total ?? combined.students),
                universityRoster
                  ? copy.enrolled + ' · ' + number(universityRoster.enrolled) + ' / ' + copy.unassigned + ' · ' + number(universityRoster.total - universityRoster.enrolled)
                  : copy.groups + ' · ' + number(combined.groups),
              ],
              [
                copy.lessons,
                number(combined.lessons),
                copy.teachers + ' · ' + number(combined.teachers),
              ],
              [
                copy.attended,
                percent(combined.attended, combined.attendance),
                number(combined.attendance) + ' · ' + copy.recorded,
              ],
              [
                copy.punctual,
                percent(combined.punctual, combined.received),
                number(combined.punctual) + ' / ' + number(combined.received),
              ],
            ].map(([name, value, caption]) => (
              <div className={styles.metric} key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
                <small>{caption}</small>
              </div>
            ))}
          </dl>
          <div className={styles.pair}>
            <section className={styles.panel}>
              <div className={styles.heading}>
                <h2>{copy.pipeline}</h2>
                {user?.role !== 'admin' && <Link href="/review">{t('Проверка работ')} →</Link>}
              </div>
              <strong className={styles.headline}>
                {number(combined.received)} <small>{copy.submissions}</small>
              </strong>
              <div className={styles.track} aria-hidden="true">
                {pipeline.map((segment) => (
                  <i
                    key={segment.tone}
                    data-tone={segment.tone}
                    style={{
                      width:
                        (combined.received ? (segment.count * 100) / combined.received : 0) + '%',
                    }}
                  />
                ))}
              </div>
              <ul className={styles.legend}>
                {pipeline.map((segment) => (
                  <li key={segment.tone}>
                    <i data-tone={segment.tone} />
                    <span>{segment.label}</span>
                    <b>{number(segment.count)}</b>
                  </li>
                ))}
              </ul>
              <p className={styles.note}>
                {copy.missing} · <b>{number(combined.missing)}</b>. {copy.missingHint}
              </p>
              {!combined.received && <p className={styles.note}>{copy.noWork}</p>}
            </section>
            <section className={styles.panel}>
              <div className={styles.heading}>
                <h2>{copy.markBands}</h2>
              </div>
              <p className={styles.sub}>
                {copy.average}{' '}
                <b>{combined.marked ? number(combined.points / combined.marked, 1) : '—'}</b> ·{' '}
                {number(combined.marked)} {copy.marked}
              </p>
              <div className={styles.bands}>
                {scoreBins.map(([label, count]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <div aria-hidden="true">
                      <i
                        style={{
                          width: (combined.marked ? (count * 100) / combined.marked : 0) + '%',
                        }}
                      />
                    </div>
                    <b>{number(count)}</b>
                  </div>
                ))}
              </div>
              {!combined.marked && <p className={styles.note}>{copy.noMarks}</p>}
            </section>
          </div>
          <section className={styles.panel}>
            <div className={styles.heading}>
              <h2>{copy.detail}</h2>
            </div>
            <div className={styles.controls}>
              <fieldset className={styles.field}>
                <legend className={styles.caption}>{copy.groupBy}</legend>
                <div className={styles.segmented}>
                  {(['group', 'teacher'] as const).map((key) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={by === key}
                      onClick={() => setBy(key)}
                    >
                      {t(key === 'group' ? 'По группам' : 'По преподавателям')}
                    </button>
                  ))}
                </div>
              </fieldset>
              <ReportSelect label={copy.sort} icon="sort" value={sort} onChange={setSort}>
                <option value="queue">{copy.queue}</option>
                <option value="score">{copy.lowScore}</option>
                <option value="name">{copy.alphabetical}</option>
              </ReportSelect>
              <label className={styles.field}>
                <span className={styles.caption}>{t('Поиск')}</span>
                <span className={styles.control}>
                  <Icon name="search" className={styles.leading} />
                  <input
                    aria-label={t('Поиск')}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={by === 'group' ? copy.groupSearch : copy.teacherSearch}
                  />
                </span>
              </label>
            </div>
            {!detail.length ? (
              <EmptyState
                title={t('Нет данных')}
                description={t('По выбранным условиям нет записей.')}
              />
            ) : (
              <div
                className="report-table-scroll"
                tabIndex={0}
                role="region"
                aria-label={copy.detail}
              >
                <table className="report-table">
                  <thead>
                    <tr>
                      {[
                        t(by === 'group' ? 'Группа' : 'Преподаватель'),
                        copy.students,
                        t('Занятия'),
                        t('Задания'),
                        t('Сдано работ'),
                        copy.waiting,
                        copy.revision,
                        copy.reviewed,
                        copy.missing,
                        copy.attended,
                        t('Средний балл за работы'),
                      ].map((label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">{row.name}</th>
                        {[
                          row.students,
                          row.lessons,
                          row.tasks,
                          row.received,
                          row.waiting,
                          row.revision,
                          row.reviewed,
                          row.missing,
                        ].map((v, i) => (
                          <td key={i}>{number(v)}</td>
                        ))}
                        <td>{percent(row.attended, row.attendance)}</td>
                        <td>{row.marked ? number(row.points / row.marked, 1) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className={styles.note}>{copy.attendedHint}</p>
          </section>
        </>
      )}
    </div>
  );
}

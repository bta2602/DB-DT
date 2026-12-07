'use client';

import { useState } from 'react';
import { dateKey } from '@/lib/studyhub/client-utils';
import { lessonPeriod } from '@/lib/studyhub/lesson-rules.mjs';
import { studyProgramPrefixes } from '@/lib/studyhub/study-programs.mjs';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { EmptyState, Icon, PageHeading } from './shared';

export function DocumentsPage() {
  const { data, now, user } = useStudyHub();
  const { t, locale } = useI18n();
  const [type, setType] = useState<'enrollment' | 'transcript'>('enrollment');
  const [selected, setSelected] = useState('');
  const group = data.groups.find((item) => item.id === user?.groupId);
  if (!user || !group)
    return (
      <EmptyState
        title={t('Справки и транскрипт')}
        description={t('Документы появятся после зачисления в группу.')}
      />
    );
  const today = dateKey(new Date(now));
  const current = lessonPeriod(today);
  const plans = data.groupSubjects.filter((p) => p.groupId === group.id);
  const lessons = data.lessons.filter((l) => l.groupId === group.id && l.date);
  const marks = data.periodMarks.filter((p) => p.studentId === user.id && p.groupId === group.id);
  const asKey = (p: { academicYear: number; semester: number }) =>
    p.academicYear + '-' + p.semester;
  const periods = [
    ...new Set([
      asKey(current),
      ...plans.map(asKey),
      ...marks.map(asKey),
      ...lessons.map((l) => asKey(lessonPeriod(l.date))),
    ]),
  ]
    .sort()
    .reverse();
  const active = periods.includes(selected) ? selected : periods[0];
  const offered = new Set(plans.filter((p) => asKey(p) === active).map((p) => p.subjectId));
  const lessonSubject = new Map(
    lessons.filter((l) => asKey(lessonPeriod(l.date)) === active).map((l) => [l.id, l.subjectId]),
  );
  for (const id of lessonSubject.values()) offered.add(id);
  const official = marks.filter((p) => asKey(p) === active);
  for (const p of official) offered.add(p.subjectId);
  const scores = new Map<string, number[]>();
  for (const item of data.grades) {
    const subject = lessonSubject.get(item.lessonId);
    if (!subject || item.studentId !== user.id || item.status !== 'graded' || item.grade === null)
      continue;
    const list = scores.get(subject) || [];
    list.push(item.grade);
    scores.set(subject, list);
  }
  const subjects = data.subjects
    .filter((s) => offered.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const display = (v: number | null | undefined) =>
    v == null ? '—' : v.toLocaleString(locale, { maximumFractionDigits: 2 });
  const periodName = (key: string) => {
    const [year, semester] = key.split('-');
    return year + '–' + (Number(year) + 1) + ' · ' + t('Семестр') + ' ' + semester;
  };
  const label = type === 'transcript' ? 'Академический транскрипт' : 'Справка об обучении';
  return (
    <div className="campus-reports documents-workspace">
      <PageHeading title={t('Справки и транскрипт')} />
      <div className="report-controls document-controls">
        <div className="report-tabs" role="group" aria-label={t('Вид документа')}>
          <button aria-pressed={type === 'enrollment'} onClick={() => setType('enrollment')}>
            {t('Справка об обучении')}
          </button>
          <button aria-pressed={type === 'transcript'} onClick={() => setType('transcript')}>
            {t('Транскрипт')}
          </button>
        </div>
        {type === 'transcript' && (
          <select
            aria-label={t('Семестр')}
            value={active}
            onChange={(e) => setSelected(e.target.value)}
          >
            {periods.map((k) => (
              <option key={k} value={k}>
                {periodName(k)}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="button" onClick={() => window.print()}>
          <Icon name="download" className="sm" />
          {t('Печать / PDF')}
        </button>
      </div>
      <article className="record-paper">
        <header>
          <span>Astana International University</span>
          <time dateTime={today}>
            {new Intl.DateTimeFormat(locale, {
              dateStyle: 'long',
              timeZone: 'Asia/Qyzylorda',
            }).format(now)}
          </time>
        </header>
        <h2>{t(label)}</h2>
        {type === 'enrollment' && (
          <p>{t('Подтверждается обучение студента в указанной группе.')}</p>
        )}
        <dl>
          <dt>{t('Студент')}</dt>
          <dd>{user.name}</dd>
          <dt>{t('Группа')}</dt>
          <dd>{group.name}</dd>
          <dt>{t('Курс')}</dt>
          <dd>{group.course}</dd>
          {group.program && (
            <>
              <dt>{t('Код специальности')}</dt>
              <dd>{studyProgramPrefixes[group.program]}</dd>
            </>
          )}
          {group.intakeYear && (
            <>
              <dt>{t('Год поступления')}</dt>
              <dd>{group.intakeYear}</dd>
            </>
          )}
          {group.language && (
            <>
              <dt>{t('Язык обучения')}</dt>
              <dd>{t(group.language === 'kk' ? 'Казахский' : 'Русский')}</dd>
            </>
          )}
        </dl>
        {type === 'transcript' && (
          <>
            <h3>{periodName(active)}</h3>
            <div className="report-table-scroll">
              <table className="report-table">
                <thead>
                  <tr>
                    {['Предмет', 'Текущий средний', 'Экзамен', 'Итоговая оценка'].map((k) => (
                      <th scope="col" key={k}>
                        {t(k)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((s) => {
                    const period = official.find((p) => p.subjectId === s.id),
                      vals = scores.get(s.id) || [];
                    return (
                      <tr key={s.id}>
                        <th scope="row">{s.name}</th>
                        <td>
                          {display(
                            vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
                          )}
                        </td>
                        <td>{display(period?.examScore)}</td>
                        <td>{display(period?.finalGrade)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!subjects.length && <p>{t('Нет данных')}</p>}
            <p className="record-note">
              {t('Шкала 0–100. Прочерк означает, что результат ещё не выставлен.')}
            </p>
          </>
        )}
        <footer>{t('Учебный образец из экспериментальной версии StudyHub.')}</footer>
      </article>
    </div>
  );
}

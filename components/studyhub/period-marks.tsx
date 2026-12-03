'use client';

import { useRef, useState, type FormEvent } from 'react';
import type {
  Bootstrap,
  PeriodMarks,
  PeriodMarksInput,
  SemesterJournalMarks,
  SemesterStage,
  User,
} from '@/lib/studyhub/api-contract';
import { lessonPeriod, campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { downloadCsv } from '@/lib/studyhub/journal-csv';
import { journalStudentName } from '@/lib/studyhub/journal-columns';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field, Modal, Person } from './shared';

const fields = ['rk1', 'r1', 'rk2', 'r2', 'examScore', 'finalGrade'] as const;
const shortLabels = {
  rk1: 'РК1',
  r1: 'Р1',
  rk2: 'РК2',
  r2: 'Р2',
  examScore: 'Экзамен',
  finalGrade: 'Итог',
};
const fullLabels = {
  rk1: 'Рубежный контроль 1',
  r1: 'Рейтинг 1',
  rk2: 'Рубежный контроль 2',
  r2: 'Рейтинг 2',
  examScore: 'Оценка за экзамен',
  finalGrade: 'Итоговая оценка',
};
type Period = Pick<PeriodMarks, 'academicYear' | 'semester'>;
export const periodKey = (p: Period) => p.academicYear + '-' + p.semester;
export const periodLabel = (p: Period, semesterLabel: string) =>
  `${p.academicYear}/${p.academicYear + 1} · ${semesterLabel} ${p.semester}`;

export function journalPeriodOf(value: string | number): Period {
  const { academicYear, semester } = lessonPeriod(
    campusDate(typeof value === 'string' ? Date.parse(value) : value),
  );
  return { academicYear, semester: semester === 1 ? 1 : 2 };
}

export function journalPeriods(
  data: Bootstrap,
  current: Period,
  groupId: string,
  subjectId: string,
) {
  const matches = (item: { groupId: string; subjectId: string }) =>
    item.groupId === groupId && item.subjectId === subjectId;
  const periods = new Map<string, Period>();
  for (const period of [
    current,
    ...data.groupSubjects.filter(matches),
    ...data.periodMarks.filter(matches),
    ...data.lessons
      .filter(matches)
      .flatMap((lesson) => (lesson.date ? [journalPeriodOf(lesson.date)] : [])),
    ...data.assignments.filter(matches).flatMap((assignment) => {
      const due = Date.parse(assignment.dueAt);
      return Number.isFinite(due) ? [journalPeriodOf(due)] : [];
    }),
  ]) {
    periods.set(periodKey(period), period);
  }
  return periods;
}

function PeriodEditor({
  record,
  student,
  subjectName,
  onClose,
}: {
  record: SemesterJournalMarks;
  student: User;
  subjectName: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { mutate, notify } = useStudyHub();
  const phases = ['rk1', 'rk2', 'examScore'] as const;
  const [phase, setPhase] = useState<SemesterStage>(
    () => phases.find((item) => !record.stages[item].reason) ?? 'rk1',
  );
  const [score, setScore] = useState(() => record[phase]?.toString() ?? '');
  const gate = record.stages[phase];
  const messages = {
    waiting: t('Ввод результатов откроется {date}.', { date: gate.opensOn }),
    incomplete: t('Осталось заполнить отметок: {count}.', { count: gate.missing }),
    'no-assessments': t('Для расчёта рейтинга нужна хотя бы одна текущая оценка.'),
    'needs-ratings': t('Сначала заполните оба рубежных контроля.'),
    'not-admitted': t('Для допуска к экзамену нужно не менее 50 баллов рейтинга допуска.'),
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || gate.reason) return;
    const next: PeriodMarksInput = {
      groupId: record.groupId,
      subjectId: record.subjectId,
      studentId: record.studentId,
      academicYear: record.academicYear,
      semester: record.semester,
      version: record.version,
      phase,
      score: score.trim() === '' ? null : Number(score),
    };
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('PUT', '/api/period-marks', next);
      notify(t('Отметка сохранена.'));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить изменения.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal title={t('РК и рейтинги')} onClose={onClose} closeDisabled={busy}>
      <p className="grade-editor-student">{journalStudentName(student)}</p>
      <p className="small muted mb">
        {subjectName} · {periodLabel(record, t('Семестр'))}
      </p>
      <form onSubmit={save} aria-busy={busy}>
        <Field label={t('Этап оценивания')}>
          <select
            value={phase}
            disabled={busy}
            onChange={(event) => {
              const next = phases.find((item) => item === event.target.value);
              if (next) {
                setPhase(next);
                setScore(record[next]?.toString() ?? '');
                setError('');
              }
            }}
          >
            {phases.map((item) => (
              <option key={item} value={item}>
                {t(fullLabels[item])}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t(fullLabels[phase])}>
          <input
            name={phase}
            type="number"
            min={0}
            max={100}
            step="0.01"
            inputMode="decimal"
            disabled={busy || !!gate.reason}
            value={score}
            onChange={(e) => setScore(e.target.value)}
          />
        </Field>
        <p className="small muted" role="status">
          {gate.reason
            ? messages[gate.reason]
            : t('Шкала 0–100. Чтобы снять оценку, очистите поле.')}
        </p>
        {error && (
          <p role="alert" className="form-error">
            {t(error)}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            {t('Отмена')}
          </button>
          <button type="submit" className="button primary" disabled={busy || !!gate.reason}>
            {busy ? t('Сохраняем…') : t('Сохранить')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PeriodJournal({
  groupId,
  subjectId,
  students,
  period,
  byStudent,
}: {
  groupId: string;
  subjectId: string;
  students: User[];
  period: Period;
  byStudent: Map<string, SemesterJournalMarks>;
}) {
  const { data } = useStudyHub();
  const { t } = useI18n();
  const [editor, setEditor] = useState<{ student: User; record: SemesterJournalMarks } | null>(
    null,
  );
  const subjectName = data.subjects.find((s) => s.id === subjectId)?.name ?? '';
  const groupName = data.groups.find((g) => g.id === groupId)?.name ?? '';
  function exportMarks() {
    downloadCsv(`studyhub-period-${periodKey(period)}.csv`, [
      [t('Группа'), groupName],
      [t('Предмет'), subjectName],
      [t('Семестр'), periodLabel(period, t('Семестр'))],
      [t('Студент'), ...fields.map((f) => t(shortLabels[f]))],
      ...students.map((s) => [
        journalStudentName(s),
        ...fields.map((f) => byStudent.get(s.id)?.[f] ?? null),
      ]),
    ]);
  }
  return (
    <section className="card">
      <div className="teacher-journal-head period-journal-head">
        <div>
          <h2>
            {subjectName} · {groupName}
          </h2>
          <p>{t('Рубежный контроль и рейтинг за каждый период семестра.')}</p>
        </div>
        <button
          type="button"
          className="button"
          disabled={!byStudent.size || !students.length}
          onClick={exportMarks}
        >
          {t('Скачать CSV')}
        </button>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('Студент')}</th>
              {fields.map((f) => (
                <th scope="col" key={f} title={t(fullLabels[f])}>
                  {t(shortLabels[f])}
                </th>
              ))}
              <th scope="col">{t('Действие')}</th>
            </tr>
          </thead>
          <tbody>
            {students.map((student) => {
              const record = byStudent.get(student.id);
              return (
                <tr key={student.id}>
                  <td>
                    <Person user={student} />
                  </td>
                  {fields.map((f) => (
                    <td key={f}>{record?.[f] ?? '—'}</td>
                  ))}
                  <td>
                    <button
                      type="button"
                      className="button small"
                      aria-label={t('Изменить: {name}', { name: journalStudentName(student) })}
                      disabled={!record}
                      onClick={() => {
                        if (record) setEditor({ student, record });
                      }}
                    >
                      {t('Изменить')}
                    </button>
                  </td>
                </tr>
              );
            })}
            {!students.length && (
              <tr>
                <td colSpan={fields.length + 2}>{t('Студентов не найдено')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editor && (
        <PeriodEditor {...editor} subjectName={subjectName} onClose={() => setEditor(null)} />
      )}
    </section>
  );
}

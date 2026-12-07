'use client';

import { useRef, useState, type FormEvent } from 'react';
import type {
  Bootstrap,
  PeriodMarks,
  PeriodMarksInput,
  SemesterStage,
  SemesterJournal,
  SemesterJournalMarks,
  User,
} from '@/lib/studyhub/api-contract';
import { lessonPeriod, campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { gradeBand } from '@/lib/studyhub/grade-scale.mjs';
import { downloadCsv } from '@/lib/studyhub/journal-csv';
import { journalDate, journalResultFormatter, journalStudentName } from '@/lib/studyhub/journal-columns';
import { nextSort, sortRows, type SortState } from '@/lib/studyhub/table-sort';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Field, Modal } from './shared';
import { SortHeading } from './sort-heading';
import { GradeRequestLink } from './grade-request-link';
import styles from './student-journal.module.css';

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
  groupIds: string[],
  subjectId: string,
) {
  const matches = (item: { groupId: string; subjectId: string }) =>
    groupIds.includes(item.groupId) && item.subjectId === subjectId;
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

export const resultBlocks = [
  {
    phase: 'rk1',
    title: 'Первый рубеж',
    fields: [
      ['current1', 'Ср. ТК1'],
      ['rk1', 'РК1'],
      ['r1', 'Р1'],
    ],
    editor: 'Рубежный контроль 1',
  },
  {
    phase: 'rk2',
    title: 'Второй рубеж',
    fields: [
      ['current2', 'Ср. ТК2'],
      ['rk2', 'РК2'],
      ['r2', 'Р2'],
    ],
    editor: 'Рубежный контроль 2',
  },
  {
    phase: 'examScore',
    title: 'Сессия',
    fields: [
      ['admissionRating', 'Рейтинг допуска'],
      ['examScore', 'Оценка за экзамен'],
      ['finalGrade', 'Итоговая оценка'],
    ],
    editor: 'Оценка за экзамен',
  },
] as const;

type Block = (typeof resultBlocks)[number];
type Phase = SemesterStage;
type StudentResult = { student: User; marks: SemesterJournalMarks };
type Localize = ReturnType<typeof useI18n>['t'];

function stageMessage(marks: SemesterJournalMarks, phase: Phase, t: Localize) {
  const stage = marks.stages[phase];
  switch (stage.reason) {
    case 'waiting':
      return t('Откроется {date}', { date: journalDate(stage.opensOn, true) });
    case 'incomplete':
      return t('Обязательных отметок осталось: {count}', { count: stage.missing });
    case 'no-assessments':
      return t('Нужна хотя бы одна текущая оценка.');
    case 'needs-ratings':
      return t('Сначала заполните оба рубежных контроля.');
    case 'not-admitted':
      return t('Рейтинг допуска ниже 50.');
    default:
      return phase === 'examScore' && marks.examScore !== null && marks.examScore < 50
        ? t('Экзамен не сдан')
        : '';
  }
}

export function StudentSemesterResults({ marks }: { marks: SemesterJournalMarks }) {
  const { locale, t } = useI18n();
  const formatScore = journalResultFormatter(locale);
  return (
    <div className={styles.results + ' ' + styles.studentResults}>
      {resultBlocks.map((block) => {
        const status = stageMessage(marks, block.phase, t);
        return (
          <section className={styles.resultBlock} data-phase={block.phase} key={block.phase}>
            <h3>{t(block.title)}</h3>
            <dl className={styles.resultScores}>
              {block.fields.map(([field, label]) => (
                <div key={field}>
                  <dt>{t(label)}</dt>
                  <dd>{formatScore(marks[field], field)}</dd>
                </div>
              ))}
              {block.phase === 'examScore' && (
                <div>
                  <dt>{t('Буквенная оценка')}</dt>
                  <dd>{gradeBand(marks.finalGrade)?.letter ?? '—'}</dd>
                </div>
              )}
            </dl>
            {status && (marks[block.phase] === null || block.phase === 'examScore') && (
              <p className={styles.resultStatus}>{status}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function PeriodEditor({
  result,
  block,
  subjectName,
  onClose,
  onReload,
  permissionGranted = false,
}: {
  result: StudentResult;
  block: Block;
  subjectName: string;
  onClose: () => void;
  onReload?: () => void;
  permissionGranted?: boolean;
}) {
  const { t } = useI18n();
  const { mutate, notify } = useStudyHub();
  const { marks, student } = result;
  const blocked = Boolean(marks.stages[block.phase].reason);
  const [draft, setDraft] = useState(marks[block.phase]?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || blocked) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const next: PeriodMarksInput = {
      groupId: marks.groupId,
      subjectId: marks.subjectId,
      studentId: marks.studentId,
      academicYear: marks.academicYear,
      semester: marks.semester,
      version: marks.version,
      phase: block.phase,
      score: draft.trim() === '' ? null : Number(draft),
    };
    try {
      await mutate('PUT', '/api/period-marks', next);
      onReload?.();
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
    <Modal title={t(block.editor)} onClose={onClose} closeDisabled={busy}>
      <p className="grade-editor-student">{journalStudentName(student)}</p>
      <p className="small muted mb">
        {subjectName} · {periodLabel(marks, t('Семестр'))}
      </p>
      <form onSubmit={save} aria-busy={busy}>
        {!permissionGranted && (
          <GradeRequestLink
            date={marks.stages[block.phase].opensOn}
            studentId={student.id}
            group={marks.groupId}
            subject={marks.subjectId}
            year={marks.academicYear}
            semester={marks.semester}
            phase={block.phase}
          />
        )}
        <Field label={t(block.editor)}>
          <input
            autoFocus
            name={block.phase}
            type="number"
            min={0}
            max={100}
            step="0.01"
            inputMode="decimal"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={busy || blocked}
          />
        </Field>
        <p className="small muted" role="status">
          {blocked
            ? stageMessage(marks, block.phase, t)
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
          <button type="submit" className="button primary" disabled={busy || blocked}>
            {busy ? t('Сохраняем…') : t('Сохранить')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PeriodJournal({
  groupName,
  subgroup,
  subjectId,
  students,
  journal,
  period,
  retry,
}: {
  groupName: string;
  subgroup: number;
  subjectId: string;
  students: User[];
  journal: SemesterJournal;
  period: Period;
  retry: () => void;
}) {
  const { data } = useStudyHub();
  const { locale, t } = useI18n();
  const formatScore = journalResultFormatter(locale);
  const [sort, setSort] = useState<SortState>({ key: 'name', direction: 'asc' });
  const [editor, setEditor] = useState<{ result: StudentResult; block: Block } | null>(null);
  const byStudent = new Map(journal.students.map((row) => [row.studentId, row.marks]));
  const results = students.flatMap((student) => {
    const marks = byStudent.get(student.id);
    return marks ? [{ student, marks }] : [];
  });
  const subjectName = data.subjects.find((s) => s.id === subjectId)?.name ?? '';
  const sorted = sortRows(
    results,
    sort,
    ({ student, marks }, field) => {
      if (field === 'name') return journalStudentName(student);
      for (const block of resultBlocks) {
        for (const [key] of block.fields) if (field === key) return marks[key];
      }
      return null;
    },
    locale,
  );
  function exportMarks() {
    const fields = resultBlocks.flatMap((block) => [...block.fields]);
    const suffix = subgroup ? '-subgroup-' + subgroup : '';
    downloadCsv('studyhub-period-' + periodKey(period) + suffix + '.csv', [
      [t('Группа'), groupName],
      ...(subgroup ? [[t('Подгруппа'), subgroup]] : []),
      [t('Предмет'), subjectName],
      [t('Семестр'), periodLabel(period, t('Семестр'))],
      [t('Студент'), ...fields.map(([, label]) => t(label))],
      ...sorted.map(({ student, marks }) => [
        journalStudentName(student),
        ...fields.map(([field]) => marks[field]),
      ]),
    ]);
  }
  return (
    <div className={styles.results}>
      <div className={styles.header}>
        <div className={styles.resultTitle}>
          <h2>{subjectName}</h2>
          <p>
            {groupName}
            {subgroup > 0 && ' · ' + t('Подгруппа') + ' ' + subgroup}
          </p>
        </div>
        <button type="button" className="button" disabled={!results.length} onClick={exportMarks}>
          {t('Скачать CSV')}
        </button>
      </div>
      {!sorted.length && <p role="status">{t('Студентов не найдено')}</p>}
      {sorted.length > 0 &&
        resultBlocks.map((block) => (
          <section key={block.phase} className={styles.resultBlock} data-phase={block.phase}>
            <h3>{t(block.title)}</h3>
            <div className="table-wrap">
              <table className={styles.resultTable + ' data-table'}>
                <thead>
                  <tr>
                    <SortHeading
                      column="name"
                      label={t('Студент')}
                      sort={sort}
                      onSort={(key) => setSort(nextSort(sort, key))}
                    />
                    {block.fields.map(([field, label]) => (
                      <SortHeading
                        key={field}
                        column={field}
                        label={t(label)}
                        sort={sort}
                        onSort={(key) => setSort(nextSort(sort, key))}
                      />
                    ))}
                    <th scope="col">{t('Действие')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((result) => {
                    const { student, marks } = result;
                    const status = stageMessage(marks, block.phase, t);
                    return (
                      <tr key={student.id}>
                        <th scope="row">{journalStudentName(student)}</th>
                        {block.fields.map(([field]) => (
                          <td key={field}>{formatScore(marks[field], field)}</td>
                        ))}
                        <td>
                          {marks.stages[block.phase].reason ? (
                            <span className="small muted">{status}</span>
                          ) : (
                            <button
                              type="button"
                              className="button small"
                              aria-label={[t(block.editor), journalStudentName(student)].join(
                                ' · ',
                              )}
                              aria-haspopup="dialog"
                              onClick={() => setEditor({ result, block })}
                            >
                              {t(marks[block.phase] == null ? 'Выставить' : 'Изменить')}
                            </button>
                          )}
                          {!marks.stages[block.phase].reason && status && (
                            <p className="small muted">{status}</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      {editor && (
        <PeriodEditor
          {...editor}
          subjectName={subjectName}
          onClose={() => setEditor(null)}
          onReload={retry}
        />
      )}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { SearchSelect } from './search-select';
import { SortHeading } from './sort-heading';
import { sortRows, nextSort, type SortState } from '@/lib/studyhub/table-sort';
import { useState, type FormEvent } from 'react';
import type { Assignment, Bootstrap, Submission, User } from '@/lib/studyhub/api-contract';
import { allowedSubmissionExtensions, maxSubmissionBytes } from '@/lib/studyhub/api-contract';
import {
  deadlineFilters,
  deadlineFlag,
  deadlineLabels,
  matchesDeadline,
  type DeadlineFilter,
} from '@/lib/studyhub/deadlines';
import {
  average,
  dateKey,
  formatDate,
  formatTime,
  gradeLabel,
  numericGrade,
  lessonStatus,
  lessonSchedule,
  lessonDay,
  lessonSortKey,
  lessonKindLabel,
  roles,
  statusNames,
} from '@/lib/studyhub/client-utils';
import { ApiError, useStudyHub } from './context';
import { useI18n } from './preferences';
import { Badge, EmptyState, Field, Icon, Modal, PageHeading } from './shared';
import { AnnouncementsPanel } from './publication-panels';
import { useBrowserStorage } from './use-browser-storage';
import { StorageFeedback } from './storage-feedback';
import { readUserName, UserNameFields } from './user-name-fields';
import { StudentJournal } from './student-journal';
import todayStyles from './today.module.css';
import {
  defaultTaskFilters,
  isStudentTaskFilters,
  normalizeTaskFilters,
  studentFilterLabels,
  taskStatuses,
  type StudentTaskFilters,
} from '@/lib/studyhub/student-task-filters';

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Не удалось выполнить действие. Попробуйте ещё раз.';
const assignmentStatus = (submission?: Submission) => submission?.status ?? 'missing';

function AssignmentCards({
  assignments,
  onOpen,
}: {
  assignments: Assignment[];
  onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const deadlineText = deadlineLabels[locale];
  if (!assignments.length)
    return (
      <EmptyState
        title={t('Заданий пока нет')}
        description={t('Новые задания появятся после публикации преподавателем.')}
      />
    );
  return (
    <div className="assignment-grid">
      {assignments.map((assignment) => {
        const submission = data.submissions.find(
          (item) => item.assignmentId === assignment.id && item.studentId === user?.id,
        );
        const flag = deadlineFlag(assignment.dueAt, assignmentStatus(submission), now);
        return (
          <button
            type="button"
            className="card assignment-card"
            key={assignment.id}
            onClick={() => onOpen(assignment.id)}
          >
            <div className="flex between">
              <Badge
                kind={
                  submission?.status === 'revision'
                    ? 'amber'
                    : submission?.status === 'reviewed'
                      ? ''
                      : 'neutral'
                }
              >
                {t(statusNames[assignmentStatus(submission)])}
              </Badge>
              <small>
                {data.subjects.find((subject) => subject.id === assignment.subjectId)?.name}
              </small>
            </div>
            <h3>{assignment.title}</h3>
            <p>{t(lessonKindLabel(assignment.type))}</p>
            {flag && (
              <Badge kind={flag === 'overdue' ? 'red' : 'amber'}>{deadlineText[flag]}</Badge>
            )}
            <footer>
              {submission?.status === 'reviewed'
                ? t('Оценка {value0} из 100', { value0: String(submission.grade ?? '—') })
                : t('До {value0}, {value1}', {
                    value0: String(formatDate(assignment.dueAt, locale)),
                    value1: String(formatTime(assignment.dueAt)),
                  })}
              <Icon name="arrow" className="sm" />
            </footer>
          </button>
        );
      })}
    </div>
  );
}

function AssignmentDialog({
  assignment,
  onClose,
}: {
  assignment: Assignment;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { data, user, mutate, downloadFile, notify } = useStudyHub();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileKey, setFileKey] = useState(0);
  const submission = data.submissions.find(
    (item) => item.assignmentId === assignment.id && item.studentId === user?.id,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const formData = new FormData(event.currentTarget);
    const file = formData.get('file');
    if (!(file instanceof File) || !file.size) {
      setError('Выберите непустой файл.');
      return;
    }
    if (file.size > maxSubmissionBytes) {
      setError('Файл больше 3 МБ.');
      return;
    }
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!allowedSubmissionExtensions.some((allowed) => allowed === extension)) {
      setError('Этот формат не поддерживается.');
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      await mutate(
        'POST',
        `/api/assignments/${encodeURIComponent(assignment.id)}/submission`,
        body,
      );
      setFileKey((value) => value + 1);
      notify(t('Работа отправлена.'));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={assignment.title} onClose={onClose}>
      <Badge kind={submission?.status === 'revision' ? 'amber' : ''}>
        {t(statusNames[assignmentStatus(submission)])}
      </Badge>
      <p className="muted mt">
        {data.subjects.find((item) => item.id === assignment.subjectId)?.name} ·{' '}
        {data.groups.find((item) => item.id === assignment.groupId)?.name}
      </p>
      <p className="mt">
        {t('Срок:')} {formatDate(assignment.dueAt, locale)}, {formatTime(assignment.dueAt)}
      </p>
      <section className="drawer-section">
        <h3>{t('Что нужно сделать')}</h3>
        <p className="preserve-lines">{assignment.description}</p>
        {assignment.steps.length > 0 && (
          <ol>
            {assignment.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        )}
      </section>
      {submission && (
        <section className="drawer-section">
          <h3>{t('Отправленная работа')}</h3>
          <button
            type="button"
            className="button"
            onClick={() =>
              void downloadFile(submission.file.id, submission.file.name).catch((failure) =>
                notify(t(messageOf(failure))),
              )
            }
          >
            <Icon name="file" className="sm" />
            {submission.file.name}
          </button>
          <p className="muted small mt">
            {formatDate(submission.submittedAt, locale)}, {formatTime(submission.submittedAt)}
          </p>
        </section>
      )}
      {submission && ['reviewed', 'revision'].includes(submission.status) && (
        <section className="feedback drawer-section">
          <div className="flex between">
            <h3>{t('Обратная связь')}</h3>
            {submission.grade !== null && <span className="grade">{submission.grade}</span>}
          </div>
          <p className="preserve-lines">{submission.comment || t('Без комментария')}</p>
        </section>
      )}
      {submission?.status !== 'reviewed' && (
        <form onSubmit={submit} aria-busy={busy}>
          <Field label={submission ? t('Заменить файл') : t('Ваша работа')}>
            <input
              key={fileKey}
              type="file"
              name="file"
              accept={allowedSubmissionExtensions.map((extension) => `.${extension}`).join(',')}
              required
              disabled={busy}
              aria-describedby="submission-file-hint submission-file-error"
            />
          </Field>
          <p id="submission-file-hint" className="small muted">
            {t('PDF, DOCX, ZIP, SQL, TXT или изображение · до 3 МБ')}{' '}
          </p>
          <p id="submission-file-error" className="form-error error-text" role="alert">
            {t(error)}
          </p>
          <button className="button primary full mt" type="submit" disabled={busy}>
            {busy ? t('Отправляем…') : submission ? t('Отправить повторно') : t('Сдать работу')}
          </button>
        </form>
      )}
    </Modal>
  );
}

export function StudentToday() {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const today = dateKey(new Date(now));
  const lessons = data.lessons
    .filter((lesson) => !lesson.archivedAt)
    .filter(
      (lesson) =>
        lesson.groupId === user?.groupId &&
        lessonDay(lesson) === today &&
        lesson.status !== 'cancelled',
    )
    .sort((a, b) => lessonSortKey(a, data.lessons).localeCompare(lessonSortKey(b, data.lessons)));
  const tasks = data.assignments
    .filter(
      (assignment) =>
        assignment.groupId === user?.groupId &&
        !['submitted', 'reviewed'].includes(
          assignmentStatus(
            data.submissions.find(
              (submission) =>
                submission.assignmentId === assignment.id && submission.studentId === user?.id,
            ),
          ),
        ),
    )
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const selected = data.assignments.find((assignment) => assignment.id === selectedId);
  return (
    <>
      <PageHeading
        title={t('С возвращением, {value0}!', {
          value0: user?.givenName || user?.name.split(' ')[0] || t('студент'),
        })}
        description={formatDate(today, locale)}
      />
      <dl className={todayStyles.facts}>
        {[
          [lessons.length, t('Занятий сегодня')],
          [tasks.length, t('Заданий к выполнению')],
          [data.subjects.length, t('Учебных предметов')],
        ].map(([count, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <div className={todayStyles.layout}>
        <div className={todayStyles.main}>
          <section className={todayStyles.agenda}>
            <div className={todayStyles.sectionHead}>
              <h2>{t('Сегодня на парах')}</h2>
              <Link href="/schedule" className="button small">
                {t('Всё расписание')}{' '}
              </Link>
            </div>
            {lessons.length ? (
              <div className={todayStyles.agendaRows}>
                {lessons.map((lesson) => {
                  const schedule = lessonSchedule(lesson, data.lessons);
                  const status = lessonStatus(lesson, now);
                  return (
                    <div
                      key={lesson.id}
                      className={todayStyles.agendaRow}
                      data-current={status === 'current' || undefined}
                    >
                      <div className="lesson-time">
                        {lesson.kind === 'srsp' ? t('СРСП') : formatTime(schedule.startsAt)}
                        {lesson.kind === 'srsp' && <small>{formatTime(schedule.startsAt)}</small>}
                        {schedule.endsAt && <small>{formatTime(schedule.endsAt)}</small>}
                      </div>
                      <div className={todayStyles.agendaSubject}>
                        <strong>
                          {data.subjects.find((item) => item.id === lesson.subjectId)?.name}
                        </strong>
                        <p className={todayStyles.metadata}>
                          <span>{t(lessonKindLabel(lesson.kind))}</span>
                          <span>
                            {data.users.find((item) => item.id === lesson.teacherId)?.name}
                          </span>
                        </p>
                        <small className={todayStyles.metadata}>
                          <span>
                            {data.groups.find((item) => item.id === lesson.groupId)?.name}
                          </span>
                          {schedule.roomId && (
                            <span>
                              {t('Аудитория')}{' '}
                              {data.rooms.find((item) => item.id === schedule.roomId)?.name}
                            </span>
                          )}
                        </small>
                      </div>
                      <Badge kind={status === 'current' ? '' : 'neutral'}>
                        {t(statusNames[status])}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={todayStyles.emptyAgenda}>
                <EmptyState
                  title={t('На сегодня занятий нет')}
                  description={t('Опубликованные занятия можно посмотреть в расписании.')}
                />
              </div>
            )}
          </section>
          <section className={todayStyles.relatedCards}>
            <div className={todayStyles.sectionHead}>
              <h2>{t('Ближайшие задания')}</h2>
              <Link href="/tasks" className="button small">
                {t('Все задания')}{' '}
              </Link>
            </div>
            <AssignmentCards assignments={tasks.slice(0, 3)} onOpen={setSelectedId} />
          </section>
        </div>
        <aside className={todayStyles.rail}>
          <AnnouncementsPanel />
        </aside>
      </div>
      {selected && (
        <AssignmentDialog
          key={selected.id}
          assignment={selected}
          onClose={() => setSelectedId(null)}
        />
      )}
    </>
  );
}

export function TasksPage() {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const [filterResetKey, setFilterResetKey] = useState(0);
  const stored = useBrowserStorage({
    userId: user?.id,
    area: 'filters',
    entityId: 'tasks',
    fallback: defaultTaskFilters,
    validate: isStudentTaskFilters,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const labels = studentFilterLabels[locale];
  const deadlineText = deadlineLabels[locale];
  const submissions = new Map(
    data.submissions
      .filter((item) => item.studentId === user?.id)
      .map((item) => [item.assignmentId, item]),
  );
  const ownAssignments = data.assignments.filter((item) => item.groupId === user?.groupId);
  const filters = normalizeTaskFilters(stored.value, ownAssignments);
  const { status, query, deadline, subjectId, type } = filters;
  function changeFilters(patch: Partial<StudentTaskFilters>) {
    stored.setValue({ ...filters, ...patch });
  }
  const subjects = data.subjects.filter((subject) =>
    ownAssignments.some((item) => item.subjectId === subject.id),
  );
  const types = [...new Set(ownAssignments.map((item) => item.type))];
  const overdueCount = ownAssignments.filter((item) =>
    matchesDeadline(item.dueAt, assignmentStatus(submissions.get(item.id)), 'overdue', now),
  ).length;
  const assignments = ownAssignments
    .filter((item) => {
      const workStatus = assignmentStatus(submissions.get(item.id));
      return (
        (status === 'all' || workStatus === status) &&
        (!subjectId || item.subjectId === subjectId) &&
        (!type || item.type === type) &&
        item.title.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale)) &&
        matchesDeadline(item.dueAt, workStatus, deadline, now)
      );
    })
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const selected = ownAssignments.find((item) => item.id === selectedId);
  const filtering = Boolean(
    query.trim() || status !== 'all' || deadline !== 'all' || subjectId || type,
  );
  return (
    <>
      <PageHeading
        title={t('Мои задания')}
        description={t('От первого шага до обратной связи преподавателя.')}
      />
      <div className="control-panel">
        <div className="tabs" role="group" aria-label={t('Статус задания')}>
          {taskStatuses.map((item) => (
            <button
              type="button"
              key={item}
              className={item === status ? 'active' : ''}
              aria-pressed={item === status}
              disabled={!stored.ready}
              onClick={() => changeFilters({ status: item })}
            >
              {item === 'all' ? t('Все') : t(statusNames[item])}
            </button>
          ))}
        </div>
        <div className="control-grid">
          <Field label={t('Поиск задания')}>
            <input
              type="search"
              value={query}
              maxLength={500}
              disabled={!stored.ready}
              onChange={(event) => changeFilters({ query: event.target.value })}
              placeholder={t('Найти задание…')}
            />
          </Field>
          <SearchSelect
            label={labels.subject}
            options={subjects}
            placeholder={labels.allSubjects}
            value={subjectId}
            resetKey={filterResetKey}
            disabled={!stored.ready}
            onChange={(value) => changeFilters({ subjectId: value })}
          />
          <Field label={labels.type}>
            <select
              value={type}
              disabled={!stored.ready}
              onChange={(event) => changeFilters({ type: event.target.value })}
            >
              <option value="">{labels.allTypes}</option>
              {types.map((item) => (
                <option key={item} value={item}>
                  {t(lessonKindLabel(item))}
                </option>
              ))}
            </select>
          </Field>
          <Field label={deadlineText.title}>
            <select
              value={deadline}
              disabled={!stored.ready}
              onChange={(event) =>
                changeFilters({ deadline: event.target.value as DeadlineFilter })
              }
            >
              {deadlineFilters.map((item) => (
                <option key={item} value={item}>
                  {deadlineText[item]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="control-actions">
          <button
            className="button"
            type="button"
            disabled={!stored.ready}
            onClick={() => {
              stored.reset();
              setFilterResetKey((key) => key + 1);
            }}
          >
            {labels.reset}
          </button>
          <p className="control-status" role="status">
            {labels.results}: {assignments.length} · {deadlineText.count}: {overdueCount}
          </p>
        </div>
        <StorageFeedback status={stored.status} />
      </div>
      {assignments.length ? (
        <AssignmentCards assignments={assignments} onOpen={setSelectedId} />
      ) : (
        <EmptyState
          title={filtering ? t('Задания не найдены') : t('Заданий пока нет')}
          description={
            filtering ? labels.empty : t('Новые задания появятся после публикации преподавателем.')
          }
        />
      )}
      {selected && (
        <AssignmentDialog
          key={selected.id}
          assignment={selected}
          onClose={() => setSelectedId(null)}
        />
      )}
    </>
  );
}

function subjectGrades(data: Bootstrap, studentId: string | undefined, subjectId: string) {
  const lessonGrades = data.grades.flatMap((grade) => {
    const lesson = data.lessons.find(
      (item) => item.id === grade.lessonId && item.subjectId === subjectId,
    );
    return lesson && grade.studentId === studentId && grade.status !== 'unmarked'
      ? [
          {
            id: `lesson-${lesson.id}`,
            source: 'lesson' as const,
            title: lessonKindLabel(lesson.kind),
            date: lesson.startsAt || lesson.date,
            grade: numericGrade(grade),
            label: String(gradeLabel(grade)),
            comment: '',
          },
        ]
      : [];
  });
  const workGrades = data.submissions.flatMap((submission) => {
    const assignment = data.assignments.find(
      (item) => item.id === submission.assignmentId && item.subjectId === subjectId,
    );
    return assignment &&
      submission.studentId === studentId &&
      submission.status === 'reviewed' &&
      submission.grade !== null
      ? [
          {
            id: `work-${submission.id}`,
            source: 'work' as const,
            title: assignment.title,
            date: submission.submittedAt,
            grade: submission.grade,
            label: String(submission.grade),
            comment: submission.comment,
          },
        ]
      : [];
  });
  return [...lessonGrades, ...workGrades].sort((a, b) => b.date.localeCompare(a.date));
}

export function SubjectsPage() {
  const { t, locale } = useI18n();
  const { data, user, downloadFile, notify } = useStudyHub();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'journal' | 'grades' | 'materials'>('journal');
  const [sort, setSort] = useState<SortState>({ key: 'date', direction: 'desc' });
  const subject = data.subjects.find((item) => item.id === selectedId);
  if (!subject)
    return (
      <>
        <PageHeading title={t('Мои предметы')} description={t('Оценки и учебные материалы.')} />
        {data.subjects.length ? (
          <div className="subject-grid">
            {data.subjects.map((item) => {
              const score = average(
                subjectGrades(data, user?.id, item.id).map((grade) => grade.grade),
              );
              return (
                <button
                  type="button"
                  className="card subject-card"
                  key={item.id}
                  onClick={() => {
                    setSelectedId(item.id);
                    setTab('journal');
                  }}
                >
                  <span className="subject-icon">
                    <Icon name="book" />
                  </span>
                  <h3>{item.name}</h3>
                  <p>
                    {t('Средний балл:')}{' '}
                    {score === null
                      ? '—'
                      : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(score)}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title={t('Предметов пока нет')}
            description={t('Они появятся после назначения вашей группе.')}
          />
        )}
      </>
    );
  const grades =
    tab === 'grades'
      ? sortRows(
          subjectGrades(data, user?.id, subject.id).map((row) => ({
            ...row,
            title: row.source === 'lesson' ? t(row.title) : row.title,
          })),
          sort,
          (row, key) => {
            if (key === 'date') return Date.parse(row.date);
            if (key === 'grade') return row.grade;
            return key === 'comment' ? row.comment : row.title;
          },
          locale,
        )
      : [];
  const materials = data.materials.filter((item) => item.subjectId === subject.id);
  return (
    <>
      <button type="button" className="button text-link mb" onClick={() => setSelectedId(null)}>
        <Icon name="left" className="sm" />
        {t('Все предметы')}{' '}
      </button>
      <PageHeading title={subject.name} />
      <div className="tabs mb" role="group" aria-label={t('Раздел предмета')}>
        {(
          [
            ['journal', t('Журнал')],
            ['grades', t('Список оценок')],
            ['materials', t('Материалы')],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            className={tab === value ? 'active' : ''}
            aria-pressed={tab === value}
            key={value}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'journal' && <StudentJournal key={subject.id} subjectId={subject.id} />}
      {tab === 'grades' &&
        (grades.length ? (
          <div className="card table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <SortHeading
                    label={t('Дата')}
                    column="date"
                    sort={sort}
                    onSort={(key) => setSort(nextSort(sort, key))}
                  />
                  <SortHeading
                    label={t('Работа / занятие')}
                    column="title"
                    sort={sort}
                    onSort={(key) => setSort(nextSort(sort, key))}
                  />
                  <SortHeading
                    label={t('Оценка')}
                    column="grade"
                    sort={sort}
                    onSort={(key) => setSort(nextSort(sort, key))}
                  />
                  <SortHeading
                    label={t('Комментарий')}
                    column="comment"
                    sort={sort}
                    onSort={(key) => setSort(nextSort(sort, key))}
                  />
                </tr>
              </thead>
              <tbody>
                {grades.map((grade) => (
                  <tr key={grade.id}>
                    <td>{formatDate(grade.date, locale)}</td>
                    <td>{grade.title}</td>
                    <td>
                      <span className="grade">{t(grade.label)}</span>
                    </td>
                    <td className="preserve-lines">{grade.comment || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={t('Оценок за занятия и задания пока нет')}
            description={t('Они появятся после проверки преподавателем.')}
          />
        ))}
      {tab === 'materials' &&
        (materials.length ? (
          <div className="stack">
            {materials.map((material) => (
              <button
                className="button"
                type="button"
                key={material.id}
                onClick={() =>
                  void downloadFile(material.fileId, material.title).catch((failure) =>
                    notify(t(messageOf(failure))),
                  )
                }
              >
                <Icon name="file" />
                {material.title}
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            title={t('Материалов пока нет')}
            description={t('Преподаватель добавит их к этому предмету.')}
          />
        ))}
    </>
  );
}

function ProfileForm({ user }: { user: User }) {
  const { t } = useI18n();
  const { data, mutate, notify, accountEmail } = useStudyHub();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nameErrors, setNameErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = readUserName(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    setNameErrors({});
    try {
      await mutate('PATCH', '/api/profile', { ...name, version: user.version });
      notify(t('Профиль сохранён.'));
    } catch (failure) {
      setError(messageOf(failure));
      if (failure instanceof ApiError) setNameErrors(failure.fields);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card card-pad profile-form" aria-busy={busy}>
      <UserNameFields user={user} errors={nameErrors} disabled={busy} />
      <Field label={t('Электронная почта')}>
        <input type="email" value={accountEmail ?? user.email} disabled />
      </Field>
      <p className="muted">
        {t(roles[user.role])}
        {user.groupId
          ? ` · ${data.groups.find((item) => item.id === user.groupId)?.name || t('Группа не указана')}`
          : ''}
      </p>
      <p className="form-error error-text" role="alert">
        {t(error)}
      </p>
      <button className="button primary mt" type="submit" disabled={busy}>
        {busy ? t('Сохраняем…') : t('Сохранить')}
      </button>
    </form>
  );
}

export function ProfilePage() {
  const { t } = useI18n();
  const { user } = useStudyHub();
  return (
    <>
      <PageHeading title={t('Мой профиль')} description={t('Данные вашего аккаунта.')} />
      {user && <ProfileForm key={`${user.id}-${user.version}`} user={user} />}
    </>
  );
}

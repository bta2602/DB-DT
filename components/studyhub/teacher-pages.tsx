'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  Assignment,
  Grade,
  GradeStatus,
  Bootstrap,
  Lesson,
  StoredFile,
  Submission,
  User,
} from '@/lib/studyhub/api-contract';
import {
  average,
  dateKey,
  formatDate,
  formatTime,
  gradeLabel,
  numericGrade,
  lessonStatus,
  lessonDay,
  lessonSortKey,
  lessonKindLabel,
  lessonSchedule,
} from '@/lib/studyhub/client-utils';
import { downloadCsv } from '@/lib/studyhub/journal-csv';
import { formLessonKind, subjectsForDate, teachersForSubject } from '@/lib/studyhub/lesson-form';
import { lessonFormLabels } from '@/lib/studyhub/lesson-form-labels';
import { LessonTypeButtons } from './lesson-editor';
import { deadlineFilters, deadlineLabels, type DeadlineFilter } from '@/lib/studyhub/deadlines';
import {
  academicTypeLabel,
  emptyJournalFilters,
  emptyTeacherFilters,
  isJournalFilters,
  isTeacherTaskFilters,
  teacherDeadlineMatches,
  teacherUi,
  type TeacherTaskFilters,
} from '@/lib/studyhub/teacher-filters';
import { ApiError, useStudyHub } from './context';
import { useI18n } from './preferences';
import { useTeacherDrafts, type ReviewDraft } from './teacher-context';
import { AnnouncementsPanel, MaterialsPanel } from './publication-panels';
import { Badge, EmptyState, Field, Icon, Modal, PageHeading, Person } from './shared';
import { useBrowserStorage, type BrowserStorageStatus } from './use-browser-storage';
import { StorageFeedback } from './storage-feedback';
import { SearchSelect } from './search-select';
import { lessonToolsLabels } from '@/lib/studyhub/lesson-tools-labels';
import { nextSort, sortRows, type SortState } from '@/lib/studyhub/table-sort';
import { useSemesterJournal } from './use-semester-journal';
import { SortHeading } from './sort-heading';
import {
  journalPeriodOf,
  journalPeriods,
  periodKey,
  periodLabel,
  PeriodJournal,
} from './period-marks';
import { reviewedJournalTarget, reviewJournalHref } from '@/lib/studyhub/review-journal';
import { assessmentKind, recognizedAssessmentKind } from '@/lib/studyhub/assessment-kind.mjs';
import {
  journalColumns,
  journalDate,
  journalModeLabels,
  journalModes,
  journalStudentName,
  type JournalMode,
} from '@/lib/studyhub/journal-columns';

const workLabels = {
  submitted: 'На проверке',
  reviewed: 'Проверено',
  revision: 'На доработке',
  missing: 'Не сдано',
};
type WorkStatus = keyof typeof workLabels;
const journalWorkLabels = {
  ...workLabels,
  submitted: 'Сдано, ожидает проверки',
  reviewed: 'Сдано и проверено',
};

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Не удалось сохранить изменения. Повторите попытку.';
const title = (items: { id: string; name: string }[], id?: string | null) =>
  items.find((item) => item.id === id)?.name || '—';
const encoded = encodeURIComponent;
function teacherScope(data: Bootstrap, user: User | null) {
  const pairs = data.teachingAssignments.filter((pair) => pair.teacherId === user?.id);
  const owns = (item: { teacherId: string; groupId: string; subjectId: string }) =>
    item.teacherId === user?.id &&
    pairs.some((pair) => pair.groupId === item.groupId && pair.subjectId === item.subjectId);
  const groups = data.groups.filter((group) => pairs.some((pair) => pair.groupId === group.id));
  const historyLessons = data.lessons.filter(owns);
  const lessons = historyLessons.filter(
    (lesson) => !lesson.archivedAt && lesson.status !== 'cancelled',
  );
  const assignments = data.assignments.filter(owns);
  const roster = (groupId: string) =>
    data.users.filter((student) => student.role === 'student' && student.groupId === groupId);
  const subjects = (groupId: string) =>
    data.subjects.filter((subject) =>
      pairs.some((pair) => pair.groupId === groupId && pair.subjectId === subject.id),
    );
  const records = assignments.flatMap((assignment) =>
    roster(assignment.groupId).map((student) => ({
      assignment,
      student,
      work: data.submissions.find(
        (work) => work.assignmentId === assignment.id && work.studentId === student.id,
      ),
    })),
  );
  return { pairs, groups, lessons, historyLessons, assignments, roster, subjects, records };
}

type TeacherScope = ReturnType<typeof teacherScope>;
const defaultReviewFilters: TeacherTaskFilters = { ...emptyTeacherFilters, status: 'submitted' };
function useTeacherTaskFilters(
  scope: TeacherScope,
  entityId = 'tasks',
  fallback = emptyTeacherFilters,
) {
  const { user } = useStudyHub();
  const [resetKey, setResetKey] = useState(0);
  const storage = useBrowserStorage({
    userId: user?.id,
    area: 'filters',
    entityId,
    fallback,
    validate: isTeacherTaskFilters,
  });
  const groupId = scope.groups.some((group) => group.id === storage.value.groupId)
    ? storage.value.groupId
    : '';
  const subjects = groupId
    ? scope.subjects(groupId)
    : scope.groups.flatMap((group) => scope.subjects(group.id));
  const subjectId = subjects.some((subject) => subject.id === storage.value.subjectId)
    ? storage.value.subjectId
    : '';
  const available =
    entityId === 'overview'
      ? scope.lessons.map((item) => item.kind)
      : scope.assignments.map((item) => item.type);
  const savedType =
    entityId === 'overview' || !storage.value.type
      ? storage.value.type
      : recognizedAssessmentKind(storage.value.type) || '';
  const type = available.includes(savedType) ? savedType : '';
  const assignmentId = scope.assignments.some(
    (assignment) =>
      assignment.id === storage.value.assignmentId &&
      (!groupId || assignment.groupId === groupId) &&
      (!subjectId || assignment.subjectId === subjectId) &&
      (!type || assignment.type === type),
  )
    ? storage.value.assignmentId
    : '';
  const filters = { ...storage.value, groupId, subjectId, type, assignmentId };
  return {
    ...storage,
    filters,
    resetKey,
    reset: () => {
      storage.reset();
      setResetKey((key) => key + 1);
    },
    update: (next: Partial<TeacherTaskFilters>) => storage.setValue({ ...filters, ...next }),
  };
}

function TeacherFilterPanel({
  children,
  className = '',
  ready,
  status,
  count,
  onReset,
}: {
  children: ReactNode;
  className?: string;
  ready: boolean;
  status: BrowserStorageStatus;
  count: number;
  onReset: () => void;
}) {
  const { locale } = useI18n();
  const labels = teacherUi[locale];
  const title = { ru: 'Фильтры', kk: 'Сүзгілер', en: 'Filters' }[locale];
  return (
    <section className={`control-panel ${className}`.trim()}>
      <fieldset className="control-grid" aria-label={title} disabled={!ready}>
        {children}
      </fieldset>
      <div className="control-actions">
        <p className="control-status" role="status">
          {labels.results}: {count}
        </p>
        <button type="button" className="button small" disabled={!ready} onClick={onReset}>
          {labels.reset}
        </button>
      </div>
      <StorageFeedback status={status} />
    </section>
  );
}

function TeacherFilterFields({
  afterSubject,
  scope,
  filters,
  update,
  kinds,
  resetKey,
  taskFields = true,
}: {
  afterSubject?: ReactNode;
  scope: TeacherScope;
  filters: TeacherTaskFilters;
  update: (next: Partial<TeacherTaskFilters>) => void;
  kinds: string[];
  resetKey: number;
  taskFields?: boolean;
}) {
  const { t, locale } = useI18n();
  const labels = teacherUi[locale];
  const subjects = [
    ...new Map(
      (filters.groupId
        ? scope.subjects(filters.groupId)
        : scope.groups.flatMap((group) => scope.subjects(group.id))
      ).map((subject) => [subject.id, subject]),
    ).values(),
  ];
  return (
    <>
      <SearchSelect
        label={t('Группа')}
        resetKey={resetKey}
        value={filters.groupId}
        options={scope.groups}
        placeholder={t('Все мои группы')}
        onChange={(value) => update({ groupId: value, subjectId: '', type: '', assignmentId: '' })}
      />
      <SearchSelect
        label={t('Предмет')}
        resetKey={resetKey}
        value={filters.subjectId}
        options={subjects}
        placeholder={labels.allSubjects}
        onChange={(value) => update({ subjectId: value, type: '', assignmentId: '' })}
      />
      {afterSubject}
      <Field label={t('Тип')}>
        <select
          value={filters.type}
          onChange={(event) => update({ type: event.target.value, assignmentId: '' })}
        >
          <option value="">{labels.allTypes}</option>
          {[...new Set(kinds)].map((kind) => (
            <option key={kind} value={kind}>
              {t(academicTypeLabel(kind, locale))}
            </option>
          ))}
        </select>
      </Field>
      {taskFields && (
        <>
          <Field label={t('Статус')}>
            <select
              value={filters.status}
              onChange={(event) =>
                update({ status: event.target.value as TeacherTaskFilters['status'] })
              }
            >
              <option value="all">{labels.allStatuses}</option>
              {(Object.keys(workLabels) as WorkStatus[]).map((status) => (
                <option key={status} value={status}>
                  {t(workLabels[status])}
                </option>
              ))}
            </select>
          </Field>
          <Field label={deadlineLabels[locale].title}>
            <select
              value={filters.deadline}
              onChange={(event) => update({ deadline: event.target.value as DeadlineFilter })}
            >
              {deadlineFilters.map((filter) => (
                <option key={filter} value={filter}>
                  {deadlineLabels[locale][filter]}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
    </>
  );
}

function WorkBadge({ status }: { status: WorkStatus }) {
  const { t } = useI18n();
  return (
    <Badge
      kind={
        status === 'submitted'
          ? 'blue'
          : status === 'revision'
            ? 'amber'
            : status === 'missing'
              ? 'neutral'
              : ''
      }
    >
      {t(workLabels[status])}
    </Badge>
  );
}

function AssignmentConditions({ assignment }: { assignment: Assignment }) {
  const { t, locale } = useI18n();
  return (
    <>
      <p style={{ whiteSpace: 'pre-wrap' }}>{assignment.description}</p>
      <ol>
        {assignment.steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>
      <p className="small muted mt">
        {t('Срок:')} {formatDate(assignment.dueAt, locale)}, {formatTime(assignment.dueAt)}
      </p>
    </>
  );
}

function TeacherLesson({
  lesson,
  data,
  current = false,
}: {
  lesson: Lesson;
  data: Bootstrap;
  current?: boolean;
}) {
  const { t, locale } = useI18n();
  const schedule = lessonSchedule(lesson, data.lessons);
  return (
    <article className={current ? 'teacher-lesson' : 'card card-pad'}>
      <Badge kind={current ? '' : 'neutral'}>
        {current
          ? t('Сейчас на занятии')
          : lesson.kind === 'srsp'
            ? t('СРСП')
            : `${formatTime(schedule.startsAt)}–${formatTime(schedule.endsAt)}`}
      </Badge>
      <h2>{title(data.subjects, lesson.subjectId)}</h2>
      <p>
        {title(data.groups, lesson.groupId)} · {t(lessonKindLabel(lesson.kind))}
      </p>
      {schedule.startsAt && (
        <p className="muted">
          <Icon name="pin" className="sm" /> {title(data.rooms, schedule.roomId)} ·{' '}
          {formatTime(schedule.startsAt)}–{formatTime(schedule.endsAt)}
        </p>
      )}
      {lesson.kind === 'srsp' && (
        <p className="small muted">{lessonToolsLabels[locale].inherited}</p>
      )}
      <Link
        className="button primary small mt"
        href={lesson.kind === 'srsp' ? '/assignments' : `/journal?lesson=${encoded(lesson.id)}`}
      >
        {lesson.kind === 'srsp' ? t('Задания') : t('Открыть журнал')}{' '}
        <Icon name="arrow" className="sm" />
      </Link>
    </article>
  );
}

export function TeacherToday() {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const scope = teacherScope(data, user);
  const storage = useTeacherTaskFilters(scope, 'overview');
  const { filters } = storage;
  const lessons = scope.lessons
    .filter(
      (lesson) =>
        lessonDay(lesson) === dateKey(new Date(now)) &&
        (!filters.groupId || lesson.groupId === filters.groupId) &&
        (!filters.subjectId || lesson.subjectId === filters.subjectId) &&
        (!filters.type || lesson.kind === filters.type),
    )
    .sort((a, b) => lessonSortKey(a, data.lessons).localeCompare(lessonSortKey(b, data.lessons)));
  const current = lessons.find((lesson) => lessonStatus(lesson, now) === 'current');
  const next = lessons.find((lesson) => lessonStatus(lesson, now) === 'upcoming');
  const pending = scope.records.filter(
    (record) =>
      record.work?.status === 'submitted' &&
      (!filters.groupId || record.assignment.groupId === filters.groupId) &&
      (!filters.subjectId || record.assignment.subjectId === filters.subjectId),
  ).length;
  return (
    <>
      <PageHeading
        title={t('Добрый день, {value0}.', {
          value0: user?.givenName || user?.name.split(' ')[0] || t('преподаватель'),
        })}
        description={t('{value0} · занятия, журнал и работы студентов.', {
          value0: String(formatDate(new Date(now).toISOString(), locale)),
        })}
        action={
          <Link className="button primary" href="/assignments">
            <Icon name="plus" className="sm" /> {t('Создать задание')}{' '}
          </Link>
        }
      />
      <TeacherFilterPanel
        ready={storage.ready}
        status={storage.status}
        count={lessons.length}
        onReset={storage.reset}
      >
        <TeacherFilterFields
          scope={scope}
          filters={filters}
          resetKey={storage.resetKey}
          update={storage.update}
          kinds={scope.lessons.map((lesson) => lesson.kind)}
          taskFields={false}
        />
      </TeacherFilterPanel>
      <div className="teacher-stats">
        {[
          ['calendar', lessons.length, t('Занятий сегодня')],
          filters.type
            ? [
                'calendar',
                lessons.filter((lesson) => lessonStatus(lesson, now) === 'current').length,
                t('Сейчас на занятии'),
              ]
            : ['tasks', pending, t('Работ на проверке')],
          ['users', new Set(lessons.map((lesson) => lesson.groupId)).size, t('Учебных групп')],
        ].map(([icon, count, label]) => (
          <div className="teacher-stat" key={String(label)}>
            <span className="stat-icon">
              <Icon name={String(icon)} />
            </span>
            <div>
              <strong>{count}</strong>
              <p>{label}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="teacher-dashboard">
        {current || next ? (
          <TeacherLesson lesson={(current || next)!} data={data} current={!!current} />
        ) : (
          <section className="card card-pad">
            <EmptyState
              title={t('На сегодня занятия завершены')}
              description={t('Расписание следующих дней доступно в календаре.')}
            />
            <Link href="/schedule" className="button small">
              {t('Расписание')}{' '}
            </Link>
          </section>
        )}
        <section className="card card-pad">
          <h2>{t('Быстрые действия')}</h2>
          {[
            ['/journal', 'book', t('Журнал группы'), t('Оценки и отметки по занятиям')],
            [
              '/review',
              'tasks',
              t('Проверка работ'),
              filters.type
                ? t('Оценка и обратная связь')
                : t('{value0} работ ждут обратной связи', { value0: String(pending) }),
            ],
            ['/assignments', 'file', t('Мои задания'), t('Условия, сроки и прогресс группы')],
          ].map(([href, icon, label, description]) => (
            <Link className="teacher-shortcut" key={href} href={href}>
              <span className="stat-icon">
                <Icon name={icon} />
              </span>
              <div className="grow">
                <strong>{label}</strong>
                <p>{description}</p>
              </div>
              <Icon name="chevron" className="sm" />
            </Link>
          ))}
        </section>
      </div>
      <div className="teacher-section-head">
        <h2>{t('Занятия сегодня')}</h2>
        <Link className="text-link" href="/schedule">
          {t('Всё расписание')} <Icon name="arrow" className="sm" />
        </Link>
      </div>
      <div className="stack">
        {lessons.length ? (
          lessons.map((lesson) => (
            <TeacherLesson
              key={lesson.id}
              lesson={lesson}
              data={data}
              current={lessonStatus(lesson, now) === 'current'}
            />
          ))
        ) : (
          <EmptyState
            title={t('Сегодня занятий нет')}
            description={t('Можно проверить работы или подготовить задания.')}
          />
        )}
      </div>
      <AnnouncementsPanel />
    </>
  );
}

export function JournalPage() {
  const params = useSearchParams();
  const lessonId = params.get('lesson') || '';
  const assignmentId = params.get('assignmentId') || '';
  const studentId = params.get('studentId') || '';
  const reviewId = params.get('reviewId') || '';
  return (
    <JournalContent
      key={[lessonId, assignmentId, studentId, reviewId].join(':')}
      requestedLessonId={lessonId}
      assignmentId={assignmentId}
      studentId={studentId}
      reviewId={reviewId}
    />
  );
}

function GradeEditor({
  lesson,
  student,
  record,
  onClose,
}: {
  lesson: Lesson;
  student: User;
  record?: Grade;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { mutate, notify } = useStudyHub();
  const [value, setValue] = useState(record?.status === 'graded' ? String(record.grade) : '');
  const [status, setStatus] = useState<GradeStatus>(record?.status || 'unmarked');
  const [version] = useState(record?.version ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const valid =
    status !== 'graded' ||
    (value.trim() !== '' &&
      Number.isInteger(Number(value)) &&
      Number(value) >= 0 &&
      Number(value) <= 100);
  async function save(nextStatus = status) {
    if (locked.current) return;
    if (nextStatus === 'graded' && !valid) {
      setError('Введите целое число от 0 до 100.');
      return;
    }
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('PUT', `/api/lessons/${encoded(lesson.id)}/grades/${encoded(student.id)}`, {
        grade: nextStatus === 'graded' ? Number(value) : null,
        status: nextStatus,
        version,
      });
      notify(t('Отметка сохранена.'));
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t('Оценка за занятие')}
      className="grade-editor-dialog"
      onClose={onClose}
      closeDisabled={busy}
    >
      <p className="grade-editor-student">{journalStudentName(student)}</p>
      <p className="small muted mb">
        {journalDate(lesson.startsAt || lesson.date)} · {formatTime(lesson.startsAt)} ·{' '}
        {academicTypeLabel(assessmentKind(lesson.kind), locale)}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        aria-busy={busy}
      >
        <Field label={t('Баллы от 0 до 100')}>
          <input
            autoFocus
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            aria-label={t('Баллы от 0 до 100')}
            value={value}
            disabled={busy || status === 'absent' || status === 'not_required'}
            onChange={(event) => {
              setValue(event.target.value);
              setStatus(event.target.value === '' ? 'unmarked' : 'graded');
              setError('');
            }}
          />
        </Field>
        <div className="grade-status-options" role="group" aria-label={t('Особая отметка')}>
          {(
            [
              ['not_required', t('н.п. — оценка не предусмотрена')],
              ['absent', t('Н — отсутствие')],
            ] as const
          ).map(([option, label]) => (
            <label key={option}>
              <input
                type="checkbox"
                checked={status === option}
                disabled={busy}
                onChange={(event) => {
                  setStatus(event.target.checked ? option : 'unmarked');
                  setValue('');
                  setError('');
                }}
              />
              <span>{t(label)}</span>
            </label>
          ))}
        </div>
        <p className="small muted mt">
          {t('Н и н.п. не учитываются в среднем балле. Ноль — полноценная оценка.')}
        </p>
        <p className="form-error error-text" role="alert">
          {t(error)}
        </p>
        <div className="grade-editor-actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void save('unmarked')}
          >
            {t('Очистить')}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            {t('Отмена')}
          </button>
          <button type="submit" className="button primary" disabled={busy || !valid}>
            {busy ? t('Сохранение…') : t('Сохранить')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function JournalContent({
  requestedLessonId,
  assignmentId,
  studentId,
  reviewId,
}: {
  requestedLessonId: string;
  assignmentId: string;
  studentId: string;
  reviewId: string;
}) {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const scope = teacherScope(data, user);
  const requestedLesson = scope.historyLessons.find((lesson) => lesson.id === requestedLessonId);
  const linkedRecord = reviewedJournalTarget(scope.records, assignmentId, studentId, reviewId);
  const linkedTarget = linkedRecord?.assignment || requestedLesson;
  const highlightRef = useRef<HTMLTableCellElement>(null);
  const [highlight, setHighlight] = useState(Boolean(linkedRecord));
  const [sort, setSort] = useState<SortState>({ key: 'name', direction: 'asc' });
  const [mode, setMode] = useState<JournalMode | 'period'>('all');
  const [infoKey, setInfoKey] = useState<string | null>(null);
  const [periodSelection, setPeriodSelection] = useState('');
  const [reviewWorkId, setReviewWorkId] = useState<string | null>(null);
  const modeLabels = journalModeLabels[locale];
  const ui = lessonToolsLabels[locale];
  useEffect(() => {
    if (!highlightRef.current) return;
    highlightRef.current.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
    highlightRef.current.focus({ preventScroll: true });
    const timer = setTimeout(() => setHighlight(false), 5000);
    return () => clearTimeout(timer);
  }, [assignmentId, studentId, reviewId]);
  const storage = useBrowserStorage({
    userId: user?.id,
    area: 'filters',
    entityId: 'journal',
    fallback: emptyJournalFilters,
    validate: isJournalFilters,
  });
  const [fromLink, setFromLink] = useState(Boolean(linkedTarget));
  const [resetKey, setResetKey] = useState(0);
  const selectedGroup = fromLink ? linkedTarget?.groupId || '' : storage.value.groupId;
  const groupId = scope.groups.some((group) => group.id === selectedGroup)
    ? selectedGroup
    : scope.groups[0]?.id || '';
  const subjects = scope.subjects(groupId);
  const selectedSubject = fromLink ? linkedTarget?.subjectId || '' : storage.value.subjectId;
  const subjectId = subjects.some((subject) => subject.id === selectedSubject)
    ? selectedSubject
    : subjects[0]?.id || '';
  const query = fromLink ? '' : storage.value.query;
  const updateFilters = (next: Partial<typeof emptyJournalFilters>) => {
    setFromLink(false);
    storage.setValue({ groupId, subjectId, query, ...next });
  };
  const [editing, setEditing] = useState<{ lessonId: string; studentId: string } | null>(null);
  const students = scope.roster(groupId);
  const filteredStudents = students.filter(
    (student) =>
      (!fromLink || !linkedRecord || student.id === linkedRecord.student.id) &&
      journalStudentName(student)
        .toLocaleLowerCase(locale)
        .includes(query.trim().toLocaleLowerCase(locale)),
  );
  const inSubject = (item: { groupId: string; subjectId: string }) =>
    item.groupId === groupId && item.subjectId === subjectId;
  const currentPeriod = journalPeriodOf(now);
  const periods = journalPeriods(data, currentPeriod, groupId, subjectId);
  const linkedDate =
    linkedRecord?.assignment.dueAt || (requestedLesson && lessonDay(requestedLesson));
  const linkedPeriod = fromLink && linkedDate ? journalPeriodOf(linkedDate) : currentPeriod;
  const period = periods.get(periodSelection) ?? linkedPeriod;
  const selectedPeriod = periodKey(period);
  const showFinal = mode === 'all';
  const columns = journalColumns(
    scope.historyLessons.filter(inSubject),
    scope.assignments.filter(inSubject),
    data.grades,
    mode === 'period' ? 'all' : mode,
  )
    .filter((column) => !showFinal || periodKey(journalPeriodOf(column.date)) === selectedPeriod)
    .map((column) => {
      const category = academicTypeLabel(column.category, locale);
      return {
        ...column,
        categoryLabel: category,
        label: column.title ? `${category} · ${column.title}` : category,
      };
    });
  const showSemester = showFinal || mode === 'period';
  const semester = useSemesterJournal(showSemester ? { groupId, subjectId, ...period } : null);
  const marks = new Map(
    semester.journal?.students.map((student) => [student.studentId, student.marks]),
  );
  const infoColumn = infoKey
    ? columns.find((column) => column.kind + ':' + column.id === infoKey)
    : undefined;
  const infoLesson =
    infoColumn?.kind === 'lesson'
      ? scope.historyLessons.find((lesson) => lesson.id === infoColumn.id)
      : undefined;
  const schedule = infoLesson && lessonSchedule(infoLesson, data.lessons);
  const grades = new Map(
    data.grades.map((grade) => [`${grade.lessonId}:${grade.studentId}`, grade]),
  );
  const works = new Map(
    data.submissions.map((work) => [`${work.assignmentId}:${work.studentId}`, work]),
  );
  const scoreFor = (column: (typeof columns)[number], studentId: string) => {
    if (column.kind === 'lesson') return numericGrade(grades.get(`${column.id}:${studentId}`));
    const work = works.get(`${column.id}:${studentId}`);
    return work?.status === 'reviewed' ? work.grade : null;
  };
  const visibleStudents = sortRows(
    filteredStudents,
    sort,
    (student, key) => {
      if (key === 'name') return journalStudentName(student);
      if (key === 'examScore' || key === 'finalGrade') return marks.get(student.id)?.[key] ?? null;
      if (key === 'average') return average(columns.map((column) => scoreFor(column, student.id)));
      const column = columns.find((item) => item.kind + ':' + item.id === key);
      return column ? scoreFor(column, student.id) : null;
    },
    locale,
  );
  const exportLabel = {
    ru: 'Скачать CSV',
    kk: 'CSV жүктеу',
    en: 'Download CSV',
  }[locale];

  function exportJournal() {
    const rows: (string | number | null)[][] = [
      [t('Группа'), title(data.groups, groupId)],
      [t('Предмет'), title(data.subjects, subjectId)],
      ...(showFinal ? [[t('Семестр'), periodLabel(period, t('Семестр'))]] : []),
      [
        t('Студент'),
        ...columns.map((column) => {
          const time = column.date.includes('T') ? ` ${formatTime(column.date)}` : '';
          return `${journalDate(column.date)}${time} · ${column.label}`;
        }),
        t('Средний балл'),
        ...(showFinal ? [t('Экзамен'), t('Итог')] : []),
      ],
    ];

    for (const student of visibleStudents) {
      const scores = columns.map((column) =>
        column.kind === 'lesson'
          ? t(String(gradeLabel(grades.get(`${column.id}:${student.id}`))))
          : (scoreFor(column, student.id) ?? '—'),
      );

      const mean = average(columns.map((column) => scoreFor(column, student.id)));

      rows.push([
        journalStudentName(student),
        ...scores,
        mean === null
          ? '—'
          : new Intl.NumberFormat(locale, {
              maximumFractionDigits: 1,
            }).format(mean),
        ...(showFinal
          ? [marks.get(student.id)?.examScore ?? null, marks.get(student.id)?.finalGrade ?? null]
          : []),
      ]);
    }

    downloadCsv(`studyhub-journal-${dateKey(new Date(now))}.csv`, rows);
  }

  const editingLesson = scope.lessons.find((lesson) => lesson.id === editing?.lessonId);
  const editingStudent = students.find((student) => student.id === editing?.studentId);
  const reviewing = reviewWorkId
    ? scope.records.find((record) => record.work?.id === reviewWorkId)
    : undefined;
  return (
    <>
      <PageHeading
        title={t('Журнал группы')}
        description={t('Оценки и отметки в одной таблице.')}
        action={
          mode !== 'period' && (
            <button
              type="button"
              className="button"
              disabled={
                (!columns.length && !showFinal) ||
                !visibleStudents.length ||
                (showFinal && !semester.journal)
              }
              onClick={exportJournal}
            >
              {exportLabel}
            </button>
          )
        }
      />
      {linkedRecord && (
        <div className="review-journal-actions">
          <Link className="button" href={'/review?work=' + encoded(linkedRecord.work!.id)}>
            {ui.backReview}
          </Link>
          {fromLink && (
            <button
              type="button"
              className="button"
              disabled={!storage.ready}
              onClick={() => updateFilters({ query: '' })}
            >
              {ui.showAllStudents}
            </button>
          )}
          {highlight && <span role="status">{ui.highlighted}</span>}
        </div>
      )}
      {!scope.groups.length ? (
        <EmptyState
          title={t('Группы ещё не назначены')}
          description={t('Журнал появится после назначения группы и предмета администратором.')}
        />
      ) : (
        <>
          <div className="tabs journal-modes mb" role="group" aria-label={modeLabels.group}>
            {([...journalModes, 'period'] as const).map((value) => (
              <button
                type="button"
                key={value}
                className={mode === value ? 'active' : ''}
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value);
                  setSort({ key: 'name', direction: 'asc' });
                }}
              >
                {value === 'period' ? t('РК и рейтинги') : modeLabels[value]}
              </button>
            ))}
          </div>
          <TeacherFilterPanel
            ready={storage.ready}
            status={storage.status}
            count={visibleStudents.length}
            onReset={() => {
              setFromLink(false);
              storage.reset();
              setResetKey((key) => key + 1);
            }}
          >
            <SearchSelect
              label={t('Учебная группа')}
              resetKey={resetKey}
              value={groupId}
              options={scope.groups}
              placeholder={t('Группа')}
              onChange={(value) => updateFilters({ groupId: value, subjectId: '', query: '' })}
            />
            <SearchSelect
              label={t('Предмет')}
              resetKey={resetKey}
              value={subjectId}
              options={subjects}
              placeholder={t('Предмет')}
              onChange={(value) => updateFilters({ subjectId: value })}
            />
            {(showFinal || mode === 'period') && (
              <Field label={t('Семестр')}>
                <select
                  value={selectedPeriod}
                  onChange={(event) => {
                    setPeriodSelection(event.target.value);
                    setSort({ key: 'name', direction: 'asc' });
                  }}
                >
                  {[...periods]
                    .sort(([a], [b]) => b.localeCompare(a))
                    .map(([key, item]) => (
                      <option key={key} value={key}>
                        {periodLabel(item, t('Семестр'))}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field label={t('Поиск студента')}>
              <input
                type="search"
                placeholder={t('Поиск студента…')}
                value={query}
                onChange={(event) => updateFilters({ query: event.target.value })}
              />
            </Field>
          </TeacherFilterPanel>
          {showSemester &&
            groupId &&
            subjectId &&
            !semester.journal &&
            (semester.error ? (
              <p role="alert" className="form-error">
                {t(semester.error)}{' '}
                <button type="button" className="button small" onClick={semester.retry}>
                  {t('Повторить')}
                </button>
              </p>
            ) : (
              <p role="status">{t('Загрузка раздела…')}</p>
            ))}
          {mode === 'period' ? (
            <PeriodJournal
              key={groupId + ':' + subjectId + ':' + selectedPeriod}
              groupId={groupId}
              subjectId={subjectId}
              students={visibleStudents}
              period={period}
              byStudent={marks}
            />
          ) : !columns.length && !showFinal ? (
            <EmptyState
              title={t('Нет занятий или заданий')}
              description={t('Они появятся после добавления в расписание или создания задания.')}
            />
          ) : (
            <section className="card">
              <div className="teacher-journal-head">
                <div>
                  <h2>
                    {title(data.subjects, subjectId)} · {title(data.groups, groupId)}
                  </h2>
                  <p>
                    {t(
                      'Шкала 0–100 · Н — отсутствие · н.п. — оценка не предусмотрена · «—» — нет отметки',
                    )}
                  </p>
                </div>
              </div>
              <div className="teacher-table-wrap">
                <table className="teacher-grade-table">
                  <thead>
                    <tr>
                      <SortHeading
                        label={t('Студент')}
                        column="name"
                        sort={sort}
                        onSort={(key) => setSort(nextSort(sort, key))}
                      />
                      {columns.map((column) => {
                        const key = column.kind + ':' + column.id;
                        const day = journalDate(column.date);
                        const label = [
                          day,
                          column.date.includes('T') && formatTime(column.date),
                          column.label,
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        const infoLabel = t(
                          column.kind === 'lesson' ? 'Сведения о занятии' : 'Сведения о задании',
                        );
                        return (
                          <SortHeading
                            key={key}
                            label={label}
                            column={key}
                            sort={sort}
                            onSort={(key) => setSort(nextSort(sort, key))}
                            action={
                              <button
                                type="button"
                                className="journal-info-button"
                                aria-haspopup="dialog"
                                aria-label={`${infoLabel} · ${label}`}
                                title={infoLabel}
                                onClick={() => setInfoKey(key)}
                              >
                                <Icon name="info" className="sm" />
                              </button>
                            }
                          >
                            <span className="journal-column-label">
                              <time dateTime={column.date}>{day}</time>
                              <span>{column.categoryLabel}</span>
                            </span>
                          </SortHeading>
                        );
                      })}
                      <SortHeading
                        label={t('Средний балл')}
                        column="average"
                        sort={sort}
                        onSort={(key) => setSort(nextSort(sort, key))}
                      />
                      {showFinal && (
                        <>
                          <SortHeading
                            label={t('Экзамен')}
                            column="examScore"
                            sort={sort}
                            onSort={(key) => setSort(nextSort(sort, key))}
                          />
                          <SortHeading
                            label={t('Итог')}
                            column="finalGrade"
                            sort={sort}
                            onSort={(key) => setSort(nextSort(sort, key))}
                          />
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleStudents.map((student) => {
                      const score = average(columns.map((column) => scoreFor(column, student.id)));
                      return (
                        <tr key={student.id}>
                          <td>
                            <Person user={{ ...student, name: journalStudentName(student) }} />
                          </td>
                          {columns.map((column) => {
                            const record = grades.get(`${column.id}:${student.id}`);
                            const work = works.get(`${column.id}:${student.id}`);
                            const score = scoreFor(column, student.id);
                            const workStatus = t(journalWorkLabels[work?.status ?? 'missing']);
                            return (
                              <td
                                key={`${column.kind}-${column.id}`}
                                ref={
                                  column.kind === 'assignment' &&
                                  column.id === linkedRecord?.assignment.id &&
                                  student.id === linkedRecord.student.id
                                    ? highlightRef
                                    : undefined
                                }
                                tabIndex={
                                  column.kind === 'assignment' &&
                                  column.id === linkedRecord?.assignment.id &&
                                  student.id === linkedRecord.student.id
                                    ? -1
                                    : undefined
                                }
                                className={
                                  highlight &&
                                  column.kind === 'assignment' &&
                                  column.id === linkedRecord?.assignment.id &&
                                  student.id === linkedRecord.student.id
                                    ? 'journal-highlight-cell'
                                    : ''
                                }
                              >
                                {column.kind === 'assignment' ? (
                                  work ? (
                                    <button
                                      type="button"
                                      className={`grade-cell journal-work-cell ${score == null ? 'blank' : score < 50 ? 'low' : ''}`}
                                      aria-haspopup="dialog"
                                      aria-label={[
                                        t('Работа: {name}, {title}', {
                                          name: journalStudentName(student),
                                          title: column.label,
                                        }),
                                        workStatus,
                                        score,
                                      ]
                                        .filter((piece) => piece != null)
                                        .join(' · ')}
                                      onClick={() => setReviewWorkId(work.id)}
                                    >
                                      <span>{workStatus}</span>
                                      {score != null && <strong>{score}</strong>}
                                    </button>
                                  ) : (
                                    <span className="teacher-empty-cell">{workStatus}</span>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    className={`grade-cell ${record?.status || 'unmarked'} ${score != null && score < 50 ? 'low' : ''}`}
                                    aria-label={t('Оценка: {name}, {date}, {time}, {title}', {
                                      name: journalStudentName(student),
                                      date: journalDate(column.date),
                                      time: formatTime(column.date),
                                      title: column.label,
                                    })}
                                    aria-haspopup="dialog"
                                    disabled={!column.editable || Date.parse(column.date) > now}
                                    onClick={() =>
                                      setEditing({ lessonId: column.id, studentId: student.id })
                                    }
                                  >
                                    {t(String(gradeLabel(record)))}
                                  </button>
                                )}
                              </td>
                            );
                          })}
                          <td>
                            <span className="teacher-average">
                              {score == null
                                ? '—'
                                : new Intl.NumberFormat(locale, {
                                    maximumFractionDigits: 1,
                                  }).format(score)}
                            </span>
                          </td>
                          {showFinal && (
                            <>
                              <td>{marks.get(student.id)?.examScore ?? '—'}</td>
                              <td>{marks.get(student.id)?.finalGrade ?? '—'}</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                    {!visibleStudents.length && (
                      <tr>
                        <td colSpan={columns.length + (showFinal ? 4 : 2)}>
                          <EmptyState
                            title={t('Студентов не найдено')}
                            description={t('Измените поиск или выберите другую группу.')}
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {mode !== 'period' && (
            <p className="journal-help">
              {t(
                'Нажмите ячейку занятия, чтобы изменить отметку. Ячейка задания открывает проверку работы.',
              )}
            </p>
          )}
        </>
      )}
      {infoColumn && (
        <Modal
          title={t(infoColumn.kind === 'lesson' ? 'Сведения о занятии' : 'Сведения о задании')}
          onClose={() => setInfoKey(null)}
        >
          <dl className="journal-column-details">
            <dt>{t('Предмет')}</dt>
            <dd>{title(data.subjects, subjectId)}</dd>
            <dt>{t('Группа')}</dt>
            <dd>{title(data.groups, groupId)}</dd>
            <dt>{t('Тип занятия')}</dt>
            <dd>{infoColumn.categoryLabel}</dd>
            {infoColumn.kind === 'assignment' && (
              <>
                <dt>{t('Название задания')}</dt>
                <dd>{infoColumn.title}</dd>
              </>
            )}
            <dt>{t(infoColumn.kind === 'assignment' ? 'Срок сдачи (UTC+5)' : 'Дата')}</dt>
            <dd>
              <time dateTime={infoColumn.date}>
                {journalDate(infoColumn.date, true)}
                {infoColumn.kind === 'assignment' &&
                  infoColumn.date.includes('T') &&
                  ` · ${formatTime(infoColumn.date)}`}
              </time>
            </dd>
            {schedule?.startsAt && (
              <>
                <dt>{t('Время занятия')}</dt>
                <dd>
                  {formatTime(schedule.startsAt)}
                  {schedule.endsAt && `–${formatTime(schedule.endsAt)}`}
                </dd>
              </>
            )}
            {schedule?.roomId && (
              <>
                <dt>{t('Аудитория')}</dt>
                <dd>{title(data.rooms, schedule.roomId)}</dd>
              </>
            )}
            {infoLesson?.note && (
              <>
                <dt>{t('Примечание')}</dt>
                <dd>{infoLesson.note}</dd>
              </>
            )}
          </dl>
        </Modal>
      )}
      {reviewing?.work && (
        <ReviewWorkspace
          key={reviewing.work.id}
          work={reviewing.work}
          assignment={reviewing.assignment}
          student={reviewing.student}
          onBack={() => setReviewWorkId(null)}
        />
      )}
      {editingLesson && editingStudent && (
        <GradeEditor
          key={`${editingLesson.id}:${editingStudent.id}`}
          lesson={editingLesson}
          student={editingStudent}
          record={grades.get(`${editingLesson.id}:${editingStudent.id}`)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
function FilePreview({ file }: { file: StoredFile }) {
  const { t } = useI18n();
  const { downloadFile, notify } = useStudyHub();
  const [preview, setPreview] = useState<{
    kind: 'text' | 'image' | 'pdf' | 'download';
    value: string;
  } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let objectURL: string | null = null;
    async function load() {
      try {
        const response = await fetch(`/api/files/${encoded(file.id)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok)
          throw new ApiError(
            response.status === 403
              ? 'Нет доступа к этому файлу.'
              : 'Не удалось открыть файл. Попробуйте позже.',
            response.status,
          );
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (/\.(sql|txt)$/i.test(file.name) && blob.size <= 1024 * 1024) {
          const text = await blob.text();
          if (!controller.signal.aborted) setPreview({ kind: 'text', value: text });
        } else if (['image/png', 'image/jpeg', 'application/pdf'].includes(blob.type)) {
          objectURL = URL.createObjectURL(blob);
          setPreview({ kind: blob.type === 'application/pdf' ? 'pdf' : 'image', value: objectURL });
        } else setPreview({ kind: 'download', value: '' });
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(
            error instanceof ApiError
              ? error.message
              : 'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.',
          );
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [file.id, file.name]);
  return (
    <>
      {error ? (
        <div className="preview-empty" role="alert">
          {t(error)}
        </div>
      ) : !preview ? (
        <div className="preview-empty" role="status">
          {t('Открываем файл…')}{' '}
        </div>
      ) : preview.kind === 'text' ? (
        <pre className="work-code">{preview.value}</pre>
      ) : preview.kind === 'image' ? (
        // Uploaded files use temporary blob URLs and cannot go through the Next.js image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview.value} alt={t('Прикреплённая работа студента')} className="work-image" />
      ) : preview.kind === 'pdf' ? (
        <iframe
          src={preview.value}
          sandbox=""
          title={t('Просмотр PDF работы')}
          className="work-pdf"
        />
      ) : (
        <div className="preview-empty">
          <Icon name="file" />
          <strong>{t('Для этого формата нет предпросмотра')}</strong>
          <p>{file.name}</p>
        </div>
      )}
      <div className="preview-caption">
        <button
          type="button"
          className="button small"
          onClick={() =>
            void downloadFile(file.id, file.name).catch((error) => notify(t(errorMessage(error))))
          }
        >
          <Icon name="download" className="sm" /> {t('Скачать файл')}{' '}
        </button>
      </div>
    </>
  );
}

function ReviewWorkspace({
  work,
  assignment,
  student,
  onBack,
  onNext,
}: {
  work: Submission;
  assignment: Assignment;
  student: User;
  onBack: () => void;
  onNext?: () => void;
}) {
  const { t, locale } = useI18n();
  const { data, mutate, notify, refresh } = useStudyHub();
  const inJournal = !onNext;
  const drafts = useTeacherDrafts();
  const draft = drafts.reviews[work.id] || {
    grade: work.status === 'reviewed' ? work.grade : null,
    comment: work.comment || '',
    version: work.version,
  };
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [comparing, setComparing] = useState(false);
  const stale = conflict || draft.version !== work.version;
  const labels = teacherUi[locale];
  function update(next: ReviewDraft) {
    const initialGrade = work.status === 'reviewed' ? work.grade : null;
    drafts.setReview(
      work.id,
      next.version === work.version && next.grade === initialGrade && next.comment === work.comment
        ? null
        : next,
    );
    setError('');
  }
  async function publish(action: 'grade' | 'return', next = false) {
    if (lock.current || !drafts.ready || stale) return;
    if (
      action === 'grade' &&
      (draft.grade == null ||
        !Number.isInteger(draft.grade) ||
        draft.grade < 0 ||
        draft.grade > 100)
    ) {
      setError('Введите целое число от 0 до 100.');
      return;
    }
    if (action === 'return' && !draft.comment.trim()) {
      setError('Напишите, что студенту нужно доработать.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('PATCH', `/api/submissions/${encoded(work.id)}/review`, {
        action,
        grade: action === 'return' ? null : draft.grade,
        comment: draft.comment.trim(),
        version: draft.version,
      });
      drafts.finishReview(work.id, draft);
      notify(action === 'return' ? t('Работа возвращена на доработку.') : t('Оценка сохранена.'));
      if (inJournal) onBack();
      else if (next) onNext();
    } catch (error) {
      setError(errorMessage(error));
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
        setComparing(false);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const workspace = (
    <>
      {!inJournal && (
        <button type="button" className="text-link back-link" onClick={onBack} disabled={busy}>
          <Icon name="left" className="sm" /> {t('К списку работ')}{' '}
        </button>
      )}
      <div className="review-workspace-head">
        <div>
          {inJournal ? <h2>{student.name}</h2> : <h1>{student.name}</h1>}
          <p>
            {title(data.groups, student.groupId)} · {assignment.title}
          </p>
        </div>
      </div>
      <div className="review-layout">
        <div>
          <section className="card work-preview">
            <header className="work-preview-header">
              <Icon name="file" />
              <div className="grow">
                <strong>{work.file.name}</strong>
                <small>
                  {formatDate(work.submittedAt, locale)} · {formatTime(work.submittedAt)}
                </small>
              </div>
              <WorkBadge status={work.status} />
            </header>
            <FilePreview key={work.file.id} file={work.file} />
          </section>
          <details className="work-conditions">
            <summary>{t('Условия задания и требования')}</summary>
            <div className="conditions-content">
              <AssignmentConditions assignment={assignment} />
            </div>
          </details>
        </div>
        <aside className="card review-feedback">
          {work.status !== 'submitted' && (
            <div className={`review-published ${work.status === 'revision' ? 'revision' : ''}`}>
              {work.status === 'reviewed'
                ? t('Выставлена оценка {value0}', { value0: String(work.grade) })
                : t('Работа возвращена на доработку.')}
              {work.comment && <p>{work.comment}</p>}
            </div>
          )}
          <h2>{t('Оценка и обратная связь')}</h2>
          <p className="caption">{t('Результат появится у студента после сохранения.')}</p>
          <StorageFeedback status={drafts.status} />
          {stale && (
            <section className="review-published" aria-live="polite">
              <p>{labels.stale}</p>
              <button
                type="button"
                className="button small"
                disabled={busy}
                onClick={async () => {
                  if (lock.current) return;
                  lock.current = true;
                  setBusy(true);
                  setComparing(false);
                  try {
                    await refresh();
                    setComparing(true);
                    setError('');
                  } catch (error) {
                    setError(errorMessage(error));
                  } finally {
                    lock.current = false;
                    setBusy(false);
                  }
                }}
              >
                {labels.compare}
              </button>
              {comparing && (
                <div className="mt">
                  <strong>{labels.current}</strong>
                  <p>
                    {labels.version}: {work.version} · {t(workLabels[work.status])} ·{' '}
                    {work.grade ?? '—'}
                  </p>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{work.comment || labels.noComment}</p>
                  <button
                    type="button"
                    className="button small"
                    disabled={busy || !drafts.ready}
                    onClick={() => {
                      drafts.setReview(work.id, { ...draft, version: work.version });
                      setConflict(false);
                      setComparing(false);
                      setError('');
                    }}
                  >
                    {labels.confirm}
                  </button>
                </div>
              )}
            </section>
          )}
          <Field label={t('Баллы за работу (0–100)')}>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              aria-label={t('Баллы за работу (0–100)')}
              value={draft.grade ?? ''}
              disabled={busy || !drafts.ready}
              onChange={(event) =>
                update({
                  ...draft,
                  grade: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            />
          </Field>{' '}
          <Field label={t('Комментарий студенту')}>
            <textarea
              aria-label={t('Комментарий студенту')}
              maxLength={2000}
              placeholder={t('Что получилось и что стоит улучшить…')}
              disabled={busy || !drafts.ready}
              value={draft.comment}
              onChange={(event) => update({ ...draft, comment: event.target.value })}
            />
          </Field>
          <div className="review-quick-comments">
            {[
              t('Хорошая работа!'),
              t('Добавьте пояснение к решению.'),
              t('Проверьте выполнение всех требований.'),
            ].map((text) => (
              <button
                type="button"
                key={text}
                disabled={busy || !drafts.ready}
                onClick={() =>
                  update({
                    ...draft,
                    comment: [draft.comment.trim(), text].filter(Boolean).join(' ').slice(0, 2000),
                  })
                }
              >
                {text}
              </button>
            ))}
          </div>
          {error && (
            <p className="review-form-error" role="alert">
              {t(error)}
            </p>
          )}
          {!inJournal && work.status === 'reviewed' && !busy && !drafts.reviews[work.id] && (
            <Link
              className="button primary full"
              href={reviewJournalHref(assignment.id, student.id, work.id)}
            >
              {lessonToolsLabels[locale].journal}
            </Link>
          )}
          <div className="feedback-actions">
            {!inJournal && (
              <button
                type="button"
                className="button primary full"
                disabled={
                  busy ||
                  !drafts.ready ||
                  stale ||
                  draft.grade == null ||
                  !Number.isInteger(draft.grade) ||
                  draft.grade < 0 ||
                  draft.grade > 100
                }
                onClick={() => void publish('grade', true)}
              >
                {busy ? t('Сохранение…') : t('Сохранить и следующая')}{' '}
                <Icon name="arrow" className="sm" />
              </button>
            )}
            <button
              type="button"
              className={`button ${inJournal ? 'primary ' : ''}full`}
              disabled={
                busy ||
                !drafts.ready ||
                stale ||
                draft.grade == null ||
                !Number.isInteger(draft.grade) ||
                draft.grade < 0 ||
                draft.grade > 100
              }
              onClick={() => void publish('grade')}
            >
              {t('Сохранить оценку')}{' '}
            </button>
            <button
              type="button"
              className="button full"
              disabled={busy || !drafts.ready || stale}
              onClick={() => void publish('return')}
            >
              {t('Вернуть на доработку')}{' '}
            </button>
            {drafts.reviews[work.id] && (
              <button
                type="button"
                className="button full"
                disabled={busy || !drafts.ready}
                onClick={() => {
                  drafts.setReview(work.id, null);
                  setConflict(false);
                  setComparing(false);
                  setError('');
                }}
              >
                {labels.discard}
              </button>
            )}
          </div>
          <p className="caption mt">
            {t('Для доработки обязательно укажите, что нужно исправить.')}
          </p>
        </aside>
      </div>
    </>
  );
  return inJournal ? (
    <Modal
      title={t('Проверка работ')}
      className="journal-review-dialog"
      closeDisabled={busy}
      onClose={onBack}
    >
      {workspace}
    </Modal>
  ) : (
    workspace
  );
}

export function ReviewPage() {
  const params = useSearchParams();
  const workId = params.get('work') || '';
  const assignmentId = params.get('assignment') || '';
  return (
    <ReviewContent
      key={`${workId}:${assignmentId}`}
      initialWorkId={workId}
      initialAssignmentId={assignmentId}
    />
  );
}

function ReviewContent({
  initialWorkId,
  initialAssignmentId,
}: {
  initialWorkId: string;
  initialAssignmentId: string;
}) {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const scope = teacherScope(data, user);
  const [selectedId, setSelectedId] = useState<string | null>(initialWorkId || null);
  const storage = useTeacherTaskFilters(scope, 'tasks', defaultReviewFilters);
  const [fromLink, setFromLink] = useState(Boolean(initialAssignmentId));
  const linkedAssignment = fromLink
    ? scope.assignments.find((item) => item.id === initialAssignmentId)
    : undefined;
  const filters = linkedAssignment
    ? {
        ...storage.filters,
        groupId: linkedAssignment.groupId,
        subjectId: linkedAssignment.subjectId,
        type: '',
        assignmentId: linkedAssignment.id,
        deadline: 'all' as const,
        query: '',
      }
    : storage.filters;
  const { groupId, assignmentId, query, status } = filters;
  const updateFilters = (next: Partial<TeacherTaskFilters>) => {
    setFromLink(false);
    storage.setValue({ ...filters, ...next });
  };
  const [sort, setSort] = useState<SortState>({ key: 'submittedAt', direction: 'asc' });
  const [info, setInfo] = useState<Assignment | null>(null);
  const filteredRecords = scope.records
    .filter(
      (record) =>
        (!groupId || record.assignment.groupId === groupId) &&
        (!assignmentId || record.assignment.id === assignmentId) &&
        (!filters.subjectId || record.assignment.subjectId === filters.subjectId) &&
        (!filters.type || record.assignment.type === filters.type) &&
        teacherDeadlineMatches(record.assignment.dueAt, filters.deadline, now) &&
        `${record.student.name} ${record.assignment.title}`
          .toLocaleLowerCase(locale)
          .includes(query.trim().toLocaleLowerCase(locale)),
    )
    .sort((a, b) => (a.work?.submittedAt || '').localeCompare(b.work?.submittedAt || ''));
  const rows = sortRows(
    filteredRecords.filter(
      (record) => status === 'all' || (record.work?.status || 'missing') === status,
    ),
    sort,
    (record, key) => {
      if (key === 'student') return record.student.name;
      if (key === 'assignment') return record.assignment.title;
      if (key === 'status') return t(workLabels[record.work?.status || 'missing']);
      return record.work?.submittedAt ? Date.parse(record.work.submittedAt) : null;
    },
    locale,
  );
  const selected = scope.records.find((record) => record.work?.id === selectedId);
  if (selected?.work) {
    const index = rows.findIndex((record) => record.work?.id === selectedId);
    const nextId =
      rows.slice(index + 1).find((record) => record.work?.id !== selectedId)?.work?.id ||
      rows.find((record) => record.work && record.work.id !== selectedId)?.work?.id ||
      null;
    return (
      <ReviewWorkspace
        key={selected.work.id}
        work={selected.work}
        assignment={selected.assignment}
        student={selected.student}
        onBack={() => setSelectedId(null)}
        onNext={() => setSelectedId(nextId)}
      />
    );
  }
  return (
    <>
      <PageHeading
        title={t('Работы на проверку')}
        description={t('Сначала самые ранние сдачи. Оценка и комментарий — рядом с работой.')}
      />
      <div className="teacher-queue-tabs">
        <div className="tabs" role="group" aria-label={t('Статус проверки')}>
          {(Object.keys(workLabels) as WorkStatus[]).map((key) => (
            <button
              type="button"
              aria-pressed={status === key}
              className={status === key ? 'active' : ''}
              key={key}
              disabled={!storage.ready}
              onClick={() => updateFilters({ status: key })}
            >
              {t(workLabels[key])}
              <span className="tab-number">
                {
                  filteredRecords.filter((record) => (record.work?.status || 'missing') === key)
                    .length
                }
              </span>
            </button>
          ))}
        </div>
      </div>
      <TeacherFilterPanel
        className="review-filter-panel"
        ready={storage.ready}
        status={storage.status}
        count={rows.length}
        onReset={() => {
          setFromLink(false);
          storage.reset();
        }}
      >
        <Field label={t('Поиск по работам')}>
          <input
            type="search"
            placeholder={t('Студент или название работы…')}
            value={query}
            onChange={(event) => updateFilters({ query: event.target.value })}
          />
        </Field>
        <TeacherFilterFields
          scope={scope}
          filters={filters}
          resetKey={storage.resetKey}
          update={updateFilters}
          kinds={scope.assignments.map((assignment) => assignment.type)}
          afterSubject={
            <SearchSelect
              label={t('Задание')}
              resetKey={storage.resetKey}
              value={assignmentId}
              placeholder={t('Все задания')}
              options={scope.assignments
                .filter(
                  (assignment) =>
                    (!groupId || assignment.groupId === groupId) &&
                    (!filters.subjectId || assignment.subjectId === filters.subjectId) &&
                    (!filters.type || assignment.type === filters.type),
                )
                .map((assignment) => ({ id: assignment.id, name: assignment.title }))}
              onChange={(value) => updateFilters({ assignmentId: value })}
            />
          }
        />
      </TeacherFilterPanel>
      <div className="card teacher-table-wrap">
        {!rows.length ? (
          <EmptyState
            title={t('Работ не найдено')}
            description={
              scope.assignments.length
                ? t('Измените фильтры или дождитесь новых сдач.')
                : t('Сначала создайте задание для назначенной группы.')
            }
          />
        ) : (
          <table className="review-table">
            <thead>
              <tr>
                <SortHeading
                  label={t('Студент')}
                  column="student"
                  sort={sort}
                  onSort={(key) => setSort(nextSort(sort, key))}
                />
                <SortHeading
                  label={t('Задание')}
                  column="assignment"
                  sort={sort}
                  onSort={(key) => setSort(nextSort(sort, key))}
                />
                <SortHeading
                  label={t('Сдача')}
                  column="submittedAt"
                  sort={sort}
                  onSort={(key) => setSort(nextSort(sort, key))}
                />
                <SortHeading
                  label={t('Статус')}
                  column="status"
                  sort={sort}
                  onSort={(key) => setSort(nextSort(sort, key))}
                />
                <th>{t('Действие')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((record) => (
                <tr key={`${record.assignment.id}-${record.student.id}`}>
                  <td>
                    <Person user={record.student} />
                  </td>
                  <td>
                    <div className="work-title">{record.assignment.title}</div>
                    <div className="work-meta">
                      {title(data.subjects, record.assignment.subjectId)}
                    </div>
                  </td>
                  <td>
                    {record.work ? (
                      <>
                        {formatDate(record.work.submittedAt, locale)} ·{' '}
                        {formatTime(record.work.submittedAt)}
                        {Date.parse(record.work.submittedAt) >
                          Date.parse(record.assignment.dueAt) && (
                          <div className="work-meta">{t('После срока')}</div>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <WorkBadge status={record.work?.status || 'missing'} />
                    {record.work?.grade != null && (
                      <span className="grade">{record.work.grade}</span>
                    )}
                  </td>
                  <td>
                    {record.work ? (
                      <button
                        type="button"
                        className="button small"
                        onClick={() => setSelectedId(record.work!.id)}
                      >
                        {record.work.status === 'submitted' ? t('Проверить') : t('Открыть')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button small"
                        onClick={() => setInfo(record.assignment)}
                      >
                        {t('Условия')}{' '}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {info && (
        <Modal title={info.title} onClose={() => setInfo(null)}>
          <AssignmentConditions assignment={info} />
          <div className="form-actions">
            <button type="button" className="button" onClick={() => setInfo(null)}>
              {t('Закрыть')}{' '}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function NewAssignment({
  onClose,
  onCreated,
  initialGroupId,
  initialSubjectId,
  initialType,
}: {
  onClose: () => void;
  onCreated: (groupId: string) => void;
  initialGroupId: string;
  initialSubjectId: string;
  initialType: string;
}) {
  const { t, locale } = useI18n();
  const { data, user, mutate, notify, now } = useStudyHub();
  const scope = teacherScope(data, user);
  const labels = lessonFormLabels[locale];
  const fieldId = useId();
  const [kind, setKind] = useState<'lecture' | 'practice' | 'srsp'>(
    formLessonKind(initialType) || 'lecture',
  );
  const [groupId, setGroupId] = useState(
    scope.groups.some((group) => group.id === initialGroupId)
      ? initialGroupId
      : scope.groups.length === 1
        ? scope.groups[0].id
        : '',
  );
  const [selectedSubject, setSelectedSubject] = useState(initialSubjectId);
  const subjects = scope.subjects(groupId);
  const subjectId = subjects.some((subject) => subject.id === selectedSubject)
    ? selectedSubject
    : subjects.length === 1
      ? subjects[0].id
      : '';
  const [selectedLesson, setSelectedLesson] = useState('');
  const plannedLessons = scope.lessons.filter(
    (lesson) =>
      lesson.groupId === groupId &&
      lesson.subjectId === subjectId &&
      lesson.status === 'scheduled' &&
      formLessonKind(lesson.kind),
  );
  const eligibleLessons = plannedLessons.filter((lesson) => {
    if (
      formLessonKind(lesson.kind) === 'srsp' &&
      !data.lessons.some(
        (practice) =>
          practice.id === lesson.practiceId &&
          practice.status === 'scheduled' &&
          !practice.archivedAt &&
          practice.groupId === groupId &&
          practice.subjectId === subjectId &&
          formLessonKind(practice.kind) === 'practice',
      )
    )
      return false;
    return (
      subjectsForDate(data, groupId, lesson.date).some((subject) => subject.id === subjectId) &&
      teachersForSubject(data, groupId, subjectId).some((teacher) => teacher.id === user?.id)
    );
  });
  const availableKinds = (['lecture', 'practice', 'srsp'] as const).filter((value) =>
    eligibleLessons.some((lesson) => formLessonKind(lesson.kind) === value),
  );
  const nextKind = availableKinds.find((value) => value === kind) ?? availableKinds[0] ?? kind;
  const lessons = eligibleLessons
    .filter((lesson) => formLessonKind(lesson.kind) === nextKind)
    .sort((first, second) =>
      lessonSortKey(first, data.lessons).localeCompare(lessonSortKey(second, data.lessons)),
    );
  if (
    kind !== nextKind ||
    (selectedLesson && !lessons.some((lesson) => lesson.id === selectedLesson))
  ) {
    setKind(nextKind);
    setSelectedLesson('');
  }
  const linkedLesson =
    lessons.find((lesson) => lesson.id === selectedLesson) ||
    (lessons.length === 1 ? lessons[0] : undefined);
  const linkedSchedule = linkedLesson ? lessonSchedule(linkedLesson, data.lessons) : null;
  const missingConfiguration =
    'Для публикации задания администратору нужно настроить учебный план группы, язык обучения и специализацию преподавателя.';
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !user) return;
    if (!linkedLesson) {
      setError(
        plannedLessons.length && !lessons.length
          ? missingConfiguration
          : 'Для задания нужно опубликованное занятие по выбранному предмету.',
      );
      return;
    }
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) || '').trim();
    const dueAt = new Date(`${value('dueAt')}${value('dueAt').length === 16 ? ':00' : ''}+05:00`);
    if (!scope.pairs.some((pair) => pair.groupId === groupId && pair.subjectId === subjectId)) {
      setError('Выберите назначенные вам группу и предмет.');
      return;
    }
    if (
      !value('title') ||
      !value('description') ||
      !Number.isFinite(dueAt.getTime()) ||
      dueAt.getTime() <= now
    ) {
      setError('Заполните название, условия и будущий срок сдачи.');
      return;
    }
    const steps = value('steps')
      .split('\n')
      .map((step) => step.trim())
      .filter(Boolean);
    if (steps.length > 50 || steps.some((step) => step.length > 500)) {
      setError('Укажите до 50 этапов, до 500 символов в каждом и до 3000 суммарно.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await mutate('POST', '/api/assignments', {
        title: value('title'),
        description: value('description'),
        steps,
        lessonId: linkedLesson.id,
        groupId,
        subjectId,
        teacherId: user.id,
        dueAt: dueAt.toISOString(),
      });
      notify(t('Задание создано.'));
      onCreated(groupId);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t('Создать задание')}
      className="assignment-create-dialog"
      onClose={onClose}
      closeDisabled={busy}
    >
      <form onSubmit={submit} className="assignment-create-form" aria-busy={busy}>
        <fieldset disabled={busy} className="assignment-create-section">
          <legend>{t('Группа и занятие')}</legend>
          <div className="assignment-create-grid">
            <SearchSelect
              label={t('Группа')}
              name="groupId"
              options={scope.groups}
              value={groupId}
              required
              placeholder={labels.choose}
              onChange={(value) => {
                setGroupId(value);
                setSelectedSubject('');
                setSelectedLesson('');
                setError('');
              }}
            />
            <SearchSelect
              key={groupId}
              label={t('Предмет')}
              name="subjectId"
              options={subjects}
              value={subjectId}
              required
              disabled={!groupId}
              placeholder={labels.choose}
              onChange={(value) => {
                setSelectedSubject(value);
                setSelectedLesson('');
                setError('');
              }}
            />
          </div>
          <div className="assignment-create-type">
            <span>{labels.assignmentType}</span>
            <LessonTypeButtons
              value={availableKinds.length ? nextKind : ''}
              availableKinds={availableKinds}
              onChange={(next) => {
                setKind(next);
                setSelectedLesson('');
                setError('');
              }}
              label={labels.assignmentType}
            />
            <p className="small muted">{labels.assignmentHint}</p>
          </div>
          <SearchSelect
            key={`${groupId}:${subjectId}:${nextKind}`}
            label={t('Занятие')}
            name="lessonId"
            required
            value={linkedLesson?.id || ''}
            disabled={!subjectId || !lessons.length}
            options={lessons.map((lesson) => ({
              id: lesson.id,
              name:
                formatDate(lessonSchedule(lesson, data.lessons).date, locale) +
                ' · ' +
                formatTime(lessonSchedule(lesson, data.lessons).startsAt) +
                ' · ' +
                t(lessonKindLabel(lesson.kind)),
            }))}
            placeholder={labels.choose}
            onChange={(value) => {
              setSelectedLesson(value);
              setError('');
            }}
          />
          {subjectId && !lessons.length && (
            <p className="small muted" role="status">
              {plannedLessons.length ? t(missingConfiguration) : labels.noLessons}
            </p>
          )}
          {linkedLesson && linkedSchedule && (
            <div className="assignment-create-context" role="status">
              <Icon name="calendar" className="sm" />
              <div>
                <strong>
                  {title(data.groups, groupId)} · {title(data.subjects, subjectId)}
                </strong>
                <p>
                  {formatDate(linkedSchedule.date, locale)} · {formatTime(linkedSchedule.startsAt)}
                  {linkedSchedule.roomId &&
                    ` · ${t('Аудитория')} ${title(data.rooms, linkedSchedule.roomId)}`}
                </p>
                {linkedLesson.kind === 'srsp' && <p>{lessonToolsLabels[locale].inherited}</p>}
              </div>
            </div>
          )}
        </fieldset>
        <fieldset disabled={busy} className="assignment-create-section">
          <legend>{t('Содержание задания')}</legend>
          <Field label={t('Название задания')}>
            <input name="title" required maxLength={120} placeholder={t('Название задания')} />
          </Field>
          <Field label={t('Условия выполнения')}>
            <textarea
              name="description"
              required
              maxLength={3000}
              rows={5}
              placeholder={t('Что нужно сделать и какой результат приложить')}
            />
          </Field>
          <Field label={t('Этапы выполнения')}>
            <textarea
              name="steps"
              maxLength={3000}
              rows={3}
              aria-describedby={`${fieldId}-steps`}
              placeholder={t('Один этап на строку')}
            />
            <small id={`${fieldId}-steps`}>
              {t(
                'Этапы необязательны. До 50 этапов, каждый с новой строки. До 500 символов на этап и 3000 суммарно.',
              )}
            </small>
          </Field>
        </fieldset>
        <fieldset disabled={busy} className="assignment-create-section">
          <legend>{t('Срок и публикация')}</legend>
          <Field label={t('Срок сдачи (UTC+5)')}>
            <input
              type="datetime-local"
              name="dueAt"
              required
              aria-describedby={`${fieldId}-deadline`}
            />
            <small id={`${fieldId}-deadline`}>
              {t('Укажите будущую дату и время по часовому поясу колледжа (UTC+5).')}
            </small>
          </Field>
        </fieldset>
        {error && (
          <p className="error-text" role="alert">
            {t(error)}
          </p>
        )}
        <div className="form-actions assignment-create-actions">
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            {t('Отмена')}{' '}
          </button>
          <button type="submit" className="button primary" disabled={busy || !linkedLesson}>
            {busy ? t('Создание…') : t('Опубликовать задание')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AssignmentsPage() {
  const { t, locale } = useI18n();
  const { data, user, now } = useStudyHub();
  const scope = teacherScope(data, user);
  const storage = useTeacherTaskFilters(scope);
  const { filters } = storage;
  const [creating, setCreating] = useState(false);
  const [info, setInfo] = useState<Assignment | null>(null);
  const assignments = scope.assignments.filter(
    (assignment) =>
      (!filters.groupId || assignment.groupId === filters.groupId) &&
      (!filters.subjectId || assignment.subjectId === filters.subjectId) &&
      (!filters.type || assignment.type === filters.type) &&
      (!filters.query.trim() ||
        assignment.title
          .toLocaleLowerCase(locale)
          .includes(filters.query.trim().toLocaleLowerCase(locale))) &&
      teacherDeadlineMatches(assignment.dueAt, filters.deadline, now) &&
      (filters.status === 'all' ||
        scope.records.some(
          (record) =>
            record.assignment.id === assignment.id &&
            (record.work?.status || 'missing') === filters.status,
        )),
  );
  return (
    <>
      <PageHeading
        title={t('Мои задания')}
        description={t('Условия, сроки и прогресс каждой группы.')}
        action={
          <button
            type="button"
            className="button primary"
            disabled={!scope.pairs.length}
            onClick={() => setCreating(true)}
          >
            <Icon name="plus" className="sm" /> {t('Создать задание')}{' '}
          </button>
        }
      />
      <TeacherFilterPanel
        ready={storage.ready}
        status={storage.status}
        count={assignments.length}
        onReset={storage.reset}
      >
        <TeacherFilterFields
          scope={scope}
          filters={filters}
          resetKey={storage.resetKey}
          update={storage.update}
          kinds={scope.assignments.map((assignment) => assignment.type)}
          afterSubject={
            <Field label={t('Поиск задания')}>
              <input
                type="search"
                value={filters.query}
                placeholder={t('Найти задание…')}
                onChange={(event) => storage.update({ query: event.target.value })}
              />
            </Field>
          }
        />
      </TeacherFilterPanel>
      {!assignments.length ? (
        <EmptyState
          title={scope.assignments.length ? t('Задания не найдены') : t('Заданий пока нет')}
          description={
            scope.assignments.length
              ? t('Измените поисковый запрос или фильтры.')
              : scope.pairs.length
                ? t('Создайте задание для своей группы.')
                : t('Администратор ещё не назначил вам группы и предметы.')
          }
        />
      ) : (
        <div className="teacher-assignments">
          {assignments.map((assignment) => {
            const records = scope.records.filter(
              (record) => record.assignment.id === assignment.id,
            );
            return (
              <article className="card teacher-assignment-card" key={assignment.id}>
                <header className="teacher-assignment-heading">
                  <div className="teacher-assignment-labels">
                    <Badge kind="neutral">{title(data.groups, assignment.groupId)}</Badge>
                    <Badge>{t(academicTypeLabel(assignment.type, locale))}</Badge>
                  </div>
                  <h2>{assignment.title}</h2>
                  <p>
                    {title(data.subjects, assignment.subjectId)} {t('· до')}{' '}
                    {formatDate(assignment.dueAt, locale)}, {formatTime(assignment.dueAt)}
                  </p>
                </header>
                <div className="teacher-assignment-counts">
                  {(['submitted', 'reviewed', 'revision', 'missing'] as WorkStatus[]).map(
                    (status) => (
                      <div key={status}>
                        <strong>
                          {
                            records.filter(
                              (record) => (record.work?.status || 'missing') === status,
                            ).length
                          }
                        </strong>
                        <small>{t(workLabels[status])}</small>
                      </div>
                    ),
                  )}
                </div>
                <div className="card-actions">
                  <button
                    type="button"
                    className="button small"
                    onClick={() => setInfo(assignment)}
                  >
                    {t('Условия')}{' '}
                  </button>
                  <Link
                    className="button small primary"
                    href={`/review?assignment=${encoded(assignment.id)}`}
                  >
                    {t('Работы группы')}{' '}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <MaterialsPanel />
      {creating && (
        <NewAssignment
          initialGroupId={filters.groupId}
          initialSubjectId={filters.subjectId}
          initialType={filters.type}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            storage.update({ ...emptyTeacherFilters, groupId: id });
          }}
        />
      )}
      {info && (
        <Modal title={info.title} onClose={() => setInfo(null)}>
          <AssignmentConditions assignment={info} />
          <div className="form-actions">
            <button type="button" className="button" onClick={() => setInfo(null)}>
              {t('Закрыть')}{' '}
            </button>
            <Link className="button primary" href={`/review?assignment=${encoded(info.id)}`}>
              {t('Работы группы')}{' '}
            </Link>
          </div>
        </Modal>
      )}
    </>
  );
}

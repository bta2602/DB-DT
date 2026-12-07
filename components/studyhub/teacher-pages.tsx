'use client';
import { FilePicker } from './file-picker';
import { Select } from './select';
import { CompactFilters } from './compact-filters';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  Assignment,
  Grade,
  GradeStatus,
  SemesterJournalEntry,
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
  lessonDay,
  lessonSortKey,
  lessonKindLabel,
  lessonSchedule,
} from '@/lib/studyhub/client-utils';
import { downloadCsv } from '@/lib/studyhub/journal-csv';
import { formLessonKind, subjectsForDate, teachersForSubject } from '@/lib/studyhub/lesson-form';
import { lessonFormLabels } from '@/lib/studyhub/lesson-form-labels';
import { campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { allowedSubmissionExtensions, maxSubmissionBytes } from '@/lib/studyhub/api-contract';
import {
  AssignmentAttachment,
  AssignmentSortSelect,
  orderedAssignments,
  type AssignmentOrder,
} from './assignment-tools';
import { deadlineFilters, deadlineLabels, submittedLate, type DeadlineFilter } from '@/lib/studyhub/deadlines';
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
import { MaterialsPanel } from './publication-panels';
import { Badge, EmptyState, Field, Icon, Modal, PageHeading, Person } from './shared';
import { useBrowserStorage, type BrowserStorageStatus } from './use-browser-storage';
import { StorageFeedback } from './storage-feedback';
import { SearchSelect } from './search-select';
import { lessonToolsLabels } from '@/lib/studyhub/lesson-tools-labels';
import { nextSort, sortRows, type SortState } from '@/lib/studyhub/table-sort';
import { SortHeading } from './sort-heading';
import {
  journalPeriodOf,
  journalPeriods,
  periodKey,
  periodLabel,
  PeriodJournal,
} from './period-marks';
import { reviewedJournalTarget, reviewJournalHref } from '@/lib/studyhub/review-journal';
import { journalSubgroups, subjectStreams } from '@/lib/studyhub/journal-subgroups';
import { cohortId, cohortOptions, streamLabel } from '@/lib/studyhub/group-cohorts.mjs';
import { assessmentKind, recognizedAssessmentKind } from '@/lib/studyhub/assessment-kind.mjs';
import { journalDate, journalStudentName } from '@/lib/studyhub/journal-columns';
import {
  JournalFeedback,
  JournalTabs,
  type JournalView,
  type MatrixStudent,
} from './semester-journal';
import { TeacherWeekTable } from './teacher-week-table';
import { GradeRequestLink } from './grade-request-link';
import { useSemesterJournal } from './use-semester-journal';
import todayStyles from './today.module.css';
import {
  DashboardHeader,
  DashboardPanel,
  DashboardAgenda,
  DashboardWeek,
  DashboardAnnouncements,
  dashboardLabels,
} from './dashboard-summary';
import { ScheduleLoad } from './dashboard-insights';
import { useScheduleDisplay } from './use-schedule-display';
import { DeanViewSwitch, useDeanScheduleView } from './dean-schedule-view';
import { LessonFilters } from './lesson-filters';
import {
  emptyScheduleFilters, isScheduleFilters, isTimetableLesson, matchesScheduleFilters,
  normalizeScheduleFilters, scheduleScope,
} from '@/lib/studyhub/schedule-filters';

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
  const streams = data.groups.filter((group) => pairs.some((pair) => pair.groupId === group.id));
  const groups = cohortOptions(streams);
  const streamById = new Map(streams.map((group) => [group.id, group]));
  const official = (id: string) => {
    const stream = streamById.get(id);
    return stream ? cohortId(stream) : (groups.find((group) => group.id === id)?.id ?? '');
  };
  const matchesGroup = (streamId: string, selected: string) =>
    !selected || official(streamId) === selected;
  const historyLessons = data.lessons.filter(owns);
  const lessons = historyLessons.filter(
    (lesson) => !lesson.archivedAt && lesson.status !== 'cancelled',
  );
  const assignments = data.assignments.filter(owns);
  const rosters = new Map<string, User[]>();
  for (const student of data.users) {
    if (student.role !== 'student' || !student.groupId) continue;
    const members = rosters.get(student.groupId) ?? [];
    members.push(student);
    rosters.set(student.groupId, members);
  }
  const roster = (groupId: string) => rosters.get(groupId) ?? [];
  const subjects = (groupId: string) =>
    data.subjects.filter((subject) =>
      pairs.some((pair) => matchesGroup(pair.groupId, groupId) && pair.subjectId === subject.id),
    );
  const submissions = new Map(
    data.submissions.map((work) => [work.assignmentId + ':' + work.studentId, work]),
  );
  const records = assignments.flatMap((assignment) =>
    roster(assignment.groupId).map((student) => ({
      assignment,
      student,
      work: submissions.get(assignment.id + ':' + student.id),
    })),
  );
  return { pairs, groups, streams, streamById, official, matchesGroup, lessons, historyLessons, assignments, roster, subjects, records };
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
  const groupId = scope.official(storage.value.groupId);
  const subjects = scope.subjects(groupId);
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
      scope.matchesGroup(assignment.groupId, groupId) &&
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
  collapsible = true,
  selection,
  ready,
  status,
  count,
  onReset,
}: {
  children: ReactNode;
  className?: string;
  collapsible?: boolean;
  selection?: string;
  ready: boolean;
  status: BrowserStorageStatus;
  count: number;
  onReset: () => void;
}) {
  const { locale } = useI18n();
  const labels = teacherUi[locale];
  const title = { ru: 'Фильтры', kk: 'Сүзгілер', en: 'Filters' }[locale];
  const controls = (
    <>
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
    </>
  );
  return (
    <section className={`control-panel ${className}`.trim()}>
      {collapsible ? (
        <CompactFilters summary={selection || `${labels.results}: ${count}`}>{controls}</CompactFilters>
      ) : controls}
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
  const subjects = scope.subjects(filters.groupId);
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
        <Select
          value={filters.type}
          onChange={(event) => update({ type: event.target.value, assignmentId: '' })}
        >
          <option value="">{labels.allTypes}</option>
          {[...new Set(kinds)].map((kind) => (
            <option key={kind} value={kind}>
              {t(academicTypeLabel(kind, locale))}
            </option>
          ))}
        </Select>
      </Field>
      {taskFields && (
        <>
          <Field label={t('Статус')}>
            <Select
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
            </Select>
          </Field>
          <Field label={deadlineLabels[locale].title}>
            <Select
              value={filters.deadline}
              onChange={(event) => update({ deadline: event.target.value as DeadlineFilter })}
            >
              {deadlineFilters.map((filter) => (
                <option key={filter} value={filter}>
                  {deadlineLabels[locale][filter === 'overdue' ? 'past' : filter]}
                </option>
              ))}
            </Select>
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
      <AssignmentAttachment assignment={assignment} />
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

export function TeacherToday() {
  const { t, locale } = useI18n();
  const { data, user } = useStudyHub();
  const display = useScheduleDisplay(user?.role === 'dean');
  const deanView = useDeanScheduleView(display);
  const teacher = teacherScope(data, user);
  const scope = { ...teacher, lessons: teacher.lessons.filter(isTimetableLesson) };
  const storage = useTeacherTaskFilters(scope, 'overview');
  const { filters } = storage;
  const labels = dashboardLabels[locale];
  const personalLessons = scope.lessons.filter(
    (lesson) =>
      scope.matchesGroup(lesson.groupId, filters.groupId) &&
      (!filters.subjectId || lesson.subjectId === filters.subjectId) &&
      (!filters.type || lesson.kind === filters.type),
  );
  const schoolView = user?.role === 'dean' && deanView.value === 'school';
  const schoolStorage = useBrowserStorage({
    userId: user?.role === 'dean' ? user.id : null,
    area: 'filters',
    entityId: 'dean-school-overview',
    fallback: emptyScheduleFilters,
    validate: isScheduleFilters,
  });
  const [schoolResetKey, setSchoolResetKey] = useState(0);
  const school = schoolView ? scheduleScope(data, user, 'school') : null;
  const schoolFilters = school && normalizeScheduleFilters(schoolStorage.value, school, user);
  const lessons = school && schoolFilters
    ? school.lessons.filter((lesson) =>
        matchesScheduleFilters(lesson, schoolFilters, school.roomBuildings, school.groupCohorts),
      )
    : personalLessons;
  const awaiting = scope.records
    .filter(
      (record) =>
        record.work?.status === 'submitted' &&
        scope.matchesGroup(record.assignment.groupId, filters.groupId) &&
        (!filters.subjectId || record.assignment.subjectId === filters.subjectId),
    )
    .sort((a, b) => Date.parse(a.work!.submittedAt) - Date.parse(b.work!.submittedAt));
  const subjects = new Set(scope.pairs.map((pair) => pair.subjectId));
  const controls = (
    <details className={todayStyles.filters}>
      <summary>
        <Icon name="settings" className="sm" />
        {labels.filters}
      </summary>
      <TeacherFilterPanel
        collapsible={false}
        ready={school ? schoolStorage.ready : storage.ready}
        status={school ? schoolStorage.status : storage.status}
        count={lessons.length}
        onReset={school ? () => {
          schoolStorage.reset();
          setSchoolResetKey((key) => key + 1);
        } : storage.reset}
      >
        {school && schoolFilters ? (
          <LessonFilters
            filters={schoolFilters}
            scope={school}
            user={user}
            resetKey={schoolResetKey}
            onChange={schoolStorage.setValue}
          />
        ) : <TeacherFilterFields
          scope={scope}
          filters={filters}
          resetKey={storage.resetKey}
          update={storage.update}
          kinds={scope.lessons.map((lesson) => lesson.kind)}
          taskFields={false}
        />}
      </TeacherFilterPanel>
    </details>
  );
  return (
    <>
      <DashboardHeader
        metrics={[
          {
            label: labels.classGroups,
            value: scope.groups.length,
            icon: 'users',
            href: '/journal',
            linkText: labels.goJournal,
          },
          { label: labels.reviews, value: awaiting.length, icon: 'tasks' },
          { label: labels.courses, value: subjects.size, icon: 'book', detail: labels.teaching },
        ]}
      />
      {user?.role === 'dean' && <DeanViewSwitch state={deanView} />}
      <div className={todayStyles.dashboardGrid}>
        <DashboardAgenda lessons={lessons} filters={controls} />
        <DashboardWeek lessons={lessons} />
        <DashboardPanel
          title={labels.studentWork}
          icon="file"
          href="/review"
          linkText={t('Проверка работ')}
        >
          {awaiting.length ? (
            <ul className={todayStyles.tasks}>
              {awaiting.slice(0, 3).map(({ assignment, student, work }) => (
                <li key={work!.id}>
                  <Link href={'/review?work=' + encoded(work!.id)}>
                    <span className={todayStyles.taskIcon}>
                      <Icon name="file" />
                    </span>
                    <span className={todayStyles.taskName}>
                      <strong>{assignment.title}</strong>
                      <small>{student.name}</small>
                    </span>
                    <time dateTime={work!.submittedAt} className={todayStyles.taskDate}>
                      {formatDate(work!.submittedAt, locale)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={todayStyles.empty}>{labels.noReviews}</p>
          )}
          <Link href="/assignments" className={todayStyles.panelAction}>
            <Icon name="file" className="sm" />
            {t('Мои задания')}
            <Icon name="arrow" className="sm" />
          </Link>
        </DashboardPanel>
        <DashboardAnnouncements />
        <ScheduleLoad lessons={lessons} />
      </div>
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

export function GradeEditor({
  lesson,
  student,
  record,
  permissionGranted = false,
  onClose,
}: {
  lesson: Lesson;
  student: User;
  record?: Pick<Grade, 'grade' | 'status' | 'version'>;
  permissionGranted?: boolean;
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
        {journalDate(lessonDay(lesson))}
        {lesson.kind !== 'srsp' && ' · ' + formatTime(lesson.startsAt)} ·{' '}
        {academicTypeLabel(assessmentKind(lesson.kind), locale)}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        aria-busy={busy}
      >
        {!permissionGranted && (
          <GradeRequestLink date={lessonDay(lesson)} lessonId={lesson.id} studentId={student.id} />
        )}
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
          )
            .filter(([option]) => lesson.kind !== 'srsp' || option !== 'absent')
            .map(([option, label]) => (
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
  const linkedLesson =
    scope.historyLessons.find((lesson) => lesson.id === linkedRecord?.assignment.lessonId) ||
    requestedLesson;
  const highlightRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(Boolean(linkedRecord));
  const [sort, setSort] = useState<SortState>({ key: 'name', direction: 'asc' });
  const [view, setView] = useState<JournalView>('weekly');
  const [infoEntry, setInfoEntry] = useState<SemesterJournalEntry | null>(null);
  const [periodSelection, setPeriodSelection] = useState('');
  const [reviewWorkId, setReviewWorkId] = useState<string | null>(null);
  const [reviewChoices, setReviewChoices] = useState<Submission[]>([]);
  const [editing, setEditing] = useState<{ entry: SemesterJournalEntry; studentId: string } | null>(
    null,
  );
  const ui = lessonToolsLabels[locale];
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
  const groupId = scope.official(selectedGroup) || scope.groups[0]?.id || '';
  const subjects = scope.subjects(groupId);
  const selectedSubject = fromLink ? linkedTarget?.subjectId || '' : storage.value.subjectId;
  const subjectId = subjects.some((subject) => subject.id === selectedSubject)
    ? selectedSubject
    : subjects[0]?.id || '';
  const query = fromLink ? '' : storage.value.query;
  const streams = subjectStreams(
    scope.streams.filter((stream) => cohortId(stream) === groupId),
    scope.pairs,
    subjectId,
  );
  const streamIds = streams.map((stream) => stream.id);
  const roster = streams.flatMap((stream) => scope.roster(stream.id));
  const {
    choices: subgroups,
    selected: subgroup,
    students,
  } = journalSubgroups(
    roster,
    fromLink
      ? linkedRecord?.student.subgroup
      : scope.official(storage.value.groupId) === groupId
        ? storage.value.subgroup
        : 0,
  );
  const updateFilters = (next: Partial<typeof emptyJournalFilters>) => {
    setFromLink(false);
    storage.setValue({ groupId, subjectId, query, subgroup, ...next });
  };
  const currentPeriod = journalPeriodOf(now);
  const periods = journalPeriods(data, currentPeriod, streamIds, subjectId);
  const linkedDate = linkedLesson ? lessonDay(linkedLesson) : linkedRecord?.assignment.dueAt;
  const linkedPeriod = fromLink && linkedDate ? journalPeriodOf(linkedDate) : currentPeriod;
  periods.set(periodKey(linkedPeriod), linkedPeriod);
  const period = periods.get(periodSelection) ?? linkedPeriod;
  const selectedPeriod = periodKey(period);
  const { journal, error, retry } = useSemesterJournal(
    groupId && subjectId ? { groupId, subjectId, ...period } : null,
    streamIds,
  );
  const byStudent = new Map(journal?.students.map((row) => [row.studentId, row.entries]));

  const visibleStudents = sortRows(
    students.filter(
      (student) =>
        (!fromLink || !linkedRecord || student.id === linkedRecord.student.id) &&
        journalStudentName(student)
          .toLocaleLowerCase(locale)
          .includes(query.trim().toLocaleLowerCase(locale)),
    ),
    sort,
    (student, key) =>
      key === 'name'
        ? journalStudentName(student)
        : average(
            (byStudent.get(student.id) ?? [])
              .filter((entry) => entry.week === Number(key))
              .map((entry) => (typeof entry.mark === 'number' ? entry.mark : null)),
          ),
    locale,
  );

  const linkedEntryAvailable = Boolean(
    linkedRecord &&
    byStudent
      .get(linkedRecord.student.id)
      ?.some(
        (entry) =>
          entry.kind === 'assignment' &&
          (entry.assignmentIds?.includes(linkedRecord.assignment.id) ||
            entry.id === linkedRecord.assignment.id),
      ),
  );
  useEffect(() => {
    if (!linkedEntryAvailable || view !== 'weekly' || !highlightRef.current) return;
    const element = highlightRef.current;
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
    element.focus({ preventScroll: true });
    const timer = setTimeout(() => setHighlight(false), 5000);
    return () => clearTimeout(timer);
  }, [linkedEntryAvailable, view]);

  const entriesInOrder = (entries: SemesterJournalEntry[]) =>
    [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const subjectName = title(data.subjects, subjectId);
  const groupName = title(scope.groups, groupId);
  function exportJournal() {
    const entries = new Map<string, SemesterJournalEntry>();
    for (const student of visibleStudents) {
      for (const entry of byStudent.get(student.id) ?? [])
        entries.set(entry.kind + ':' + entry.id, entry);
    }
    const columns = entriesInOrder([...entries.values()]);
    const rows: (string | number | null)[][] = [
      [t('Группа'), groupName],
      ...(subgroup ? [[t('Подгруппа'), subgroup]] : []),
      [t('Предмет'), subjectName],
      [t('Семестр'), periodLabel(period, t('Семестр'))],
      [
        t('Студент'),
        ...columns.map((entry) =>
          [journalDate(entry.date), academicTypeLabel(entry.category, locale), entry.title]
            .filter(Boolean)
            .join(' · '),
        ),
        t('Средний балл'),
      ],
    ];
    for (const student of visibleStudents) {
      const ownEntries = byStudent.get(student.id) ?? [];
      const grades = new Map(ownEntries.map((entry) => [entry.kind + ':' + entry.id, entry.mark]));
      rows.push([
        journalStudentName(student),
        ...columns.map((column) => grades.get(column.kind + ':' + column.id) ?? '—'),
        average(ownEntries.map((entry) => (typeof entry.mark === 'number' ? entry.mark : null))),
      ]);
    }
    const suffix = subgroup ? '-subgroup-' + subgroup : '';
    downloadCsv('studyhub-journal-' + periodKey(period) + suffix + '.csv', rows);
  }

  const works = new Map(
    scope.records.flatMap(({ assignment, student, work }) =>
      work ? [[assignment.id + ':' + student.id, work] as const] : [],
    ),
  );
  function actionFor(student: MatrixStudent, entry: SemesterJournalEntry) {
    if (entry.kind === 'lesson' && entry.editable) {
      return { run: () => setEditing({ entry, studentId: student.id }) };
    }
    if (entry.kind === 'assignment') {
      const ids = entry.assignmentIds ?? [entry.id];
      const preferred =
        linkedRecord?.student.id === student.id && ids.includes(linkedRecord.assignment.id)
          ? works.get(linkedRecord.assignment.id + ':' + student.id)
          : undefined;
      const submitted = ids.flatMap((id) => {
        const work = works.get(id + ':' + student.id);
        return work ? [work] : [];
      });
      if (!preferred && submitted.length > 1) return { run: () => setReviewChoices(submitted) };
      const record = preferred || submitted[0];
      if (record)
        return {
          run: () => setReviewWorkId(record.id),
          detail: t(journalWorkLabels[record.status]),
        };
      if (entry.editable && entry.lessonId)
        return { run: () => setEditing({ entry, studentId: student.id }) };
      return { run: () => setInfoEntry(entry), detail: t(journalWorkLabels.missing) };
    }
    return { run: () => setInfoEntry(entry) };
  }

  const infoLesson =
    infoEntry?.kind === 'lesson'
      ? scope.historyLessons.find((lesson) => lesson.id === infoEntry.id)
      : undefined;
  const infoAssignment =
    infoEntry?.kind === 'assignment'
      ? scope.assignments.find((item) => item.id === infoEntry.id)
      : undefined;
  const schedule = infoLesson && lessonSchedule(infoLesson, data.lessons);
  const editingLesson = scope.lessons.find(
    (lesson) => lesson.id === (editing?.entry.lessonId ?? editing?.entry.id),
  );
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
          view === 'weekly' && (
            <button
              type="button"
              className="button"
              disabled={!journal || !visibleStudents.length}
              onClick={exportJournal}
            >
              {t('Скачать CSV')}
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
              onClick={() => updateFilters({ query: '', subgroup: 0 })}
            >
              {ui.showAllStudents}
            </button>
          )}
          {highlight && linkedEntryAvailable && <span role="status">{ui.highlighted}</span>}
        </div>
      )}
      {!scope.groups.length ? (
        <EmptyState
          title={t('Группы ещё не назначены')}
          description={t('Журнал появится после назначения группы и предмета администратором.')}
        />
      ) : (
        <>
          <JournalTabs value={view} onChange={setView} />
          <TeacherFilterPanel
            selection={[groupName, subgroup ? `${t('Подгруппа')} ${subgroup}` : '', subjectName].filter(Boolean).join(' · ')}
            ready={storage.ready}
            status={storage.status}
            count={visibleStudents.length}
            onReset={() => {
              setFromLink(false);
              setPeriodSelection('');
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
              onChange={(value) =>
                updateFilters({ groupId: value, subjectId: '', query: '', subgroup: 0 })
              }
            />
            {subgroups.length > 0 && (
              <Field label={t('Подгруппа')}>
                <Select
                  value={subgroup}
                  onChange={(event) => updateFilters({ subgroup: Number(event.target.value) })}
                >
                  <option value={0}>
                    {t('Вся группа')} ({roster.length})
                  </option>
                  {subgroups.map(([number, count]) => (
                    <option key={number} value={number}>
                      {t('Подгруппа')} {number} ({count})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <SearchSelect
              label={t('Предмет')}
              resetKey={resetKey}
              value={subjectId}
              options={subjects}
              placeholder={t('Предмет')}
              onChange={(value) => updateFilters({ subjectId: value })}
            />
            <Field label={t('Семестр')}>
              <Select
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
              </Select>
            </Field>
            <Field label={t('Поиск студента')}>
              <input
                type="search"
                placeholder={t('Поиск студента…')}
                value={query}
                onChange={(event) => updateFilters({ query: event.target.value })}
              />
            </Field>
          </TeacherFilterPanel>
          {!subjectId ? (
            <EmptyState title={t('Журнал пока недоступен')} />
          ) : !journal ? (
            <JournalFeedback error={error} retry={retry} />
          ) : !visibleStudents.length ? (
            <EmptyState
              title={t('Студентов не найдено')}
              description={t('Измените поиск или выберите другую группу.')}
            />
          ) : view === 'results' ? (
            <PeriodJournal
              key={groupId + ':' + subjectId + ':' + selectedPeriod}
              subgroup={subgroup}
              groupName={groupName}
              subjectId={subjectId}
              students={visibleStudents}
              journal={journal}
              period={period}
              retry={retry}
            />
          ) : (
            <section aria-label={subjectName + ' · ' + groupName}>
              <TeacherWeekTable
                key={groupId + ':' + subjectId + ':' + selectedPeriod}
                referenceDate={
                  fromLink && linkedDate ? dateKey(linkedDate) : dateKey(new Date(now))
                }
                weeks={journal.weeks}
                students={visibleStudents.map((student) => ({
                  id: student.id,
                  name: journalStudentName(student),
                  entries: byStudent.get(student.id) ?? [],
                }))}
                sort={sort}
                onSort={setSort}
                actionFor={actionFor}
                highlight={
                  linkedRecord
                    ? {
                        assignmentId: linkedRecord.assignment.id,
                        studentId: linkedRecord.student.id,
                        active: highlight,
                        ref: highlightRef,
                      }
                    : undefined
                }
              />
              <p className="journal-help">
                {t(
                  'Нажмите ячейку занятия, чтобы изменить отметку. Ячейка задания открывает проверку работы.',
                )}
              </p>
            </section>
          )}
        </>
      )}
      {infoEntry && (
        <Modal
          title={t(infoEntry.kind === 'lesson' ? 'Сведения о занятии' : 'Сведения о задании')}
          onClose={() => setInfoEntry(null)}
        >
          <dl className="journal-column-details">
            <dt>{t('Предмет')}</dt>
            <dd>{subjectName}</dd>
            <dt>{t('Группа')}</dt>
            <dd>{groupName}</dd>
            <dt>{t('Тип занятия')}</dt>
            <dd>{academicTypeLabel(infoEntry.category, locale)}</dd>
            {infoAssignment && (
              <>
                <dt>{t('Название задания')}</dt>
                <dd>{infoAssignment.title}</dd>
                <dt>{t('Срок сдачи (UTC+5)')}</dt>
                <dd>
                  <time dateTime={infoAssignment.dueAt}>
                    {journalDate(infoAssignment.dueAt, true)} · {formatTime(infoAssignment.dueAt)}
                  </time>
                </dd>
              </>
            )}
            {infoEntry.kind === 'lesson' && (
              <>
                <dt>{t('Дата')}</dt>
                <dd>
                  <time dateTime={infoEntry.date}>{journalDate(infoEntry.date, true)}</time>
                </dd>
              </>
            )}
            {schedule?.startsAt && (
              <>
                <dt>{t('Время занятия')}</dt>
                <dd>
                  {formatTime(schedule.startsAt)}
                  {schedule.endsAt && '–' + formatTime(schedule.endsAt)}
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
      {reviewChoices.length > 0 && (
        <Modal title={t('Проверка работ')} onClose={() => setReviewChoices([])}>
          <div className="drawer-section">
            {reviewChoices.map((work) => (
              <button
                key={work.id}
                type="button"
                className="button full"
                onClick={() => {
                  setReviewChoices([]);
                  setReviewWorkId(work.id);
                }}
              >
                {data.assignments.find((item) => item.id === work.assignmentId)?.title}
                {' · '}
                {work.grade ?? t(journalWorkLabels[work.status])}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {editing && editingLesson && editingStudent && (
        <GradeEditor
          key={editingLesson.id + ':' + editingStudent.id}
          lesson={editingLesson}
          student={editingStudent}
          record={
            editing.entry.version === null
              ? undefined
              : {
                  version: editing.entry.version,
                  grade: typeof editing.entry.mark === 'number' ? editing.entry.mark : null,
                  status:
                    typeof editing.entry.mark === 'number'
                      ? 'graded'
                      : editing.entry.mark === 'Н'
                        ? 'absent'
                        : editing.entry.mark === 'н.п.'
                          ? 'not_required'
                          : 'unmarked',
                }
          }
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

export function ReviewWorkspace({
  work,
  assignment,
  student,
  onBack,
  onNext,
  permissionGranted = false,
}: {
  work: Submission;
  assignment: Assignment;
  student: User;
  onBack: () => void;
  onNext?: () => void;
  permissionGranted?: boolean;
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
                  {submittedLate(work.submittedAt, assignment.dueAt) &&
                    ' · ' + deadlineLabels[locale].handedInLate}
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
          {!permissionGranted && (
            <GradeRequestLink
              studentId={student.id}
              date={
                data.lessons.find((l) => l.id === assignment.lessonId)?.date ||
                campusDate(Date.parse(assignment.dueAt))
              }
              {...(assignment.lessonId
                ? { lessonId: assignment.lessonId }
                : { assignmentId: assignment.id })}
            />
          )}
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
        groupId: scope.official(linkedAssignment.groupId),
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
        scope.matchesGroup(record.assignment.groupId, groupId) &&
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
        <div className="tabs submission-status-tabs" role="group" aria-label={t('Статус проверки')}>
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
                    scope.matchesGroup(assignment.groupId, groupId) &&
                    (!filters.subjectId || assignment.subjectId === filters.subjectId) &&
                    (!filters.type || assignment.type === filters.type),
                )
                .map((assignment) => ({
                  id: assignment.id,
                  name: assignment.title + ' · ' + streamLabel(scope.streamById.get(assignment.groupId)!, locale),
                }))}
              onChange={(value) => updateFilters({ assignmentId: value })}
            />
          }
        />
      </TeacherFilterPanel>
      <div
        className="card teacher-table-wrap review-table-scroll"
        role={rows.length ? 'region' : undefined}
        aria-label={rows.length ? t('Работы на проверку') : undefined}
        tabIndex={rows.length ? 0 : undefined}
      >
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
                        <time dateTime={record.work.submittedAt}>
                          {formatDate(record.work.submittedAt, locale)} ·{' '}
                          {formatTime(record.work.submittedAt)}
                        </time>
                        {submittedLate(record.work.submittedAt, record.assignment.dueAt) && (
                          <div className="work-meta">{deadlineLabels[locale].handedInLate}</div>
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
    formLessonKind(initialType) === 'srsp' ? 'srsp' : 'practice',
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
  const today = campusDate(now);
  const [dueDate, setDueDate] = useState('');
  const nextMinute = now + 60_000;
  const earliestDate = campusDate(nextMinute);
  const plannedLessons = scope.lessons.filter(
    (lesson) =>
      groupId && scope.matchesGroup(lesson.groupId, groupId) &&
      lesson.subjectId === subjectId &&
      lesson.status === 'scheduled' &&
      !lesson.archivedAt &&
      ['practice', 'srsp'].includes(formLessonKind(lesson.kind) || '') &&
      lesson.date >= today,
  );
  const eligibleLessons = plannedLessons.filter((lesson) => {
    if (
      formLessonKind(lesson.kind) === 'srsp' &&
      !data.lessons.some(
        (practice) =>
          practice.id === lesson.practiceId &&
          practice.status === 'scheduled' &&
          !practice.archivedAt &&
          practice.groupId === lesson.groupId &&
          practice.subjectId === subjectId &&
          formLessonKind(practice.kind) === 'practice',
      )
    )
      return false;
    return (
      subjectsForDate(data, lesson.groupId, lesson.date).some((subject) => subject.id === subjectId) &&
      teachersForSubject(data, lesson.groupId, subjectId).some((teacher) => teacher.id === user?.id)
    );
  });
  const availableKinds = (['practice', 'srsp'] as const).filter((value) =>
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
    const dueAt = new Date(`${value('dueDate')}T${value('dueTime')}:00+05:00`);
    if (!scope.pairs.some((pair) => pair.groupId === linkedLesson.groupId && pair.subjectId === subjectId)) {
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
      const input = {
        title: value('title'),
        description: value('description'),
        steps,
        lessonId: linkedLesson.id,
        groupId: linkedLesson.groupId,
        subjectId,
        teacherId: user.id,
        dueAt: dueAt.toISOString(),
      };
      const attachment = form.get('attachment');
      if (attachment instanceof File && attachment.name) {
        if (
          !attachment.size ||
          attachment.size > maxSubmissionBytes ||
          !allowedSubmissionExtensions.some(
            (ext) => ext === attachment.name.split('.').pop()?.toLowerCase(),
          )
        )
          throw new Error(
            t(
              'Выберите непустой PDF, DOCX, ZIP, SQL, TXT или изображение до 3 МБ. Имя — до 120 символов.',
            ),
          );
        const upload = new FormData();
        for (const [key, value] of Object.entries(input))
          upload.append(key, typeof value === 'string' ? value : JSON.stringify(value));
        upload.append('file', attachment);
        await mutate('POST', '/api/assignments', upload);
      } else {
        await mutate('POST', '/api/assignments', input);
      }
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
            <div role="group" aria-label={labels.assignmentType} className="tabs lesson-kind-tabs">
              {(['practice', 'srsp'] as const).map((option) => (
                <button
                  type="button"
                  key={option}
                  className={nextKind === option ? 'active' : ''}
                  aria-pressed={nextKind === option}
                  disabled={!availableKinds.includes(option)}
                  onClick={() => {
                    setKind(option);
                    setSelectedLesson('');
                    setError('');
                  }}
                >
                  {academicTypeLabel(option, locale)}
                </button>
              ))}
            </div>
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
                (nextKind === 'srsp' ? '' : ' · ' + formatTime(lesson.startsAt)) +
                ' · ' +
                t(lessonKindLabel(lesson.kind)) +
                ' · ' + streamLabel(scope.streamById.get(lesson.groupId)!, locale),
            }))}
            placeholder={labels.choose}
            onChange={(value) => {
              setSelectedLesson(value);
              setError('');
            }}
          />
          {subjectId && !lessons.length && (
            <p className="small muted" role="status">
              {plannedLessons.length
                ? t(missingConfiguration)
                : t('На сегодня и последующие даты занятий нет.')}
            </p>
          )}
          {linkedLesson && linkedSchedule && (
            <div className="assignment-create-context" role="status">
              <Icon name="calendar" className="sm" />
              <div>
                <strong>
                  {streamLabel(scope.streamById.get(linkedLesson.groupId)!, locale)} · {title(data.subjects, subjectId)}
                </strong>
                <p>
                  {formatDate(linkedSchedule.date, locale)}
                  {nextKind !== 'srsp' && ' · ' + formatTime(linkedSchedule.startsAt)}
                  {nextKind !== 'srsp' &&
                    linkedSchedule.roomId &&
                    ` · ${t('Аудитория')} ${title(data.rooms, linkedSchedule.roomId)}`}
                </p>
                {linkedLesson.kind === 'srsp' && <p>{labels.inherited}</p>}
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
          <Field label={t('Прикрепить файл к заданию')}>
            <FilePicker
              name="attachment"
              accept={allowedSubmissionExtensions.map((ext) => '.' + ext).join(',')}
              aria-describedby={`${fieldId}-file`}
            />
            <small id={`${fieldId}-file`}>
              {t('PDF, DOCX, ZIP, SQL, TXT или изображение · до 3 МБ')}
            </small>
          </Field>
          <div className="assignment-create-grid">
            <Field label={t('Дата сдачи')}>
              <input
                type="date"
                name="dueDate"
                value={dueDate}
                min={earliestDate}
                onChange={(event) => setDueDate(event.target.value)}
                required
              />
            </Field>
            <Field label={t('Время сдачи по Астане (UTC+5)')}>
              <input
                type="time"
                name="dueTime"
                min={
                  dueDate === earliestDate ? formatTime(new Date(nextMinute).toISOString()) : undefined
                }
                required
              />
            </Field>
          </div>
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
  const [order, setOrder] = useState<AssignmentOrder>('due-asc');
  const [info, setInfo] = useState<Assignment | null>(null);
  const overview = new Map<string, Record<WorkStatus, number>>();
  const emptyCounts: Record<WorkStatus, number> = {
    submitted: 0,
    reviewed: 0,
    revision: 0,
    missing: 0,
  };
  for (const record of scope.records) {
    const id = record.assignment.id;
    const counts = overview.get(id) || { ...emptyCounts };
    counts[record.work?.status || 'missing']++;
    overview.set(id, counts);
  }
  const assignments = scope.assignments.filter(
    (assignment) =>
      scope.matchesGroup(assignment.groupId, filters.groupId) &&
      (!filters.subjectId || assignment.subjectId === filters.subjectId) &&
      (!filters.type || assignment.type === filters.type) &&
      (!filters.query.trim() ||
        assignment.title
          .toLocaleLowerCase(locale)
          .includes(filters.query.trim().toLocaleLowerCase(locale))) &&
      teacherDeadlineMatches(assignment.dueAt, filters.deadline, now) &&
      (filters.status === 'all' || (overview.get(assignment.id)?.[filters.status] ?? 0) > 0),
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
        <AssignmentSortSelect value={order} onChange={setOrder} />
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
          {orderedAssignments(assignments, order, locale).map((assignment) => {
            const counts = overview.get(assignment.id) || emptyCounts;
            return (
              <article className="card teacher-assignment-card" key={assignment.id}>
                <header className="teacher-assignment-heading">
                  <h2>{assignment.title}</h2>
                  <p className="teacher-assignment-labels">
                    <span>{streamLabel(scope.streamById.get(assignment.groupId)!, locale)}</span>
                    <span>{title(data.subjects, assignment.subjectId)}</span>
                    <span>{t(academicTypeLabel(assignment.type, locale))}</span>
                  </p>
                  <p className="teacher-assignment-due">
                    <span>{t('Срок:')}</span>{' '}
                    <time dateTime={assignment.dueAt}>
                      {formatDate(assignment.dueAt, locale)}, {formatTime(assignment.dueAt)}
                    </time>
                  </p>
                </header>
                <div className="teacher-assignment-counts">
                  {(['submitted', 'reviewed', 'revision', 'missing'] as WorkStatus[]).map(
                    (status) => (
                      <div key={status} data-work-status={status}>
                        <strong>{counts[status]}</strong>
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

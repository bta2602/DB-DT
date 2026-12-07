import type { Bootstrap, PeriodMarks, User } from './api-contract';
import { reviewedMean } from './assessment-controls.mjs';
import { assessmentKind } from './assessment-kind.mjs';
import { dateKey, gradeLabel } from './client-utils';
import type { Locale } from './i18n';
import { finalGradeFor, isPeriodScore } from './final-grade.mjs';
import { lessonPeriod } from './lesson-rules.mjs';

type Student = Pick<User, 'id' | 'groupId'>;
type Period = Pick<PeriodMarks, 'academicYear' | 'semester'>;
type Category = ReturnType<typeof assessmentKind>;

export type StudentJournalEntry = {
  id: string;
  date: string;
  category: Category;
  title: string;
  mark: number | 'Н' | 'н.п.' | null;
  comment: string;
};

const dayMs = 86_400_000;
const teachingWeeks = 15;
const categoryOrder: Record<Category, number> = { lecture: 0, practice: 1, srsp: 2 };

function firstTeachingMonday({ academicYear, semester }: Period) {
  const first = new Date(
    semester === 1 ? Date.UTC(academicYear, 8, 1) : Date.UTC(academicYear + 1, 0, 1),
  );
  return first.getTime() + ((8 - first.getUTCDay()) % 7) * dayMs;
}

const calendarDay = (value: string | null | undefined) =>
  value && Number.isFinite(Date.parse(value)) ? dateKey(value) : '';

function compareEntries(a: StudentJournalEntry, b: StudentJournalEntry) {
  return (
    a.date.localeCompare(b.date) ||
    categoryOrder[a.category] - categoryOrder[b.category] ||
    a.id.localeCompare(b.id)
  );
}

function journalEntries(data: Bootstrap, user: Student, subjectId: string) {
  const matches = (item: { groupId: string; subjectId: string }) =>
    item.groupId === user.groupId && item.subjectId === subjectId;
  const lessons = data.lessons.filter(matches);
  const lessonsById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const datesById = new Map(
    lessons.map((lesson) => {
      const practice = lesson.practiceId && lessonsById.get(lesson.practiceId);
      const date = practice ? calendarDay(practice.date || practice.startsAt) : '';
      return [lesson.id, date || calendarDay(lesson.date || lesson.startsAt)];
    }),
  );
  const grades = new Map(
    data.grades
      .filter((record) => record.studentId === user.id)
      .map((grade) => [grade.lessonId, grade]),
  );
  const reviewed = new Map(
    data.submissions
      .filter((record) => record.studentId === user.id && record.status === 'reviewed')
      .map((entry) => [entry.assignmentId, entry]),
  );
  const entries: StudentJournalEntry[] = [];

  const tasks = data.assignments.filter(matches);
  const linked = new Map<string, typeof tasks>();
  for (const task of tasks) {
    if (!task.lessonId || !lessonsById.has(task.lessonId)) continue;
    const group = linked.get(task.lessonId) ?? [];
    group.push(task);
    linked.set(task.lessonId, group);
  }
  for (const lesson of lessons) {
    const label = gradeLabel(grades.get(lesson.id));
    const date = datesById.get(lesson.id);
    const work = linked.get(lesson.id) ?? [];
    const reviews = work.map((item) => reviewed.get(item.id));
    const mark =
      reviewedMean(
        reviews.flatMap((item) => (typeof item?.grade === 'number' ? [item.grade] : [])),
      ) ?? (label === '—' ? null : label);
    if (!date || (mark === null && (lesson.archivedAt || lesson.status === 'cancelled'))) continue;
    entries.push({
      id: work.length ? 'work-' + work[0].id : 'lesson-' + lesson.id,
      date,
      category: assessmentKind(lesson.kind),
      title: work.map((item) => item.title).join(' · '),
      mark,
      comment: reviews
        .map((item) => item?.comment)
        .filter(Boolean)
        .join(' · '),
    });
  }

  for (const assignment of tasks) {
    if (assignment.lessonId && lessonsById.has(assignment.lessonId)) continue;
    const submission = reviewed.get(assignment.id);
    const date = calendarDay(assignment.dueAt) || calendarDay(submission?.submittedAt);
    if (date)
      entries.push({
        id: 'work-' + assignment.id,
        date,
        category: assessmentKind(assignment.type),
        title: assignment.title,
        mark: submission?.grade ?? null,
        comment: submission?.comment ?? '',
      });
  }

  return entries.sort(compareEntries);
}

const semesterIndex = (period: Period) => period.academicYear * 2 + period.semester;

export function studentArchiveTerms(
  records: Bootstrap['archivedResults'],
  studentId: string,
  current: Period,
  locale: Locale,
) {
  type Row = { id: string; title: string; r1: number; r2: number; exam: number; final: number | null };
  const terms = new Map<number, Period & { rows: Row[] }>();
  for (const record of records ?? []) {
    if (record.studentId !== studentId || (record.semester !== 1 && record.semester !== 2)) continue;
    const period = { academicYear: record.academicYear, semester: record.semester } as Period;
    const key = semesterIndex(period);
    if (key >= semesterIndex(current)) continue;
    const term = terms.get(key) ?? { ...period, rows: [] };
    term.rows.push({
      id: record.subjectId,
      title: record[locale],
      r1: record.r1,
      r2: record.r2,
      exam: record.examScore,
      final: finalGradeFor(record),
    });
    terms.set(key, term);
  }
  for (const term of terms.values()) term.rows.sort((a, b) => a.title.localeCompare(b.title, locale));
  return [...terms.values()].sort((a, b) => semesterIndex(b) - semesterIndex(a));
}

export function currentPlanSubject(data: Bootstrap, groupId: string | null | undefined, current: Period) {
  const active = new Set(data.groupSubjects
    .filter(plan => plan.groupId === groupId && semesterIndex(plan) === semesterIndex(current))
    .map(plan => plan.subjectId));
  return data.subjects.find(subject => active.has(subject.id)) ?? data.subjects[0];
}

export function studentJournalCalendar(data: Bootstrap, user: Student, subjectId: string, current: Period) {
  const periods = new Map<number, Period>();
  const recorded = new Set<number>();
  const active = semesterIndex(current);
  function add(period: Period, hasRecords = false) {
    const key = semesterIndex(period);
    periods.set(key, { academicYear: period.academicYear, semester: period.semester });
    if (hasRecords) recorded.add(key);
  }
  const matches = (item: { groupId: string; subjectId: string }) =>
    item.groupId === user.groupId && item.subjectId === subjectId;
  for (const plan of data.groupSubjects.filter(matches)) add(plan);
  for (const marks of data.periodMarks) if (matches(marks) && marks.studentId === user.id) add(marks, true);
  for (const { date } of journalEntries(data, user, subjectId)) {
    const { academicYear, semester } = lessonPeriod(date);
    add({ academicYear, semester: semester === 1 ? 1 : 2 }, true);
  }
  const keys = [...periods.keys()].sort((a,b) => a-b);
  const preferred = periods.has(active) ? active
    : keys.findLast(key => key < active && recorded.has(key)) ?? keys.find(key => key > active) ?? keys.at(-1);
  const defaultPeriod = preferred === undefined ? current : periods.get(preferred)!;
  add(current);
  return { periods: [...periods.values()].sort((a,b) => semesterIndex(b)-semesterIndex(a)), defaultPeriod };
}

export function buildStudentJournal(
  data: Bootstrap,
  user: Student,
  subjectId: string,
  period: Period,
) {
  const first = firstTeachingMonday(period);
  const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);
  const weeks = Array.from({ length: teachingWeeks }, (_, index) => {
    const start = first + index * 7 * dayMs;
    return {
      number: index + 1,
      start: isoDate(start),
      end: isoDate(start + 6 * dayMs),
      entries: [] as StudentJournalEntry[],
    };
  });
  const outside: StudentJournalEntry[] = [];
  for (const entry of journalEntries(data, user, subjectId)) {
    const { academicYear, semester } = lessonPeriod(entry.date);
    if (academicYear !== period.academicYear || semester !== period.semester) continue;
    const index = Math.floor((Date.parse(entry.date) - first) / (7 * dayMs));
    (weeks[index]?.entries ?? outside).push(entry);
  }

  const marks = data.periodMarks.find(
    (record) =>
      record.studentId === user.id &&
      record.groupId === user.groupId &&
      record.subjectId === subjectId &&
      record.academicYear === period.academicYear &&
      record.semester === period.semester,
  );
  const admissionRating =
    isPeriodScore(marks?.r1) && isPeriodScore(marks?.r2)
      ? (Math.round(marks.r1 * 100) + Math.round(marks.r2 * 100)) / 200
      : null;

  return { weeks, outside, marks, admissionRating };
}

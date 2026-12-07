import { reviewedMean } from './assessment-controls.mjs';
import { assessmentKind } from './assessment-kind.mjs';
import { finalGradeFor, isPeriodScore } from './final-grade.mjs';
import { campusDate, lessonPeriod, validateLessonDate } from './lesson-rules.mjs';
import { calendarKey, readGroupCalendarSetting } from './term-calendar.mjs';

const day = 86_400_000;
const twoDecimals = (n) => Math.round(n * 100) / 100;
const scoreOf = (value) => (value == null ? null : Number(value) / 100);
const isoDate = (time) => new Date(time).toISOString().slice(0, 10);
const nextDay = (date) => isoDate(Date.parse(date) + day);
const calendarDate = (time) => (time && Number.isFinite(Date.parse(time)) ? campusDate(time) : '');
const rawMean = (scores) =>
  scores.length ? scores.reduce((total, score) => total + score, 0) / scores.length : null;
export const semesterCalendarKey = calendarKey;

export function semesterCalendar({ academicYear, semester }, stored) {
  const first = new Date(
    semester === 1 ? Date.UTC(academicYear, 8, 1) : Date.UTC(academicYear + 1, 0, 1),
  );
  const monday = first.getTime() + ((8 - first.getUTCDay()) % 7) * day;
  const calendar = stored
    ? JSON.parse(stored)
    : {
        weeks: Array.from({ length: 15 }, (_, i) => ({
          start: isoDate(monday + i * 7 * day),
          end: isoDate(monday + (i * 7 + 6) * day),
        })),
      };
  const weekCount = calendar.shortTerm ? 10 : 15;
  if (!Array.isArray(calendar.weeks) || calendar.weeks.length !== weekCount) {
    throw new RangeError('Календарь должен содержать 15 учебных недель.');
  }
  const weeks = calendar.weeks.map(({ start, end }, index) => ({
    number: index + 1,
    start: validateLessonDate(start),
    end: validateLessonDate(end),
  }));
  if (
    weeks.some(({ start, end }, index) => start > end || (index && weeks[index - 1].end >= start))
  ) {
    throw new RangeError('Учебные недели должны идти по порядку и не пересекаться.');
  }
  const firstWeeks = Math.ceil((weekCount - 1) / 2);
  const rk1OpensOn = validateLessonDate(calendar.rk1OpensOn ?? nextDay(weeks[firstWeeks - 1].end));
  const rk2OpensOn = validateLessonDate(calendar.rk2OpensOn ?? nextDay(weeks.at(-1).end));
  const examOpensOn = validateLessonDate(calendar.examOpensOn ?? rk2OpensOn);
  if (
    rk1OpensOn <= weeks[firstWeeks - 1].end ||
    rk2OpensOn <= weeks.at(-1).end ||
    examOpensOn < rk2OpensOn
  ) {
    throw new RangeError('Ввод результатов не может начинаться до окончания учебных недель.');
  }
  return {
    weeks,
    firstWeeks,
    daysOff: (calendar.daysOff ?? []).map(validateLessonDate),
    rk1OpensOn,
    rk2OpensOn,
    examOpensOn,
  };
}

function groupByStudent(rows) {
  const result = new Map();
  for (const record of rows) {
    if (!result.has(record.student_id)) result.set(record.student_id, []);
    result.get(record.student_id).push(record);
  }
  return result;
}

function assessPeriod(entries, first, last, today, opensOn) {
  const required = entries.filter(
    (entry) => entry.required && entry.week >= first && entry.week <= last,
  );
  const scores = required.flatMap(({ mark }) => (typeof mark === 'number' ? [mark] : []));
  const missing = required.filter(({ mark }) => mark === null).length;
  const average = rawMean(scores);
  const reason =
    today < opensOn
      ? 'waiting'
      : missing
        ? 'incomplete'
        : average === null
          ? 'no-assessments'
          : null;
  return { average, scores, stage: { reason, missing, opensOn } };
}

function resultsFor(period, studentId, entries, saved, calendar, today) {
  const first = assessPeriod(entries, 1, calendar.firstWeeks, today, calendar.rk1OpensOn);
  const second = assessPeriod(
    entries,
    calendar.firstWeeks + 1,
    calendar.weeks.length,
    today,
    calendar.rk2OpensOn,
  );
  const rk1 = scoreOf(saved?.rk1);
  const rk2 = scoreOf(saved?.rk2);
  const examScore = scoreOf(saved?.exam_score);
  const r1 =
    first.stage.reason === null && rk1 !== null ? twoDecimals((first.average + rk1) / 2) : null;
  const r2 =
    second.stage.reason === null && rk2 !== null ? twoDecimals((second.average + rk2) / 2) : null;
  const admission =
    r1 === null || r2 === null
      ? null
      : twoDecimals(rawMean([...first.scores, ...second.scores, rk1, rk2]));
  const missing = first.stage.missing + second.stage.missing;
  const examReason =
    today < calendar.examOpensOn
      ? 'waiting'
      : missing
        ? 'incomplete'
        : admission === null
          ? 'needs-ratings'
          : admission < 50
            ? 'not-admitted'
            : null;
  return {
    ...period,
    studentId,
    rk1,
    rk2,
    r1,
    r2,
    current1: first.stage.reason === null ? first.average : null,
    current2: second.stage.reason === null ? second.average : null,
    admissionRating: admission,
    examScore,
    finalGrade: examReason === null ? finalGradeFor({ r1, r2, examScore }) : null,
    version: Number(saved?.version ?? 0),
    stages: {
      rk1: first.stage,
      rk2: second.stage,
      examScore: { reason: examReason, missing, opensOn: calendar.examOpensOn },
    },
  };
}

function lessonMark(row) {
  if (row?.status === 'graded' && isPeriodScore(row.grade)) return row.grade;
  if (row?.status === 'not_required') return 'н.п.';
  if (row?.status === 'absent') return 'Н';
  return null;
}

function journalEntries(templates, grades, reviews) {
  const byLesson = new Map(grades.map((grade) => [grade.lesson_id, grade]));
  const byAssignment = new Map(reviews.map((review) => [review.assignment_id, review]));
  return templates.flatMap((template) => {
    const lesson = template.kind === 'lesson' ? template : null;
    const record = lesson && byLesson.get(lesson.id);
    const works = lesson ? lesson.assignments : [template];
    const reviewed = works.flatMap((work) => {
      const review = byAssignment.get(work.id);
      return isPeriodScore(review?.grade) ? [{ work, review }] : [];
    });
    const mark = reviewedMean(reviewed.map(({ review }) => review.grade)) ?? lessonMark(record);
    if (mark === null && !template.active) return [];
    const first = works[0];
    return [
      {
        ...template,
        id: first?.id ?? template.id,
        kind: first ? 'assignment' : 'lesson',
        lessonId: lesson?.id,
        assignmentIds: works.map((work) => work.id),
        title: works.map((work) => work.title).join(' · '),
        mark,
        comment: reviewed
          .filter(({ review }) => review.comment)
          .map(({ work, review }) =>
            works.length === 1 ? review.comment : work.title + ' — ' + review.comment,
          )
          .join('\n'),
        editable: Boolean(lesson?.editable && !reviewed.length),
        version: record ? Number(record.version) : null,
        required: template.active || typeof mark === 'number',
      },
    ];
  });
}

/** @returns {import('./api-contract').SemesterJournal} */
export function assembleSemesterJournal({
  period,
  actorId,
  roster,
  lessons,
  assignments,
  grades,
  reviews,
  savedMarks,
  calendarSetting,
  now = Date.now(),
}) {
  const calendar = semesterCalendar(period, calendarSetting);
  const today = campusDate(now);
  const lessonsById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const graded = groupByStudent(grades);
  const reviewed = groupByStudent(reviews);
  const checkpoints = new Map(savedMarks.map((mark) => [mark.student_id, mark]));
  const templates = [];
  function position(date) {
    if (!date) return null;
    const week = calendar.weeks.find(({ start, end }) => start <= date && date <= end);
    if (week) return { date, week: week.number };
    const dated = lessonPeriod(date);
    return dated.academicYear === period.academicYear && dated.semester === period.semester
      ? { date, week: null }
      : null;
  }
  for (const lesson of lessons) {
    const category = assessmentKind(lesson.kind);
    const location = position(calendarDate(lesson.practice_starts_at ?? lesson.starts_at));
    if (!location) continue;
    const active = !lesson.archived_at && lesson.status !== 'cancelled';
    templates.push({
      ...location,
      id: lesson.id,
      teacherId: lesson.teacher_id,
      kind: 'lesson',
      category,
      title: '',
      assignments: [],
      active,
      editable:
        active &&
        lesson.teacher_id === actorId &&
        (category === 'srsp' ? location.date <= today : Date.parse(lesson.starts_at) <= now),
    });
  }
  const slots = new Map(templates.map((template) => [template.id, template]));
  for (const assignment of assignments) {
    const slot = slots.get(assignment.lesson_id);
    if (slot && slot.teacherId === assignment.teacher_id) {
      slot.assignments.push(assignment);
      continue;
    }
    const lesson = lessonsById.get(assignment.lesson_id);
    const location = position(
      calendarDate(lesson?.practice_starts_at ?? lesson?.starts_at ?? assignment.due_at),
    );
    if (!location) continue;
    templates.push({
      ...location,
      id: assignment.id,
      teacherId: assignment.teacher_id,
      kind: 'assignment',
      category: assessmentKind(assignment.type),
      title: assignment.title,
      lessonId: assignment.lesson_id,
      editable: false,
      active: !lesson || (!lesson.archived_at && lesson.status !== 'cancelled'),
    });
  }
  templates.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return {
    weeks: calendar.weeks,
    students: roster.map(({ id }) => {
      const entries = journalEntries(templates, graded.get(id) ?? [], reviewed.get(id) ?? []);
      // The shared course result uses every control. Individual marks and feedback
      // are visible only to the student or to the instructor who owns the activity.
      const visibleEntries = actorId
        ? entries.filter((entry) => entry.teacherId === actorId)
        : entries;
      return {
        studentId: id,
        entries: visibleEntries.map(
          ({
            id,
            kind,
            category,
            date,
            week,
            title,
            mark,
            editable,
            version,
            comment,
            lessonId,
            assignmentIds,
          }) => ({
            id,
            kind,
            category,
            date,
            week,
            title,
            mark,
            editable,
            version,
            comment,
            lessonId,
            assignmentIds,
          }),
        ),
        marks: resultsFor(period, id, entries, checkpoints.get(id), calendar, today),
      };
    }),
  };
}

export async function readSemesterJournal(db, period, actorId, studentId) {
  const { groupId, subjectId, academicYear, semester } = period;
  const courseArgs = [groupId, subjectId];
  const studentArgs = studentId ? [studentId] : [];
  const [roster, lessons, assignments, grades, reviews, savedMarks, setting] = await Promise.all([
    db
      .prepare(
        `SELECT id FROM auth_users WHERE role='student' AND group_id=?
      ${studentId ? 'AND id=?' : ''} ORDER BY created_at,id`,
      )
      .all(groupId, ...studentArgs),
    db
      .prepare(
        `SELECT l.id,l.teacher_id,l.starts_at,l.kind,l.status,l.archived_at,
      p.starts_at AS practice_starts_at FROM school_lessons l
      LEFT JOIN school_lessons p ON p.id=l.practice_id WHERE l.group_id=? AND l.subject_id=?`,
      )
      .all(...courseArgs),
    db
      .prepare(
        `SELECT id,teacher_id,lesson_id,type,title,due_at FROM school_assignments
      WHERE group_id=? AND subject_id=? ORDER BY due_at,id`,
      )
      .all(...courseArgs),
    db
      .prepare(
        `SELECT g.lesson_id,g.student_id,g.grade,g.status,g.version FROM school_grades g
      JOIN school_lessons l ON l.id=g.lesson_id WHERE l.group_id=? AND l.subject_id=?
      ${studentId ? 'AND g.student_id=?' : ''}`,
      )
      .all(...courseArgs, ...studentArgs),
    db
      .prepare(
        `SELECT s.assignment_id,s.student_id,s.grade,s.comment FROM school_submissions s
      JOIN school_assignments a ON a.id=s.assignment_id
      WHERE a.group_id=? AND a.subject_id=? AND s.status='reviewed'
      ${studentId ? 'AND s.student_id=?' : ''}`,
      )
      .all(...courseArgs, ...studentArgs),
    db
      .prepare(
        `SELECT student_id,rk1,rk2,exam_score,version FROM school_period_marks
      WHERE group_id=? AND subject_id=? AND academic_year=? AND semester=?
      ${studentId ? 'AND student_id=?' : ''}`,
      )
      .all(...courseArgs, academicYear, semester, ...studentArgs),
    readGroupCalendarSetting(db, { ...period, groupId }),
  ]);
  return assembleSemesterJournal({
    period,
    actorId,
    roster,
    lessons,
    assignments,
    grades,
    reviews,
    savedMarks,
    calendarSetting: setting?.value,
  });
}

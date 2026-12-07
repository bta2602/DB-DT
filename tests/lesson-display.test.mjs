import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lessonSchedule,
  lessonSortKey,
  isVisibleLesson,
  lessonConflicts,
} from '../lib/studyhub/client-utils.ts';
import {
  scheduleScope,
  matchesScheduleFilters,
  emptyScheduleFilters,
} from '../lib/studyhub/schedule-filters.ts';
import { scopeBootstrap } from '../lib/studyhub/policy.mjs';
import { calendarLayout } from '../lib/studyhub/calendar-layout.ts';

const practice = {
  id: 'p',
  groupId: 'g',
  teacherId: 't',
  roomId: 'r',
  kind: 'practice',
  status: 'scheduled',
  slotId: 'p1',
  date: '2026-11-17',
  startsAt: '2026-11-17T03:00:00.000Z',
  endsAt: '2026-11-17T03:50:00.000Z',
};
const srsp = {
  ...practice,
  id: 's',
  kind: 'srsp',
  practiceId: 'p',
  roomId: null,
  slotId: null,
  startsAt: null,
  endsAt: null,
};
test('SRSP display follows only its linked practice and does not mutate the stored lesson', () => {
  const other = { ...practice, id: 'other', roomId: 'elsewhere' };
  const moved = {
    ...practice,
    roomId: '1101',
    slotId: 'p12',
    date: '2026-11-18',
    startsAt: '2026-11-18T13:35:00.000Z',
    endsAt: '2026-11-18T14:25:00.000Z',
  };
  assert.deepEqual(lessonSchedule(srsp, [other, moved]), {
    roomId: null,
    slotId: null,
    date: moved.date,
    startsAt: null,
    endsAt: null,
  });
  assert.equal(srsp.roomId, null);
  assert.equal(srsp.startsAt, null);
  assert.equal(lessonSchedule(other, [moved]).roomId, 'elsewhere');
});

test('Timetables place SRSP immediately after its practice, before later lessons', () => {
  const simultaneous = { ...practice, id: 'q' };
  const simultaneousSrsp = { ...srsp, id: 'r', practiceId: simultaneous.id };
  const later = {
    ...practice,
    id: 'later',
    kind: 'lecture',
    startsAt: '2026-11-17T08:00:00.000Z',
    endsAt: '2026-11-17T08:50:00.000Z',
  };
  const lessons = [simultaneousSrsp, srsp, later, simultaneous, practice];
  const before = structuredClone(lessons);
  const sorted = [...lessons].sort((a, b) =>
    lessonSortKey(a, lessons).localeCompare(lessonSortKey(b, lessons)),
  );
  assert.deepEqual(
    sorted.map((lesson) => lesson.id),
    ['p', 's', 'q', 'r', 'later'],
  );
  assert.deepEqual(lessons, before);

  // A type filter may omit the practice from the visible list, but not from lookup data.
  assert.deepEqual(
    [later, srsp]
      .sort((a, b) => lessonSortKey(a, lessons).localeCompare(lessonSortKey(b, lessons)))
      .map((lesson) => lesson.id),
    ['s', 'later'],
  );
});

test('SRSP sort follows a moved practice and falls back safely when it is unavailable', () => {
  const moved = {
    ...practice,
    date: '2026-11-18',
    startsAt: '2026-11-18T03:00:00.000Z',
    endsAt: '2026-11-18T03:50:00.000Z',
  };
  const previousDay = { ...practice, id: 'previous-day' };
  const nextLesson = {
    ...moved,
    id: 'next',
    kind: 'lecture',
    startsAt: '2026-11-18T04:00:00.000Z',
    endsAt: '2026-11-18T04:50:00.000Z',
  };
  const lessons = [srsp, nextLesson, moved, previousDay];
  assert.deepEqual(
    [...lessons]
      .sort((a, b) => lessonSortKey(a, lessons).localeCompare(lessonSortKey(b, lessons)))
      .map((lesson) => lesson.id),
    ['previous-day', 'p', 's', 'next'],
  );
  assert.equal(srsp.startsAt, null);
  assert.equal(srsp.date, '2026-11-17');
  assert.deepEqual(
    [nextLesson, srsp, previousDay]
      .sort((a, b) => lessonSortKey(a, []).localeCompare(lessonSortKey(b, [])))
      .map((lesson) => lesson.id),
    ['previous-day', 's', 'next'],
  );
});

test('Archived timetable records are hidden and do not occupy a room', () => {
  const hidden = { ...practice, archivedAt: '2026-11-17T10:00:00.000Z' };
  const candidate = { ...practice, id: 'new' };
  assert.equal(isVisibleLesson(practice), true);
  assert.equal(isVisibleLesson(hidden), false);
  assert.equal(lessonConflicts(candidate, [practice]).length, 1);
  assert.deepEqual(lessonConflicts(candidate, [hidden, srsp]), []);
});

test('Calendar shares lanes for overlapping lessons and starts a new block for adjacent periods', () => {
  const same = { ...practice, id: 'second' };
  const next = {
    ...practice,
    id: 'next',
    startsAt: practice.endsAt,
    endsAt: '2026-11-17T04:40:00Z',
  };
  const clusters = calendarLayout([next, same, srsp, practice]);
  assert.deepEqual(
    clusters.map((c) => [c.start, c.end, c.columns]),
    [
      [480, 530, 2],
      [530, 580, 1],
    ],
  );
  assert.deepEqual(
    clusters[0].events.map((e) => e.column),
    [0, 1],
  );
});

test('Room and building filters only include sessions occupying a room', () => {
  const filter = { ...emptyScheduleFilters, room: 'r' };
  const buildings = new Map([['r', 'west']]);
  assert.equal(matchesScheduleFilters(srsp, filter, buildings), false);
  assert.equal(matchesScheduleFilters(practice, { ...filter, building: 'east' }, buildings), false);
  assert.equal(matchesScheduleFilters(practice, { ...filter, building: 'west' }, buildings), true);
});

test('Timetables hide archived lessons while authorized teacher and student history retains them', () => {
  const teacher = { id: 't', role: 'teacher', groupId: null };
  const student = { id: 'student', role: 'student', groupId: 'g' };
  const hidden = {
    ...practice,
    id: 'hidden',
    subjectId: 'subject',
    archivedAt: '2026-11-17T10:00:00.000Z',
  };
  const data = {
    users: [teacher, student, { id: 'other', role: 'teacher', groupId: null }],
    groups: [{ id: 'g' }, { id: 'foreign' }],
    subjects: [{ id: 'subject' }],
    rooms: [{ id: 'r' }],
    teachingAssignments: [{ teacherId: 't', groupId: 'g', subjectId: 'subject' }],
    teacherSubjects: [],
    teacherLanguages: [],
    groupSubjects: [],
    lessons: [
      { ...practice, subjectId: 'subject' },
      hidden,
      { ...hidden, id: 'foreign', groupId: 'foreign', teacherId: 'other' },
    ],
    assignments: [
      { id: 'assignment', teacherId: 't', groupId: 'g', subjectId: 'subject', lessonId: 'hidden' },
    ],
    submissions: [{ id: 'work', assignmentId: 'assignment', studentId: 'student', grade: 87 }],
    grades: [{ lessonId: 'hidden', studentId: 'student', grade: 84 }],
    attendance: [{ lessonId: 'hidden', studentId: 'student', status: 'present' }],
    materials: [],
    announcements: [],
  };
  for (const user of [teacher, student]) {
    const history = scopeBootstrap(user, data);
    assert.deepEqual(
      history.lessons.map((row) => row.id),
      ['p', 'hidden'],
    );
    assert.deepEqual(history.grades, data.grades);
    assert.deepEqual(history.submissions, data.submissions);
    assert.deepEqual(
      scheduleScope(history, user).lessons.map((row) => row.id),
      ['p'],
    );
  }
  assert.deepEqual(
    scheduleScope(data, { id: 'admin', role: 'admin' }).lessons.map((row) => row.id),
    ['p'],
  );
  assert.deepEqual(scheduleScope(data, null).lessons, []);
});

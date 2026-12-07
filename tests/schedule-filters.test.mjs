import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyScheduleFilters,
  isScheduleFilters,
  matchesScheduleFilters,
  normalizeScheduleFilters,
  scheduleScope,
} from '../lib/studyhub/schedule-filters.ts';

const records = {
  groups: [{ id: 'g1' }, { id: 'g2' }],
  subjects: [{ id: 's1' }, { id: 's2' }],
  users: [
    { id: 't1', role: 'teacher' },
    { id: 't2', role: 'teacher' },
  ],
  rooms: [{ id: 'r1' }, { id: 'r2' }],
  lessons: [
    { id: 'l1', groupId: 'g1', subjectId: 's1', teacherId: 't1', roomId: 'r1', kind: 'lecture' },
    { id: 'l2', groupId: 'g2', subjectId: 's2', teacherId: 't2', roomId: 'r2', kind: 'practice' },
    { id: 'l3', groupId: 'g1', subjectId: 's2', teacherId: 't2', roomId: 'r2', kind: 'practice' },
  ],
  teachingAssignments: [
    { groupId: 'g1', subjectId: 's1', teacherId: 't1' },
    { groupId: 'g2', subjectId: 's2', teacherId: 't2' },
    { groupId: 'g1', subjectId: 's2', teacherId: 't2' },
  ],
};

test('schedule scope limits lessons and filter choices before optional filters', () => {
  const teacher = scheduleScope(records, { id: 't1', role: 'teacher' });
  assert.deepEqual(
    teacher.lessons.map((item) => item.id),
    ['l1'],
  );
  assert.deepEqual(
    teacher.subjects.map((item) => item.id),
    ['s1'],
  );
  assert.deepEqual(
    teacher.groups.map((item) => item.id),
    ['g1'],
  );
  const student = scheduleScope(records, { id: 'u1', role: 'student', groupId: 'g1' });
  assert.deepEqual(
    student.lessons.map((item) => item.id),
    ['l1', 'l3'],
  );
  assert.deepEqual(scheduleScope(records, null).lessons, []);
  assert.deepEqual(
    scheduleScope(records, { id: 'u1', role: 'student', groupId: null }).lessons,
    [],
  );
  assert.equal(scheduleScope(records, { id: 'a1', role: 'admin' }).lessons.length, 3);
});

test('an official group filter covers its visible streams and restores legacy selections', () => {
  const data = {
    ...records,
    groups: ['g1','g2'].map((id) => ({ id, name:'DS-26А', cohortId:'g1' })),
  };
  const admin = {id:'admin',role:'admin'};
  const scope = scheduleScope(data,admin);
  assert.deepEqual(scope.groups,[{id:'g1',name:'DS-26А'}]);
  const filters = normalizeScheduleFilters({...emptyScheduleFilters,group:'g2'}, scope,admin);
  assert.equal(filters.group,'g1');
  const filtered = (scope) => scope.lessons.filter((lesson) =>
    matchesScheduleFilters(lesson,filters,scope.roomBuildings,scope.groupCohorts));
  assert.equal(filtered(scope).length,3);
  assert.deepEqual(filtered(scheduleScope(data,{id:'t1',role:'teacher'})).map(l=>l.id),['l1']);
  assert.deepEqual(filtered(scheduleScope(data,{id:'s',role:'student',groupId:'g2'})).map(l=>l.id),['l2']);
});

test('restoring filters drops removed or inaccessible values while keeping valid choices', () => {
  const user = { id: 'u1', role: 'student', groupId: 'g1' };
  const value = {
    group: 'g2',
    teacher: 'deleted-user',
    subject: 's2',
    room: 'r2',
    kind: 'seminar',
    mode: 'week',
  };
  const filters = normalizeScheduleFilters(value, scheduleScope(records, user), user);
  assert.deepEqual(filters, {
    group: '',
    teacher: '',
    subject: 's2',
    room: 'r2',
    kind: '',
    mode: 'week',
  });
  assert.equal('date' in filters, false);
  assert.deepEqual(
    scheduleScope(records, user)
      .lessons.filter((lesson) => matchesScheduleFilters(lesson, filters))
      .map((lesson) => lesson.id),
    ['l3'],
  );
});

test('self-study stays out of all timetable views, counts and restored kind filters', () => {
  const data = {
    ...records,
    groups: records.groups.map((g) => ({ ...g, inDeanSchool: true })),
    lessons: [
      ...records.lessons,
      ...['srsp', 'СРСП'].map((kind) => ({ ...records.lessons[0], id: kind, kind })),
    ],
  };
  for (const [role, view] of [['student'], ['teacher'], ['admin'], ['dean', 'mine'], ['dean', 'school']]) {
    const user = { id: 't1', role, groupId: 'g1' };
    const scope = scheduleScope(data, user, view);
    assert.ok(scope.lessons.length);
    assert.ok(scope.lessons.every((lesson) => ['lecture', 'practice'].includes(lesson.kind)));
    assert.ok(scope.kinds.every((kind) => ['lecture', 'practice'].includes(kind)));
    assert.equal(normalizeScheduleFilters({ ...emptyScheduleFilters, kind: 'srsp' }, scope, user).kind, '');
  }
  assert.equal(data.lessons.length, records.lessons.length + 2);
});

test('dean personal and faculty calendars are distinct even in a shared building', () => {
  const dean = { id: 'd', role: 'dean' };
  const data = {
    ...records,
    groups: [
      { id: 'g1', inDeanSchool: true },
      { id: 'g2', inDeanSchool: false },
      { id: 'unassigned' },
    ],
    lessons: [...records.lessons, { ...records.lessons[1], id: 'own-external', teacherId: 'd' }],
    teachingAssignments: [
      ...records.teachingAssignments,
      { groupId: 'g2', teacherId: 'd', subjectId: 's2' },
    ],
  };
  const own = scheduleScope(data, dean, 'mine'),
    school = scheduleScope(data, dean, 'school');
  assert.deepEqual(
    own.lessons.map((l) => l.id),
    ['own-external'],
  );
  assert.deepEqual(
    own.groups.map((g) => g.id),
    ['g2'],
  );
  assert.deepEqual(
    school.lessons.map((l) => l.id),
    ['l1', 'l3'],
  );
  assert.deepEqual(
    school.groups.map((g) => g.id),
    ['g1'],
  );
  assert.deepEqual(own.teachers, []); // The supplied teacher directory has no row for this dean.
  assert.ok(school.teachers.every((t) => t.id !== 'd'));
  const noSchool = scheduleScope(
    { ...data, groups: data.groups.map((g) => ({ ...g, inDeanSchool: false })) },
    dean,
    'school',
  );
  assert.deepEqual(noSchool.lessons, []);
});

test('combined lesson filters narrow records and runtime validation rejects malformed storage', () => {
  const filters = {
    ...emptyScheduleFilters,
    teacher: 't2',
    group: 'g1',
    subject: 's2',
    kind: 'practice',
  };
  assert.deepEqual(
    records.lessons
      .filter((lesson) => matchesScheduleFilters(lesson, filters))
      .map((lesson) => lesson.id),
    ['l3'],
  );
  assert.equal(isScheduleFilters(filters), true);
  for (const bad of [null, [], {}, { ...filters, mode: 'month' }, { ...filters, teacher: 42 }]) {
    assert.equal(isScheduleFilters(bad), false);
  }
});

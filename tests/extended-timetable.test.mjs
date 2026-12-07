import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extendTimetable } from '../database/seeds/extended-timetable.mjs';

test('new modules respect unslotted existing classes, room capacity and the practice day', () => {
  const original = {
    group_id: 'old',
    teacher_id: 'old-teacher',
    room_id: 'hall',
    starts_at: '2026-09-10T06:45:00.000Z',
    ends_at: '2026-09-10T08:45:00.000Z',
  };
  const group = {
    group: 'new',
    teacher: 'instructor',
    subject: 'statistics',
    size: 38,
    groupIndex: 1,
    ordinal: 1,
    school: 'ds',
  };
  const rooms = [
    { school: 'ds', id: 'small', capacity: 25 },
    { school: 'ds', id: 'hall', capacity: 40 },
  ];
  const { lessons, assignments } = extendTimetable({
    existing: [original],
    allocations: [group, { ...group, group: 'parallel' }],
    rooms,
    courseCases: (_, i) => ({
      title: String(i),
      brief: 'brief',
      steps: ['step'],
      answer: 'example',
    }),
  });
  const reserved = new Set(),
    byId = new Map(lessons.map((l) => [l.id, l]));
  for (const l of lessons) {
    if (l.kind === 'srsp') {
      assert.equal(byId.get(l.practice_id)?.kind, 'practice');
      assert.equal(l.starts_at, null);
      assert.equal(l.room_id, null);
    } else {
      assert.equal(l.room_id, 'hall');
      assert.ok(l.starts_at >= original.ends_at || l.ends_at <= original.starts_at);
      for (const id of [l.group_id, l.teacher_id, l.room_id]) {
        const key = id + '/' + l.starts_at;
        assert.ok(!reserved.has(key));
        reserved.add(key);
      }
    }
  }
  assert.equal(assignments.length, 6);
  assert.deepEqual(new Set(assignments.map((a) => a.type)), new Set(['srsp', 'practice']));
  for (const a of assignments) assert.equal(byId.get(a.lesson_id).kind, a.type);
});

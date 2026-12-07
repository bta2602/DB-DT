import { campusDate, lessonInterval, lessonSlots } from '../../lib/studyhub/lesson-rules.mjs';

// The fifteen teaching weeks start on Tuesday, September 1. Keep the group, instructor
// and classroom free for both periods, including around pre-existing off-grid lessons.
const termMonday = Date.UTC(2026, 7, 31);
const candidatePairs = [1, 3, 5, 7, 9, 11];
export function extendTimetable({ existing, allocations, rooms, courseCases }) {
  const occupancy = new Map(),
    lessons = [],
    assignments = [];
  const slotCache = new Map();
  function blocks(date) {
    if (!slotCache.has(date))
      slotCache.set(
        date,
        lessonSlots.map((s) => lessonInterval(date, s.id)),
      );
    return slotCache.get(date);
  }
  function reserved(date, slot) {
    const key = date + '/' + slot;
    if (!occupancy.has(key)) occupancy.set(key, new Set());
    return occupancy.get(key);
  }
  for (const entry of existing) {
    const day = campusDate(entry.starts_at);
    for (const slot of blocks(day)) {
      if (
        Date.parse(slot.startsAt) < Date.parse(entry.ends_at) &&
        Date.parse(entry.starts_at) < Date.parse(slot.endsAt)
      ) {
        for (const id of [entry.group_id, entry.teacher_id, entry.room_id])
          reserved(day, slot.slotId).add(id);
      }
    }
  }
  for (const [allocationIndex, a] of allocations.entries()) {
    const candidates = rooms.filter((r) => r.school === a.school && r.capacity >= a.size);
    let meeting = 0;
    for (let week = 1 + (a.ordinal % 2); week <= 15; week += 2) {
      let match;
      for (let shift = 0; shift < 5 && !match; shift++) {
        const weekday = (a.groupIndex + a.ordinal * 2 + shift) % 5;
        const date = new Date(termMonday + ((week - 1) * 7 + weekday) * 86400000)
          .toISOString()
          .slice(0, 10);
        if (date < '2026-09-01') continue;
        for (let attempt = 0; attempt < candidatePairs.length && !match; attempt++) {
          const first =
            candidatePairs[(a.groupIndex + a.ordinal + attempt) % candidatePairs.length];
          const slots = blocks(date).slice(first - 1, first + 1);
          const taken = slots.map((s) => reserved(date, s.slotId));
          if (taken.some((s) => s.has(a.group) || s.has(a.teacher))) continue;
          const room = candidates.find((r) => taken.every((s) => !s.has(r.id)));
          if (room) {
            for (const set of taken) for (const id of [a.group, a.teacher, room.id]) set.add(id);
            match = { slots, room: room.id };
          }
        }
      }
      if (!match) throw Error('Cannot place ' + a.group + ' / ' + a.subject + ' in week ' + week);
      const key = 'w' + allocationIndex.toString(36) + '-' + week.toString(36);
      const base = { group_id: a.group, subject_id: a.subject, teacher_id: a.teacher };
      const timed = ['lecture', 'practice'].map((kind, i) => ({
        ...base,
        id: key + (i ? 'p' : 'l'),
        kind,
        room_id: match.room,
        slot_id: match.slots[i].slotId,
        starts_at: match.slots[i].startsAt,
        ends_at: match.slots[i].endsAt,
        practice_id: null,
      }));
      const independent = {
        ...base,
        id: key + 's',
        kind: 'srsp',
        practice_id: timed[1].id,
        room_id: null,
        slot_id: null,
        starts_at: null,
        ends_at: null,
      };
      lessons.push(...timed, independent);
      if ([0, 3, 6].includes(meeting)) {
        const taskIndex = meeting / 3,
          task = courseCases(a.subject, taskIndex, week);
        const target = (a.ordinal + taskIndex) % 2 ? timed[1] : independent;
        assignments.push({
          ...base,
          id: 'cw' + key,
          lesson_id: target.id,
          type: target.kind,
          title: task.title,
          description: task.brief,
          steps: task.steps,
          answer: task.answer,
          due_at: new Date(Date.parse(timed[1].ends_at) + 4 * 86400000).toISOString(),
        });
      }
      meeting++;
    }
  }
  return { lessons, assignments };
}

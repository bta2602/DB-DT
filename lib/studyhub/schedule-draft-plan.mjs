import {
  campusDate,
  lessonInterval,
  lessonPeriod,
  lessonSlots,
  normalizeLessonKind,
  validateLessonDate,
} from './lesson-rules.mjs';

export const dayMs = 86400000;
const dateAt = (time) => new Date(time).toISOString().slice(0, 10);
export const shiftDate = (date, days) => dateAt(Date.parse(date + 'T00:00:00Z') + days * dayMs);
const weekday = (date) => new Date(date + 'T00:00:00Z').getUTCDay() || 7;
export const monday = (date) => shiftDate(date, 1 - weekday(date));
export const draftStrategies = ['balanced', 'compact', 'early'];

export function draftOptions(input, now = Date.now()) {
  const { groupId, buildingId, start, end, weekdays, firstSlot, lastSlot, goal } = input;
  if (
    typeof groupId !== 'string' ||
    !groupId ||
    groupId.length > 160 ||
    typeof buildingId !== 'string' ||
    !buildingId ||
    buildingId.length > 160
  )
    throw Error('group');
  try {
    validateLessonDate(start);
    validateLessonDate(end);
  } catch {
    throw Error('dates');
  }
  const firstTerm = lessonPeriod(start),
    lastTerm = lessonPeriod(end);
  if (
    start < campusDate(now) ||
    end < start ||
    end > shiftDate(start, 183) ||
    firstTerm.academicYear !== lastTerm.academicYear ||
    firstTerm.semester !== lastTerm.semester
  )
    throw Error('dates');
  if (
    !Array.isArray(weekdays) ||
    !weekdays.length ||
    weekdays.length > 7 ||
    weekdays.some((n) => !Number.isInteger(n) || n < 1 || n > 7) ||
    new Set(weekdays).size !== weekdays.length
  )
    throw Error('days');
  if (
    !Number.isInteger(firstSlot) ||
    !Number.isInteger(lastSlot) ||
    firstSlot < 1 ||
    lastSlot > lessonSlots.length ||
    lastSlot < firstSlot
  )
    throw Error('slots');
  if (!draftStrategies.includes(goal)) throw Error('goal');
  return {
    groupId,
    buildingId,
    start,
    end,
    weekdays: [...weekdays].sort(),
    firstSlot,
    lastSlot,
    goal,
  };
}

function meetingKind(value) {
  try {
    return normalizeLessonKind(value);
  } catch {
    return '';
  }
}
function daySpan(slots) {
  if (!slots.size) return 0;
  return Math.max(...slots) - Math.min(...slots) + 1;
}
function preferredCost(strategy, day, slot) {
  const span = daySpan(day.slots);
  const extended = daySpan(new Set([...day.slots, slot]));
  if (strategy === 'compact')
    return (day.slots.size ? extended - span : 15) * 7 + day.slots.size + slot / 30;
  if (strategy === 'early') return slot * 3 + day.slots.size;
  return day.slots.size * 12 + (day.slots.size ? extended - span : 0) + slot / 15;
}

// Generate one missing lecture, practice and linked independent study per course/week.
// Availability includes all booked groups, teachers and rooms, including irregular legacy intervals.
export function scheduleDraftPlan(ctx, opts, strategy, now = Date.now()) {
  const { group, subjects, rooms, meetings } = ctx;
  const weeks = new Map(),
    days = new Map(),
    present = new Map(),
    occupied = new Map();
  const rows = [],
    skips = [];
  for (let date = opts.start; date <= opts.end; date = shiftDate(date, 1)) {
    const week = monday(date);
    if (!weeks.has(week)) weeks.set(week, []);
    if (!opts.weekdays.includes(weekday(date))) continue;
    const slots = [];
    for (let n = opts.firstSlot; n <= opts.lastSlot; n++) {
      const interval = lessonInterval(date, 'p' + n);
      if (Date.parse(interval.startsAt) > now) slots.push({ ...interval, n });
    }
    const day = { date, slots: new Set(), choices: slots };
    days.set(date, day);
    weeks.get(week).push(day);
  }
  const lessonKey = (week, subject, kind) => JSON.stringify([week, subject, kind]);
  function addExisting(week, subject, kind, meeting) {
    const key = lessonKey(week, subject, kind);
    if (!present.has(key)) present.set(key, []);
    present.get(key).push(meeting);
  }
  function busy(slot) {
    if (!occupied.has(slot.startsAt))
      occupied.set(slot.startsAt, { groups: new Set(), teachers: new Set(), rooms: new Set() });
    return occupied.get(slot.startsAt);
  }
  for (const m of meetings) {
    const date = m.effectiveStart && campusDate(m.effectiveStart);
    if (!date) continue;
    const kind = meetingKind(m.kind);
    if (m.groupId === group.id) addExisting(monday(date), m.subjectId, kind, m);
    if (kind === 'srsp') continue;
    const day = days.get(date);
    if (!day) continue;
    for (const slot of day.choices) {
      if (slot.startsAt >= m.endsAt || slot.endsAt <= m.effectiveStart) continue;
      const b = busy(slot);
      b.groups.add(m.groupId);
      b.teachers.add(m.teacherId);
      b.rooms.add(m.roomId);
      if (m.groupId === group.id) day.slots.add(slot.n);
    }
  }
  const keyFor = (row) => {
    rows.push({ ...row, key: 'n' + rows.length });
    return rows.at(-1);
  };
  let covered = 0;
  for (const [week, weekDays] of weeks) {
    for (const subject of subjects) {
      let practice = null;
      const miss = (kind, reason) =>
        skips.push({ week, subjectId: subject.id, subject: subject.name, kind, reason });
      for (const kind of ['lecture', 'practice']) {
        const existing = present.get(lessonKey(week, subject.id, kind)) || [];
        if (existing.length) {
          covered++;
          if (kind === 'practice')
            practice = existing.find((m) => {
              const date = campusDate(m.effectiveStart);
              return (
                date >= opts.start &&
                date <= opts.end &&
                opts.weekdays.includes(weekday(date)) &&
                m.buildingId === opts.buildingId &&
                subject.teachers.some((t) => t.id === m.teacherId) &&
                new Date(m.effectiveStart).getTime() > now
              );
            });
          continue;
        }
        if (!subject.teachers.length) {
          miss(kind, 'teacher');
          continue;
        }
        if (!rooms.length) {
          miss(kind, 'room');
          continue;
        }
        const orderedRooms = [...rooms].sort(
          (a, b) =>
            Number(b.type === (kind === 'lecture' ? 'lecture' : 'ordinary')) -
              Number(a.type === (kind === 'lecture' ? 'lecture' : 'ordinary')) ||
            a.capacity - b.capacity ||
            a.id.localeCompare(b.id),
        );
        let best;
        for (const day of weekDays) {
          for (const slot of day.choices) {
            const b = busy(slot);
            if (b.groups.has(group.id)) continue;
            const teacher = subject.teachers.find((t) => !b.teachers.has(t.id));
            const room = orderedRooms.find((r) => !b.rooms.has(r.id));
            if (!teacher || !room) continue;
            const cost = preferredCost(strategy, day, slot.n);
            if (!best || cost < best.cost) best = { day, slot, teacher, room, cost };
          }
        }
        if (!best) {
          miss(kind, 'busy');
          continue;
        }
        const { day, slot, teacher, room } = best,
          b = busy(slot);
        b.groups.add(group.id);
        b.teachers.add(teacher.id);
        b.rooms.add(room.id);
        day.slots.add(slot.n);
        const row = keyFor({
          kind,
          date: day.date,
          slotId: slot.slotId,
          subjectId: subject.id,
          subject: subject.name,
          teacherId: teacher.id,
          teacher: teacher.name,
          roomId: room.id,
          room: room.name,
        });
        if (kind === 'practice') practice = row;
      }
      if (present.has(lessonKey(week, subject.id, 'srsp'))) {
        covered++;
        continue;
      }
      if (!practice) {
        miss('srsp', 'practice');
        continue;
      }
      keyFor({
        kind: 'srsp',
        date: practice.date ?? campusDate(practice.effectiveStart),
        slotId: null,
        subjectId: subject.id,
        subject: subject.name,
        teacherId: practice.teacherId,
        teacher: subject.teachers.find((t) => t.id === practice.teacherId).name,
        roomId: null,
        room: null,
        practiceId: practice.id ?? null,
        practiceKey: practice.key ?? null,
      });
    }
  }
  const loads = [...days.values()].filter((d) => d.slots.size > 0);
  const metrics = {
    lessons: rows.length,
    missing: skips.length,
    days: loads.length,
    peak: Math.max(0, ...loads.map((d) => d.slots.size)),
    gaps: loads.reduce((sum, d) => sum + daySpan(d.slots) - d.slots.size, 0),
    latest: Math.max(0, ...loads.map((d) => Math.max(...d.slots))),
  };
  return { rows, skips, covered, metrics };
}

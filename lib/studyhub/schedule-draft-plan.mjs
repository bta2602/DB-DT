import { teachingDay } from './term-calendar.mjs';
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

const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 160;
function indices(input, maximum) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > maximum ||
    input.some((n) => !Number.isInteger(n) || n < 1 || n > maximum) ||
    new Set(input).size !== input.length
  )
    throw Error('selection');
  return [...input].sort((a, b) => a - b);
}

export function draftOptions(input, now = Date.now()) {
  const scope = input.scope ?? 'group';
  const { groupId, schoolId, goal, firstSlot, lastSlot, buildingId } = input;
  if (
    !['group', 'school'].includes(scope) ||
    !validId(scope === 'school' ? schoolId : groupId) ||
    (buildingId != null && (!validId(buildingId) || scope !== 'group'))
  )
    throw Error('scope');
  const explicitTerm = input.academicYear !== undefined || input.semester !== undefined;
  if (buildingId && (explicitTerm || input.scope != null)) throw Error('building');
  const legacyTerm = !explicitTerm && input.start ? lessonPeriod(input.start) : null;
  const academicYear = explicitTerm ? input.academicYear : legacyTerm?.academicYear;
  const semester = explicitTerm ? input.semester : legacyTerm?.semester;
  if (
    !Number.isInteger(academicYear) ||
    academicYear < 1000 ||
    academicYear > 9998 ||
    ![1, 2].includes(semester)
  )
    throw Error('term');
  const termStart = semester === 1 ? academicYear + '-09-01' : academicYear + 1 + '-01-01';
  const termEnd = semester === 1 ? academicYear + '-12-31' : academicYear + 1 + '-08-31';
  const today = campusDate(now);
  const start = input.start ?? (termStart < today ? today : termStart);
  const end = input.end ?? termEnd;
  validateLessonDate(start);
  validateLessonDate(end);
  if (start < today || end < start || start < termStart || end > termEnd) throw Error('dates');
  if (
    !Number.isInteger(firstSlot) ||
    !Number.isInteger(lastSlot) ||
    firstSlot < 1 ||
    lastSlot > lessonSlots.length ||
    lastSlot < firstSlot ||
    !draftStrategies.includes(goal)
  )
    throw Error('slots');
  const slotIndexes = indices(
    input.slotIndexes ?? Array.from({ length: lastSlot - firstSlot + 1 }, (_, i) => firstSlot + i),
    lessonSlots.length,
  );
  if (slotIndexes[0] < firstSlot || slotIndexes.at(-1) > lastSlot) throw Error('slots');
  const subjectIds = input.subjectIds ?? [];
  if (
    !Array.isArray(subjectIds) ||
    subjectIds.length > 1000 ||
    subjectIds.some((id) => !validId(id)) ||
    new Set(subjectIds).size !== subjectIds.length
  )
    throw Error('subjects');
  return {
    scope,
    ...(scope === 'school' ? { schoolId } : { groupId }),
    ...(buildingId ? { buildingId } : {}),
    academicYear,
    semester,
    start,
    end,
    useCalendar: explicitTerm,
    weekdays: indices(input.weekdays, 7),
    subjectIds: [...subjectIds].sort(),
    firstSlot,
    lastSlot,
    slotIndexes,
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
// Occupancy includes every period on the day, even when the user only selects a few.
// Two complete timetable periods must fit between bookings in different buildings.
function footprint(day, start, end) {
  const cacheKey = start + '/' + end;
  let masks = day.intervals.get(cacheKey);
  if (!masks) {
    let busy = 0,
      travel = 0;
    for (const [i, slot] of day.slots.entries()) {
      const bit = 1 << i;
      if (slot.startsAt < end && start < slot.endsAt) busy |= bit;
      const before = day.slots[i - 2];
      const after = day.slots[i + 2];
      if ((!before || end > before.startsAt) && (!after || start < after.endsAt)) travel |= bit;
    }
    masks = { busy, travel };
    day.intervals.set(cacheKey, masks);
  }
  return masks;
}
function reserve(resources, id, building, masks) {
  let resource = resources.get(id);
  if (!resource) {
    resource = { busy: 0, travel: new Map() };
    resources.set(id, resource);
  }
  resource.busy |= masks.busy;
  resource.travel.set(building, (resource.travel.get(building) ?? 0) | masks.travel);
}
function available(resource, bit, building) {
  if (!resource) return true;
  if (resource.busy & bit) return false;
  for (const [other, mask] of resource.travel) {
    if (other !== building && mask & bit) return false;
  }
  return true;
}
function book(day, meeting, masks) {
  reserve(day.groups, meeting.groupId, meeting.buildingId, masks);
  reserve(day.teachers, meeting.teacherId, meeting.buildingId, masks);
  day.rooms.set(meeting.roomId, (day.rooms.get(meeting.roomId) ?? 0) | masks.busy);
}
const loads = Array.from({ length: 1 << lessonSlots.length }, (_, mask) => {
  const numbers = lessonSlots.map((_, i) => i + 1).filter((n) => mask & (1 << (n - 1)));
  return {
    count: numbers.length,
    span: numbers.length ? numbers.at(-1) - numbers[0] + 1 : 0,
    latest: numbers.at(-1) ?? 0,
  };
});
function preferredCost(strategy, mask, slot, bit) {
  const { count, span } = loads[mask];
  const extend = loads[mask | bit].span - span;
  if (strategy === 'compact') return (count ? extend : 15) * 7 + count + slot / 30;
  if (strategy === 'early') return slot * 3 + count;
  return count * 12 + (count ? extend : 0) + slot / 15;
}

export function scheduleDraftPlan(ctx, opts, strategy, now = Date.now()) {
  const { groups, meetings } = ctx;
  const days = new Map(),
    weeks = new Map(),
    existing = new Map();
  for (let date = opts.start; date <= opts.end; date = shiftDate(date, 1)) {
    if (ctx.weeks && !ctx.weeks.some((w) => date >= w.start && date <= w.end)) continue;
    const week = monday(date);
    if (!weeks.has(week)) weeks.set(week, []);
    if (!opts.weekdays.includes(weekday(date))) continue;
    const slots = lessonSlots.map((s, i) => ({
      ...lessonInterval(date, s.id),
      n: i + 1,
      bit: 1 << i,
    }));
    const day = {
      date,
      slots,
      choices: slots.filter((s) => opts.slotIndexes.includes(s.n) && Date.parse(s.startsAt) > now),
      groups: new Map(),
      teachers: new Map(),
      rooms: new Map(),
      intervals: new Map(),
    };
    days.set(date, day);
    weeks.get(week).push(day);
  }
  const lessonKey = (week, group, subject, kind) => JSON.stringify([week, group, subject, kind]);
  for (const m of meetings) {
    const date = campusDate(m.effectiveStart),
      kind = meetingKind(m.kind);
    if (!kind) continue;
    const key = lessonKey(monday(date), m.groupId, m.subjectId, kind);
    if (!existing.has(key)) existing.set(key, []);
    existing.get(key).push(m);
    if (kind === 'srsp') continue;
    // Old, untimed-independent-study rows are excluded; an irregular overnight
    // physical class reserves every timetable day it touches.
    for (let d = date; d <= campusDate(m.endsAt); d = shiftDate(d, 1)) {
      const day = days.get(d);
      if (day) book(day, m, footprint(day, m.effectiveStart, m.endsAt));
    }
  }
  const rows = [],
    skips = [];
  function add(row) {
    const item = { ...row, key: 'n' + rows.length };
    rows.push(item);
    return item;
  }
  let covered = 0;
  for (const [week, weekDays] of weeks) {
    for (const group of groups) {
      const teachingDays = group.calendar
        ? weekDays.filter((day) => teachingDay(group.calendar, day.date))
        : weekDays;
      if (!teachingDays.length) continue;
      for (const subject of group.subjects) {
        const base = {
          groupId: group.id,
          group: group.name,
          subjectId: subject.id,
          subject: subject.name,
        };
        const missing = (kind, reason) => skips.push({ ...base, week, kind, reason });
        let practice;
        for (const kind of ['lecture', 'practice']) {
          const found = existing.get(lessonKey(week, group.id, subject.id, kind));
          if (found?.length) {
            covered++;
            if (kind === 'practice')
              practice = found.find((m) => {
                const d = days.get(campusDate(m.effectiveStart));
                return (
                  d &&
                  m.buildingId === subject.buildingId &&
                  d.choices.some((s) => s.startsAt === m.effectiveStart) &&
                  subject.teachers.some((t) => t.id === m.teacherId)
                );
              });
            continue;
          }
          const rooms = subject.rooms[kind];
          if (!subject.teachers.length || !rooms.length) {
            missing(kind, !subject.teachers.length ? 'teacher' : 'room');
            continue;
          }
          let best;
          for (const day of teachingDays) {
            const activity = day.groups.get(group.id);
            for (const slot of day.choices) {
              if (!available(activity, slot.bit, subject.buildingId)) continue;
              const cost = preferredCost(strategy, activity?.busy ?? 0, slot.n, slot.bit);
              if (best && best.cost <= cost) continue;
              const teacher = subject.teachers.find((t) =>
                available(day.teachers.get(t.id), slot.bit, subject.buildingId),
              );
              if (!teacher) continue;
              const room = rooms.find((r) => !((day.rooms.get(r.id) ?? 0) & slot.bit));
              if (room) best = { cost, day, slot, teacher, room };
            }
          }
          if (!best) {
            missing(kind, 'busy');
            continue;
          }
          const { day, slot, teacher, room } = best;
          const row = add({
            ...base,
            kind,
            date: day.date,
            slotId: slot.slotId,
            teacherId: teacher.id,
            teacher: teacher.name,
            roomId: room.id,
            room: room.name,
            buildingId: subject.buildingId,
            building: room.building,
          });
          book(day, row, footprint(day, slot.startsAt, slot.endsAt));
          if (kind === 'practice') practice = row;
        }
        if (existing.has(lessonKey(week, group.id, subject.id, 'srsp'))) {
          covered++;
          continue;
        }
        if (!practice) {
          missing('srsp', 'practice');
          continue;
        }
        add({
          ...base,
          kind: 'srsp',
          date: practice.date ?? campusDate(practice.effectiveStart),
          slotId: null,
          teacherId: practice.teacherId,
          teacher: subject.teachers.find((t) => t.id === practice.teacherId).name,
          roomId: null,
          room: null,
          building: null,
          buildingId: null,
          practiceId: practice.id ?? null,
          practiceKey: practice.key ?? null,
        });
      }
    }
  }
  const metrics = {
    lessons: rows.length,
    missing: skips.length,
    days: 0,
    peak: 0,
    gaps: 0,
    latest: 0,
  };
  for (const day of days.values()) {
    for (const group of groups) {
      const load = loads[day.groups.get(group.id)?.busy ?? 0];
      if (!load.count) continue;
      metrics.days++;
      metrics.peak = Math.max(metrics.peak, load.count);
      metrics.gaps += load.span - load.count;
      metrics.latest = Math.max(metrics.latest, load.latest);
    }
  }
  return { rows, skips, covered, metrics };
}

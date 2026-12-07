import { campusDate, lessonSlots, lessonInterval } from '../lib/studyhub/lesson-rules.mjs';

// AIU academic calendars for 2026/27, undergraduate non-teaching degrees.
// https://aiu.kz/students/documents?lang=ru
const dayMs = 86_400_000;
const dayAfter = (date, days) =>
  new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
const holidays = [
  '2026-10-25',
  '2026-10-26',
  '2026-12-16',
  '2027-03-08',
  '2027-03-15', // Constitution Day, Article 3 of the Kazakhstan holidays law
  '2027-03-21',
  '2027-03-22',
  '2027-03-23',
  '2027-03-24',
  '2027-05-01',
  '2027-05-03',
  '2027-05-07',
  '2027-05-09',
  '2027-05-10',
];

function teachingCalendar(start, end, count = 15) {
  const firstMonday = dayAfter(start, -((new Date(start).getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: count }, (_, i) => ({
    start: i === 0 ? start : dayAfter(firstMonday, 7 * i),
    end: i === count - 1 ? end : dayAfter(firstMonday, 7 * i + 6),
  }));
  return {
    weeks,
    shortTerm: count === 10,
    enforceTeachingDays: true,
    daysOff: holidays.filter((d) => start <= d && d <= end),
  };
}

export function experimentCalendars() {
  const settings = new Map();
  const fall = teachingCalendar('2026-09-02', '2026-12-12');
  const firstFall = teachingCalendar('2026-09-07', '2026-12-19');
  const spring = teachingCalendar('2027-01-18', '2027-04-30');
  const firstSpring = teachingCalendar('2027-01-25', '2027-05-08');
  const secondCollege = teachingCalendar('2027-02-15', '2027-05-29');
  const finalSpring = teachingCalendar('2027-01-18', '2027-03-27', 10);
  settings.set('calendar:2026:1', fall);
  settings.set('calendar:2026:2', spring);
  for (const track of ['school', 'college']) {
    settings.set('calendar:2026:1:course:1:' + track, firstFall);
    settings.set('calendar:2026:2:course:1:' + track, firstSpring);
  }
  settings.set('calendar:2026:2:course:2:college', secondCollege);
  settings.set('calendar:2026:2:course:3:college', finalSpring);
  settings.set('calendar:2026:2:course:4:school', finalSpring);
  return settings;
}

function range(first, last) {
  const dates = [];
  for (let d = first; d <= last; d = dayAfter(d, 1))
    if (new Date(d).getUTCDay() && !holidays.includes(d)) dates.push(d);
  return dates;
}

const tied = (a, b) => a.group_id === b.group_id || a.teacher_id === b.teacher_id;
const clashes = (a, b) =>
  (a.slot === b.slot && (tied(a, b) || a.room_id === b.room_id)) ||
  (tied(a, b) && a.building_id !== b.building_id && Math.abs(a.slot - b.slot) < 3);
const order = (a, b) => a.day.localeCompare(b.day) || a.slot - b.slot || a.id.localeCompare(b.id);

export function repairTimetable(rows) {
  const scheduled = rows.map((row) => ({
    ...row,
    day: campusDate(row.starts_at),
    slot: Number(row.slot_id.slice(1)),
  }));
  const early = scheduled.filter(
    (l) =>
      l.day < (l.intake_year === 2026 ? '2026-09-07' : '2026-09-02') || holidays.includes(l.day),
  );
  const groups = new Map(),
    finalWeek = new Set();
  for (const l of scheduled.filter((l) => l.intake_year === 2026)) {
    if (l.day >= '2026-12-14') finalWeek.add(l.group_id);
    if (l.day < '2026-12-07' || l.day > '2026-12-12') continue;
    if (!groups.has(l.group_id)) groups.set(l.group_id, []);
    groups.get(l.group_id).push(l);
  }
  const finish = [];
  for (const [group, lessons] of groups) {
    if (finalWeek.has(group)) continue;
    const eligible = lessons.filter((l) => !l.has_records).sort(order);
    if (!eligible.length || lessons.length < 2)
      throw Error('Cannot safely cover the final teaching week for ' + group);
    const count = Math.min(eligible.length, Math.floor(lessons.length / 2));
    finish.push(...eligible.slice(-count));
  }
  const moving = new Set([...early, ...finish].map((l) => l.id));
  const byDate = new Map();
  const meetings = (date) => {
    if (!byDate.has(date)) byDate.set(date, []);
    return byDate.get(date);
  };
  for (const l of scheduled) if (!moving.has(l.id)) meetings(l.day).push(l);
  const changes = [];
  function reschedule(l, days) {
    let best;
    for (const date of days) {
      const occupied = meetings(date);
      for (let slot = 1; slot <= lessonSlots.length; slot++) {
        const next = { ...l, day: date, slot };
        if (occupied.some((other) => clashes(next, other))) continue;
        // Prefer a different teaching day for repeated meetings in the same subject, then compact days.
        const peers = occupied.filter((other) => other.group_id === l.group_id);
        const cost =
          1000 *
            peers.filter((other) => other.subject_id === l.subject_id && other.kind === l.kind)
              .length +
          20 * Math.max(0, peers.length - 4) +
          Math.abs(slot - l.slot) * 2 +
          (new Date(date).getUTCDay() === new Date(l.day).getUTCDay() ? 0 : 5) +
          (new Date(date).getUTCDay() === 6 ? 8 : 0);
        if (!best || cost < best.cost) best = { cost, next };
      }
    }
    if (!best) throw Error('No conflict-free teaching slot for ' + l.id);
    meetings(best.next.day).push(best.next);
    const interval = lessonInterval(best.next.day, 'p' + best.next.slot);
    changes.push({
      id: l.id,
      starts_at: interval.startsAt,
      ends_at: interval.endsAt,
      slot_id: interval.slotId,
      old_day: l.day,
      new_day: best.next.day,
      delta: (Date.parse(best.next.day) - Date.parse(l.day)) / dayMs,
    });
  }
  for (const l of early.sort(order)) {
    if (l.day === '2026-10-26') reschedule(l, range('2026-10-27', '2026-10-31'));
    else if (l.day.startsWith('2026-09'))
      reschedule(l, range(l.intake_year === 2026 ? '2026-09-07' : '2026-09-02', '2026-09-19'));
    else throw Error('Unexpected seed date ' + l.day);
  }
  for (const l of finish.sort(order)) reschedule(l, range('2026-12-14', '2026-12-19'));
  for (const slots of byDate.values()) {
    for (let i = 0; i < slots.length; i++) {
      const l = slots[i];
      if (slots.slice(i + 1).some((other) => clashes(l, other)))
        throw Error('Conflicting timetable at ' + l.day + ' ' + l.slot);
    }
  }
  return { changes, corrected: early.length, finalWeek: finish.length };
}

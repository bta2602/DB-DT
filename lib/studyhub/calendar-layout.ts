import type { Lesson } from './api-contract';

/** Convert a timestamp to a minute on the Astana campus clock. */
export function campusMinute(iso: string) {
  const local = new Date(Date.parse(iso) + 5 * 60 * 60 * 1000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

type Placed = { lesson: Lesson; start: number; end: number; column: number };
export function calendarLayout(lessons: Lesson[]) {
  const sorted = lessons
    .flatMap((lesson) => {
      if (!lesson.startsAt || !lesson.endsAt || lesson.kind === 'srsp') return [];
      const start = campusMinute(lesson.startsAt);
      const duration = (Date.parse(lesson.endsAt) - Date.parse(lesson.startsAt)) / 60000;
      return Number.isFinite(duration) && duration > 0
        ? [{ lesson, start, end: Math.min(1440, start + duration), column: 0 }]
        : [];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end || a.lesson.id.localeCompare(b.lesson.id));
  const clusters: { start: number; end: number; columns: number; events: Placed[] }[] = [];
  let ends: number[] = [];
  for (const event of sorted) {
    let cluster = clusters.at(-1);
    if (!cluster || event.start >= cluster.end) {
      cluster = { start: event.start, end: event.end, columns: 0, events: [] };
      clusters.push(cluster);
      ends = [];
    }
    const free = ends.findIndex((end) => end <= event.start);
    event.column = free < 0 ? ends.length : free;
    ends[event.column] = event.end;
    cluster.events.push(event);
    cluster.columns = ends.length;
    cluster.end = Math.max(cluster.end, event.end);
  }
  return clusters;
}

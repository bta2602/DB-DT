import { offsetDay, statisticsPeriod } from './statistics-period.mjs';

export function studentStatistics(data, user, now) {
  const { start, today, academicYear, semester } = statisticsPeriod('term', now);
  const names = new Map(data.subjects.map((subject) => [subject.id, subject.name]));
  const monday = offsetDay(today, -((new Date(today).getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 6 }, (_, i) => {
    const first = offsetDay(monday, (i - 5) * 7);
    return { start: first < start ? start : first, end: offsetDay(first, 6), points: 0, count: 0 };
  }).filter((w) => w.end >= start);
  const subjects = new Map();
  function subject(id) {
    if (!subjects.has(id))
      subjects.set(id, {
        id,
        name: names.get(id) || '—',
        points: 0,
        count: 0,
        visits: 0,
        attended: 0,
      });
    return subjects.get(id);
  }
  for (const plan of data.groupSubjects) {
    if (
      plan.groupId === user?.groupId &&
      plan.academicYear === academicYear &&
      plan.semester === semester
    )
      subject(plan.subjectId);
  }
  const lessons = new Map(
    data.lessons
      .filter(
        (l) =>
          l.groupId === user?.groupId &&
          l.date >= start &&
          l.date <= today &&
          (!l.endsAt || Date.parse(l.endsAt) <= now),
      )
      .map((l) => [l.id, l]),
  );
  let points = 0,
    count = 0;
  for (const mark of data.grades) {
    const lesson = lessons.get(mark.lessonId);
    if (
      !lesson ||
      mark.studentId !== user?.id ||
      mark.status !== 'graded' ||
      !Number.isFinite(mark.grade)
    )
      continue;
    const row = subject(lesson.subjectId);
    row.points += mark.grade;
    row.count++;
    points += mark.grade;
    count++;
    const week = weeks.find((w) => w.start <= lesson.date && lesson.date <= w.end);
    if (week) {
      week.points += mark.grade;
      week.count++;
    }
  }
  for (const visit of data.attendance) {
    const lesson = lessons.get(visit.lessonId);
    if (
      !lesson ||
      visit.studentId !== user?.id ||
      lesson.archivedAt ||
      lesson.status === 'cancelled' ||
      lesson.kind === 'srsp'
    )
      continue;
    const row = subject(lesson.subjectId);
    row.visits++;
    if (visit.status === 'present' || visit.status === 'late') row.attended++;
  }
  return {
    weeks,
    subjects: [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name)),
    count,
    points,
    academicYear,
    semester,
  };
}

import { offsetDay, statisticsPeriod } from './statistics-period.mjs';

// Aggregate at the teacher/group level before joining independent one-to-many records.
export async function workspaceStatistics(db, actor, range = 'term', now = Date.now()) {
  const period = statisticsPeriod(range, now);
  const midnight = (date) => new Date(date + 'T00:00:00+05:00').toISOString();
  const start = midnight(period.start),
    end = midnight(offsetDay(period.end, 1));
  const scope =
    actor.role === 'admin'
      ? '1=1'
      : actor.role === 'dean'
        ? `(t.teacher_id=? OR EXISTS (SELECT 1 FROM school_programs program
       JOIN school_faculties faculty ON faculty.id=program.faculty_id
       WHERE program.code=g.program AND faculty.dean_id=?))`
        : 't.teacher_id=?';
  const params =
    actor.role === 'admin' ? [] : actor.role === 'dean' ? [actor.id, actor.id] : [actor.id];
  const rows = await db
    .prepare(
      `
    WITH teaching AS (
      SELECT DISTINCT t.teacher_id,t.group_id FROM school_teaching_assignments t
      JOIN school_groups g ON g.id=t.group_id WHERE ${scope}
    ), lessons AS (
      SELECT l.id,l.teacher_id,l.group_id,l.kind,l.ends_at FROM school_lessons l
      JOIN teaching t ON t.teacher_id=l.teacher_id AND t.group_id=l.group_id
      LEFT JOIN school_lessons practice ON practice.id=l.practice_id
      WHERE l.status='scheduled' AND l.archived_at IS NULL
        AND (l.practice_id IS NULL OR (practice.status='scheduled' AND practice.archived_at IS NULL))
        AND COALESCE(l.starts_at,practice.starts_at)>=? AND COALESCE(l.starts_at,practice.starts_at)<?
    ), classes AS (
      SELECT teacher_id,group_id,COUNT(*) AS lessons FROM lessons GROUP BY teacher_id,group_id
    ), visits AS (
      SELECT l.teacher_id,l.group_id,COUNT(*) AS attendance,
        COUNT(CASE WHEN v.status IN ('present','late') THEN 1 END) AS attended
      FROM lessons l JOIN school_attendance v ON v.lesson_id=l.id
      WHERE l.ends_at<=? AND l.kind<>'srsp' GROUP BY l.teacher_id,l.group_id
    ), assignments AS (
      SELECT a.id,a.teacher_id,a.group_id,a.due_at FROM school_assignments a
      JOIN teaching t ON t.teacher_id=a.teacher_id AND t.group_id=a.group_id
      WHERE a.due_at>=? AND a.due_at<?
    ), outstanding AS (
      SELECT a.teacher_id,a.group_id,COUNT(*) AS missing
      FROM assignments a JOIN auth_users student ON student.group_id=a.group_id AND student.role='student'
      WHERE a.due_at<? AND NOT EXISTS (
        SELECT 1 FROM school_submissions s WHERE s.assignment_id=a.id AND s.student_id=student.id
      )
      GROUP BY a.teacher_id,a.group_id
    ), work AS (
      SELECT a.teacher_id,a.group_id,COUNT(DISTINCT a.id) AS tasks,COUNT(s.id) AS received,
        COUNT(CASE WHEN s.status='submitted' THEN 1 END) AS waiting,
        COUNT(CASE WHEN s.status='revision' THEN 1 END) AS revision,
        COUNT(CASE WHEN s.status='reviewed' THEN 1 END) AS reviewed,
        COUNT(CASE WHEN s.submitted_at<=a.due_at THEN 1 END) AS punctual,
        COUNT(CASE WHEN s.status='reviewed' THEN s.grade END) AS marked,
        SUM(CASE WHEN s.status='reviewed' THEN s.grade ELSE 0 END) AS points,
        COUNT(CASE WHEN s.status='reviewed' AND s.grade<50 THEN 1 END) AS low,
        COUNT(CASE WHEN s.status='reviewed' AND s.grade BETWEEN 50 AND 69 THEN 1 END) AS pass,
        COUNT(CASE WHEN s.status='reviewed' AND s.grade BETWEEN 70 AND 89 THEN 1 END) AS good,
        COUNT(CASE WHEN s.status='reviewed' AND s.grade>=90 THEN 1 END) AS high
      FROM assignments a LEFT JOIN school_submissions s ON s.assignment_id=a.id
      GROUP BY a.teacher_id,a.group_id
    ), roster AS (
      SELECT group_id,COUNT(*) AS total FROM auth_users WHERE role='student' GROUP BY group_id
    )
    SELECT t.teacher_id AS teacherId,u.name AS teacher,t.group_id AS groupId,g.name AS groupName,
      roster.total AS students,c.lessons,v.attendance,v.attended,
      w.tasks,w.received,w.waiting,w.revision,w.reviewed,w.punctual,o.missing,w.marked,w.points,w.low,w.pass,w.good,w.high
    FROM teaching t JOIN school_groups g ON g.id=t.group_id JOIN auth_users u ON u.id=t.teacher_id
    LEFT JOIN classes c ON c.teacher_id=t.teacher_id AND c.group_id=t.group_id
    LEFT JOIN visits v ON v.teacher_id=t.teacher_id AND v.group_id=t.group_id
    LEFT JOIN work w ON w.teacher_id=t.teacher_id AND w.group_id=t.group_id
    LEFT JOIN outstanding o ON o.teacher_id=t.teacher_id AND o.group_id=t.group_id
    LEFT JOIN roster ON roster.group_id=t.group_id ORDER BY g.name,u.name
  `,
    )
    .all(...params, start, end, new Date(now).toISOString(), start, end, new Date(now).toISOString());
  return {
    ...period,
    rows: rows.map(({ teacherId, teacher, groupId, groupName, ...metrics }) => ({
      teacherId,
      teacher,
      groupId,
      groupName,
      ...Object.fromEntries(
        Object.entries(metrics).map(([key, value]) => [key, Number(value ?? 0)]),
      ),
    })),
  };
}

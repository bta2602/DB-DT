import { campusDate, lessonPeriod } from './lesson-rules.mjs';

// Each aggregate has one row per teacher/group before joining to the teaching plan.
export async function workspaceStatistics(db, actor) {
  const { academicYear, semester } = lessonPeriod(campusDate());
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
      SELECT DISTINCT t.teacher_id, t.group_id
      FROM school_teaching_assignments t JOIN school_groups g ON g.id=t.group_id
      WHERE ${scope}
    ), lessons AS (
      SELECT l.id,l.teacher_id,l.group_id FROM school_lessons l JOIN teaching t
        ON t.teacher_id=l.teacher_id AND t.group_id=l.group_id
      WHERE l.academic_year=? AND l.semester=? AND l.status='scheduled' AND l.archived_at IS NULL
    ), classes AS (
      SELECT teacher_id,group_id,COUNT(*) AS total FROM lessons GROUP BY teacher_id,group_id
    ), assignments AS (
      SELECT a.id,l.teacher_id,l.group_id FROM school_assignments a JOIN lessons l ON a.lesson_id=l.id
    ), work AS (
      SELECT a.teacher_id,a.group_id,COUNT(DISTINCT a.id) AS tasks,COUNT(s.id) AS received,
        COUNT(CASE WHEN s.status='reviewed' THEN 1 END) AS reviewed,
        COUNT(CASE WHEN s.status='reviewed' THEN s.grade END) AS marked,
        SUM(CASE WHEN s.status='reviewed' THEN s.grade ELSE 0 END) AS points
      FROM assignments a LEFT JOIN school_submissions s ON s.assignment_id=a.id GROUP BY a.teacher_id,a.group_id
    ), roster AS (
      SELECT group_id,COUNT(*) AS total FROM auth_users WHERE role='student' GROUP BY group_id
    )
    SELECT t.teacher_id AS teacherId,u.name AS teacher,t.group_id AS groupId,g.name AS groupName,
      COALESCE(roster.total,0) AS students,COALESCE(c.total,0) AS lessons,
      COALESCE(w.tasks,0) AS tasks,COALESCE(w.received,0) AS received,COALESCE(w.reviewed,0) AS reviewed,
      COALESCE(w.marked,0) AS marked,COALESCE(w.points,0) AS points
    FROM teaching t JOIN school_groups g ON g.id=t.group_id JOIN auth_users u ON u.id=t.teacher_id
    LEFT JOIN classes c ON c.teacher_id=t.teacher_id AND c.group_id=t.group_id
    LEFT JOIN work w ON w.teacher_id=t.teacher_id AND w.group_id=t.group_id
    LEFT JOIN roster ON roster.group_id=t.group_id ORDER BY g.name,u.name
  `,
    )
    .all(...params, academicYear, semester);
  return {
    academicYear,
    semester,
    rows: rows.map((row) => ({
      ...row,
      students: Number(row.students),
      lessons: Number(row.lessons),
      tasks: Number(row.tasks),
      received: Number(row.received),
      reviewed: Number(row.reviewed),
      marked: Number(row.marked),
      points: Number(row.points),
    })),
  };
}

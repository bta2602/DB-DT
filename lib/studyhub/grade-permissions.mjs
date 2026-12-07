import { randomUUID } from 'node:crypto';
import { campusDate } from './lesson-rules.mjs';
import { semesterCalendar, semesterCalendarKey } from './semester-journal.mjs';
import { isHistoricalGradeDate } from './grade-window.mjs';
import { isInstructorRole } from './roles.mjs';

export const periodTarget = (period, phase) =>
  JSON.stringify([
    'period',
    period.groupId,
    period.subjectId,
    period.academicYear,
    period.semester,
    phase,
  ]);
export const lessonTarget = (id) => 'lesson:' + id;
export const assignmentTarget = (id) => 'assignment:' + id;

// The persisted key identifies one journal mark, even when several assignments feed it.
function editTarget(key) {
  if (key.startsWith('lesson:')) return { kind: 'lesson', id: key.slice(7) };
  if (key.startsWith('assignment:')) return { kind: 'assignment', id: key.slice(11) };
  const [, , , academicYear, semester, phase] = JSON.parse(key);
  return { kind: 'period', academicYear, semester, phase };
}

export async function lessonGradeDate(db, lesson) {
  const source = lesson.practice_id
    ? await db.prepare('SELECT starts_at FROM school_lessons WHERE id=?').get(lesson.practice_id)
    : lesson;
  return campusDate(source.starts_at);
}

// Called inside the same transaction as the write. If the write fails, the permission remains available.
export async function authorizeHistoricalGrade(
  db,
  user,
  key,
  studentId,
  groupId,
  subjectId,
  date,
  change,
  AuthError,
) {
  if (!isHistoricalGradeDate(date)) return;
  const used = await db
    .prepare(
      `UPDATE school_grade_permissions SET status='used',used_at=?,change_json=?
    WHERE teacher_id=? AND student_id=? AND group_id=? AND subject_id=? AND target_key=? AND target_day=? AND status='approved'`,
    )
    .run(
      new Date().toISOString(),
      JSON.stringify(change),
      user.id,
      studentId,
      groupId,
      subjectId,
      key,
      date,
    );
  if (used.changes !== 1)
    throw new AuthError(
      403,
      'GRADE_PERMISSION_REQUIRED',
      'Для изменения оценки за эту неделю запросите разрешение деканата или администратора.',
    );
}

const facultyScope = `EXISTS (SELECT 1 FROM school_groups g JOIN school_programs program ON program.code=g.program
  JOIN school_faculties faculty ON faculty.id=program.faculty_id WHERE g.id=r.group_id AND faculty.dean_id=?)`;
export function createGradePermissionStore({ database, transaction, AuthError }) {
  const forbidden = () => {
    throw new AuthError(403, 'FORBIDDEN', 'Недостаточно прав.');
  };
  const invalid = () => {
    throw new AuthError(
      422,
      'INVALID_GRADE_REQUEST',
      'Выберите старую запись своего студента и укажите причину исправления.',
    );
  };
  const userRole = async (db, actor) => {
    const user = await db.prepare('SELECT id,role FROM auth_users WHERE id=?').get(actor.id);
    if (!user || (user.role !== 'admin' && !isInstructorRole(user.role))) forbidden();
    return user;
  };
  async function targetFor(db, user, input) {
    let groupId, subjectId, key, date, label;
    if (input.lesson || input.assignment) {
      const lesson = input.lesson
        ? await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(input.lesson)
        : null;
      const work = input.assignment
        ? await db.prepare('SELECT * FROM school_assignments WHERE id=?').get(input.assignment)
        : null;
      const record = lesson || work;
      if (!record || record.teacher_id !== user.id || (input.lesson && input.assignment))
        forbidden();
      groupId = record.group_id;
      subjectId = record.subject_id;
      const linked =
        lesson ||
        (work.lesson_id &&
          (await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(work.lesson_id)));
      if (linked) {
        key = lessonTarget(linked.id);
        date = await lessonGradeDate(db, linked);
        const kinds = { lecture: 'Лекция', practice: 'Практика', srsp: 'СРСП' };
        label = kinds[linked.kind] || linked.kind;
      } else {
        key = assignmentTarget(work.id);
        date = campusDate(work.due_at);
        label = work.title;
      }
    } else {
      groupId = input.group;
      subjectId = input.subject;
      const period = { groupId, subjectId, academicYear: input.year, semester: input.semester };
      if (
        !Number.isInteger(input.year) ||
        input.year < 1900 ||
        input.year > 9998 ||
        ![1, 2].includes(input.semester) ||
        !['rk1', 'rk2', 'examScore'].includes(input.phase)
      )
        invalid();
      const setting = await db
        .prepare('SELECT value FROM studyhub_settings WHERE key=?')
        .get(semesterCalendarKey(period));
      const calendar = semesterCalendar(period, setting?.value);
      const stages = {
        rk1: ['РК1', calendar.rk1OpensOn],
        rk2: ['РК2', calendar.rk2OpensOn],
        examScore: ['Экзамен', calendar.examOpensOn],
      };
      [label, date] = stages[input.phase];
      key = periodTarget(period, input.phase);
    }
    if (!isHistoricalGradeDate(date)) invalid();
    const enrolled = await db
      .prepare(
        `SELECT 1 FROM auth_users u JOIN school_teaching_assignments t ON t.group_id=u.group_id
      WHERE u.role='student' AND u.id=? AND u.group_id=? AND t.teacher_id=? AND t.subject_id=?`,
      )
      .get(input.student, groupId, user.id, subjectId);
    if (!enrolled) forbidden();
    return { groupId, subjectId, key, date, label };
  }
  async function createGradePermission(actor, input) {
    const validId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 100;
    const lessonRequest = input.lesson !== undefined,
      workRequest = input.assignment !== undefined;
    const periodFields = ['group', 'subject', 'year', 'semester', 'phase'];
    if (
      !validId(input.student) ||
      (lessonRequest && workRequest) ||
      (lessonRequest && !validId(input.lesson)) ||
      (workRequest && !validId(input.assignment)) ||
      ((lessonRequest || workRequest) &&
        periodFields.some((field) => input[field] !== undefined)) ||
      (!lessonRequest && !workRequest && (!validId(input.group) || !validId(input.subject)))
    )
      invalid();
    if (
      typeof input.reason !== 'string' ||
      !input.reason.trim() ||
      input.reason.trim().length > 600
    )
      invalid();
    return transaction(async (db) => {
      const user = await userRole(db, actor);
      if (!isInstructorRole(user.role)) forbidden();
      const { groupId, subjectId, key, date, label } = await targetFor(db, user, input);
      const existing = await db
        .prepare(
          `SELECT id,status FROM school_grade_permissions WHERE teacher_id=? AND student_id=?
        AND target_key=? AND target_day=? AND status IN ('pending','approved')`,
        )
        .get(user.id, input.student, key, date);
      if (existing) return existing;
      const id = randomUUID();
      await db
        .prepare(
          `INSERT INTO school_grade_permissions(id,teacher_id,student_id,group_id,subject_id,target_key,target_day,target_label,reason,status,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,'pending',?)`,
        )
        .run(
          id,
          user.id,
          input.student,
          groupId,
          subjectId,
          key,
          date,
          label,
          input.reason.trim(),
          new Date().toISOString(),
        );
      return { id, status: 'pending' };
    });
  }
  async function decideGradePermission(actor, id, decision) {
    if (!['approved', 'denied'].includes(decision)) invalid();
    return transaction(async (db) => {
      const user = await userRole(db, actor);
      if (!['admin', 'dean'].includes(user.role)) forbidden();
      const allowed = await db
        .prepare(
          `SELECT r.teacher_id,r.status FROM school_grade_permissions r WHERE r.id=?
        ${user.role === 'dean' ? 'AND ' + facultyScope : ''}`,
        )
        .get(id, ...(user.role === 'dean' ? [user.id] : []));
      if (!allowed || allowed.teacher_id === user.id) forbidden();
      const result = await db
        .prepare(
          `UPDATE school_grade_permissions SET status=?,decided_by=?,decided_at=? WHERE id=? AND status='pending'`,
        )
        .run(decision, user.id, new Date().toISOString(), id);
      if (result.changes !== 1)
        throw new AuthError(409, 'VERSION_CONFLICT', 'Запрос уже рассмотрен.');
      return { ok: true };
    });
  }
  async function listGradePermissions(actor) {
    const db = await database();
    const user = await userRole(db, actor);
    const where =
      user.role === 'admin'
        ? '1=1'
        : user.role === 'dean'
          ? `(r.teacher_id=? OR ${facultyScope})`
          : 'r.teacher_id=?';
    const args = user.role === 'admin' ? [] : user.role === 'dean' ? [user.id, user.id] : [user.id];
    const rows = await db
      .prepare(
        `SELECT r.id,r.status,r.reason,r.target_day AS date,r.target_label AS target,
      r.target_key AS targetKey,r.student_id AS studentId,r.group_id AS groupId,r.subject_id AS subjectId,
      r.teacher_id AS teacherId,t.name AS teacher,s.name AS student,g.name AS groupName,j.name AS subject,
      r.created_at AS createdAt,r.used_at AS usedAt,r.decided_at AS decidedAt,d.name AS decidedBy
      FROM school_grade_permissions r JOIN auth_users t ON t.id=r.teacher_id JOIN auth_users s ON s.id=r.student_id
      JOIN school_groups g ON g.id=r.group_id JOIN school_subjects j ON j.id=r.subject_id LEFT JOIN auth_users d ON d.id=r.decided_by
      WHERE ${where} ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.created_at DESC,r.id`,
      )
      .all(...args);
    return rows.map(({ targetKey, ...row }) => ({
      ...row,
      edit: row.status === 'approved' && row.teacherId === user.id ? editTarget(targetKey) : null,
    }));
  }
  return { createGradePermission, decideGradePermission, listGradePermissions };
}

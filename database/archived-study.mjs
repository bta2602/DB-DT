export const archivedStudySchema = `
  CREATE TABLE IF NOT EXISTS school_archived_courses (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES school_groups(id),
    academic_year INTEGER NOT NULL, semester INTEGER NOT NULL CHECK(semester IN (1,2)),
    title_ru TEXT NOT NULL, title_kk TEXT NOT NULL, title_en TEXT NOT NULL,
    UNIQUE(group_id,academic_year,semester,title_ru)
  );
  CREATE TABLE IF NOT EXISTS school_archived_results (
    course_id TEXT NOT NULL REFERENCES school_archived_courses(id),
    student_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    current_score INTEGER NOT NULL CHECK(current_score BETWEEN 0 AND 100),
    r1 INTEGER NOT NULL CHECK(r1 BETWEEN 0 AND 100),
    r2 INTEGER NOT NULL CHECK(r2 BETWEEN 0 AND 100),
    exam_score INTEGER NOT NULL CHECK(exam_score BETWEEN 0 AND 100),
    PRIMARY KEY(student_id,course_id)
  );`;

export async function readArchivedResults(db, user) {
  if (user.role !== 'student' || !user.groupId) return [];
  return db
    .prepare(
      `SELECT r.student_id AS studentId,c.id AS subjectId,c.academic_year AS academicYear,c.semester,
      c.title_ru AS ru,c.title_kk AS kk,c.title_en AS en,r.current_score AS currentScore,
      r.r1,r.r2,r.exam_score AS examScore
    FROM school_archived_results r JOIN school_archived_courses c ON c.id=r.course_id
    WHERE r.student_id=? ORDER BY c.academic_year,c.semester,c.title_ru`,
    )
    .all(user.id);
}

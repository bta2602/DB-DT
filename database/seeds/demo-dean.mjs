import { randomBytes } from 'node:crypto';
import { hashPassword } from '../../lib/studyhub/auth-store.mjs';
import { campusDate, lessonPeriod } from '../../lib/studyhub/lesson-rules.mjs';

const deanId = 'demo-dean';

/** Add a display account to an existing fictional dataset. */
export async function provisionDemoDean(db) {
  return db.transaction(async (tx) => {
    const { demo, ordinary } = await tx
      .prepare(
        `SELECT
      EXISTS(SELECT 1 FROM studyhub_settings WHERE key='dataset_mode' AND value='demo') AS demo,
      EXISTS(SELECT 1 FROM auth_users WHERE is_demo=0) AS ordinary`,
      )
      .get();
    if (!demo || ordinary)
      throw new Error('Учебного декана можно создать только в синтетической базе.');

    const existing = await tx.prepare('SELECT role,is_demo FROM auth_users WHERE id=?').get(deanId);
    if (existing) {
      if (existing.role !== 'dean' || !existing.is_demo)
        throw new Error('Идентификатор декана уже занят.');
      return { created: false };
    }

    const { academicYear, semester } = lessonPeriod(campusDate());
    const assignment = await tx
      .prepare(
        `SELECT plan.group_id,plan.subject_id,g.language
      FROM school_group_subjects plan JOIN school_groups g ON g.id=plan.group_id
      WHERE g.language IN ('kk','ru') AND EXISTS (
        SELECT 1 FROM auth_users u WHERE u.role='student' AND u.is_demo=1 AND u.group_id=g.id
      ) ORDER BY CASE WHEN plan.academic_year=? AND plan.semester=? THEN 0 ELSE 1 END,
        plan.academic_year DESC,plan.semester DESC,g.name_key,plan.subject_id LIMIT 1`,
      )
      .get(academicYear, semester);
    if (!assignment) throw new Error('В учебной базе нужен настроенный учебный план для декана.');

    const passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
    await tx
      .prepare(
        `INSERT INTO auth_users(
      id,name,family_name,given_name,email,role,password_hash,created_at,is_demo
    ) VALUES (?,?,?,?,?,'dean',?,?,1)`,
      )
      .run(
        deanId,
        'Жумабаев Арман',
        'Жумабаев',
        'Арман',
        'dean@studyhub.example',
        passwordHash,
        Date.now(),
      );
    await tx
      .prepare('INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES (?,?)')
      .run(deanId, assignment.subject_id);
    await tx
      .prepare('INSERT INTO school_teacher_languages(teacher_id,language) VALUES (?,?)')
      .run(deanId, assignment.language);
    await tx
      .prepare(
        'INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES (?,?,?)',
      )
      .run(deanId, assignment.group_id, assignment.subject_id);
    return { created: true };
  });
}

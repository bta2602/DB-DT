import { archivedStudySchema } from './archived-study.mjs';
import { schedulePreferencesSchema } from './schedule-preferences.mjs';
import { universityDirectorySchema } from './university-directory.mjs';
import { notificationsSchema } from './notifications.mjs';
import { supportHistorySchema } from './support-history.mjs';
import { deletionRequestsSchema } from './deletion-requests.mjs';
import { profileCorrectionsSchema } from './profile-corrections.mjs';
import { passwordRecoverySchema } from './password-recovery.mjs';
import { issuedRecordsSchema } from './issued-records.mjs';
import { studentSubgroupsSchema } from './student-subgroups.mjs';
import { gradePermissionSchema } from './migrations/grade-permissions.mjs';
import {
  admissionIdentityIndex,
  admissionTrackColumn,
  sectionNumberColumn,
} from './migrations/group-admission.mjs';

// Рабочая схема SQLite. CREATE IF NOT EXISTS сохраняет существующие записи.
// Пароли, сессии и учебные данные находятся в одной серверной базе.

import { studyProgramCheck } from '../lib/studyhub/study-programs.mjs';

export const authUserRoleCheck = "CHECK (role IN ('student','teacher','admin','dean'))";

export const registrationConsentsSchema = `
  CREATE TABLE IF NOT EXISTS auth_registration_consents (
    user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    privacy_version TEXT NOT NULL,
    terms_version TEXT NOT NULL,
    accepted_at TEXT NOT NULL
  );
`;

export const accountModesSchema = `
  CREATE TABLE IF NOT EXISTS auth_account_modes (
    account_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL UNIQUE REFERENCES auth_users(id) ON DELETE CASCADE,
    teacher_id TEXT NOT NULL UNIQUE REFERENCES auth_users(id) ON DELETE CASCADE,
    CHECK (account_id <> student_id AND account_id <> teacher_id AND student_id <> teacher_id)
  );
  CREATE TABLE IF NOT EXISTS auth_session_modes (
    token_hash TEXT PRIMARY KEY REFERENCES auth_sessions(token_hash) ON DELETE CASCADE,
    profile_id TEXT NOT NULL REFERENCES auth_users(id)
  );
`;

export const authSchema = `
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS auth_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      family_name TEXT,
      given_name TEXT,
      patronymic TEXT,
      birth_date TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL ${authUserRoleCheck},
      version INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0 CHECK(is_demo IN (0,1)),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT REFERENCES auth_users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at);
    ${accountModesSchema}
    ${schedulePreferencesSchema}
    ${deletionRequestsSchema}
    ${profileCorrectionsSchema}
    ${passwordRecoverySchema}
    ${issuedRecordsSchema}
    ${registrationConsentsSchema}
    ${supportHistorySchema}
    CREATE TABLE IF NOT EXISTS auth_limits (
      bucket TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      resets_at INTEGER NOT NULL
    );
  `;

export const academicRelationsSchema = `
  CREATE TABLE IF NOT EXISTS school_teacher_subjects (
    teacher_id TEXT NOT NULL REFERENCES auth_users(id),
    subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    PRIMARY KEY(teacher_id,subject_id)
  );
  CREATE TABLE IF NOT EXISTS school_teacher_languages (
    teacher_id TEXT NOT NULL REFERENCES auth_users(id),
    language TEXT NOT NULL CHECK(language IN ('kk','ru')),
    PRIMARY KEY(teacher_id,language)
  );
  CREATE TABLE IF NOT EXISTS school_group_subjects (
    group_id TEXT NOT NULL REFERENCES school_groups(id),
    subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    academic_year INTEGER NOT NULL CHECK(academic_year BETWEEN 1900 AND 9999),
    semester INTEGER NOT NULL CHECK(semester IN (1,2)),
    PRIMARY KEY(group_id,subject_id,academic_year,semester)
  );
  CREATE INDEX IF NOT EXISTS school_teacher_subject_lookup ON school_teacher_subjects(subject_id,teacher_id);
  CREATE INDEX IF NOT EXISTS school_curriculum_subject ON school_group_subjects(subject_id,academic_year,semester);
`;

export const lessonsSchema = `
  CREATE TABLE IF NOT EXISTS school_lessons (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES school_groups(id),
    subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    teacher_id TEXT NOT NULL REFERENCES auth_users(id),
    room_id TEXT REFERENCES school_rooms(id),
    starts_at TEXT, ends_at TEXT,
    kind TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('scheduled','cancelled')),
    archived_at TEXT,
    note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
    attendance_version INTEGER NOT NULL DEFAULT 1,
    practice_id TEXT REFERENCES school_lessons(id) ON DELETE RESTRICT,
    slot_id TEXT CHECK(slot_id IS NULL OR slot_id IN ('p1','p2','p3','p4','p5','p6','p7','p8','p9','p10','p11','p12')),
    academic_year INTEGER CHECK(academic_year BETWEEN 1900 AND 9999),
    semester INTEGER CHECK(semester IN (1,2)),
    CONSTRAINT school_lessons_activity_check CHECK (
      (kind='srsp' AND practice_id IS NOT NULL AND practice_id<>id
        AND room_id IS NULL AND starts_at IS NULL AND ends_at IS NULL AND slot_id IS NULL)
      OR (kind<>'srsp' AND practice_id IS NULL AND room_id IS NOT NULL
        AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at>starts_at)
    )
  );
`;

export const schoolSchema = `
      CREATE TABLE IF NOT EXISTS school_groups (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
        course INTEGER NOT NULL CHECK(course BETWEEN 1 AND 6),
        curator_id TEXT REFERENCES auth_users(id), version INTEGER NOT NULL DEFAULT 1,
        program TEXT ${studyProgramCheck},
        intake_year INTEGER CHECK(intake_year BETWEEN 1900 AND 9999),
        language TEXT CHECK(language IN ('kk','ru')),
        admission_track ${admissionTrackColumn},
        section_no ${sectionNumberColumn}
      );
      CREATE TABLE IF NOT EXISTS school_subjects (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
        version INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS school_rooms (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
        capacity INTEGER CHECK(capacity BETWEEN 1 AND 1000), version INTEGER NOT NULL DEFAULT 1,
        number TEXT, floor INTEGER CHECK(floor BETWEEN 1 AND 100),
        type TEXT CHECK(type IN ('computer','lecture','laboratory','ordinary'))
      );
      CREATE TABLE IF NOT EXISTS school_teaching_assignments (
        teacher_id TEXT NOT NULL REFERENCES auth_users(id),
        group_id TEXT NOT NULL REFERENCES school_groups(id),
        subject_id TEXT NOT NULL REFERENCES school_subjects(id),
        PRIMARY KEY(teacher_id, group_id, subject_id)
      );
      ${universityDirectorySchema}
      ${academicRelationsSchema}
      ${lessonsSchema}
      CREATE INDEX IF NOT EXISTS school_lessons_time ON school_lessons(starts_at, ends_at);
      CREATE INDEX IF NOT EXISTS school_lessons_group ON school_lessons(group_id, starts_at);
      CREATE INDEX IF NOT EXISTS school_lessons_teacher ON school_lessons(teacher_id, starts_at);
      CREATE INDEX IF NOT EXISTS school_lessons_room ON school_lessons(room_id, starts_at);
    `;

export const submissionsSchema = `
  CREATE TABLE IF NOT EXISTS school_submissions (
    id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES school_assignments(id),
    student_id TEXT NOT NULL REFERENCES auth_users(id), file_id TEXT NOT NULL REFERENCES school_files(id),
    status TEXT NOT NULL CHECK(status IN ('submitted','reviewed','revision')),
    submitted_at TEXT NOT NULL,
    grade INTEGER CONSTRAINT school_submissions_grade_check CHECK(grade BETWEEN 0 AND 100 AND grade = CAST(grade AS INTEGER)),
    comment TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(assignment_id, student_id)
  );
`;

export const gradesSchema = `
  CREATE TABLE IF NOT EXISTS school_grades (
    lesson_id TEXT NOT NULL REFERENCES school_lessons(id), student_id TEXT NOT NULL REFERENCES auth_users(id),
    grade INTEGER, status TEXT NOT NULL DEFAULT 'unmarked', version INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT school_grades_status_check CHECK(status IN ('graded','not_required','absent','unmarked')),
    CONSTRAINT school_grades_grade_check CHECK(
      (status = 'graded' AND grade IS NOT NULL AND grade BETWEEN 0 AND 100 AND grade = CAST(grade AS INTEGER))
      OR (status <> 'graded' AND grade IS NULL)
    ),
    PRIMARY KEY(lesson_id, student_id)
  );
`;

// Scores are stored in hundredths to retain exact values in SQLite and PostgreSQL.
export const periodExamScoreColumn =
  'exam_score INTEGER CHECK(exam_score IS NULL OR (exam_score BETWEEN 0 AND 10000 AND exam_score=CAST(exam_score AS INTEGER)))';
export const periodMarksSchema = `
  CREATE TABLE IF NOT EXISTS school_period_marks (
    group_id TEXT NOT NULL REFERENCES school_groups(id),
    subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    student_id TEXT NOT NULL REFERENCES auth_users(id),
    academic_year INTEGER NOT NULL CHECK(academic_year BETWEEN 1900 AND 9999),
    semester INTEGER NOT NULL CHECK(semester IN (1,2)),
    rk1 INTEGER CHECK(rk1 IS NULL OR (rk1 BETWEEN 0 AND 10000 AND rk1=CAST(rk1 AS INTEGER))),
    r1 INTEGER CHECK(r1 IS NULL OR (r1 BETWEEN 0 AND 10000 AND r1=CAST(r1 AS INTEGER))),
    rk2 INTEGER CHECK(rk2 IS NULL OR (rk2 BETWEEN 0 AND 10000 AND rk2=CAST(rk2 AS INTEGER))),
    r2 INTEGER CHECK(r2 IS NULL OR (r2 BETWEEN 0 AND 10000 AND r2=CAST(r2 AS INTEGER))),
    ${periodExamScoreColumn},
    version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
    PRIMARY KEY(group_id,subject_id,student_id,academic_year,semester)
  );
  CREATE INDEX IF NOT EXISTS school_period_marks_student
    ON school_period_marks(student_id,academic_year,semester);
`;

export const assignmentFilesSchema = `
  CREATE TABLE IF NOT EXISTS school_assignment_files (
    assignment_id TEXT PRIMARY KEY REFERENCES school_assignments(id) ON DELETE CASCADE,
    file_id TEXT NOT NULL UNIQUE REFERENCES school_files(id)
  );
`;

export const profilePhotosSchema = `
  CREATE TABLE IF NOT EXISTS auth_profile_photos (
    user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    photo_id TEXT NOT NULL UNIQUE,
    contents BLOB NOT NULL CHECK(length(contents) BETWEEN 1 AND 524288)
  );
`;

export const scheduleDraftsSchema = `
  CREATE TABLE IF NOT EXISTS school_schedule_drafts (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    options_json TEXT NOT NULL, strategy TEXT NOT NULL, plan_hash TEXT NOT NULL,
    expires_at BIGINT NOT NULL, committed_count INTEGER
  );
  CREATE INDEX IF NOT EXISTS school_schedule_drafts_expiry ON school_schedule_drafts(expires_at);
`;

export const learningSchema = `
  ${archivedStudySchema}
  ${studentSubgroupsSchema}
  ${profilePhotosSchema}
  ${scheduleDraftsSchema}
  CREATE TABLE IF NOT EXISTS school_files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, mime_type TEXT NOT NULL,
    contents BLOB NOT NULL, bytes INTEGER NOT NULL CHECK(bytes > 0 AND bytes <= 20971520)
  );
  CREATE TABLE IF NOT EXISTS school_assignments (
    id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    group_id TEXT NOT NULL REFERENCES school_groups(id), teacher_id TEXT NOT NULL REFERENCES auth_users(id),
    title TEXT NOT NULL, type TEXT NOT NULL, description TEXT NOT NULL, steps_json TEXT NOT NULL,
    due_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    lesson_id TEXT REFERENCES school_lessons(id) ON DELETE RESTRICT
  );
  ${assignmentFilesSchema}
  ${notificationsSchema}
  ${submissionsSchema}
  ${gradesSchema}
  ${periodMarksSchema}
  ${gradePermissionSchema}
  CREATE TABLE IF NOT EXISTS school_attendance (
    lesson_id TEXT NOT NULL REFERENCES school_lessons(id), student_id TEXT NOT NULL REFERENCES auth_users(id),
    status TEXT NOT NULL CHECK(status IN ('present','absent','late','excused')),
    PRIMARY KEY(lesson_id, student_id)
  );
  CREATE TABLE IF NOT EXISTS school_materials (
    id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    title TEXT NOT NULL, file_id TEXT NOT NULL REFERENCES school_files(id)
  );
  CREATE TABLE IF NOT EXISTS school_announcements (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, published_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_demo_seeds (
    id TEXT PRIMARY KEY, seed_date TEXT NOT NULL, counts_json TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS school_assignments_teacher ON school_assignments(teacher_id, group_id);
  CREATE INDEX IF NOT EXISTS school_submissions_file ON school_submissions(file_id);

  CREATE TABLE IF NOT EXISTS studyhub_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS auth_users_group ON auth_users(group_id, role);
  CREATE INDEX IF NOT EXISTS auth_users_demo ON auth_users(is_demo);
  CREATE INDEX IF NOT EXISTS school_assignments_group ON school_assignments(group_id, due_at);
  CREATE INDEX IF NOT EXISTS school_submissions_student ON school_submissions(student_id, assignment_id);
  CREATE INDEX IF NOT EXISTS school_grades_student ON school_grades(student_id, lesson_id);
  CREATE INDEX IF NOT EXISTS school_attendance_student ON school_attendance(student_id, lesson_id);
  CREATE INDEX IF NOT EXISTS school_materials_subject ON school_materials(subject_id);
  CREATE INDEX IF NOT EXISTS school_materials_file ON school_materials(file_id);
  CREATE INDEX IF NOT EXISTS school_teaching_groups ON school_teaching_assignments(group_id, subject_id);
`;

// Installed by the explicit academic migration. Keeping this separate prevents
// ordinary application startup from applying new constraints to a legacy database.
export const academicSeedMapSchema = `
  CREATE TABLE IF NOT EXISTS school_academic_seed_map (
    entity TEXT NOT NULL, seed_key TEXT NOT NULL, record_id TEXT NOT NULL,
    PRIMARY KEY(entity,seed_key), UNIQUE(entity,record_id)
  );
`;

export const academicSeedSchema = `
  ${academicSeedMapSchema}
  CREATE INDEX IF NOT EXISTS school_teacher_subject_lookup ON school_teacher_subjects(subject_id,teacher_id);
  CREATE INDEX IF NOT EXISTS school_group_curriculum ON school_group_subjects(group_id,academic_year,semester);
  CREATE INDEX IF NOT EXISTS school_lessons_practice ON school_lessons(practice_id);
  CREATE INDEX IF NOT EXISTS school_assignments_lesson ON school_assignments(lesson_id);
  ${admissionIdentityIndex}
  DROP INDEX IF EXISTS school_room_number;
  CREATE INDEX IF NOT EXISTS school_rooms_by_number ON school_rooms(number) WHERE number IS NOT NULL;
`;

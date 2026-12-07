// Both SQLite and PostgreSQL store UTC instants and campus dates in ISO format.
export const gradePermissionSchema = `
  CREATE TABLE IF NOT EXISTS school_grade_permissions (
    id TEXT PRIMARY KEY,
    teacher_id TEXT NOT NULL REFERENCES auth_users(id),
    student_id TEXT NOT NULL REFERENCES auth_users(id),
    group_id TEXT NOT NULL REFERENCES school_groups(id),
    subject_id TEXT NOT NULL REFERENCES school_subjects(id),
    target_key TEXT NOT NULL, target_day TEXT NOT NULL, target_label TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','approved','denied','used')),
    created_at TEXT NOT NULL, decided_at TEXT, decided_by TEXT REFERENCES auth_users(id),
    used_at TEXT, change_json TEXT,
    CHECK(decided_by IS NULL OR teacher_id<>decided_by)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS school_grade_permission_active
    ON school_grade_permissions(teacher_id,student_id,target_key,target_day)
    WHERE status IN ('pending','approved');
  CREATE INDEX IF NOT EXISTS school_grade_permission_group ON school_grade_permissions(group_id,status);
`;

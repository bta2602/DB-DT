export const notificationsSchema = `
  CREATE TABLE IF NOT EXISTS school_group_notifications (
    student_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES school_groups(id) ON DELETE CASCADE,
    occurred_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_work_notifications (
    id TEXT PRIMARY KEY,
    assignment_id TEXT NOT NULL REFERENCES school_assignments(id) ON DELETE CASCADE,
    student_id TEXT REFERENCES auth_users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('assignment','reviewed','revision')),
    occurred_at TEXT NOT NULL,
    CHECK ((kind='assignment' AND student_id IS NULL) OR
           (kind IN ('reviewed','revision') AND student_id IS NOT NULL))
  );
  CREATE INDEX IF NOT EXISTS work_notification_assignment
    ON school_work_notifications(assignment_id,student_id,occurred_at);
  CREATE INDEX IF NOT EXISTS work_notification_student
    ON school_work_notifications(student_id,occurred_at);
  CREATE TABLE IF NOT EXISTS auth_notification_reads (
    user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    event_key TEXT NOT NULL,
    PRIMARY KEY(user_id,event_key)
  );
`;

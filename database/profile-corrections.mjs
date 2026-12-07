export const profileCorrectionsSchema = `
  CREATE TABLE IF NOT EXISTS auth_profile_corrections (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    previous_identity TEXT NOT NULL,
    proposed_identity TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
    reviewed_at TEXT,
    reviewed_by TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
    comment TEXT NOT NULL DEFAULT '' CHECK(length(comment)<=1000)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS auth_profile_one_pending_correction
    ON auth_profile_corrections(account_id) WHERE status='pending';
  CREATE INDEX IF NOT EXISTS auth_profile_correction_history
    ON auth_profile_corrections(account_id,submitted_at,id);
  CREATE INDEX IF NOT EXISTS auth_profile_correction_queue
    ON auth_profile_corrections(status,submitted_at,id);
`;

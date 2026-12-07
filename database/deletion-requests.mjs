export const deletionRequestsSchema = `
  CREATE TABLE IF NOT EXISTS auth_deletion_requests (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('submitted','reviewing','answered')),
    submitted_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    response TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
    version INTEGER NOT NULL DEFAULT 1,
    CHECK ((status='answered' AND length(trim(response)) BETWEEN 1 AND 1000)
      OR (status<>'answered' AND response=''))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS auth_deletion_one_active ON auth_deletion_requests(account_id)
    WHERE status IN ('submitted','reviewing');
  CREATE INDEX IF NOT EXISTS auth_deletion_owner_history ON auth_deletion_requests(account_id, submitted_at, id);
`;

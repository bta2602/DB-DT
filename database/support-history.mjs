export const supportHistorySchema = `
  CREATE TABLE IF NOT EXISTS auth_support_threads (
    profile_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    lease TEXT,
    lease_until BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY(profile_id,role)
  );
  CREATE TABLE IF NOT EXISTS auth_support_turns (
    profile_id TEXT NOT NULL,
    role TEXT NOT NULL,
    revision INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    question TEXT NOT NULL,
    reply TEXT NOT NULL,
    PRIMARY KEY(profile_id,role,revision),
    UNIQUE(profile_id,role,request_id),
    FOREIGN KEY(profile_id,role) REFERENCES auth_support_threads(profile_id,role) ON DELETE CASCADE
  );
`;

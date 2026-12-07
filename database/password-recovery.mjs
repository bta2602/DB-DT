export const passwordRecoverySchema = `
  CREATE TABLE IF NOT EXISTS auth_password_recovery (
    user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    requested_at BIGINT NOT NULL,
    code_hash TEXT,
    code_expires_at BIGINT
  );
`;

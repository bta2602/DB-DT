export const schedulePreferencesSchema = `
  CREATE TABLE IF NOT EXISTS auth_schedule_preferences (
    profile_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    layout TEXT CHECK (layout IN ('grid', 'list')),
    period TEXT CHECK (period IN ('day', 'week')),
    scope TEXT CHECK (scope IN ('mine', 'school'))
  );
`;

export const admissionTrackColumn =
  "TEXT NOT NULL DEFAULT 'school' CHECK(admission_track IN ('school','college'))";

export const admissionIdentityIndex = `
  CREATE UNIQUE INDEX IF NOT EXISTS school_group_admission_identity
  ON school_groups(program,intake_year,language,admission_track)
  WHERE program IS NOT NULL AND intake_year IS NOT NULL AND language IS NOT NULL;
`;

export const postgresAdmissionUpgrade = `
  ALTER TABLE school_groups ADD COLUMN IF NOT EXISTS admission_track ${admissionTrackColumn};
  ${admissionIdentityIndex}
  DROP INDEX IF EXISTS school_group_academic_identity;
`;

export function migrateSqliteAdmission(db) {
  const columns = db.prepare('PRAGMA table_info(school_groups)').all();
  const oldIndex = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='index' AND name='school_group_academic_identity'",
    )
    .get();
  if (columns.some(({ name }) => name === 'admission_track') && !oldIndex) return;
  db.exec('SAVEPOINT group_admission');
  try {
    if (!columns.some(({ name }) => name === 'admission_track'))
      db.exec('ALTER TABLE school_groups ADD COLUMN admission_track ' + admissionTrackColumn);
    if (oldIndex) db.exec(admissionIdentityIndex + 'DROP INDEX school_group_academic_identity;');
    db.exec('RELEASE group_admission');
  } catch (error) {
    db.exec('ROLLBACK TO group_admission; RELEASE group_admission;');
    throw error;
  }
}

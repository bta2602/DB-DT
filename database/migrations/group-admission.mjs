export const admissionTrackColumn =
  "TEXT NOT NULL DEFAULT 'school' CHECK(admission_track IN ('school','college'))";
export const sectionNumberColumn = 'INTEGER NOT NULL DEFAULT 1 CHECK(section_no BETWEEN 1 AND 99)';

export const admissionIdentityIndex = `
  CREATE UNIQUE INDEX IF NOT EXISTS school_group_section_identity
  ON school_groups(program,intake_year,language,admission_track,section_no)
  WHERE program IS NOT NULL AND intake_year IS NOT NULL AND language IS NOT NULL;
`;

const removeOldIndexes = `
  DROP INDEX IF EXISTS school_group_academic_identity;
  DROP INDEX IF EXISTS school_group_admission_identity;
`;

export const postgresAdmissionUpgrade = `
  ALTER TABLE school_groups ADD COLUMN IF NOT EXISTS admission_track ${admissionTrackColumn},
    ADD COLUMN IF NOT EXISTS section_no ${sectionNumberColumn};
  ${admissionIdentityIndex}
  ${removeOldIndexes}
`;

export function migrateSqliteAdmission(db) {
  const columns = new Set(
    db
      .prepare('PRAGMA table_info(school_groups)')
      .all()
      .map((row) => row.name),
  );
  const indexes = new Set(
    db
      .prepare('PRAGMA index_list(school_groups)')
      .all()
      .map((row) => row.name),
  );
  const hasOldIdentity =
    indexes.has('school_group_academic_identity') || indexes.has('school_group_admission_identity');
  if (columns.has('section_no') && columns.has('admission_track') && !hasOldIdentity) return;
  db.exec('SAVEPOINT group_admission');
  try {
    if (!columns.has('admission_track'))
      db.exec('ALTER TABLE school_groups ADD COLUMN admission_track ' + admissionTrackColumn);
    if (!columns.has('section_no'))
      db.exec('ALTER TABLE school_groups ADD COLUMN section_no ' + sectionNumberColumn);
    // Databases without the academic data extension may already contain duplicate cohort identities.
    // Its own migration creates the index for the first time, while startup only upgrades existing ones.
    if (hasOldIdentity) db.exec(admissionIdentityIndex + removeOldIndexes);
    db.exec('RELEASE group_admission');
  } catch (error) {
    db.exec('ROLLBACK TO group_admission; RELEASE group_admission;');
    throw error;
  }
}

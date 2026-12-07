// A teaching stream keeps the original attendance, assignments and timetable for its students.
// Only groups with parallel historical streams need explicit entries in this directory.
export const cohortSchema = `
  CREATE TABLE IF NOT EXISTS school_group_streams (
    group_id TEXT PRIMARY KEY REFERENCES school_groups(id) ON DELETE CASCADE,
    cohort_id TEXT NOT NULL REFERENCES school_groups(id) ON DELETE RESTRICT,
    UNIQUE(group_id,cohort_id)
  );
  CREATE INDEX IF NOT EXISTS school_streams_by_cohort ON school_group_streams(cohort_id);
  CREATE TABLE IF NOT EXISTS school_stream_subgroups (
    group_id TEXT NOT NULL,
    cohort_id TEXT NOT NULL,
    subgroup INTEGER NOT NULL CHECK(subgroup >= 1),
    PRIMARY KEY(cohort_id,subgroup),
    FOREIGN KEY(group_id,cohort_id) REFERENCES school_group_streams(group_id,cohort_id) ON DELETE CASCADE
  );
`;
export function cohortDirectoryView(dialect) {
  const create = dialect === 'postgres' ? 'CREATE OR REPLACE VIEW' : 'CREATE VIEW IF NOT EXISTS';
  return `${create} school_cohorts AS SELECT g.* FROM school_groups g
    WHERE NOT EXISTS (SELECT 1 FROM school_group_streams s WHERE s.group_id=g.id AND s.cohort_id<>g.id)`;
}
export const officialGroupIndex = `
  CREATE UNIQUE INDEX IF NOT EXISTS school_group_cohort_identity ON school_groups(program,intake_year,language,admission_track)
  WHERE section_no=1 AND program IS NOT NULL AND intake_year IS NOT NULL AND language IS NOT NULL;
`;

// With historical streams linked, every newly created group is an official cohort.
export function preventNewSections(dialect) {
  if (dialect === 'postgres')
    return `
    CREATE OR REPLACE FUNCTION school_reject_new_sections() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.section_no<>1 AND TG_OP='INSERT' THEN RAISE EXCEPTION 'Use student subgroups' USING ERRCODE='23514'; END IF;
      IF TG_OP='UPDATE' AND NEW.section_no IS DISTINCT FROM OLD.section_no THEN RAISE EXCEPTION 'Teaching stream identity is permanent' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END; $$;
    DROP TRIGGER IF EXISTS school_no_new_sections ON school_groups;
    CREATE TRIGGER school_no_new_sections BEFORE INSERT OR UPDATE OF section_no ON school_groups
      FOR EACH ROW EXECUTE FUNCTION school_reject_new_sections();`;
  return `
    CREATE TRIGGER IF NOT EXISTS school_no_new_sections BEFORE INSERT ON school_groups WHEN NEW.section_no<>1
      BEGIN SELECT RAISE(ABORT,'Use student subgroups'); END;
    CREATE TRIGGER IF NOT EXISTS school_no_section_renumber BEFORE UPDATE OF section_no ON school_groups WHEN NEW.section_no<>OLD.section_no
      BEGIN SELECT RAISE(ABORT,'Teaching stream identity is permanent'); END;`;
}

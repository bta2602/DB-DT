// The existing group program and room IDs connect the journal to this directory.
export const universityTables = [
  'school_buildings',
  'school_faculties',
  'school_programs',
  'school_program_track_codes',
  'school_room_buildings',
  'school_faculty_buildings',
  'school_subject_buildings',
];

export const programTrackCodeSchema = `
  CREATE TABLE IF NOT EXISTS school_program_track_codes (
    program_code TEXT NOT NULL REFERENCES school_programs(code) ON DELETE CASCADE,
    admission_track TEXT NOT NULL CHECK(admission_track IN ('school','college')),
    official_code TEXT NOT NULL, PRIMARY KEY(program_code,admission_track)
  );
`;

export const universityDirectorySchema = `
  CREATE TABLE IF NOT EXISTS school_buildings (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, address TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS school_faculties (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, abbreviation TEXT NOT NULL UNIQUE,
    dean_id TEXT UNIQUE REFERENCES auth_users(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS school_programs (
    code TEXT PRIMARY KEY, official_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    faculty_id TEXT NOT NULL REFERENCES school_faculties(id)
  );
  ${programTrackCodeSchema}
  CREATE TABLE IF NOT EXISTS school_room_buildings (
    room_id TEXT PRIMARY KEY REFERENCES school_rooms(id) ON DELETE CASCADE,
    building_id TEXT NOT NULL REFERENCES school_buildings(id)
  );
  CREATE TABLE IF NOT EXISTS school_faculty_buildings (
    faculty_id TEXT PRIMARY KEY REFERENCES school_faculties(id) ON DELETE CASCADE,
    building_id TEXT NOT NULL REFERENCES school_buildings(id)
  );
  CREATE TABLE IF NOT EXISTS school_subject_buildings (
    subject_id TEXT PRIMARY KEY REFERENCES school_subjects(id) ON DELETE CASCADE,
    building_id TEXT NOT NULL REFERENCES school_buildings(id)
  );
  INSERT INTO school_faculty_buildings(faculty_id,building_id)
    SELECT f.id,b.id FROM school_faculties f JOIN school_buildings b ON
      (f.id='aiu-school-ds' AND b.id='aiu-building-7') OR
      (f.id='aiu-school-fin' AND b.id='aiu-building-5') OR
      (f.id='aiu-school-geo' AND b.id='aiu-building-2') OR
      (f.id='aiu-school-gd' AND b.id='aiu-building-4')
    WHERE 1=1 ON CONFLICT(faculty_id) DO NOTHING;
`;

export const deanBuildingSql = `SELECT fb.building_id FROM school_faculty_buildings fb
  JOIN school_faculties f ON f.id=fb.faculty_id WHERE f.dean_id=?`;

export const deanGroupSql = `SELECT g.id FROM school_groups g
  JOIN school_programs p ON p.code=g.program
  JOIN school_faculties f ON f.id=p.faculty_id WHERE f.dean_id=?`;

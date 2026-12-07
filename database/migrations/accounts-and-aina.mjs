import {
  assignmentFilesSchema,
  profilePhotosSchema,
  registrationConsentsSchema,
  scheduleDraftsSchema,
} from '../schema.mjs';
import { deletionRequestsSchema } from '../deletion-requests.mjs';
import { profileCorrectionsSchema } from '../profile-corrections.mjs';
import { studentSubgroupsSchema, syncStudentSubgroups } from '../student-subgroups.mjs';
import { gradePermissionSchema } from './grade-permissions.mjs';
import { postgresStudyProgramsUpgrade } from './study-programs.mjs';

// The caller holds the application write lock inside a single PostgreSQL transaction.
export async function migratePostgresAccountsAndAina(tx) {
  await tx.exec(`
    ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS birth_date TEXT;
    ${postgresStudyProgramsUpgrade}
    ${registrationConsentsSchema}
    ${profilePhotosSchema.replace(/\bBLOB\b/g, 'BYTEA')}
    ${profileCorrectionsSchema}
    ${deletionRequestsSchema}
    ${scheduleDraftsSchema}
    ${gradePermissionSchema}
    ${assignmentFilesSchema}
    ${studentSubgroupsSchema}
  `);
  const tables = `auth_registration_consents, auth_profile_photos, auth_profile_corrections,
    auth_deletion_requests, school_schedule_drafts, school_grade_permissions,
    school_assignment_files, school_student_subgroups`;
  await tx.exec(`
    REVOKE ALL ON ${tables} FROM PUBLIC;
    DO $$
    BEGIN
      IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
        REVOKE ALL ON ${tables} FROM anon;
      END IF;
      IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
        REVOKE ALL ON ${tables} FROM authenticated;
      END IF;
    END $$;
  `);
  return syncStudentSubgroups(tx);
}

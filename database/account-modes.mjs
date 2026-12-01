import { accountModesSchema } from './schema.mjs';

/** Called inside the operator's provisioning transaction. */
export async function ensureAccountModesSchema(db) {
  await db.exec(accountModesSchema);
  if (db.dialect === 'postgres') {
    await db.exec(`
      REVOKE ALL ON auth_account_modes, auth_session_modes FROM PUBLIC;
      DO $$
      BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
          REVOKE ALL ON auth_account_modes, auth_session_modes FROM anon;
        END IF;
        IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
          REVOKE ALL ON auth_account_modes, auth_session_modes FROM authenticated;
        END IF;
      END $$;
    `);
  }
}

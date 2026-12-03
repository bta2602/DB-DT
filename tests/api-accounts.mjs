import { randomBytes } from 'node:crypto';
import { hashPassword } from '../lib/studyhub/auth-store.mjs';

// The callers supply a temporary SQLite or explicitly selected disposable QA database.
export async function setApiFixturePasswords(db) {
  const accounts = {};
  await db.transaction(async (tx) => {
    for (const [role, id] of Object.entries({
      admin: 'demo-admin',
      teacher: 'demo-teacher-1',
      student: 'demo-student-1',
      dean: 'demo-dean',
    })) {
      const row = await tx
        .prepare('SELECT email FROM auth_users WHERE id=? AND role=?')
        .get(id, role);
      if (!row) {
        if (role === 'dean') continue;
        throw new Error(`Missing API test account: ${role}`);
      }
      const password = randomBytes(24).toString('base64url');
      await tx
        .prepare('UPDATE auth_users SET password_hash=?,is_demo=0 WHERE id=?')
        .run(await hashPassword(password), id);
      accounts[role] = { email: row.email, password };
    }
  });
  return JSON.stringify(accounts);
}

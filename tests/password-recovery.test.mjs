import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { hashPassword, readSession, signIn } from '../lib/studyhub/auth-store.mjs';
import {
  recoveryInbox,
  redeemRecovery,
  requestPasswordRecovery,
  reviewRecovery,
} from '../lib/studyhub/password-recovery.mjs';

test('administrator-assisted reset binds codes to one login, expires them and revokes active sessions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studyhub-recovery-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = directory;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase();
    const oldPassword = randomUUID(),
      password = randomUUID() + 'A9!';
    const email = 'owner@example.test';
    const admin = { id: 'administrator' },
      owner = { id: 'owner' };
    const encoded = await hashPassword(oldPassword);
    for (const [id, role] of [
      [admin.id, 'admin'],
      [owner.id, 'teacher'],
    ]) {
      await db
        .prepare(
          'INSERT INTO auth_users(id,email,name,role,password_hash,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, id + '@example.test', id, role, encoded, Date.now());
    }
    const session = await signIn({ email, password: oldPassword }, '');
    await requestPasswordRecovery('unknown@example.test');
    await requestPasswordRecovery(email);
    await assert.rejects(() => recoveryInbox(owner), { code: 'ADMIN_REQUIRED' });
    assert.deepEqual(
      (await recoveryInbox(admin)).map((r) => r.email),
      [email],
    );
    const issue = { userId: owner.id, action: 'issue', verified: true };
    await assert.rejects(() => reviewRecovery(admin, { ...issue, verified: false }), {
      code: 'VERIFY_OWNER',
    });
    const first = await reviewRecovery(admin, issue);
    assert.ok(first.code);
    await db
      .prepare('UPDATE auth_password_recovery SET code_expires_at=? WHERE user_id=?')
      .run(Date.now() - 1, owner.id);
    await assert.rejects(() => redeemRecovery({ email, password, code: first.code }), {
      code: 'INVALID_RECOVERY_CODE',
    });
    const { code } = await reviewRecovery(admin, issue);
    await requestPasswordRecovery(email);
    await assert.rejects(
      () => redeemRecovery({ email: 'administrator@example.test', password, code }),
      { code: 'INVALID_RECOVERY_CODE' },
    );
    assert.ok(await readSession(session.token));
    const attempts = await Promise.allSettled([
      redeemRecovery({ email, password, code }),
      redeemRecovery({ email, password, code }),
    ]);
    assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await readSession(session.token), null);
    assert.deepEqual(await recoveryInbox(admin), []);
    await assert.rejects(() => signIn({ email, password: oldPassword }, ''), {
      code: 'INVALID_CREDENTIALS',
    });
    assert.equal((await signIn({ email, password }, '')).user.id, owner.id);
  } finally {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

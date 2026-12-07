import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import {
  ownCorrections,
  submitCorrection,
  reviewCorrection,
} from '../lib/studyhub/profile-corrections.mjs';

test('racing reviews apply once, and a superseded identity is never overwritten', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studyhub-corrections-'));
  process.env.STUDYHUB_DATA_DIR = directory;
  process.env.DATABASE_URL = '';
  const admin = { id: 'reviewer' };
  try {
    const db = await getDatabase();
    for (const [id, role] of [
      ['student', 'student'],
      [admin.id, 'admin'],
    ]) {
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, 'Legacy', id + '@example.test', 'unused', role, 0);
    }
    const { current } = await ownCorrections('student');
    const desired = { ...current, birthDate: '2001-08-15' };
    const [a, b] = await Promise.all([
      submitCorrection('student', desired),
      submitCorrection('student', desired),
    ]);
    assert.equal(a.id, b.id);
    await db.prepare("UPDATE auth_users SET birth_date='2002-01-01' WHERE id='student'").run();
    await assert.rejects(reviewCorrection(admin, { id: a.id, status: 'approved' }), {
      code: 'IDENTITY_CHANGED',
    });
    const stale = await ownCorrections('student');
    assert.equal(stale.items[0].status, 'pending');
    assert.equal(stale.current.birthDate, '2002-01-01');
    await reviewCorrection(admin, { id: a.id, status: 'rejected' });
    const updated = await submitCorrection('student', desired);
    const result = await Promise.allSettled([
      reviewCorrection(admin, { id: updated.id, status: 'approved' }),
      reviewCorrection(admin, { id: updated.id, status: 'approved' }),
    ]);
    assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(result.find((r) => r.status === 'rejected').reason.code, 'CORRECTION_REVIEWED');
    const row = await db
      .prepare("SELECT name,birth_date,version FROM auth_users WHERE id='student'")
      .get();
    assert.deepEqual({ ...row }, { name: 'Legacy', birth_date: '2001-08-15', version: 2 });
  } finally {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

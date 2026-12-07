import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import {
  readSchedulePreferences,
  saveSchedulePreference,
} from '../lib/studyhub/schedule-preferences.mjs';

test('schedule layout, period and dean scope persist independently per profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-schedule-display-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  const student = { id: 's', role: 'student' },
    dean = { id: 'd', role: 'dean' };
  const choose = (user, key, value) =>
    saveSchedulePreference(user, { profileId: user.id, key, value });
  try {
    const db = await getDatabase();
    for (const { id, role } of [student, dean]) {
      await db
        .prepare(
          'INSERT INTO auth_users (id,email,name,role,password_hash,created_at) VALUES (?,?,?,?,?,0)',
        )
        .run(id, id + '@example.test', id, role, 'unused');
    }
    await Promise.all([choose(student, 'layout', 'list'), choose(student, 'period', 'week')]);
    await choose(dean, 'scope', 'school');
    await assert.rejects(choose(student, 'scope', 'mine'), { code: 'INVALID_PREFERENCE' });
    await assert.rejects(choose(student, 'layout', 'scholarship'), { code: 'INVALID_PREFERENCE' });
    await assert.rejects(
      saveSchedulePreference(student, { profileId: dean.id, key: 'layout', value: 'grid' }),
      { code: 'PROFILE_CHANGED' },
    );
    await closeDatabase();
    assert.deepEqual(
      { ...(await readSchedulePreferences(student)) },
      { layout: 'list', period: 'week', scope: null },
    );
    assert.deepEqual(
      { ...(await readSchedulePreferences(dean)) },
      { layout: null, period: null, scope: 'school' },
    );
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

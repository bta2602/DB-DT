import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDatabase, closeDatabase } from '../database/connection.mjs';
import {
  supportHistory,
  sendSupportTurn,
  clearSupportHistory,
} from '../lib/studyhub/support-history.mjs';

test('Aina restores scoped conversations, deduplicates retries and cannot resurrect a cleared chat', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-conversation-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  const user = { id: 'one', role: 'student' };
  const other = { id: 'two', role: 'student' };
  const reply = async (messages) => ({
    text: messages.at(-1).text,
    source: 'guide',
    link: { path: '/schedule', title: 'Schedule' },
  });
  try {
    const db = await getDatabase();
    for (const { id } of [user, other])
      await db
        .prepare(
          "INSERT INTO auth_users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,'test','student',0)",
        )
        .run(id, id + '@example.test', id);
    const first = { text: 'Question one', id: randomUUID(), revision: 0 };
    const saved = await sendSupportTurn(user, first, reply);
    await closeDatabase();
    assert.deepEqual((await supportHistory(user)).turns, [saved.turn]);
    assert.equal((await supportHistory(other)).turns.length, 0);
    assert.equal((await supportHistory({ ...user, role: 'teacher' })).turns.length, 0);
    assert.deepEqual(
      await sendSupportTurn(user, first, () => assert.fail('duplicate generated')),
      saved,
    );
    await assert.rejects(sendSupportTurn(user, { ...first, text: 'Different' }, reply), {
      code: 'CHAT_CHANGED',
    });

    let release;
    let started;
    const waiting = new Promise((resolve) => (started = resolve));
    const response = new Promise((resolve) => (release = resolve));
    const second = { text: 'Follow-up', id: randomUUID(), revision: 1 };
    const pending = sendSupportTurn(user, second, async (turns) => {
      assert.deepEqual(
        turns.map((t) => t.text),
        ['Question one', 'Question one', 'Follow-up'],
      );
      started();
      await response;
      return reply(turns);
    });
    await waiting;
    assert.equal((await supportHistory(user)).replyPending, true);
    assert.equal((await supportHistory(other)).replyPending, undefined);
    await assert.rejects(sendSupportTurn(user, second, reply), { code: 'CHAT_BUSY' });
    await assert.rejects(sendSupportTurn(user, { ...second, id: randomUUID() }, reply), {
      code: 'CHAT_BUSY',
    });
    assert.equal((await clearSupportHistory(user, 1)).revision, 2);
    release();
    await assert.rejects(pending, { code: 'CHAT_CHANGED' });
    assert.deepEqual((await supportHistory(user)).turns, []);
    await assert.rejects(sendSupportTurn(user, second, reply), { code: 'CHAT_CHANGED' });
    await assert.rejects(clearSupportHistory(user, 1), { code: 'CHAT_CHANGED' });

    const failed = { id: randomUUID(), text: 'Try again', revision: 2 };
    await assert.rejects(
      sendSupportTurn(user, failed, async () => {
        throw Error('offline');
      }),
      /offline/,
    );
    await sendSupportTurn(user, failed, reply);
    for (let i = 0; i < 51; i++) {
      await sendSupportTurn(
        user,
        { text: 'Question ' + i, revision: i + 3, id: randomUUID() },
        async (messages) => {
          assert.equal(messages.length, i === 0 ? 3 : 5);
          return reply(messages);
        },
      );
    }
    const history = await supportHistory(user);
    assert.equal(history.turns.length, 50);
    assert.equal(history.turns[0].question, 'Question 1');
    assert.equal(history.turns.at(-1).question, 'Question 50');
    const activeDb = await getDatabase();
    await activeDb.prepare('DELETE FROM auth_users WHERE id=?').run(user.id);
    assert.equal(
      (await activeDb.prepare('SELECT COUNT(*) AS n FROM auth_support_turns').get()).n,
      0,
    );
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

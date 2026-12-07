import { randomUUID } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { AuthError } from './auth-store.mjs';

const keep = 50;
const contextPairs = 2;
const leaseMs = 45000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const identity = 'profile_id=? AND role=?';
const changed = () =>
  new AuthError(409, 'CHAT_CHANGED', 'Диалог обновился. Проверьте историю и повторите отправку.');
const invalid = () => new AuthError(422, 'INVALID_CHAT', 'Введите короткий вопрос о сайте.');

function turn(row) {
  return { id: row.request_id, question: row.question, answer: JSON.parse(row.reply) };
}

export async function supportHistory(user) {
  const db = await getDatabase();
  // A single snapshot keeps the revision and its messages consistent across tabs.
  const rows = await db
    .prepare(
      `SELECT h.revision,h.lease_until,t.request_id,t.question,t.reply FROM auth_support_threads h
    LEFT JOIN auth_support_turns t ON t.profile_id=h.profile_id AND t.role=h.role
    WHERE h.profile_id=? AND h.role=? ORDER BY t.revision DESC LIMIT ${keep}`,
    )
    .all(user.id, user.role);
  const remainingMs = Number(rows[0]?.lease_until ?? 0) - Date.now();
  return {
    revision: Number(rows[0]?.revision ?? 0),
    ...(remainingMs > 0 && { replyPending: true, remainingMs }),
    turns: rows
      .filter((r) => r.request_id)
      .reverse()
      .map(turn),
  };
}

/** @param {{id:string,role:string}} user
 * @param {{id:string,revision?:number,text:string}} input
 * @param {(messages:Array<{role:'assistant'|'user',text:string}>)=>Promise<any>} respond */
export async function sendSupportTurn(user, input, respond) {
  if (
    typeof input.id !== 'string' ||
    !uuid.test(input.id) ||
    typeof input.text !== 'string' ||
    !input.text.trim() ||
    input.text.length > 800 ||
    (input.revision !== undefined && (!Number.isSafeInteger(input.revision) || input.revision < 0))
  )
    throw invalid();
  const id = input.id,
    question = input.text.trim(),
    profile = [user.id, user.role];
  const lease = randomUUID();
  const reserved = await runTransaction(async (db) => {
    await db
      .prepare(
        'INSERT INTO auth_support_threads(profile_id,role) VALUES(?,?) ON CONFLICT DO NOTHING',
      )
      .run(...profile);
    const head = await db
      .prepare(`SELECT * FROM auth_support_threads WHERE ${identity}`)
      .get(...profile);
    const existing = await db
      .prepare(`SELECT * FROM auth_support_turns WHERE ${identity} AND request_id=?`)
      .get(...profile, id);
    if (existing) {
      if (existing.question !== question) throw changed();
      return { saved: { revision: Number(existing.revision), turn: turn(existing) } };
    }
    if (input.revision !== undefined && Number(head.revision) !== input.revision) throw changed();
    if (head.lease && Number(head.lease_until) > Date.now())
      throw new AuthError(
        409,
        'CHAT_BUSY',
        'Айна уже готовит ответ. Повторите через несколько секунд.',
      );
    await db
      .prepare(`UPDATE auth_support_threads SET lease=?,lease_until=? WHERE ${identity}`)
      .run(lease, Date.now() + leaseMs, ...profile);
    const previous = await db
      .prepare(
        `SELECT request_id,question,reply FROM auth_support_turns
      WHERE ${identity} ORDER BY revision DESC LIMIT ${contextPairs}`,
      )
      .all(...profile);
    return { previous: previous.reverse().map(turn), revision: Number(head.revision) + 1 };
  });
  if (reserved.saved) return reserved.saved;
  // Never hold the database write lock over a network call.
  try {
    const messages = reserved.previous.flatMap((row) => [
      { role: /** @type {const} */ ('user'), text: row.question },
      { role: /** @type {const} */ ('assistant'), text: row.answer.text },
    ]);
    messages.push({ role: 'user', text: question });
    const answer = await respond(messages);
    return await runTransaction(async (db) => {
      const claimed = await db
        .prepare(
          `UPDATE auth_support_threads SET lease=NULL,lease_until=0,revision=?
        WHERE ${identity} AND lease=?`,
        )
        .run(reserved.revision, ...profile, lease);
      if (!claimed.changes) throw changed();
      await db
        .prepare(
          'INSERT INTO auth_support_turns(profile_id,role,revision,request_id,question,reply) VALUES(?,?,?,?,?,?)',
        )
        .run(...profile, reserved.revision, id, question, JSON.stringify(answer));
      await db
        .prepare(`DELETE FROM auth_support_turns WHERE ${identity} AND revision<=?`)
        .run(...profile, reserved.revision - keep);
      return { revision: reserved.revision, turn: { id, question, answer } };
    });
  } catch (error) {
    await (
      await getDatabase()
    )
      .prepare(
        `UPDATE auth_support_threads SET lease=NULL,lease_until=0 WHERE ${identity} AND lease=?`,
      )
      .run(...profile, lease);
    throw error;
  }
}

export async function clearSupportHistory(user, revision) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw invalid();
  return runTransaction(async (db) => {
    const profile = [user.id, user.role];
    await db
      .prepare(
        'INSERT INTO auth_support_threads(profile_id,role) VALUES(?,?) ON CONFLICT DO NOTHING',
      )
      .run(...profile);
    const updated = await db
      .prepare(
        `UPDATE auth_support_threads SET revision=revision+1,lease=NULL,lease_until=0
      WHERE ${identity} AND revision=?`,
      )
      .run(...profile, revision);
    if (!updated.changes) throw changed();
    await db.prepare(`DELETE FROM auth_support_turns WHERE ${identity}`).run(...profile);
    return { revision: revision + 1, turns: [] };
  });
}

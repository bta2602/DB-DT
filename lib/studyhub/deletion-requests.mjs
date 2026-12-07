import { randomUUID } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { AuthError } from './auth-store.mjs';

const fields =
  'r.id,r.status,r.submitted_at AS submittedAt,r.updated_at AS updatedAt,r.response,r.version';

async function latest(db, ownerId) {
  return (
    (await db
      .prepare(
        `SELECT ${fields} FROM auth_deletion_requests r
    WHERE r.account_id=? ORDER BY r.submitted_at DESC, r.id DESC LIMIT 1`,
      )
      .get(ownerId)) ?? null
  );
}

export async function ownDeletionRequest(ownerId) {
  return latest(await getDatabase(), ownerId);
}

export function submitDeletionRequest(ownerId, input) {
  const { previousId } = input;
  if (previousId != null && (typeof previousId !== 'string' || previousId.length > 80))
    throw new AuthError(422, 'INVALID_REQUEST', 'Некорректный запрос.');
  return runTransaction(async (db) => {
    const previous = await latest(db, ownerId);
    // A retry of an earlier submission must not create another request, even after a reply.
    if (
      (previous && previous.status !== 'answered') ||
      (previous?.id ?? null) !== (previousId ?? null)
    )
      return previous;
    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO auth_deletion_requests(id,account_id,status,submitted_at,updated_at)
      VALUES(?,?,'submitted',?,?)`,
      )
      .run(randomUUID(), ownerId, now, now);
    return latest(db, ownerId);
  });
}

function requireAdmin(actor) {
  if (actor?.role !== 'admin')
    throw new AuthError(403, 'FORBIDDEN', 'Раздел доступен администратору.');
}

export async function deletionInbox(actor, filter, page) {
  requireAdmin(actor);
  if (
    !['open', 'answered'].includes(filter) ||
    !Number.isSafeInteger(page) ||
    page < 0 ||
    page > 100000
  )
    throw new AuthError(422, 'INVALID_FILTER', 'Некорректный фильтр.');
  const db = await getDatabase();
  const comparison = filter === 'open' ? "<>'answered'" : "='answered'";
  const items = await db
    .prepare(
      `SELECT ${fields},u.name,u.email FROM auth_deletion_requests r
    JOIN auth_users u ON u.id=r.account_id WHERE r.status${comparison}
    ORDER BY r.submitted_at DESC,r.id DESC LIMIT 21 OFFSET ?`,
    )
    .all(page * 20);
  return { items: items.slice(0, 20), hasMore: items.length > 20 };
}

export async function processDeletionRequest(actor, input) {
  requireAdmin(actor);
  const { id, status, version } = input;
  const response = typeof input.response === 'string' ? input.response.trim() : '';
  if (
    typeof id !== 'string' ||
    !id ||
    id.length > 80 ||
    !Number.isInteger(version) ||
    version < 1 ||
    !['reviewing', 'answered'].includes(status) ||
    (status === 'answered' ? !response || response.length > 1000 : input.response != null)
  )
    throw new AuthError(422, 'INVALID_REQUEST', 'Проверьте статус и текст ответа.');
  return runTransaction(async (db) => {
    const old = await db
      .prepare('SELECT status,version FROM auth_deletion_requests WHERE id=?')
      .get(id);
    if (!old) throw new AuthError(404, 'NOT_FOUND', 'Запрос не найден.');
    if (old.version !== version || old.status === 'answered' || old.status === status)
      throw new AuthError(409, 'CONFLICT', 'Статус изменился. Обновите список.');
    await db
      .prepare(
        `UPDATE auth_deletion_requests SET status=?,response=?,reviewed_by=?,updated_at=?,version=version+1
      WHERE id=?`,
      )
      .run(status, response, actor.id, new Date().toISOString(), id);
    return { ok: true };
  });
}

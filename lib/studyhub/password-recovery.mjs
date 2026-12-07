import { createHash, randomBytes } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import {
  AuthError,
  consumeRateLimit,
  hashPassword,
  normalizeEmail,
  validatePassword,
} from './auth-store.mjs';

const minute = 60_000;
const requestLifetime = 7 * 24 * 60 * minute;
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function limit(action, email) {
  await consumeRateLimit('recovery:' + action, 180, 15 * minute);
  await consumeRateLimit(
    'recovery:' + action + ':' + hash(email),
    action === 'request' ? 4 : 10,
    15 * minute,
  );
}

export async function requestPasswordRecovery(value) {
  const email = normalizeEmail(value);
  await limit('request', email);
  await runTransaction(async (db) => {
    const now = Date.now();
    await db
      .prepare('DELETE FROM auth_password_recovery WHERE requested_at < ?')
      .run(now - requestLifetime);
    // Role-mode profiles have their own internal email, but no independent sign-in.
    await db
      .prepare(
        `
      INSERT INTO auth_password_recovery(user_id,email,requested_at)
      SELECT u.id,u.email,? FROM auth_users u
      WHERE u.email=? AND u.is_demo=0 AND NOT EXISTS (
        SELECT 1 FROM auth_account_modes m WHERE u.id=m.student_id OR u.id=m.teacher_id
      )
      ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,requested_at=excluded.requested_at,
        code_hash=NULL,code_expires_at=NULL WHERE auth_password_recovery.email<>excluded.email
    `,
      )
      .run(now, email);
  });
}

async function requireAdmin(db, actor) {
  if ((await db.prepare('SELECT role FROM auth_users WHERE id=?').get(actor?.id))?.role !== 'admin')
    throw new AuthError(403, 'ADMIN_REQUIRED', 'Требуются права администратора.');
}

export async function recoveryInbox(actor) {
  const db = await getDatabase();
  await requireAdmin(db, actor);
  return db
    .prepare(
      `
    SELECT u.id,u.name,u.email FROM auth_password_recovery r
    JOIN auth_users u ON u.id=r.user_id AND u.email=r.email
    WHERE r.requested_at>=? AND (r.code_expires_at IS NULL OR r.code_expires_at<=?)
    ORDER BY r.requested_at,u.id LIMIT 40
  `,
    )
    .all(Date.now() - requestLifetime, Date.now());
}

export async function reviewRecovery(actor, input) {
  if (typeof input.userId !== 'string' || !['issue', 'dismiss'].includes(input.action))
    throw new AuthError(422, 'INVALID_BODY', 'Проверьте поля формы.');
  return runTransaction(async (db) => {
    await requireAdmin(db, actor);
    const now = Date.now();
    const record = await db
      .prepare(
        `
      SELECT r.user_id FROM auth_password_recovery r JOIN auth_users u ON u.id=r.user_id AND u.email=r.email
      WHERE r.user_id=? AND r.requested_at>=? AND (r.code_expires_at IS NULL OR r.code_expires_at<=?)
    `,
      )
      .get(input.userId, now - requestLifetime, now);
    if (!record) throw new AuthError(409, 'STALE_REQUEST', 'Обновите список заявок.');
    if (input.action === 'dismiss') {
      await db.prepare('DELETE FROM auth_password_recovery WHERE user_id=?').run(record.user_id);
      return {};
    }
    if (input.verified !== true)
      throw new AuthError(422, 'VERIFY_OWNER', 'Подтвердите личность владельца аккаунта.');
    const code = randomBytes(12).toString('hex').toUpperCase().match(/.{4}/g).join('-');
    await db
      .prepare(
        'UPDATE auth_password_recovery SET code_hash=?,code_expires_at=?,requested_at=? WHERE user_id=?',
      )
      .run(hash(code.replaceAll('-', '')), now + 20 * minute, now, record.user_id);
    return { code };
  });
}

export async function redeemRecovery(input) {
  const email = normalizeEmail(input.email);
  await limit('redeem', email);
  const password = validatePassword(input.password);
  const code =
    typeof input.code === 'string' ? input.code.replace(/[\s-]/gu, '').toUpperCase() : '';
  const invalid = () =>
    new AuthError(422, 'INVALID_RECOVERY_CODE', 'Код недействителен или истёк.');
  if (!/^[A-F0-9]{24}$/.test(code)) throw invalid();
  await runTransaction(async (db) => {
    const row = await db
      .prepare(
        `
      SELECT r.user_id FROM auth_password_recovery r JOIN auth_users u ON u.id=r.user_id AND u.email=r.email
      WHERE r.email=? AND r.code_hash=? AND r.code_expires_at>?
        AND u.is_demo=0 AND NOT EXISTS (
          SELECT 1 FROM auth_account_modes m WHERE u.id=m.student_id OR u.id=m.teacher_id
        )
    `,
      )
      .get(email, hash(code), Date.now());
    if (!row) throw invalid();
    await db
      .prepare('UPDATE auth_users SET password_hash=? WHERE id=?')
      .run(await hashPassword(password), row.user_id);
    await db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(row.user_id);
    await db.prepare('DELETE FROM auth_limits WHERE bucket=?').run('login:email:' + hash(email));
    await db.prepare('DELETE FROM auth_password_recovery WHERE user_id=?').run(row.user_id);
  });
}

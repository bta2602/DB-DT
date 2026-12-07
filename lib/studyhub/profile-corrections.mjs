import { randomUUID } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import {
  accountModesForProfile,
  profileAccountId,
  AuthError,
  personalName,
  storedNameParts,
} from './auth-store.mjs';
import { validBirthDate } from './registration.mjs';
import { joinUserName, userNameFields } from './user-names.mjs';

const identityFields = [...userNameFields, 'birthDate'];
const correctionFields =
  'r.id,r.account_id,r.status,r.submitted_at,r.reviewed_at,r.comment,r.previous_identity,r.proposed_identity';

function presentation(row) {
  return {
    id: row.id,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    comment: row.comment,
    previous: JSON.parse(row.previous_identity),
    proposed: JSON.parse(row.proposed_identity),
  };
}

const userFields = 'u.name,u.family_name,u.given_name,u.patronymic,u.birth_date';

function identityOf(row) {
  if (!row) throw new AuthError(404, 'PROFILE_MISSING', 'Профиль не найден.');
  const names = storedNameParts(row);
  return {
    familyName: names.familyName ?? '',
    givenName: names.givenName ?? '',
    patronymic: names.patronymic ?? '',
    birthDate: row.birth_date,
  };
}

async function currentIdentity(db, accountId) {
  return identityOf(
    await db.prepare(`SELECT ${userFields} FROM auth_users u WHERE u.id=?`).get(accountId),
  );
}

function matches(left, right, keys = identityFields) {
  return keys.every((key) => left[key] === right[key]);
}

export async function ownCorrections(loginId) {
  const db = await getDatabase();
  const owner = await profileAccountId(db, loginId);
  const rows = await db
    .prepare(
      `SELECT ${userFields},${correctionFields} FROM auth_users u
     LEFT JOIN auth_profile_corrections r ON r.account_id=u.id WHERE u.id=?
     ORDER BY r.submitted_at DESC,r.id DESC LIMIT 20`,
    )
    .all(owner);
  return {
    current: identityOf(rows[0]),
    items: rows.filter((row) => row.id !== null).map(presentation),
  };
}

export async function submitCorrection(loginId, input) {
  if (!identityFields.every((key) => Object.hasOwn(input, key)))
    throw new AuthError(422, 'INVALID_BODY', 'Проверьте фамилию, имя и дату рождения.');
  return runTransaction(async (db) => {
    const owner = await profileAccountId(db, loginId);
    const previous = await currentIdentity(db, owner);
    const proposed = { ...previous, birthDate: input.birthDate };
    if (!matches(previous, input, userNameFields)) {
      const names = personalName(input);
      Object.assign(proposed, {
        familyName: names.familyName,
        givenName: names.givenName,
        patronymic: names.patronymic ?? '',
      });
    }
    if (proposed.birthDate !== previous.birthDate && !validBirthDate(proposed.birthDate))
      throw new AuthError(422, 'INVALID_BIRTH_DATE', 'Проверьте дату рождения.', {
        birthDate: 'Укажите действительную дату рождения не позднее сегодняшней.',
      });
    if (matches(previous, proposed))
      throw new AuthError(422, 'NO_CHANGES', 'Укажите, что нужно изменить.');
    const active = await db
      .prepare(
        `SELECT ${correctionFields} FROM auth_profile_corrections r WHERE account_id=? AND status='pending'`,
      )
      .get(owner);
    if (active) {
      const item = presentation(active);
      if (matches(item.proposed, proposed)) return item;
      throw new AuthError(409, 'PENDING_CORRECTION', 'У вас уже есть запрос на рассмотрении.');
    }
    const id = randomUUID();
    const submittedAt = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO auth_profile_corrections
       (id,account_id,previous_identity,proposed_identity,status,submitted_at) VALUES (?,?,?,?,'pending',?)`,
      )
      .run(id, owner, JSON.stringify(previous), JSON.stringify(proposed), submittedAt);
    return {
      id,
      previous,
      proposed,
      status: 'pending',
      submittedAt,
      reviewedAt: null,
      comment: '',
    };
  });
}

async function requireAdmin(db, actor) {
  const row = await db.prepare('SELECT role FROM auth_users WHERE id=?').get(actor.id);
  if (row?.role !== 'admin')
    throw new AuthError(403, 'FORBIDDEN', 'Раздел доступен администратору.');
}

export async function correctionInbox(actor, status, page) {
  const db = await getDatabase();
  await requireAdmin(db, actor);
  const reviewerAccount = await profileAccountId(db, actor.id);
  if (
    !['pending', 'reviewed'].includes(status) ||
    !Number.isSafeInteger(page) ||
    page < 0 ||
    page > 100000
  )
    throw new AuthError(422, 'INVALID_FILTER', 'Некорректный фильтр.');
  const condition = status === 'pending' ? "r.status='pending'" : "r.status<>'pending'";
  const rows = await db
    .prepare(
      `SELECT ${correctionFields},u.name,u.email FROM auth_profile_corrections r
     JOIN auth_users u ON u.id=r.account_id WHERE ${condition}
     ORDER BY r.submitted_at DESC,r.id DESC LIMIT 21 OFFSET ?`,
    )
    .all(page * 20);
  return {
    items: rows.slice(0, 20).map((row) => ({
      ...presentation(row),
      name: row.name,
      email: row.email,
      canReview: row.status === 'pending' && row.account_id !== reviewerAccount,
    })),
    hasMore: rows.length > 20,
  };
}

export async function reviewCorrection(actor, input) {
  return runTransaction(async (db) => {
    await requireAdmin(db, actor);
    if (
      typeof input.id !== 'string' ||
      !input.id ||
      input.id.length > 80 ||
      !['approved', 'rejected'].includes(input.status)
    )
      throw new AuthError(422, 'INVALID_REQUEST', 'Некорректный запрос.');
    if (
      input.comment !== undefined &&
      (typeof input.comment !== 'string' || input.comment.trim().length > 1000)
    )
      throw new AuthError(
        422,
        'INVALID_COMMENT',
        'Комментарий должен содержать не более 1000 символов.',
      );
    const row = await db
      .prepare(`SELECT ${correctionFields} FROM auth_profile_corrections r WHERE r.id=?`)
      .get(input.id);
    if (!row) throw new AuthError(404, 'NOT_FOUND', 'Запрос не найден.');
    if (row.account_id === (await profileAccountId(db, actor.id)))
      throw new AuthError(
        403,
        'SELF_REVIEW',
        'Ваш запрос должен рассмотреть другой администратор.',
      );
    if (row.status !== 'pending')
      throw new AuthError(409, 'CORRECTION_REVIEWED', 'Запрос уже рассмотрен. Обновите список.');
    if (input.status === 'approved') {
      const { previous, proposed } = presentation(row);
      const current = await currentIdentity(db, row.account_id);
      if (!matches(current, previous))
        throw new AuthError(
          409,
          'IDENTITY_CHANGED',
          'Личные данные изменились после подачи запроса. Отклоните его и попросите пользователя отправить новый.',
        );
      const modes = await accountModesForProfile(db, row.account_id);
      const ids = modes ? [modes.account_id, modes.student_id, modes.teacher_id] : [row.account_id];
      const sets = ['version=version+1'];
      const values = [];
      if (!matches(previous, proposed, userNameFields)) {
        sets.push('name=?', 'family_name=?', 'given_name=?', 'patronymic=?');
        values.push(
          joinUserName(proposed),
          proposed.familyName,
          proposed.givenName,
          proposed.patronymic || null,
        );
      }
      if (previous.birthDate !== proposed.birthDate) {
        sets.push('birth_date=?');
        values.push(proposed.birthDate);
      }
      await db
        .prepare(
          `UPDATE auth_users SET ${sets.join(',')} WHERE id IN (${ids.map(() => '?').join(',')})`,
        )
        .run(...values, ...ids);
    }
    await db
      .prepare(
        `UPDATE auth_profile_corrections SET status=?,reviewed_by=?,reviewed_at=?,comment=? WHERE id=?`,
      )
      .run(input.status, actor.id, new Date().toISOString(), input.comment?.trim() ?? '', input.id);
    return { ok: true };
  });
}

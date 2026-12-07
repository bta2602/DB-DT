import { recordVerificationUrl } from './record-verification.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { getDatabase } from '../../database/connection.mjs';
import { AuthError, bootstrapFor, consumeRateLimit } from './auth-store.mjs';
import { isAwaitingGroup } from './client-utils';
import { validateLessonDate } from './lesson-rules.mjs';
import {
  hasTerm,
  recordTypes,
  studentRecord,
  type RecordType,
  type StudentRecord,
} from './student-record';
import type { Bootstrap, User } from './api-contract';
import type { Locale } from './i18n';

export type IssuedRecord = {
  type: RecordType;
  language: Locale;
  record: StudentRecord;
  verificationUrl: string;
};

export type RecordHistoryItem = {
  token: string;
  type: RecordType;
  language: Locale;
  title: string;
  date: string;
  issuedAt: string | null;
  term?: string;
};

export type RecordHistoryPage = { items: RecordHistoryItem[]; nextCursor: string | null };

const pageSize = 12;
const tokenFormat = /^[A-Za-z0-9_-]{32}$/;

function requireEnrolledStudent(actor: User) {
  if (actor.role !== 'student')
    throw new AuthError(403, 'STUDENT_REQUIRED', 'Документы доступны студентам.');
  if (isAwaitingGroup(actor.role, actor.groupId))
    throw new AuthError(403, 'NO_GROUP', 'Документы появятся после зачисления в группу.');
}

function snapshot(row: { document: string; origin: string }, token: string): IssuedRecord {
  return {
    ...JSON.parse(row.document),
    verificationUrl: recordVerificationUrl(row.origin, token, process.env.STUDYHUB_ORIGIN),
  };
}

export async function issueStudentRecord(
  actor: User,
  input: Record<string, unknown>,
  origin: string,
): Promise<IssuedRecord> {
  const { language, term } = input;
  requireEnrolledStudent(actor);
  if (
    typeof input.type !== 'string' ||
    !Object.hasOwn(recordTypes, input.type) ||
    (language !== 'ru' && language !== 'kk' && language !== 'en') ||
    (term !== undefined && (typeof term !== 'string' || !/^\d{4}-[12]$/.test(term)))
  )
    throw new AuthError(422, 'INVALID_RECORD', 'Проверьте параметры документа.');
  const type = input.type as RecordType;
  await consumeRateLimit('issue-record:' + actor.id, 120, 15 * 60_000);
  const data = (await bootstrapFor(actor, { workspace: true, requireStudent: true })) as Bootstrap;
  const owner = data.users.find((user) => user.id === actor.id);
  const group = data.groups.find((item) => item.id === owner?.groupId);
  if (!owner || !group)
    throw new AuthError(403, 'NO_GROUP', 'Документы появятся после зачисления в группу.');
  const now = Date.now();
  const { record, active } = studentRecord(data, owner, group, now, type, term ?? '', language);
  if (term !== undefined && (!hasTerm(type) || term !== active))
    throw new AuthError(422, 'INVALID_RECORD', 'Проверьте параметры документа.');
  const document = JSON.stringify({ type, language, record });
  const digest = createHash('sha256').update(origin).update('\0').update(document).digest('hex');
  const db = await getDatabase();
  const row = await db
    .prepare(
      `INSERT INTO school_issued_records(token,user_id,digest,origin,document,issued_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,digest) DO UPDATE SET digest=excluded.digest RETURNING token`,
    )
    .get(
      randomBytes(24).toString('base64url'),
      owner.id,
      digest,
      origin,
      document,
      new Date(now + 5 * 60 * 60_000).toISOString().slice(0, -1) + '+05:00',
    );
  return { type, language, record, verificationUrl: origin + '/records/' + row.token };
}

export async function readIssuedRecord(token: string): Promise<IssuedRecord | null> {
  if (!tokenFormat.test(token)) return null;
  const db = await getDatabase();
  const row = await db
    .prepare('SELECT document,origin FROM school_issued_records WHERE token=?')
    .get(token);
  if (!row) return null;
  return snapshot(row, token);
}

export async function ownRecordHistory(
  actor: User,
  query: URLSearchParams,
): Promise<RecordHistoryPage> {
  requireEnrolledStudent(actor);
  const type = query.get('type');
  const language = query.get('language');
  const from = query.get('from');
  const to = query.get('to');
  if (
    (type && !Object.hasOwn(recordTypes, type)) ||
    (language && !['ru', 'kk', 'en'].includes(language))
  )
    throw new AuthError(422, 'INVALID_FILTER', 'Проверьте параметры документа.');
  try {
    if (from) validateLessonDate(from);
    if (to) validateLessonDate(to);
  } catch {
    throw new AuthError(422, 'INVALID_FILTER', 'Проверьте параметры документа.');
  }
  if (from && to && from > to)
    throw new AuthError(422, 'INVALID_FILTER', 'Проверьте параметры документа.');

  const db = await getDatabase();
  const document = db.dialect === 'postgres' ? 'CAST(document AS jsonb)' : 'document';
  const conditions = ['user_id=?'];
  const args: string[] = [actor.id];
  if (type) {
    conditions.push(`${document} ->> 'type' = ?`);
    args.push(type);
  }
  if (language) {
    conditions.push(`${document} ->> 'language' = ?`);
    args.push(language);
  }
  if (from) {
    conditions.push('issued_at >= ?');
    args.push(from);
  }
  if (to) {
    // Both legacy days and precise timestamps start with the campus calendar day.
    conditions.push("issued_at <> '' AND substr(issued_at, 1, 10) <= ?");
    args.push(to);
  }

  const cursor = query.get('cursor');
  if (cursor !== null) {
    const last =
      tokenFormat.test(cursor) &&
      (await db
        .prepare(
          `SELECT issued_at FROM school_issued_records WHERE ${conditions.join(' AND ')} AND token=?`,
        )
        .get(...args, cursor));
    if (!last)
      throw new AuthError(422, 'INVALID_CURSOR', 'Обновите страницу и повторите действие.');
    conditions.push('(issued_at, token) < (?, ?)');
    args.push(last.issued_at, cursor);
  }
  const rows = await db
    .prepare(
      `SELECT token,issued_at,document FROM school_issued_records WHERE ${conditions.join(' AND ')}
     ORDER BY issued_at DESC, token DESC LIMIT ?`,
    )
    .all(...args, pageSize + 1);
  const items = rows
    .slice(0, pageSize)
    .map((row: { token: string; issued_at: string; document: string }) => {
      const { type, language, record } = JSON.parse(row.document) as IssuedRecord;
      return {
        token: row.token,
        type,
        language,
        title: record.title,
        date: record.date,
        issuedAt: row.issued_at.length > 10 ? new Date(row.issued_at).toISOString() : null,
        ...(record.term ? { term: record.term } : {}),
      };
    });
  return { items, nextCursor: rows.length > pageSize ? items[pageSize - 1].token : null };
}

export async function ownIssuedRecord(actor: User, token: string): Promise<IssuedRecord> {
  requireEnrolledStudent(actor);
  const db = await getDatabase();
  const row =
    tokenFormat.test(token) &&
    (await db
      .prepare('SELECT document,origin FROM school_issued_records WHERE user_id=? AND token=?')
      .get(actor.id, token));
  if (!row) throw new AuthError(404, 'RECORD_NOT_FOUND', 'Документ не найден.');
  return snapshot(row, token);
}

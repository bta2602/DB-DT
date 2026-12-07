import { readGroupCalendarSetting, teachingDay } from './term-calendar.mjs';
import { refreshPublishedRatings } from './published-ratings.mjs';
import { meetsPasswordPolicy, passwordHint } from './password-policy.mjs';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { scopeBootstrap } from './policy.mjs';
import { cleanProfilePhoto } from './profile-photo.mjs';
import { createLearningStore, learningData } from './learning-store.mjs';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { deanBuildingSql, deanGroupSql } from '../../database/university-directory.mjs';
import { syncStudentSubgroups } from '../../database/student-subgroups.mjs';
import { createAcademicStore } from './academic-store.mjs';
import { createGradePermissionStore } from './grade-permissions.mjs';
import { isInstructorRole } from './roles.mjs';
import { groupDisplayName, isStudyProgram } from './study-programs.mjs';
import { validBirthDate } from './registration.mjs';
import { legalVersions } from './legal-versions.mjs';
import { cleanNamePart, joinUserName, splitLegacyName, userNameFields } from './user-names.mjs';
import {
  campusDate,
  lessonInterval,
  lessonPeriod,
  normalizeLessonKind,
  slotForInterval,
} from './lesson-rules.mjs';

const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const AUTH_LIFETIME = 30 * 24 * 60 * 60 * 1000;
const GUEST_LIFETIME = 60 * 60 * 1000;
const workKey = Symbol.for('studyhub.auth.passwordWork');
const authRequest = new AsyncLocalStorage();
const demoProfiles = {
  student: 'demo-student-1',
  teacher: 'demo-teacher-1',
  admin: 'demo-admin',
  dean: 'demo-dean',
};
const retiredDemoProfiles = new Set(Object.values(demoProfiles));

/** @template T @param {() => T} action @returns {T} */
export function runAuthRequest(action) {
  return authRequest.run(new Map(), action);
}

export class AuthError extends Error {
  /** @param {number} status @param {string} code @param {string} message @param {Record<string,string>} fields @param {number} retryAfter */
  constructor(status, code, message, fields = {}, retryAfter = 0) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

async function database() {
  const db = await getDatabase();
  await ensureDatabaseMode(db);
  return db;
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

// Демо включается для отдельной базы. Рабочие аккаунты нельзя открыть переключателем ролей.
async function ensureDatabaseMode(db) {
  if (process.env.STUDYHUB_DEMO_MODE !== 'true') return false;
  const checks = authRequest.getStore();
  if (!checks) return checkDatabaseMode(db);
  if (!checks.has(db.key)) checks.set(db.key, checkDatabaseMode(db));
  return checks.get(db.key);
}

async function checkDatabaseMode(db) {
  const mode = await db
    .prepare(
      `SELECT
    EXISTS(SELECT 1 FROM auth_users WHERE is_demo=0) AS has_ordinary_users,
    EXISTS(SELECT 1 FROM studyhub_settings WHERE key='dataset_mode' AND value='demo') AS demo_enabled`,
    )
    .get();
  if (mode.has_ordinary_users) {
    throw new AuthError(
      503,
      'DEMO_REQUIRES_EMPTY_DATABASE',
      'В этой базе есть обычные аккаунты. Для учебного доступа подключите отдельную пустую базу.',
    );
  }
  if (!mode.demo_enabled) {
    await db
      .prepare(
        "INSERT INTO studyhub_settings(key,value) VALUES ('dataset_mode','demo') ON CONFLICT(key) DO NOTHING",
      )
      .run();
    return (await demoAccountFlag(db)) === 1;
  }
  return true;
}

async function demoAccountFlag(db) {
  if (process.env.STUDYHUB_DEMO_MODE !== 'true') return 0;
  return (await db
    .prepare("SELECT 1 FROM studyhub_settings WHERE key='dataset_mode' AND value='demo'")
    .get())
    ? 1
    : 0;
}

export async function isDemoEnabled() {
  if (process.env.STUDYHUB_DEMO_MODE !== 'true') return false;
  return ensureDatabaseMode(await getDatabase());
}

/** @param {boolean} enabled @returns {Promise<import('./api-contract').Role[]>} */
export async function getDemoRoles(enabled) {
  if (!enabled) return [];
  const db = await getDatabase();
  const accounts = await db
    .prepare('SELECT id,role FROM auth_users WHERE is_demo=1 AND id IN (?,?,?,?)')
    .all(...Object.values(demoProfiles));
  return /** @type {import('./api-contract').Role[]} */ (Object.keys(demoProfiles)).filter((role) =>
    accounts.some((row) => row.id === demoProfiles[role] && row.role === role),
  );
}

export async function signInDemo(role, oldToken) {
  if (!(await isDemoEnabled()))
    throw new AuthError(404, 'DEMO_DISABLED', 'Учебный доступ отключён.');
  if (typeof role !== 'string' || !Object.hasOwn(demoProfiles, role)) {
    throw new AuthError(422, 'INVALID_ROLE', 'Выберите учебную роль.');
  }
  return transaction(async (db) => {
    const account = await db
      .prepare(
        'SELECT id,name,family_name,given_name,patronymic,email,role,group_id,version FROM auth_users WHERE id=? AND role=? AND is_demo=1',
      )
      .get(demoProfiles[role], role);
    if (!account)
      throw new AuthError(
        503,
        'DEMO_NOT_SEEDED',
        'Сначала загрузите учебные примеры командой npm run demo:seed.',
      );
    return await insertSession(db, account.id, oldToken, publicUser(account));
  });
}

function publicLesson(row) {
  const srsp = row.kind === 'srsp';
  const practiceKind = [
    'practice',
    'Практика',
    'Практическая работа',
    'Лабораторная работа',
  ].includes(row.practice_kind);
  return {
    id: row.id,
    groupId: row.group_id,
    subjectId: row.subject_id,
    teacherId: row.teacher_id,
    roomId: row.room_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    slotId: row.slot_id ?? null,
    practiceId: row.practice_id ?? null,
    date: (srsp ? row.practice_starts_at : row.starts_at)
      ? campusDate(srsp ? row.practice_starts_at : row.starts_at)
      : '',
    kind: row.kind,
    archivedAt: row.archived_at ?? null,
    status:
      srsp && (row.practice_status !== 'scheduled' || !practiceKind) ? 'cancelled' : row.status,
    note: row.note,
    version: Number(row.version),
    attendanceVersion: Number(row.attendance_version),
  };
}

async function actorRole(db, actor) {
  if (!actor?.id) return undefined;
  return (await db.prepare('SELECT role FROM auth_users WHERE id = ?').get(actor.id))?.role;
}

function forbiddenScheduleChange() {
  return new AuthError(
    403,
    'FORBIDDEN',
    'Только администратор может изменять справочники и расписание.',
  );
}

async function requireAdmin(db, actor) {
  if ((await actorRole(db, actor)) !== 'admin') {
    throw forbiddenScheduleChange();
  }
}

function checkFields(input, allowed) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  ) {
    throw new AuthError(422, 'INVALID_BODY', 'В запросе есть неподдерживаемые поля.');
  }
}

function checkVersion(row, value) {
  if (!row) throw new AuthError(404, 'NOT_FOUND', 'Запись не найдена. Обновите страницу.');
  if (!Number.isSafeInteger(value) || value < 1)
    throw new AuthError(422, 'INVALID_VERSION', 'Обновите страницу и повторите сохранение.');
  if (Number(row.version) !== value)
    throw new AuthError(
      409,
      'VERSION_CONFLICT',
      'Запись уже изменена. Обновите страницу и повторите действие.',
    );
}

async function reference(db, table, id, field, label, roleCheck = null) {
  if (typeof id !== 'string' || !id || id.length > 100) {
    throw new AuthError(422, 'INVALID_REFERENCE', `Выберите ${label}.`, {
      [field]: `Выберите ${label}.`,
    });
  }
  // table is supplied only by the server's fixed calls, never by request input.
  const row = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row || (roleCheck && !roleCheck(row.role))) {
    throw new AuthError(422, 'INVALID_REFERENCE', `Не найдено: ${label}. Обновите справочники.`, {
      [field]: 'Запись больше недоступна.',
    });
  }
  return id;
}

async function optionalReference(db, table, id, field, label, roleCheck = null) {
  return id === null || id === undefined || id === ''
    ? null
    : await reference(db, table, id, field, label, roleCheck);
}

function boundedInteger(value, minimum, maximum, label) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new AuthError(
      422,
      'INVALID_NUMBER',
      `${label}: укажите целое число от ${minimum} до ${maximum}.`,
    );
  }
  return value;
}

async function uniqueName(db, table, input, id) {
  const name = normalizeName(input).normalize('NFC');
  const key = name.toLocaleLowerCase('ru');
  if (await db.prepare(`SELECT id FROM ${table} WHERE name_key = ? AND id <> ?`).get(key, id)) {
    throw new AuthError(409, 'NAME_TAKEN', 'Запись с таким названием уже существует.', {
      name: 'Используйте другое название.',
    });
  }
  return { name, key };
}

export function storedNameParts(row) {
  return row.given_name
    ? { familyName: row.family_name, givenName: row.given_name, patronymic: row.patronymic }
    : splitLegacyName(row.name);
}

/** @returns {import('./api-contract').User|null} */
function publicUser(row) {
  if (!row) return null;
  const names = storedNameParts(row);
  return {
    id: String(row.id),
    name: String(row.name),
    ...names,
    ...(row.photo_id ? { photoId: String(row.photo_id) } : {}),
    ...(row.subgroup != null ? { subgroup: Number(row.subgroup) } : {}),
    email: String(row.email),
    role: row.role,
    groupId: row.group_id ? String(row.group_id) : null,
    version: Number(row.version),
  };
}

/** @param {unknown} value */
export function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new AuthError(422, 'INVALID_EMAIL', 'Укажите корректную электронную почту.', {
      email: 'Проверьте адрес электронной почты.',
    });
  }
  return email;
}

/** @param {unknown} value */
export function normalizeName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (!name || name.length > 120) {
    throw new AuthError(422, 'INVALID_NAME', 'Укажите имя длиной от 1 до 120 символов.', {
      name: 'Укажите имя длиной от 1 до 120 символов.',
    });
  }
  return name;
}

export function personalName(input) {
  if (!userNameFields.some((field) => input[field] !== undefined)) {
    const name = normalizeName(input.name);
    const parts = splitLegacyName(name);
    if (!parts.familyName || !parts.givenName) {
      throw new AuthError(422, 'INVALID_NAME', 'Проверьте фамилию, имя и отчество.', {
        name: 'Проверьте фамилию, имя и отчество.',
      });
    }
    return { name, ...parts };
  }
  const familyName = cleanNamePart(input.familyName);
  const givenName = cleanNamePart(input.givenName);
  const patronymic = cleanNamePart(input.patronymic) || null;
  const errors = {};
  if (!familyName || familyName.length > 60)
    errors.familyName = 'Укажите фамилию длиной от 1 до 60 символов.';
  if (!givenName || givenName.length > 60)
    errors.givenName = 'Укажите имя длиной от 1 до 60 символов.';
  if (
    (input.patronymic != null && typeof input.patronymic !== 'string') ||
    (patronymic && patronymic.length > 60)
  )
    errors.patronymic = 'Укажите отчество длиной до 60 символов.';
  if (Object.keys(errors).length)
    throw new AuthError(422, 'INVALID_NAME', 'Проверьте фамилию, имя и отчество.', errors);
  const parts = { familyName, givenName, patronymic };
  return { ...parts, name: joinUserName(parts) };
}

const personValues = ({ name, familyName, givenName, patronymic }) => [
  name,
  familyName,
  givenName,
  patronymic,
];

/** @param {unknown} value */
export function validatePassword(value) {
  if (!meetsPasswordPolicy(value)) {
    throw new AuthError(422, 'INVALID_PASSWORD', passwordHint, { password: passwordHint });
  }
  return value;
}

/** @param {string} password @param {Buffer} salt @returns {Promise<Buffer>} */
async function deriveKey(password, salt) {
  const work = (globalThis[workKey] ||= { active: 0 });
  if (work.active >= 2)
    throw new AuthError(
      429,
      'AUTH_BUSY',
      'Сервис входа занят. Повторите попытку через несколько секунд.',
      {},
      3,
    );
  work.active++;
  try {
    return await new Promise((accept, reject) => {
      scrypt(password, salt, 64, SCRYPT, (error, key) => (error ? reject(error) : accept(key)));
    });
  } finally {
    work.active--;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

async function verifyPassword(password, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  const validFormat =
    parts.length === 6 &&
    parts[0] === 'scrypt' &&
    parts[1] === String(SCRYPT.N) &&
    parts[2] === String(SCRYPT.r) &&
    parts[3] === String(SCRYPT.p) &&
    /^[A-Za-z0-9_-]{22}$/.test(parts[4]) &&
    /^[A-Za-z0-9_-]{86}$/.test(parts[5]);
  const salt = validFormat ? Buffer.from(parts[4], 'base64url') : Buffer.alloc(16);
  const expected = validFormat ? Buffer.from(parts[5], 'base64url') : Buffer.alloc(64);
  const actual = await deriveKey(password, salt);
  const matches = timingSafeEqual(expected, actual);
  return validFormat && matches;
}

async function transaction(action) {
  await database();
  return runTransaction(action);
}

/** @param {string} bucket @param {number} maximum @param {number} windowMs */
export async function consumeRateLimit(bucket, maximum, windowMs) {
  const now = Date.now();
  const db = await database();
  await db.prepare('DELETE FROM auth_limits WHERE resets_at <= ?').run(now);
  const entry = await db
    .prepare(
      `
    INSERT INTO auth_limits(bucket, attempts, resets_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET attempts = auth_limits.attempts + 1
    RETURNING attempts, resets_at
  `,
    )
    .get(bucket, now + windowMs);
  if (Number(entry.attempts) > maximum) {
    throw new AuthError(
      429,
      'RATE_LIMITED',
      'Слишком много попыток. Попробуйте позже.',
      {},
      Math.max(1, Math.ceil((Number(entry.resets_at) - now) / 1000)),
    );
  }
}

async function insertSession(
  db,
  userId,
  oldToken = '',
  knownUser = null,
  expiresAt = Date.now() + (userId ? AUTH_LIFETIME : GUEST_LIFETIME),
) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = randomBytes(32).toString('base64url');
  if (oldToken)
    await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(digest(oldToken));
  await db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(Date.now());
  await db
    .prepare(
      'INSERT INTO auth_sessions(token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)',
    )
    .run(digest(token), userId, csrfToken, expiresAt);
  const user = userId
    ? knownUser ||
      publicUser(
        await db
          .prepare(
            'SELECT id,name,family_name,given_name,patronymic,email,role,group_id,version FROM auth_users WHERE id=?',
          )
          .get(userId),
      )
    : null;
  return { token, csrfToken, expiresAt, user };
}

const sessionUserFields = `s.user_id,s.csrf_token,s.expires_at,u.id,u.name,u.family_name,
  u.given_name,u.patronymic,u.email,u.role,u.group_id,u.version,u.is_demo`;
const upgradedAccountsDatabases = new WeakSet();

// Keep existing accounts and their workspaces readable across a rolling database upgrade.
async function hasAccountWorkspaceTables(db) {
  if (db.dialect !== 'postgres' || upgradedAccountsDatabases.has(db)) return true;
  const { ready } = await db
    .prepare(
      `SELECT to_regclass('auth_profile_photos') IS NOT NULL
    AND to_regclass('school_student_subgroups') IS NOT NULL
    AND to_regclass('school_assignment_files') IS NOT NULL AS ready`,
    )
    .get();
  if (ready) upgradedAccountsDatabases.add(db);
  return ready;
}

const modeTablesExist =
  "to_regclass('auth_account_modes') IS NOT NULL AND to_regclass('auth_session_modes') IS NOT NULL";

export async function accountModesForProfile(db, id) {
  if (
    db.dialect === 'postgres' &&
    !(await db.prepare(`SELECT ${modeTablesExist} AS enabled`).get()).enabled
  )
    return null;
  return db
    .prepare(
      'SELECT account_id,student_id,teacher_id FROM auth_account_modes WHERE account_id=? OR student_id=? OR teacher_id=?',
    )
    .get(id, id, id);
}

export async function profileAccountId(db, profileId) {
  return (await accountModesForProfile(db, profileId))?.account_id ?? profileId;
}

// auth_sessions.user_id always identifies the password owner. Only a session
// belonging to a provisioned admin may resolve to one of its own other profiles.
async function sessionRow(db, token) {
  const hash = digest(token);
  const fields = (await hasAccountWorkspaceTables(db))
    ? sessionUserFields +
      ', (SELECT p.photo_id FROM auth_profile_photos p WHERE p.user_id=u.id) AS photo_id'
    : sessionUserFields;
  const basic = await db
    .prepare(
      `SELECT ${fields},u.birth_date AS own_birth_date,
              CASE WHEN u.role='admin' AND u.is_demo=0 THEN ${db.dialect === 'postgres' ? modeTablesExist : 'TRUE'} ELSE FALSE END AS check_modes
       FROM auth_sessions s LEFT JOIN auth_users u ON u.id=s.user_id
       WHERE s.token_hash=? AND s.expires_at>?`,
    )
    .get(hash, Date.now());
  if (!basic?.check_modes) return basic;
  return db
    .prepare(
      `SELECT ${fields},owner.birth_date AS own_birth_date,m.account_id,m.student_id,m.teacher_id,owner.email AS account_email
     FROM auth_sessions s
     JOIN auth_users owner ON owner.id=s.user_id
     LEFT JOIN auth_account_modes m ON m.account_id=owner.id AND owner.role='admin' AND owner.is_demo=0
       AND EXISTS (SELECT 1 FROM auth_users student WHERE student.id=m.student_id AND student.role='student' AND student.is_demo=0)
       AND EXISTS (SELECT 1 FROM auth_users teacher WHERE teacher.id=m.teacher_id AND teacher.role='teacher' AND teacher.is_demo=0)
     LEFT JOIN auth_session_modes active ON active.token_hash=s.token_hash
     JOIN auth_users u ON u.id=COALESCE(active.profile_id,owner.id)
     WHERE s.token_hash=? AND s.expires_at>?
       AND (active.profile_id IS NULL OR u.id=m.student_id OR u.id=m.teacher_id)`,
    )
    .get(hash, Date.now());
}

/** @param {string} token */
export async function readSession(token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = await sessionRow(await database(), token);
  if (!row || (row.is_demo && retiredDemoProfiles.has(row.id))) return null;
  const user = row.id ? publicUser(row) : null;
  if (row.user_id && !user) return null;
  return {
    token,
    csrfToken: String(row.csrf_token),
    expiresAt: Number(row.expires_at),
    user,
    ownBirthDate: row.own_birth_date ?? null,
    availableModes: row.account_id
      ? /** @type {('student'|'teacher'|'admin')[]} */ (['student', 'teacher', 'admin'])
      : undefined,
    // Private session field identifying the sign-in account across its role profiles.
    ownerId: row.user_id ? String(row.user_id) : null,
    accountEmail: row.account_id ? String(row.account_email) : undefined,
  };
}

/** @param {unknown} role @param {string} token */
export async function switchAccountMode(role, token) {
  return transaction(async (db) => {
    const previous = await sessionRow(db, token);
    if (!previous?.user_id)
      throw new AuthError(401, 'UNAUTHENTICATED', 'Войдите в аккаунт, чтобы продолжить.');
    if (!previous.account_id)
      throw new AuthError(403, 'MODE_FORBIDDEN', 'Переключение режимов недоступно этому аккаунту.');
    if (role !== 'admin' && role !== 'student' && role !== 'teacher')
      throw new AuthError(
        422,
        'INVALID_ROLE',
        'Выберите администратора, преподавателя или студента.',
      );

    const session = await insertSession(
      db,
      previous.account_id,
      token,
      null,
      Number(previous.expires_at),
    );
    if (role !== 'admin') {
      const profileId = role === 'student' ? previous.student_id : previous.teacher_id;
      await db
        .prepare('INSERT INTO auth_session_modes(token_hash,profile_id) VALUES (?,?)')
        .run(digest(session.token), profileId);
    }
    return { token: session.token, csrfToken: session.csrfToken, expiresAt: session.expiresAt };
  });
}

export async function createGuestSession() {
  await consumeRateLimit('guest-session:total', 600, 15 * 60 * 1000);
  // A guest has no previous session or user record to rotate atomically with its INSERT.
  return insertSession(await database(), null);
}

/** @param {string} actual @param {string} expected */
export function matchesCsrf(actual, expected) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(actual) || !/^[A-Za-z0-9_-]{43}$/.test(expected)) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

/** @param {{email:unknown,password:unknown}} input @param {string} oldToken */
export async function signIn(input, oldToken) {
  const email = normalizeEmail(input.email);
  if (typeof input.password !== 'string' || !input.password.length || input.password.length > 128) {
    throw new AuthError(422, 'INVALID_PASSWORD', 'Укажите пароль длиной до 128 символов.', {
      password: 'Введите пароль.',
    });
  }
  const bucket = 'login:email:' + digest(email);
  await consumeRateLimit('login:total', 120, 15 * 60 * 1000);
  await consumeRateLimit(bucket, 8, 15 * 60 * 1000);
  const db = await database();
  const row = await db
    .prepare('SELECT id, password_hash, is_demo FROM auth_users WHERE email = ?')
    .get(email);
  const retired = row?.is_demo && retiredDemoProfiles.has(row.id);
  const valid = await verifyPassword(input.password, retired ? undefined : row?.password_hash);
  if (!row || retired || !valid)
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Неверная почта или пароль.');
  return transaction(async (connection) => {
    const current = await connection
      .prepare('SELECT password_hash FROM auth_users WHERE id=?')
      .get(row.id);
    if (current?.password_hash !== row.password_hash)
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Неверная почта или пароль.');
    await connection.prepare('DELETE FROM auth_limits WHERE bucket = ?').run(bucket);
    return await insertSession(connection, row.id, oldToken);
  });
}

/** @param {Record<string,unknown>} input @param {string} oldToken */
export async function registerStudent(input, oldToken) {
  const email = normalizeEmail(input.email);
  const names = personalName(input);
  if (!validBirthDate(input.birthDate))
    throw new AuthError(422, 'INVALID_BIRTH_DATE', 'Проверьте дату рождения.', {
      birthDate: 'Укажите действительную дату рождения не позднее сегодняшней.',
    });
  const password = validatePassword(input.password);
  if (password !== input.passwordConfirmation) {
    throw new AuthError(422, 'PASSWORD_MISMATCH', 'Пароли не совпадают.', {
      passwordConfirmation: 'Повторите тот же пароль.',
    });
  }
  const documentErrors = {};
  if (input.privacyVersion !== legalVersions.privacy)
    documentErrors.privacyVersion = 'Подтвердите ознакомление с политикой конфиденциальности.';
  if (input.termsVersion !== legalVersions.terms)
    documentErrors.termsVersion = 'Подтвердите принятие условий использования.';
  if (Object.keys(documentErrors).length)
    throw new AuthError(
      422,
      'REGISTRATION_DOCUMENTS_REQUIRED',
      'Проверьте отметки о документах. Если редакция изменилась, обновите страницу.',
      documentErrors,
    );
  await consumeRateLimit('register:total', 30, 60 * 60 * 1000);
  await consumeRateLimit('register:email:' + digest(email), 5, 60 * 60 * 1000);
  const passwordHash = await hashPassword(password);
  return transaction(async (db) => {
    if (await db.prepare('SELECT id FROM auth_users WHERE email = ?').get(email)) {
      throw new AuthError(
        409,
        'EMAIL_TAKEN',
        'Аккаунт с этой почтой уже существует. Войдите в него.',
        { email: 'Эта почта уже зарегистрирована.' },
      );
    }
    const id = randomUUID();
    await db
      .prepare(
        `INSERT INTO auth_users(id,email,name,family_name,given_name,patronymic,password_hash,
          role,created_at,is_demo,birth_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        email,
        ...personValues(names),
        passwordHash,
        'student',
        Date.now(),
        await demoAccountFlag(db),
        input.birthDate,
      );
    await db
      .prepare(
        `INSERT INTO auth_registration_consents(user_id,privacy_version,terms_version,accepted_at)
       VALUES (?,?,?,?)`,
      )
      .run(id, legalVersions.privacy, legalVersions.terms, new Date().toISOString());
    return await insertSession(db, id, oldToken);
  });
}

/**
 * Administrative provisioning is available only to a local CLI, never through a public route.
 * Existing passwords and roles are preserved.
 * @param {{name:string,email:string,password:string}} input
 */
export async function provisionAdmin(input) {
  const email = normalizeEmail(input.email);
  const names = personalName(input);
  const password = validatePassword(input.password);
  const passwordHash = await hashPassword(password);
  return transaction(async (db) => {
    const existing = await db
      .prepare(
        'SELECT id,name,family_name,given_name,patronymic,email,role,group_id,version FROM auth_users WHERE email=?',
      )
      .get(email);
    if (existing) {
      if (existing.role !== 'admin')
        throw new AuthError(
          409,
          'ACCOUNT_EXISTS',
          'Эта почта уже принадлежит обычному аккаунту. Роль и пароль не изменены.',
        );
      return { created: false, user: publicUser(existing) };
    }
    const id = randomUUID();
    await db
      .prepare(
        `INSERT INTO auth_users(id,email,name,family_name,given_name,patronymic,password_hash,
          role,created_at,is_demo) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        email,
        ...personValues(names),
        passwordHash,
        'admin',
        Date.now(),
        await demoAccountFlag(db),
      );
    return {
      created: true,
      user: publicUser(
        await db
          .prepare(
            'SELECT id,name,family_name,given_name,patronymic,email,role,group_id,version FROM auth_users WHERE id=?',
          )
          .get(id),
      ),
    };
  });
}

/** @param {string} token */
export async function signOut(token) {
  if (!token) return;
  const db = await database();
  await db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(digest(token));
}

/**
 * @param {Pick<import('./api-contract').User, 'id'>} user
 * @param {{workspace?: boolean, requireStudent?: boolean}} [options]
 */
export async function bootstrapFor(user, { workspace = false, requireStudent = false } = {}) {
  const db = await database();
  const current = publicUser(
    await db
      .prepare(
        'SELECT id,name,family_name,given_name,patronymic,email,role,group_id,version FROM auth_users WHERE id=?',
      )
      .get(user.id),
  );
  if (!current) throw new AuthError(401, 'UNAUTHENTICATED', 'Войдите в аккаунт, чтобы продолжить.');
  const dean = current.role === 'dean';
  const teacher = current.role === 'teacher';
  const student = current.role === 'student';
  if (requireStudent && !student)
    throw new AuthError(403, 'FORBIDDEN', 'Персональный разбор доступен студенту.');
  const visible = visibleProfileFilter(current);
  const hasExtras = await hasAccountWorkspaceTables(db);
  const lessonFilter = dean
    ? `WHERE l.teacher_id=? OR (l.archived_at IS NULL AND l.group_id IN (${deanGroupSql}))`
    : teacher
      ? 'WHERE l.teacher_id=?'
      : student
        ? 'WHERE l.group_id=?'
        : '';
  const [users, groups, subjects, rooms, teachingAssignments, lessons, learning, academic, subgroupDirectory] =
    await Promise.all([
      db
        .prepare(
          `SELECT u.id,u.name,u.family_name,u.given_name,u.patronymic,u.email,u.role,u.group_id,u.version
           ${hasExtras ? ',p.photo_id,sg.subgroup' : ''}
           FROM auth_users u
           ${
             hasExtras
               ? `LEFT JOIN auth_profile_photos p ON p.user_id=u.id
             LEFT JOIN school_student_subgroups sg ON sg.student_id=u.id AND sg.group_id=u.group_id`
               : ''
           }
           WHERE ${visible.sql} ORDER BY u.created_at,u.id`,
        )
        .all(...visible.values),
      db.prepare(
        `SELECT g.*,mapping.cohort_id AS cohortId,f.id AS schoolId,f.name AS schoolName,
          COALESCE(pt.official_code,p.official_code) AS officialProgramCode,
          CASE WHEN f.dean_id=? THEN 1 ELSE 0 END AS inDeanSchool
         FROM school_groups g LEFT JOIN school_group_streams mapping ON mapping.group_id=g.id
         LEFT JOIN school_programs p ON p.code=g.program
         LEFT JOIN school_program_track_codes pt ON pt.program_code=p.code AND pt.admission_track=g.admission_track
         LEFT JOIN school_faculties f ON f.id=p.faculty_id ORDER BY g.name_key,g.id`,
      ).all(current.id),
      db.prepare('SELECT id,name,version FROM school_subjects ORDER BY name_key,id').all(),
      db
        .prepare(
          `SELECT r.id,r.name,r.number,r.floor,r.type,r.capacity,r.version,
             b.id AS buildingId,b.name AS buildingName,b.address AS buildingAddress,
             EXISTS(SELECT 1 WHERE b.id IN (${deanBuildingSql})) AS inDeanBuilding
           FROM school_rooms r LEFT JOIN school_room_buildings rb ON rb.room_id=r.id
           LEFT JOIN school_buildings b ON b.id=rb.building_id ORDER BY b.name,r.name_key,r.id`,
        )
        .all(current.id),
      db
        .prepare(
          'SELECT teacher_id AS teacherId,group_id AS groupId,subject_id AS subjectId FROM school_teaching_assignments ORDER BY teacher_id,group_id,subject_id',
        )
        .all(),
      db
        .prepare(
          `SELECT l.*,p.starts_at AS practice_starts_at,p.status AS practice_status,p.kind AS practice_kind
        FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
        ${lessonFilter}
        ORDER BY COALESCE(l.starts_at,p.starts_at),l.id`,
        )
        .all(
          ...(dean
            ? [current.id, current.id]
            : teacher
              ? [current.id]
              : student
                ? [current.groupId]
                : []),
        ),
      learningData(db, current, {
        announcementsOnly: workspace && current.role === 'admin',
        includeAssignmentFiles: hasExtras,
      }),
      academicData(db),
      db.prepare('SELECT group_id,subgroup FROM school_stream_subgroups ORDER BY group_id,subgroup').all(),
    ]);
  const subgroupNumbers = new Map();
  for (const row of subgroupDirectory) {
    if (!subgroupNumbers.has(row.group_id)) subgroupNumbers.set(row.group_id, []);
    subgroupNumbers.get(row.group_id).push(Number(row.subgroup));
  }
  const data = {
    users: users.map(publicUser),
    groups: groups.map((row) => ({
      id: row.id,
      ...(row.cohortId ? { cohortId: row.cohortId, subgroupNumbers: subgroupNumbers.get(row.id) ?? [] } : {}),
      ...(dean ? { inDeanSchool: Boolean(row.inDeanSchool) } : {}),
      schoolId: row.schoolId ?? null,
      schoolName: row.schoolName ?? null,
      officialProgramCode: row.officialProgramCode ?? null,
      name: row.name,
      course:
        row.intake_year == null
          ? Number(row.course)
          : lessonPeriod(campusDate()).academicYear - Number(row.intake_year) + 1,
      program: row.program ?? null,
      intakeYear: row.intake_year == null ? null : Number(row.intake_year),
      admissionTrack: row.admission_track ?? 'school',
      sectionNo: row.section_no ?? 1,
      language: row.language ?? null,
      curatorId: row.curator_id,
      version: Number(row.version),
    })),
    subjects,
    rooms,
    teachingAssignments,
    lessons: lessons.map(publicLesson),
    ...learning,
    ...academic,
  };
  const result = scopeBootstrap(current, data);
  if (current.role !== 'admin') {
    result.users = result.users.map((other) =>
      other.id === current.id ? other : { ...other, email: '' },
    );
  }
  return result;
}

// Directory rows and their private photos share one visibility rule.
function visibleProfileFilter(actor) {
  const students =
    "u.role='student' AND u.group_id IN (SELECT group_id FROM school_teaching_assignments WHERE teacher_id=?)";
  if (actor.role === 'admin') return { sql: '1=1', values: [] };
  if (actor.role === 'dean')
    return { sql: `(u.role IN ('teacher','dean') OR (${students}))`, values: [actor.id] };
  if (actor.role === 'teacher')
    return { sql: `(u.id=? OR (${students}))`, values: [actor.id, actor.id] };
  return {
    sql: "(u.id=? OR (u.role IN ('teacher','dean') AND u.id IN (SELECT teacher_id FROM school_teaching_assignments WHERE group_id=?)))",
    values: [actor.id, actor.groupId],
  };
}

/** @param {string} id @param {string|null} [sessionOwnerId] */
export async function readOwnProfile(id, sessionOwnerId = null) {
  const db = await database();
  const ownerId = sessionOwnerId ?? await profileAccountId(db, id);
  const row = await db.prepare(
    'SELECT owner.birth_date, active.role FROM auth_users owner JOIN auth_users active ON active.id=? WHERE owner.id=?',
  ).get(id, ownerId);
  if (!row) throw new AuthError(404, 'PROFILE_MISSING', 'Профиль не найден.');
  const personal = { birthDate: row.birth_date ?? null };
  if (row.role !== 'teacher') return personal;

  const assignments = await db.prepare(
    `SELECT COALESCE(stream.cohort_id,a.group_id) AS group_id, a.subject_id, f.name AS school
     FROM school_teaching_assignments a
     JOIN school_groups g ON g.id=a.group_id
     LEFT JOIN school_group_streams stream ON stream.group_id=g.id
     LEFT JOIN school_programs p ON p.code=g.program
     LEFT JOIN school_faculties f ON f.id=p.faculty_id
     WHERE a.teacher_id=? ORDER BY f.name, f.id`,
  ).all(id);
  return {
    ...personal,
    teaching: {
      schoolNames: [...new Set(assignments.map((item) => item.school).filter(Boolean))],
      groupCount: new Set(assignments.map((item) => item.group_id)).size,
      subjectCount: new Set(assignments.map((item) => item.subject_id)).size,
    },
  };
}

export async function readProfilePhoto(actor, photoId) {
  const db = await database();
  const visible = visibleProfileFilter(actor);
  const photo = await db
    .prepare(
      `SELECT p.contents FROM auth_profile_photos p JOIN auth_users u ON u.id=p.user_id
     WHERE p.photo_id=? AND ${visible.sql}`,
    )
    .get(photoId, ...visible.values);
  if (!photo) throw new AuthError(404, 'PHOTO_MISSING', 'Фотография недоступна.');
  return photo.contents;
}

/** @param {string} id @param {Record<string,unknown>|string} input @param {unknown} versionInput @param {Uint8Array|null} [image] */
export async function updateOwnProfile(id, input, versionInput, image) {
  const fields = typeof input === 'string' ? { name: input } : input;
  if (['name', ...userNameFields, 'birthDate'].some((key) => Object.hasOwn(fields, key)))
    throw identityRequestRequired();
  if (image === undefined)
    throw new AuthError(422, 'INVALID_PHOTO', 'Выберите фотографию для сохранения.');
  if (typeof versionInput !== 'number' || !Number.isSafeInteger(versionInput) || versionInput < 1) {
    throw new AuthError(422, 'INVALID_VERSION', 'Обновите страницу и повторите сохранение.');
  }
  const photo = image ? cleanProfilePhoto(image) : null;
  if (image && !photo)
    throw new AuthError(
      422,
      'INVALID_PHOTO',
      'Не удалось прочитать фото. Выберите другое изображение.',
    );
  return transaction(async (db) => {
    const result = await db
      .prepare('UPDATE auth_users SET version=version+1 WHERE id=? AND version=?')
      .run(id, versionInput);
    if (result.changes !== 1)
      throw new AuthError(
        409,
        'VERSION_CONFLICT',
        'Профиль уже изменился. Обновите страницу и повторите действие.',
      );
    const modes = await accountModesForProfile(db, id);
    if (modes) {
      await db
        .prepare(
          `UPDATE auth_users SET version=version+1
         WHERE id IN (?,?,?) AND id<>?`,
        )
        .run(modes.account_id, modes.student_id, modes.teacher_id, id);
    }
    const ids = modes ? [modes.account_id, modes.student_id, modes.teacher_id] : [id];
    const photoId = photo ? randomUUID() : null;
    for (const profileId of ids) {
      if (!photo) {
        await db.prepare('DELETE FROM auth_profile_photos WHERE user_id=?').run(profileId);
      } else {
        await db
          .prepare(
            `INSERT INTO auth_profile_photos(user_id,photo_id,contents) VALUES (?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET photo_id=excluded.photo_id,contents=excluded.contents`,
          )
          .run(profileId, profileId === id ? photoId : randomUUID(), photo);
      }
    }
    return { id, photoId, version: versionInput + 1 };
  });
}

function identityRequestRequired() {
  return new AuthError(
    403,
    'IDENTITY_REQUEST_REQUIRED',
    'Для изменения личных данных отправьте запрос администратору.',
  );
}

// All callers hold the directory transaction lock while picking a stream and reserving a seat.
async function enrollmentStream(db, requestedId, previousId) {
  if (!requestedId || requestedId === previousId) return requestedId;
  const result = await db.prepare(`
    WITH selected AS (
      SELECT COALESCE((SELECT cohort_id FROM school_group_streams WHERE group_id=?), ?) AS id
    ), candidates AS (
      SELECT id FROM selected UNION SELECT s.group_id FROM school_group_streams s
      JOIN selected c ON c.id=s.cohort_id
    ), sizes AS (
      SELECT c.id,COUNT(u.id) AS enrolled FROM candidates c LEFT JOIN auth_users u
      ON u.group_id=c.id AND u.role='student' GROUP BY c.id
    ), subgroups AS (
      SELECT n.group_id,n.subgroup,COUNT(m.student_id) AS filled FROM school_stream_subgroups n
      JOIN candidates c ON c.id=n.group_id LEFT JOIN school_student_subgroups m
      ON m.group_id=n.group_id AND m.subgroup=n.subgroup GROUP BY n.group_id,n.subgroup
    )
    SELECT s.id FROM sizes s WHERE s.id=? OR NOT EXISTS (
      SELECT 1 FROM school_lessons l JOIN school_rooms r ON r.id=l.room_id
      WHERE l.group_id=s.id AND l.archived_at IS NULL AND l.status='scheduled' AND l.kind<>'srsp'
        AND l.ends_at>? AND (r.capacity IS NULL OR r.capacity<=s.enrolled)
    )
    ORDER BY CASE WHEN s.id=? THEN 0 ELSE 1 END, s.enrolled,
      COALESCE((SELECT MIN(filled) FROM subgroups n WHERE n.group_id=s.id),s.enrolled),
      CASE WHEN s.id=(SELECT id FROM selected) THEN 0 ELSE 1 END, s.id LIMIT 1
  `).get(requestedId, requestedId, previousId, new Date().toISOString(), previousId);
  if (!result) throw new AuthError(
    409, 'GROUP_ROOM_CAPACITY',
    'После зачисления студента в запланированных аудиториях не хватит мест. Сначала измените расписание.',
  );
  return result.id;
}

/**
 * @param {import('./api-contract').User} actor
 * @param {string} kind
 * @param {Record<string,unknown>} input
 * @param {string} id
 */
export async function saveDirectory(actor, kind, input, id = '') {
  const allowed = {
    users: [
      'name',
      ...userNameFields,
      'email',
      'role',
      'groupId',
      ...(id ? ['version', 'birthDate'] : ['password']),
    ],
    groups: [
      'name',
      'course',
      'curatorId',
      'program',
      'intakeYear',
      'admissionTrack',
      'sectionNo',
      'language',
      ...(id ? ['version'] : []),
    ],
    subjects: ['name', ...(id ? ['version'] : [])],
    rooms: [
      'name',
      'capacity',
      'number',
      'floor',
      'type',
      'buildingId',
      ...(id ? ['version'] : []),
    ],
    'teaching-assignments': ['teacherId', 'groupId', 'subjectId', 'date'],
  };
  if (!Object.hasOwn(allowed, kind) || (kind === 'teaching-assignments' && id)) {
    throw new AuthError(404, 'NOT_FOUND', 'Справочник не найден.');
  }
  await requireAdmin(await database(), actor);
  checkFields(input, allowed[kind]);
  const passwordHash =
    kind === 'users' && !id ? await hashPassword(validatePassword(input.password)) : null;
  return transaction(async (db) => {
    await requireAdmin(db, actor);
    if (kind === 'teaching-assignments') {
      const teacherId = await reference(
        db,
        'auth_users',
        input.teacherId,
        'teacherId',
        'преподавателя',
        isInstructorRole,
      );
      const groupId = await reference(db, 'school_groups', input.groupId, 'groupId', 'группу');
      const subjectId = await reference(
        db,
        'school_subjects',
        input.subjectId,
        'subjectId',
        'предмет',
      );
      await validateLessonAssignment(
        db,
        { teacherId, groupId, subjectId },
        input.date ?? campusDate(),
        { requireAssignment: false },
      );
      await db
        .prepare(
          'INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES (?,?,?) ON CONFLICT DO NOTHING',
        )
        .run(teacherId, groupId, subjectId);
      return { ok: true };
    }
    const table = {
      users: 'auth_users',
      groups: 'school_groups',
      subjects: 'school_subjects',
      rooms: 'school_rooms',
    }[kind];
    const old = id ? await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) : null;
    if (id) checkVersion(old, input.version);
    const recordId = id || randomUUID();
    if (kind === 'users') {
      if (old) {
        const current = storedNameParts(old);
        const changedName =
          Object.hasOwn(input, 'name') && cleanNamePart(input.name) !== cleanNamePart(old.name);
        const changedPart = userNameFields.some(
          (field) =>
            Object.hasOwn(input, field) &&
            cleanNamePart(input[field]) !== cleanNamePart(current[field]),
        );
        if (
          changedName ||
          changedPart ||
          (Object.hasOwn(input, 'birthDate') && input.birthDate !== old.birth_date)
        )
          throw identityRequestRequired();
      }
      const email = normalizeEmail(input.email);
      const role = input.role;
      if (!['student', 'teacher', 'dean', 'admin'].includes(role))
        throw new AuthError(422, 'INVALID_ROLE', 'Выберите роль пользователя.');
      if (old && old.role !== role && !old.is_demo && (await accountModesForProfile(db, id))) {
        throw new AuthError(
          409,
          'MODE_PROFILE_REQUIRED',
          'Этот профиль используется для переключения режимов. Сохраните его роль.',
        );
      }
      if (
        old &&
        ['demo-admin', 'demo-dean', 'demo-teacher-1', 'demo-student-1'].includes(id) &&
        role !== old.role &&
        (await demoAccountFlag(db))
      ) {
        throw new AuthError(
          409,
          'DEMO_PROFILE_REQUIRED',
          'Роль этого аккаунта используется переключателем ролей. Для проверки другой роли создайте новый аккаунт.',
        );
      }
      const requestedGroup = await optionalReference(
        db, 'school_groups',
        input.groupId === undefined && role === 'student' ? old?.group_id : input.groupId,
        'groupId', 'группу',
      );
      if (role !== 'student' && requestedGroup)
        throw new AuthError(422, 'INVALID_GROUP', 'Группу можно назначить только студенту.');
      const groupId = await enrollmentStream(db, requestedGroup, old?.role === 'student' ? old.group_id : null);
      if (
        await db
          .prepare('SELECT id FROM auth_users WHERE email = ? AND id <> ?')
          .get(email, recordId)
      ) {
        throw new AuthError(409, 'EMAIL_TAKEN', 'Аккаунт с этой почтой уже существует.', {
          email: 'Эта почта уже зарегистрирована.',
        });
      }
      if (old?.role === 'admin' && role !== 'admin') {
        if (
          actor.id === id ||
          Number(
            (
              await db
                .prepare("SELECT count(*) AS total FROM auth_users WHERE role = 'admin'")
                .get()
            ).total,
          ) <= 1
        ) {
          throw new AuthError(
            409,
            'ADMIN_REQUIRED',
            'Нельзя снять права у своего аккаунта или последнего администратора.',
          );
        }
      }
      if (
        isInstructorRole(old?.role) &&
        !isInstructorRole(role) &&
        ((await db.prepare('SELECT 1 FROM school_groups WHERE curator_id = ? LIMIT 1').get(id)) ||
          (await db.prepare('SELECT 1 FROM school_lessons WHERE teacher_id = ? LIMIT 1').get(id)) ||
          (await db
            .prepare('SELECT 1 FROM school_teaching_assignments WHERE teacher_id = ? LIMIT 1')
            .get(id)) ||
          (await db
            .prepare('SELECT 1 FROM school_teacher_subjects WHERE teacher_id=? LIMIT 1')
            .get(id)) ||
          (await db
            .prepare('SELECT 1 FROM school_teacher_languages WHERE teacher_id=? LIMIT 1')
            .get(id)))
      )
        throw new AuthError(
          409,
          'TEACHER_IN_USE',
          'Преподаватель назначен на занятия, предметы или кураторство. Его роль пока нельзя изменить.',
        );
      if (id) {
        await db
          .prepare(
            `UPDATE auth_users SET email=?,role=?,
              group_id=?,version=version+1 WHERE id=?`,
          )
          .run(email, role, groupId, id);
      } else {
        const names = personalName(input);
        await db
          .prepare(
            `INSERT INTO auth_users(id,name,family_name,given_name,patronymic,email,role,group_id,
              password_hash,created_at,is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            recordId,
            ...personValues(names),
            email,
            role,
            groupId,
            passwordHash,
            Date.now(),
            await demoAccountFlag(db),
          );
      }
      if (groupId && (old?.role !== 'student' || old.group_id !== groupId)) {
        await syncStudentSubgroups(db, groupId);
        await db.prepare(`INSERT INTO school_group_notifications(student_id,group_id,occurred_at)
          VALUES (?,?,?) ON CONFLICT(student_id) DO UPDATE SET
            group_id=excluded.group_id,occurred_at=excluded.occurred_at`)
          .run(recordId, groupId, new Date().toISOString());
      } else if (old?.group_id && !groupId)
        await db.prepare('DELETE FROM school_student_subgroups WHERE student_id=?').run(recordId);
    } else {
      if (kind === 'groups') {
        const program = input.program === undefined ? (old?.program ?? null) : input.program;
        const intakeYear =
          input.intakeYear === undefined ? (old?.intake_year ?? null) : input.intakeYear;
        const language = input.language === undefined ? (old?.language ?? null) : input.language;
        const admissionTrack =
          input.admissionTrack === undefined
            ? (old?.admission_track ?? 'school')
            : input.admissionTrack;
        if (id && await db.prepare(
          'SELECT 1 FROM school_group_streams WHERE group_id=? AND cohort_id<>group_id',
        ).get(id)) throw new AuthError(409, 'GROUP_STREAM_READ_ONLY', 'Измените параметры в карточке основной группы.');
        if (id && (old.program !== program || old.intake_year !== intakeYear ||
          old.language !== language || old.admission_track !== admissionTrack) &&
          await db.prepare('SELECT 1 FROM school_group_streams WHERE cohort_id=? AND group_id<>cohort_id').get(id))
          throw new AuthError(409, 'GROUP_COHORT_IN_USE', 'Параметры набора закреплены за существующими подгруппами.');
        if ((input.sectionNo !== undefined && input.sectionNo !== 1) ||
            (typeof input.name === 'string' && /^[\p{L}]+-\d{2}[АБAB]-\d+(?:\s+ТиПО)?$/iu.test(input.name.trim())))
          throw new AuthError(422, 'GROUP_SECTION_UNSUPPORTED', 'Номер подгруппы не входит в название группы.');
        if (!['school', 'college'].includes(admissionTrack))
          throw new AuthError(422, 'INVALID_ADMISSION_TRACK', 'Выберите базу поступления.');
        if (program !== null && !isStudyProgram(program))
          throw new AuthError(422, 'INVALID_PROGRAM', 'Выберите направление из списка.');
        if (language !== null && !['kk', 'ru'].includes(language))
          throw new AuthError(422, 'INVALID_LANGUAGE', 'Выберите язык обучения kk или ru.');
        if (intakeYear !== null) boundedInteger(intakeYear, 2000, 9998, 'Год поступления');
        if (
          program &&
          intakeYear &&
          language &&
          (await db
            .prepare(
              'SELECT 1 FROM school_groups WHERE program=? AND intake_year=? AND language=? AND admission_track=? AND id<>?',
            )
            .get(program, intakeYear, language, admissionTrack, recordId))
        )
          throw new AuthError(
            409,
            'GROUP_COHORT_TAKEN',
            'Группа с этим направлением, годом поступления, языком и базой поступления уже существует.',
          );
        const canonicalName = groupDisplayName(program, intakeYear, language, admissionTrack);
        const { name, key } = await uniqueName(db, table, canonicalName || input.name, recordId);
        if (
          id &&
          (program !== old.program ||
            intakeYear !== old.intake_year ||
            language !== old.language) &&
          (await db.prepare("SELECT 1 FROM studyhub_settings WHERE key='academic_data_v1'").get())
        ) {
          const protectedLessons = await db
            .prepare(
              'SELECT DISTINCT teacher_id FROM school_lessons WHERE group_id=? AND academic_year IS NOT NULL',
            )
            .all(id);
          if (protectedLessons.length && (program === null || intakeYear === null))
            throw new AuthError(
              409,
              'GROUP_ACADEMIC_IN_USE',
              'Учебный профиль группы используется существующими занятиями.',
            );
          for (const lesson of protectedLessons)
            if (
              !language ||
              !(await db
                .prepare('SELECT 1 FROM school_teacher_languages WHERE teacher_id=? AND language=?')
                .get(lesson.teacher_id, language))
            )
              throw new AuthError(
                409,
                'GROUP_LANGUAGE_IN_USE',
                'Язык группы несовместим с преподавателями существующих занятий.',
              );
        }
        const course = boundedInteger(
          intakeYear === null
            ? input.course
            : lessonPeriod(campusDate()).academicYear - intakeYear + 1,
          1,
          6,
          'Курс',
        );
        if (id && language !== old.language) {
          const future = await db
            .prepare(
              `SELECT l.teacher_id FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
            WHERE l.group_id=? AND l.status='scheduled'
            AND (l.kind<>'srsp' OR (p.status='scheduled' AND p.kind IN ('practice','Практика','Практическая работа','Лабораторная работа')))
            AND COALESCE(l.ends_at,p.ends_at)>?`,
            )
            .all(id, new Date().toISOString());
          for (const lesson of future)
            if (
              !language ||
              !(await db
                .prepare('SELECT 1 FROM school_teacher_languages WHERE teacher_id=? AND language=?')
                .get(lesson.teacher_id, language))
            )
              throw new AuthError(
                409,
                'GROUP_LANGUAGE_IN_USE',
                'Язык группы несовместим с преподавателями будущих занятий.',
              );
        }
        const curatorId = await optionalReference(
          db,
          'auth_users',
          input.curatorId,
          'curatorId',
          'куратора',
          isInstructorRole,
        );
        if (id)
          await db
            .prepare(
              'UPDATE school_groups SET name=?,name_key=?,course=?,curator_id=?,program=?,intake_year=?,language=?,admission_track=?,section_no=1,version=version+1 WHERE id=?',
            )
            .run(
              name,
              key,
              course,
              curatorId,
              program,
              intakeYear,
              language,
              admissionTrack,
              id,
            );
        else
          await db
            .prepare(
              'INSERT INTO school_groups(id,name,name_key,course,curator_id,program,intake_year,language,admission_track,section_no) VALUES (?,?,?,?,?,?,?,?,?,1)',
            )
            .run(
              recordId,
              name,
              key,
              course,
              curatorId,
              program,
              intakeYear,
              language,
              admissionTrack,
            );
      } else if (kind === 'rooms') {
        const { name, key } = await uniqueName(db, table, input.name, recordId);
        const previousBuilding =
          id &&
          (await db
            .prepare('SELECT building_id FROM school_room_buildings WHERE room_id=?')
            .get(id));
        const buildingId =
          input.buildingId === undefined
            ? previousBuilding?.building_id
            : await reference(db, 'school_buildings', input.buildingId, 'buildingId', 'корпус');
        if (!buildingId && (await db.prepare('SELECT id FROM school_buildings LIMIT 1').get()))
          throw new AuthError(422, 'BUILDING_REQUIRED', 'Выберите корпус аудитории.');
        const capacity =
          input.capacity === null || input.capacity === undefined
            ? null
            : boundedInteger(input.capacity, 1, 1000, 'Вместимость');
        const number = input.number === undefined ? (old?.number ?? null) : input.number;
        const floor = input.floor === undefined ? (old?.floor ?? null) : input.floor;
        const type = input.type === undefined ? (old?.type ?? null) : input.type;
        if (number !== null && (typeof number !== 'string' || !/^\d{1,5}[А-ЯA-Z]?$/u.test(number)))
          throw new AuthError(422, 'INVALID_ROOM_NUMBER', 'Укажите номер аудитории.');
        if (floor !== null) boundedInteger(floor, 1, 100, 'Этаж');
        if (
          number &&
          (await db
            .prepare(
              `SELECT r.id FROM school_rooms r LEFT JOIN school_room_buildings rb ON rb.room_id=r.id
            WHERE r.number=? AND r.id<>? AND COALESCE(rb.building_id,'')=? LIMIT 1`,
            )
            .get(number, id, buildingId || ''))
        )
          throw new AuthError(
            409,
            'ROOM_NUMBER_EXISTS',
            'В этом корпусе уже есть аудитория с таким номером.',
          );
        if (type !== null && !['computer', 'lecture', 'laboratory', 'ordinary'].includes(type))
          throw new AuthError(422, 'INVALID_ROOM_TYPE', 'Выберите тип аудитории.');
        if (id && capacity !== old.capacity) {
          const incompatible = await db
            .prepare(
              `SELECT l.id FROM school_lessons l WHERE l.room_id=? AND l.archived_at IS NULL AND l.status='scheduled' AND l.ends_at>?
            AND (CAST(? AS INTEGER) IS NULL OR (SELECT COUNT(*) FROM auth_users u WHERE u.role='student' AND u.group_id=l.group_id)>?) LIMIT 1`,
            )
            .get(id, new Date().toISOString(), capacity, capacity);
          if (incompatible)
            throw new AuthError(
              409,
              'ROOM_CAPACITY_IN_USE',
              'В аудитории запланированы занятия группы большей численности.',
            );
        }
        if (id)
          await db
            .prepare(
              'UPDATE school_rooms SET name=?,name_key=?,capacity=?,number=?,floor=?,type=?,version=version+1 WHERE id=?',
            )
            .run(name, key, capacity, number, floor, type, id);
        else
          await db
            .prepare(
              'INSERT INTO school_rooms(id,name,name_key,capacity,number,floor,type) VALUES (?,?,?,?,?,?,?)',
            )
            .run(recordId, name, key, capacity, number, floor, type);
        if (buildingId)
          await db
            .prepare(
              `INSERT INTO school_room_buildings(room_id,building_id) VALUES (?,?)
            ON CONFLICT(room_id) DO UPDATE SET building_id=excluded.building_id`,
            )
            .run(recordId, buildingId);
      } else {
        const { name, key } = await uniqueName(db, table, input.name, recordId);
        if (id)
          await db
            .prepare('UPDATE school_subjects SET name=?,name_key=?,version=version+1 WHERE id=?')
            .run(name, key, id);
        else
          await db
            .prepare('INSERT INTO school_subjects(id,name,name_key) VALUES (?,?,?)')
            .run(recordId, name, key);
      }
    }
    return { ok: true };
  });
}

function lessonDate(value, field) {
  const match =
    typeof value === 'string' &&
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  const invalid = () => {
    throw new AuthError(
      422,
      'INVALID_DATE',
      'Укажите корректные дату и время занятия с часовым поясом.',
      { [field]: 'Проверьте дату и время.' },
    );
  };
  if (!match) return invalid();
  const [, y, m, d, h, minutes, seconds = '0', , zone] = match;
  const year = Number(y),
    month = Number(m),
    day = Number(d);
  const days = [
    31,
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (
    year < 1000 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > days[month - 1] ||
    Number(h) > 23 ||
    Number(minutes) > 59 ||
    Number(seconds) > 59
  )
    return invalid();
  if (
    zone !== 'Z' &&
    (Number(zone.slice(1, 3)) > 14 ||
      Number(zone.slice(4)) > 59 ||
      (Number(zone.slice(1, 3)) === 14 && Number(zone.slice(4)) !== 0))
  )
    return invalid();
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() < 1000 ||
    date.getUTCFullYear() > 9999
  )
    return invalid();
  return date.toISOString();
}

/** @param {import('./api-contract').User} actor @param {Record<string,unknown>} input @param {string} id */
export async function saveLesson(actor, input, id = '') {
  checkFields(input, [
    'subjectId',
    'groupId',
    'teacherId',
    'roomId',
    'buildingId',
    'startsAt',
    'endsAt',
    'date',
    'slotId',
    'practiceId',
    'kind',
    'note',
    'status',
    ...(id ? ['version'] : []),
  ]);
  return transaction(async (db) => {
    const role = await actorRole(db, actor);
    if (role !== 'admin' && (role !== 'dean' || id)) throw forbiddenScheduleChange();
    const old = id ? await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(id) : null;
    if (id) checkVersion(old, input.version);
    if (old?.archived_at)
      throw new AuthError(
        409,
        'LESSON_ARCHIVED',
        'Занятие скрыто из расписания и недоступно для изменения.',
      );
    const candidate = old ? { ...publicLesson(old), status: old.status, ...input } : input;
    const note = candidate.note ?? '';
    if (typeof note !== 'string' || note.length > 1000)
      throw new AuthError(
        422,
        'INVALID_NOTE',
        'Примечание должно содержать не более 1000 символов.',
      );
    const status = candidate.status ?? 'scheduled';
    if (!['scheduled', 'cancelled'].includes(status))
      throw new AuthError(422, 'INVALID_STATUS', 'Некорректный статус занятия.');
    // Historical records can be cancelled without inventing new time slots.
    if (
      old &&
      Object.keys(input).every((key) => ['version', 'status', 'note'].includes(key)) &&
      (status === 'cancelled' || status === old.status)
    ) {
      await db
        .prepare('UPDATE school_lessons SET note=?,status=?,version=version+1 WHERE id=?')
        .run(note.trim(), status, id);
      if (status !== old.status) await refreshPublishedRatings(db, old.group_id, old.subject_id);
      return { ok: true };
    }
    const subjectId = await reference(
      db,
      'school_subjects',
      candidate.subjectId,
      'subjectId',
      'предмет',
    );
    const groupId = await reference(db, 'school_groups', candidate.groupId, 'groupId', 'группу');
    const teacherId = await reference(
      db,
      'auth_users',
      candidate.teacherId,
      'teacherId',
      'преподавателя',
      isInstructorRole,
    );
    let kind;
    try {
      kind = normalizeLessonKind(candidate.kind);
    } catch (error) {
      throw new AuthError(422, 'INVALID_KIND', error.message, { kind: error.message });
    }
    let roomId = null,
      startsAt = null,
      endsAt = null,
      slotId = null,
      practiceId = null,
      date;
    let practiceRoom;
    if (kind === 'srsp') {
      practiceId = await reference(
        db,
        'school_lessons',
        candidate.practiceId,
        'practiceId',
        'практику',
      );
      const practice = await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(practiceId);
      let practiceKind;
      try {
        practiceKind = normalizeLessonKind(practice.kind);
      } catch {
        practiceKind = '';
      }
      if (
        practiceId === id ||
        practiceKind !== 'practice' ||
        practice.archived_at ||
        practice.status !== 'scheduled' ||
        practice.group_id !== groupId ||
        practice.subject_id !== subjectId ||
        practice.teacher_id !== teacherId
      )
        throw new AuthError(
          422,
          'INVALID_PRACTICE',
          'Выберите активную практику той же группы, предмета и преподавателя.',
          { practiceId: 'Практика недоступна.' },
        );
      date = campusDate(practice.starts_at);
      practiceRoom = practice.room_id;
      if (
        ['roomId', 'buildingId', 'slotId', 'startsAt', 'endsAt'].some(
          (field) => candidate[field] != null && candidate[field] !== '',
        ) ||
        (Object.hasOwn(input, 'date') && input.date !== date)
      )
        throw new AuthError(
          422,
          'SRSP_INHERITS_PRACTICE',
          'Дата СРСП определяется практикой; аудитория и время отдельно не назначаются.',
        );
    } else {
      if (candidate.practiceId != null && candidate.practiceId !== '')
        throw new AuthError(
          422,
          'INVALID_PRACTICE',
          'Связь с практикой используется только для СРСП.',
        );
      roomId = await reference(db, 'school_rooms', candidate.roomId, 'roomId', 'аудиторию');
      if (Object.hasOwn(input, 'date') || Object.hasOwn(input, 'slotId')) {
        try {
          const interval = lessonInterval(candidate.date, candidate.slotId);
          ({ date, slotId, startsAt, endsAt } = interval);
        } catch (error) {
          throw new AuthError(422, 'INVALID_INTERVAL', error.message, { slotId: error.message });
        }
        if (
          (Object.hasOwn(input, 'startsAt') &&
            lessonDate(input.startsAt, 'startsAt') !== startsAt) ||
          (Object.hasOwn(input, 'endsAt') && lessonDate(input.endsAt, 'endsAt') !== endsAt)
        )
          throw new AuthError(
            422,
            'INVALID_INTERVAL',
            'Дата и время должны соответствовать выбранной паре.',
          );
      } else {
        startsAt = lessonDate(candidate.startsAt, 'startsAt');
        endsAt = lessonDate(candidate.endsAt, 'endsAt');
        if (endsAt <= startsAt)
          throw new AuthError(422, 'INVALID_INTERVAL', 'Время окончания должно быть позже начала.');
        slotId = slotForInterval(startsAt, endsAt);
        if (!slotId)
          throw new AuthError(422, 'INVALID_SLOT', 'Выберите одну из фиксированных пар.', {
            slotId: 'Время не соответствует сетке занятий.',
          });
        date = campusDate(startsAt);
      }
    }
    if (role === 'dean' && lessonPeriod(date).semester !== 1)
      throw new AuthError(
        403,
        'DEAN_FIRST_SEMESTER_ONLY',
        'Декан может добавлять занятия только в первый семестр.',
      );
    if (role === 'dean' || input.buildingId) {
      const mapped = await db
        .prepare(
          `SELECT rb.building_id FROM school_room_buildings rb
        WHERE rb.room_id=? ${role === 'dean' ? `AND rb.building_id IN (${deanBuildingSql})` : ''}`,
        )
        .get(roomId || practiceRoom, ...(role === 'dean' ? [actor.id] : []));
      if (role === 'dean' && !mapped)
        throw new AuthError(
          403,
          'DEAN_BUILDING_ONLY',
          'Декан может выбирать занятия и аудитории только в корпусе своей высшей школы.',
        );
      if (input.buildingId && mapped?.building_id !== input.buildingId)
        throw new AuthError(422, 'ROOM_BUILDING_MISMATCH', 'Аудитория находится в другом корпусе.');
    }
    if (roomId) {
      const room = await db.prepare('SELECT capacity FROM school_rooms WHERE id=?').get(roomId);
      const roster = await db
        .prepare("SELECT COUNT(*) AS total FROM auth_users WHERE role='student' AND group_id=?")
        .get(groupId);
      if (room.capacity == null || Number(room.capacity) < Number(roster.total))
        throw new AuthError(
          422,
          'ROOM_CAPACITY',
          'Недостаточно мест для группы или не указана вместимость.',
          { roomId: 'Выберите подходящую аудиторию.' },
        );
    }
    if (
      role === 'dean' &&
      !(await db
        .prepare(`SELECT id FROM school_groups WHERE id=? AND id IN (${deanGroupSql})`)
        .get(groupId, actor.id))
    )
      throw new AuthError(403, 'DEAN_SCHOOL_ONLY', 'Выберите группу своей высшей школы.');
    const period = await validateLessonAssignment(db, { subjectId, groupId, teacherId }, date);
    const calendarSetting = await readGroupCalendarSetting(db,{...period,groupId});
    const calendar = calendarSetting && JSON.parse(calendarSetting.value);
    if (calendar?.enforceTeachingDays && !teachingDay(calendar,date))
      throw new AuthError(422, 'OUTSIDE_TEACHING_DAYS', 'Выберите учебный день по календарю группы.');
    // The explicit data migration adds stored term columns and stricter DB guards.
    // Existing deployments keep the upstream SQL until that migration has been applied.
    const academicDataEnabled = Boolean(
      await db.prepare("SELECT 1 FROM studyhub_settings WHERE key='academic_data_v1'").get(),
    );
    if (old) {
      const changedIdentity = old.group_id !== groupId || old.subject_id !== subjectId;
      let previousKind = old.kind;
      try {
        previousKind = normalizeLessonKind(old.kind);
      } catch {
        /* Preserve unrecognized historical labels. */
      }
      const children = await db.prepare('SELECT * FROM school_lessons WHERE practice_id=?').all(id);
      if (
        children.length &&
        (changedIdentity ||
          kind !== 'practice' ||
          (academicDataEnabled &&
            (old.teacher_id !== teacherId ||
              children.some((child) => {
                const inherited = lessonPeriod(campusDate(old.starts_at));
                return (
                  (child.academic_year ?? inherited.academicYear) !== period.academicYear ||
                  (child.semester ?? inherited.semester) !== period.semester
                );
              }))))
      )
        throw new AuthError(
          409,
          'PRACTICE_IN_USE',
          'К практике привязана СРСП. Сначала переназначьте связанные занятия.',
        );
      if (
        (changedIdentity || old.teacher_id !== teacherId || previousKind !== kind) &&
        (await db.prepare('SELECT 1 FROM school_assignments WHERE lesson_id=? LIMIT 1').get(id))
      )
        throw new AuthError(
          409,
          'LESSON_HAS_ASSIGNMENTS',
          'У занятия есть опубликованные задания. Их группа, преподаватель и тип должны сохраняться.',
        );
      if (
        changedIdentity &&
        ((await db.prepare('SELECT 1 FROM school_grades WHERE lesson_id=? LIMIT 1').get(id)) ||
          (await db.prepare('SELECT 1 FROM school_attendance WHERE lesson_id=? LIMIT 1').get(id)))
      )
        throw new AuthError(
          409,
          'LESSON_HAS_GRADES',
          'Нельзя менять группу или предмет занятия с выставленными отметками.',
        );
      if (
        kind === 'srsp' &&
        old.kind !== 'srsp' &&
        ((await db.prepare('SELECT 1 FROM school_grades WHERE lesson_id=? LIMIT 1').get(id)) ||
          (await db.prepare('SELECT 1 FROM school_attendance WHERE lesson_id=? LIMIT 1').get(id)))
      )
        throw new AuthError(
          409,
          'LESSON_HAS_GRADES',
          'Занятие с отметками нельзя преобразовать в СРСП.',
        );
      if (status === 'scheduled')
        for (const child of children.filter((item) => item.status === 'scheduled')) {
          await validateLessonAssignment(
            db,
            { teacherId: child.teacher_id, groupId: child.group_id, subjectId: child.subject_id },
            date,
          );
        }
    }
    if (
      status === 'scheduled' &&
      kind !== 'srsp' &&
      (await db
        .prepare(
          `SELECT id FROM school_lessons
      WHERE id<>? AND archived_at IS NULL AND status='scheduled' AND kind<>'srsp' AND starts_at<? AND ends_at>?
      AND (group_id=? OR teacher_id=? OR room_id=?) LIMIT 1`,
        )
        .get(id, endsAt, startsAt, groupId, teacherId, roomId))
    )
      throw new AuthError(
        409,
        'SCHEDULE_CONFLICT',
        'Группа, преподаватель или аудитория уже заняты в это время.',
      );
    if (id) {
      await db
        .prepare(
          `UPDATE school_lessons SET subject_id=?,group_id=?,teacher_id=?,room_id=?,starts_at=?,ends_at=?,kind=?,note=?,status=?,slot_id=?,practice_id=?${academicDataEnabled ? ',academic_year=?,semester=?' : ''},version=version+1 WHERE id=?`,
        )
        .run(
          subjectId,
          groupId,
          teacherId,
          roomId,
          startsAt,
          endsAt,
          kind,
          note.trim(),
          status,
          slotId,
          practiceId,
          ...(academicDataEnabled ? [period.academicYear, period.semester] : []),
          id,
        );
    } else {
      await db
        .prepare(
          `INSERT INTO school_lessons(id,subject_id,group_id,teacher_id,room_id,starts_at,ends_at,kind,note,status,slot_id,practice_id${academicDataEnabled ? ',academic_year,semester' : ''}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?${academicDataEnabled ? ',?,?' : ''})`,
        )
        .run(
          randomUUID(),
          subjectId,
          groupId,
          teacherId,
          roomId,
          startsAt,
          endsAt,
          kind,
          note.trim(),
          status,
          slotId,
          practiceId,
          ...(academicDataEnabled ? [period.academicYear, period.semester] : []),
        );
    }
    await refreshPublishedRatings(db, groupId, subjectId);
    if (old && (old.group_id !== groupId || old.subject_id !== subjectId))
      await refreshPublishedRatings(db, old.group_id, old.subject_id);
    return { ok: true };
  });
}

/** Hide a lesson without removing its learning history. Only the requested practice and its
 * linked СРСП are affected; independent lectures and practices keep their own schedule. */
export async function archiveLesson(actor, id, input) {
  checkFields(input, ['version']);
  return transaction(async (db) => {
    await requireAdmin(db, actor);
    const lesson = await db.prepare('SELECT * FROM school_lessons WHERE id=?').get(id);
    checkVersion(lesson, input.version);
    if (lesson.archived_at) return { ok: true };
    const archivedAt = new Date().toISOString();
    // Hide children first so the practice is never hidden while it has an active child.
    await db
      .prepare(
        `UPDATE school_lessons SET archived_at=?,version=version+1
      WHERE practice_id=? AND archived_at IS NULL`,
      )
      .run(archivedAt, id);
    await db
      .prepare('UPDATE school_lessons SET archived_at=?,version=version+1 WHERE id=?')
      .run(archivedAt, id);
    await refreshPublishedRatings(db, lesson.group_id, lesson.subject_id);
    return { ok: true };
  });
}

const {
  academicData,
  validateAcademicAssignment: validateLessonAssignment,
  saveAcademicConfig,
  getRoomAvailability,
} = createAcademicStore({ database, transaction, AuthError, requireAdmin, reference, checkFields });
export { validateLessonAssignment, saveAcademicConfig, getRoomAvailability };

export const { createGradePermission, decideGradePermission, listGradePermissions } =
  createGradePermissionStore({ database, transaction, AuthError });

export const {
  saveGrade,
  getSemesterJournal,
  savePeriodMarks,
  saveAttendance,
  reviewSubmission,
  saveAssignment,
  readLearningFile,
  saveSubmission,
  seedDemoDataset,
  saveMaterial,
  deleteMaterial,
  saveAnnouncement,
  deleteAnnouncement,
} = createLearningStore({
  database,
  transaction,
  AuthError,
  publicUser,
  checkFields,
  checkVersion,
  lessonDate,
  hashPassword,
  validatePassword,
  normalizeName,
  normalizeEmail,
  demoAccountFlag,
  validateLessonAssignment,
});

import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import {
  AuthError,
  bootstrapFor,
  consumeRateLimit,
  createGuestSession,
  matchesCsrf,
  readSession,
  registerStudent,
  saveDirectory,
  saveLesson,
  archiveLesson,
  getRoomAvailability,
  saveAcademicConfig,
  signIn,
  signOut,
  updateOwnProfile,
  readLearningFile,
  readProfilePhoto,
  readOwnProfile,
  reviewSubmission,
  saveAssignment,
  saveAttendance,
  saveGrade,
  getSemesterJournal,
  createGradePermission,
  decideGradePermission,
  listGradePermissions,
  savePeriodMarks,
  saveSubmission,
  switchAccountMode,
  runAuthRequest,
  saveMaterial,
  deleteMaterial,
  saveAnnouncement,
  deleteAnnouncement,
} from './auth-store.mjs';
import { maxSubmissionBytes, type Role } from './api-contract';
import { userNameFields } from './user-names.mjs';
import { databaseErrorInfo } from '../../database/connection.mjs';
import { periodMarksFields } from './period-marks.mjs';
import { isInstructorRole } from './roles.mjs';
import { workspaceStatistics } from './workspace-statistics.mjs';
import { listNotifications, readNotifications } from './notifications.mjs';
import { validChat, answerSupport, type ChatTurn } from './support-service';
import { clearSupportHistory, sendSupportTurn, supportHistory } from './support-history.mjs';
import { modeCopy } from './support-modes';
import { localAcademic, localWellbeing } from './support-advice';
import { normalizeLocale } from './i18n';
import { previewScheduleDraft, confirmScheduleDraft } from './schedule-drafts.mjs';
import { ownDeletionRequest, submitDeletionRequest, deletionInbox, processDeletionRequest } from './deletion-requests.mjs';
import {
  ownCorrections,
  submitCorrection,
  correctionInbox,
  reviewCorrection,
} from './profile-corrections.mjs';
import { readSchedulePreferences, saveSchedulePreference } from './schedule-preferences.mjs';
import { getDatabase } from '../../database/connection.mjs';
import { issueStudentRecord, ownIssuedRecord, ownRecordHistory } from './issued-records';
import { isAwaitingGroup } from './client-utils';
import {
  recoveryInbox,
  redeemRecovery,
  requestPasswordRecovery,
  reviewRecovery,
} from './password-recovery.mjs';

const COOKIE = 'studyhub_session';
const gzipWorkspace = promisify(gzip);
const BODY_LIMIT = 16 * 1024;
const loopbackAuthority = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;
type StoredSession = NonNullable<Awaited<ReturnType<typeof readSession>>>;

function expectedOrigin(request: NextRequest) {
  const configured = process.env.STUDYHUB_ORIGIN;
  const incoming = new URL(request.url);
  // NextRequest can normalize 127.0.0.1 to localhost. Preserve the browser's
  // actual authority from Host; forwarded headers are intentionally ignored.
  const host = request.headers.get('host') || '';
  const localAddress = loopbackAuthority.test(host) ? `${incoming.protocol}//${host}` : '';
  if (!configured && !localAddress) {
    throw new AuthError(
      503,
      'ORIGIN_NOT_CONFIGURED',
      'Для этого адреса требуется настройка HTTPS и STUDYHUB_ORIGIN на сервере.',
    );
  }
  let origin: URL;
  let localRequest: URL | null;
  try {
    origin = new URL(configured || localAddress);
    localRequest =
      loopbackAuthority.test(origin.hostname) && localAddress ? new URL(localAddress) : null;
  } catch {
    throw new AuthError(
      503,
      'ORIGIN_NOT_CONFIGURED',
      'Некорректный адрес сервера. Проверьте STUDYHUB_ORIGIN.',
    );
  }
  const local = loopbackAuthority.test(origin.hostname);
  if (
    (!configured && !local) ||
    (origin.protocol !== 'https:' && !local) ||
    !['http:', 'https:'].includes(origin.protocol)
  ) {
    throw new AuthError(
      503,
      'ORIGIN_NOT_CONFIGURED',
      'Для этого адреса требуется настройка HTTPS и STUDYHUB_ORIGIN на сервере.',
    );
  }
  // Compare the browser Origin against the actual loopback address, while keeping
  // the configured scheme and port. Cookies and CSRF tokens stay tied to that host.
  if (localRequest?.protocol === origin.protocol && localRequest.port === origin.port) {
    return localRequest.origin;
  }
  return origin.origin;
}

function json(value: unknown, status = 200) {
  const response = NextResponse.json(value, { status });
  response.headers.set('Cache-Control', 'no-store, max-age=0');
  response.headers.set('Vary', 'Cookie');
  return response;
}

function writeCookie(
  response: NextResponse,
  request: NextRequest,
  token: string,
  expiresAt: number,
) {
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: expectedOrigin(request).startsWith('https:'),
    path: '/',
    expires: new Date(expiresAt),
  });
  return response;
}

async function execute(request: NextRequest, action: () => NextResponse | Promise<NextResponse>) {
  try {
    expectedOrigin(request);
    return await runAuthRequest(action);
  } catch (error) {
    if (error instanceof AuthError) {
      const response = json(
        { error: { code: error.code, message: error.message, fields: error.fields } },
        error.status,
      );
      if (error.retryAfter) response.headers.set('Retry-After', String(error.retryAfter));
      return response;
    }
    console.error('[StudyHUB auth] Request failed:', databaseErrorInfo(error));
    return json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Не удалось выполнить запрос. Повторите попытку позже.',
        },
      },
      500,
    );
  }
}

async function currentSession(request: NextRequest, requireUser = false): Promise<StoredSession> {
  const session = await readSession(request.cookies.get(COOKIE)?.value || '');
  if (!session || (requireUser && !session.user))
    throw new AuthError(401, 'UNAUTHENTICATED', 'Войдите в аккаунт, чтобы продолжить.');
  return session;
}

async function mutationSession(request: NextRequest, requireUser = false) {
  if (
    request.headers.get('origin') !== expectedOrigin(request) ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) {
    throw new AuthError(
      403,
      'INVALID_ORIGIN',
      'Запрос отклонён. Откройте StudyHUB в этом браузере и повторите действие.',
    );
  }
  const session = await currentSession(request, requireUser);
  if (!matchesCsrf(request.headers.get('x-csrf-token') || '', session.csrfToken)) {
    throw new AuthError(
      403,
      'INVALID_CSRF',
      'Сессия формы устарела. Обновите страницу и повторите действие.',
    );
  }
  return session;
}

async function body(
  request: NextRequest,
  allowedFields: string[],
): Promise<Record<string, unknown>> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    throw new AuthError(415, 'JSON_REQUIRED', 'Ожидается запрос в формате JSON.');
  }
  if (Number(request.headers.get('content-length') || 0) > BODY_LIMIT)
    throw new AuthError(413, 'BODY_TOO_LARGE', 'Слишком большой запрос.');
  const reader = request.body?.getReader();
  if (!reader) throw new AuthError(422, 'INVALID_BODY', 'Заполните поля формы.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > BODY_LIMIT) {
        await reader.cancel();
        throw new AuthError(413, 'BODY_TOO_LARGE', 'Слишком большой запрос.');
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new AuthError(422, 'INVALID_JSON', 'Не удалось прочитать поля формы.');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowedFields.includes(key))
  ) {
    throw new AuthError(422, 'INVALID_BODY', 'В запросе есть неподдерживаемые поля.');
  }
  return value as Record<string, unknown>;
}

function sessionView(session: StoredSession) {
  return {
    user: session.user,
    csrfToken: session.csrfToken,
    ...(session.user && { ownBirthDate: session.ownBirthDate }),
    availableModes: session.availableModes,
    accountEmail: session.accountEmail,
    demoEnabled: false,
    demoRoles: [],
  };
}

async function signedInResponse(
  request: NextRequest, issued: { token: string; expiresAt: number },
) {
  const current = await readSession(issued.token);
  if (!current?.user) throw new Error('Session rotation failed');
  return writeCookie(json({ ok: true, ...sessionView(current) }), request, issued.token, issued.expiresAt);
}

export function getSession(request: NextRequest) {
  return execute(request, async () => {
    const existing = await readSession(request.cookies.get(COOKIE)?.value || '');
    if (existing) return json(sessionView(existing));
    const guest = await createGuestSession();
    return writeCookie(json({
      user: null, csrfToken: guest.csrfToken, demoEnabled: false, demoRoles: [],
    }), request, guest.token, guest.expiresAt);
  });
}

export function demoLogin() {
  return json(
    { error: { code: 'DEMO_DISABLED', message: 'Войдите с почтой и паролем своего аккаунта.' } },
    404,
  );
}

export function schedulePreferences(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      return json(await readSchedulePreferences(session.user!));
    }
    const session = await mutationSession(request, true);
    return json(await saveSchedulePreference(session.user!, await body(request, ['profileId','key','value'])));
  });
}

export function notifications(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      return json(await listNotifications(session.user!));
    }
    const session = await mutationSession(request, true);
    const { keys } = await body(request, ['keys']);
    return json(await readNotifications(session.user!, keys));
  });
}

export function changeAccountMode(request: NextRequest) {
  return execute(request, async () => {
    const previous = await mutationSession(request, true);
    const input = await body(request, ['role']);
    const session = await switchAccountMode(input.role, previous.token);
    return signedInResponse(request, session);
  });
}

export function login(request: NextRequest) {
  return execute(request, async () => {
    const previous = await mutationSession(request);
    const input = await body(request, ['email', 'password']);
    const session = await signIn({ email: input.email, password: input.password }, previous.token);
    return signedInResponse(request, session);
  });
}

export function issueDocument(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const input = await body(request, ['type', 'language', 'term']);
    return json(await issueStudentRecord(session.user!, input, expectedOrigin(request)));
  });
}

export function documentHistory(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    return json(await ownRecordHistory(session.user!, request.nextUrl.searchParams));
  });
}

export function historicalDocument(request: NextRequest, token: string) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    return json(await ownIssuedRecord(session.user!, token));
  });
}

export function passwordRecovery(request: NextRequest) {
  return execute(request, async () => {
    await mutationSession(request);
    const input = await body(request, ['email', 'code', 'password']);
    if (input.code !== undefined || input.password !== undefined) await redeemRecovery(input);
    else await requestPasswordRecovery(input.email);
    return json({ ok: true });
  });
}

export function passwordRecoveryInbox(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      return json({ items: await recoveryInbox(session.user!) });
    }
    const session = await sessionForRoles(request, 'admin');
    const input = await body(request, ['userId', 'action', 'verified']);
    return json(await reviewRecovery(session.user!, input));
  });
}

export function register(request: NextRequest) {
  return execute(request, async () => {
    const previous = await mutationSession(request);
    if (previous.user)
      throw new AuthError(409, 'ALREADY_SIGNED_IN', 'Сначала выйдите из текущего аккаунта.');
    const input = await body(request, [
      'name',
      ...userNameFields,
      'birthDate',
      'privacyVersion',
      'termsVersion',
      'email',
      'password',
      'passwordConfirmation',
    ]);
    const session = await registerStudent(input, previous.token);
    return signedInResponse(request, session);
  });
}

export function logout(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request);
    await body(request, []);
    await signOut(session.token);
    return writeCookie(json({ ok: true }), request, '', 0);
  });
}

export function bootstrap(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    const profile = request.nextUrl.searchParams.get('profile');
    if (profile && profile !== session.user!.id) throw new AuthError(409, 'PROFILE_CHANGED', 'Сессия формы устарела. Обновите страницу и повторите действие.');
    const workspace = request.nextUrl.searchParams.get('view') === 'workspace';
    const data = await bootstrapFor(session.user!, { workspace });
    if (!workspace || request.nextUrl.searchParams.get('encoding') !== 'gzip') return json(data);
    // Compress inside the function: a complete staff timetable can exceed its buffered response limit.
    const compressed = await gzipWorkspace(JSON.stringify(data), { level: 4 });
    return new NextResponse(new Uint8Array(compressed), {
      headers: {
        // The Next.js adapter manages transport encodings. Expose the gzip file as a representation.
        'Content-Type': 'application/gzip',
        'Cache-Control': 'no-store, max-age=0',
        Vary: 'Cookie',
      },
    });
  });
}

export function statisticsRead(request: NextRequest) {
  return execute(request, async () => {
    const { user } = await currentSession(request, true);
    if (!user || !['admin', 'teacher', 'dean'].includes(user.role))
      throw new AuthError(403, 'FORBIDDEN', 'Недостаточно прав.');
    const range = request.nextUrl.searchParams.get('range') ?? 'term';
    if (!['term', '28d', '7d'].includes(range))
      throw new AuthError(422, 'INVALID_PERIOD', 'Выберите период отчёта.');
    return json(await workspaceStatistics(await getDatabase(), user, range));
  });
}

export function gradePermissionList(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    return json(await listGradePermissions(session.user!));
  });
}

export function gradePermissionMutation(request: NextRequest, id?: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    if (id) {
      const { decision } = await body(request, ['decision']);
      return json(await decideGradePermission(session.user!, id, decision));
    }
    const input = await body(request, [
      'student',
      'lesson',
      'assignment',
      'group',
      'subject',
      'year',
      'semester',
      'phase',
      'reason',
    ]);
    return json(await createGradePermission(session.user!, input));
  });
}

export function supportChat(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const { user } = await currentSession(request, true);
      return json(await supportHistory(user!));
    }
    const user = (await mutationSession(request, true)).user!;
    if (request.method === 'DELETE') {
      const input = await body(request, ['revision']);
      return json(await clearSupportHistory(user, input.revision));
    }
    const input = await body(request, ['text', 'id', 'revision', 'messages', 'locale', 'mode']);
    // Older open tabs still send a transcript. Only accept their latest question;
    // prior assistant replies and the active profile always come from the server.
    const legacy = Object.hasOwn(input, 'messages');
    const turns = input.messages;
    if (
      legacy
        ? !validChat(turns) ||
          input.text !== undefined ||
          input.id !== undefined ||
          input.revision !== undefined
        : typeof input.text !== 'string' ||
          typeof input.id !== 'string' ||
          typeof input.revision !== 'number'
    ) {
      throw new AuthError(422, 'INVALID_CHAT', 'Введите короткий вопрос о сайте.');
    }
    const text = legacy ? (turns as ChatTurn[]).at(-1)!.text : (input.text as string);
    const locale = normalizeLocale(typeof input.locale === 'string' ? input.locale : null);
    const result = await sendSupportTurn(
      user,
      {
        text,
        id: legacy ? randomUUID() : (input.id as string),
        revision: legacy ? undefined : (input.revision as number),
      },
      async (messages) => {
        const wellbeingPrompt = modeCopy[locale].wellbeingPrompts.includes(text.trim());
        const wellbeing = localWellbeing(
          messages,
          locale,
          wellbeingPrompt ? 'wellbeing' : 'portal',
        );
        if (wellbeing) return wellbeing;
        await consumeRateLimit('support:' + user.id, 20, 10 * 60_000);
        const academic = await localAcademic(user, locale, messages, 'portal');
        if (academic) return academic;
        const key = process.env.GEMINI_API_KEY?.trim();
        if (key) await consumeRateLimit('support:project', 300, 60 * 60_000);
        return answerSupport(user.role, locale, messages, key, isAwaitingGroup(user.role, user.groupId));
      },
    );
    return json(legacy ? result.turn.answer : result);
  });
}

export function ownProfile(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    return json(await readOwnProfile(session.user!.id, session.ownerId));
  });
}

export function dataDeletionRequest(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      return json({ item: await ownDeletionRequest(session.ownerId!) });
    }
    const session = await mutationSession(request, true);
    return json({ item: await submitDeletionRequest(session.ownerId!, await body(request, ['previousId'])) });
  });
}

export function dataDeletionInbox(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      const params = request.nextUrl.searchParams;
      return json(await deletionInbox(session.user!, params.get('status') ?? 'open', Number(params.get('page') ?? 0)));
    }
    const session = await mutationSession(request, true);
    return json(await processDeletionRequest(session.user!, await body(request, ['id','status','version','response'])));
  });
}

export function profileCorrections(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      return json(await ownCorrections(session.ownerId!));
    }
    const session = await mutationSession(request, true);
    const input = await body(request, [...userNameFields, 'birthDate']);
    return json({ item: await submitCorrection(session.ownerId!, input) });
  });
}

export function profileCorrectionInbox(request: NextRequest) {
  return execute(request, async () => {
    if (request.method === 'GET') {
      const session = await currentSession(request, true);
      const params = request.nextUrl.searchParams;
      return json(
        await correctionInbox(
          session.user!,
          params.get('status') ?? 'pending',
          Number(params.get('page') ?? 0),
        ),
      );
    }
    const session = await mutationSession(request, true);
    return json(
      await reviewCorrection(session.user!, await body(request, ['id', 'status', 'comment'])),
    );
  });
}

export function updateProfile(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const fields = ['name', ...userNameFields, 'birthDate', 'version'];
    if (request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
      const { form, file } = await uploadedForm(request, [...fields, 'file']);
      const input: Record<string, string> = {};
      for (const key of fields) {
        const value = form.get(key);
        if (value === null) continue;
        if (typeof value !== 'string')
          throw new AuthError(422, 'INVALID_BODY', 'Не удалось прочитать поля формы.');
        input[key] = value;
      }
      const photo = await updateOwnProfile(session.user!.id, input, Number(input.version), file.bytes);
      return json({ ok: true, photo });
    } else {
      const input = await body(request, [...fields, 'resetPhoto']);
      if (input.resetPhoto !== undefined && typeof input.resetPhoto !== 'boolean')
        throw new AuthError(422, 'INVALID_BODY', 'Не удалось прочитать поля формы.');
      const photo = await updateOwnProfile(
        session.user!.id,
        input,
        input.version,
        input.resetPhoto ? null : undefined,
      );
      return json({ ok: true, photo });
    }
  });
}

export function profilePhoto(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    const image = await readProfilePhoto(session.user!, id);
    return new NextResponse(new Uint8Array(image), {
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(image.byteLength),
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}

type DirectoryKind = 'users' | 'groups' | 'subjects' | 'rooms' | 'teaching-assignments';

export function scheduleDraftRequest(request: NextRequest, id?: string) {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin', 'dean');
    if (id) {
      await body(request, []);
      return json(await confirmScheduleDraft(session.user!, id));
    }
    const input = await body(request, [
      'scope',
      'schoolId',
      'academicYear',
      'semester',
      'subjectIds',
      'slotIndexes',
      'groupId',
      'buildingId',
      'start',
      'end',
      'weekdays',
      'firstSlot',
      'lastSlot',
      'goal',
    ]);
    await consumeRateLimit('schedule-drafts:' + session.user!.id, 12, 10 * 60_000);
    return json(await previewScheduleDraft(session.user!, input));
  });
}
const directoryFields: Record<DirectoryKind, string[]> = {
  users: ['name', ...userNameFields, 'email', 'role', 'groupId'],
  groups: [
    'name',
    'course',
    'curatorId',
    'program',
    'intakeYear',
    'language',
    'admissionTrack',
    'sectionNo',
  ],
  subjects: ['name'],
  rooms: ['name', 'capacity', 'number', 'floor', 'type', 'buildingId'],
  'teaching-assignments': ['teacherId', 'groupId', 'subjectId', 'date'],
};

async function sessionForRoles(request: NextRequest, ...roles: Role[]) {
  const session = await mutationSession(request, true);
  if (!roles.includes(session.user!.role)) {
    if (roles.includes('dean')) {
      throw new AuthError(
        403,
        'SCHEDULE_ROLE_REQUIRED',
        'Добавлять занятия могут администратор и декан.',
      );
    }
    throw new AuthError(
      403,
      'ADMIN_REQUIRED',
      'Управлять справочниками и расписанием может только администратор.',
    );
  }
  return session;
}

export function directoryMutation(request: NextRequest, kind: DirectoryKind, id = '') {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin');
    const fields = [...directoryFields[kind]];
    if (id) fields.push('version');
    else if (kind === 'users') fields.push('password');
    if (id && kind === 'users') fields.push('birthDate');
    const input = await body(request, fields);
    return json(await saveDirectory(session.user!, kind, input, id));
  });
}

export function lessonMutation(request: NextRequest, id = '') {
  return execute(request, async () => {
    const session = id
      ? await sessionForRoles(request, 'admin')
      : await sessionForRoles(request, 'admin', 'dean');
    const fields = [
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
    ];
    if (id) fields.push('version');
    const input = await body(request, fields);
    return json(await saveLesson(session.user!, input, id));
  });
}

export function lessonArchive(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin');
    const input = await body(request, ['version']);
    return json(await archiveLesson(session.user!, id, input));
  });
}

export function gradeMutation(request: NextRequest, lessonId: string, studentId: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const input = await body(request, ['grade', 'status', 'version']);
    return json(await saveGrade(session.user!, lessonId, studentId, input));
  });
}

export function periodMarksMutation(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const input = await body(request, periodMarksFields);
    return json(await savePeriodMarks(session.user!, input));
  });
}

export function semesterJournalRead(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    const query = request.nextUrl.searchParams;
    const semester = Number(query.get('semester'));
    if (semester !== 1 && semester !== 2)
      throw new AuthError(422, 'INVALID_PERIOD_MARKS', 'Выберите первый или второй семестр.');
    return json(
      await getSemesterJournal(session.user!, {
        groupId: query.get('groupId') ?? '',
        subjectId: query.get('subjectId') ?? '',
        academicYear: Number(query.get('academicYear')),
        semester,
      }),
    );
  });
}

export function attendanceMutation(request: NextRequest, lessonId: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const input = await body(request, ['entries', 'version']);
    return json(await saveAttendance(session.user!, lessonId, input));
  });
}

export function reviewMutation(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const input = await body(request, ['action', 'grade', 'comment', 'version']);
    return json(await reviewSubmission(session.user!, id, input));
  });
}

export function assignmentMutation(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    const fields = [
      'title',
      'description',
      'steps',
      'type',
      'groupId',
      'subjectId',
      'teacherId',
      'dueAt',
      'lessonId',
    ];
    if (!isInstructorRole(session.user!.role))
      throw new AuthError(403, 'TEACHER_REQUIRED', 'Недостаточно прав.');
    if (request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
      const upload = await uploadedForm(request, ['file', ...fields]);
      const input: Record<string, unknown> = {};
      for (const [key, value] of upload.form) {
        if (key === 'file') continue;
        if (typeof value !== 'string')
          throw new AuthError(422, 'INVALID_BODY', 'Не удалось прочитать поля формы.');
        input[key] = value;
      }
      try {
        input.steps = JSON.parse(String(input.steps));
      } catch {
        throw new AuthError(422, 'INVALID_STEPS', 'Не удалось прочитать поля формы.');
      }
      return json(await saveAssignment(session.user!, input, upload.file));
    }
    return json(await saveAssignment(session.user!, await body(request, fields)));
  });
}

export function roomAvailability(request: NextRequest) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    const allowed = new Set(['date', 'slotId', 'groupId', 'buildingId', 'excludeLessonId']);
    const input: Record<string, string> = {};
    for (const [key, value] of request.nextUrl.searchParams) {
      if (!allowed.has(key) || key in input) {
        throw new AuthError(422, 'INVALID_QUERY', 'Некорректные параметры доступности аудиторий.');
      }
      input[key] = value;
    }
    return json(await getRoomAvailability(session.user!, input));
  });
}

type AcademicKind = 'teacher-subjects' | 'teacher-languages' | 'group-subjects';
const academicFields: Record<AcademicKind, string[]> = {
  'teacher-subjects': ['teacherId', 'subjectIds'],
  'teacher-languages': ['teacherId', 'languages'],
  'group-subjects': ['groupId', 'academicYear', 'semester', 'subjectIds'],
};

export function academicMutation(request: NextRequest, kind: AcademicKind) {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin');
    const input = await body(request, academicFields[kind]);
    return json(await saveAcademicConfig(session.user!, kind, input));
  });
}

export function learningFile(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await currentSession(request, true);
    const file = await readLearningFile(session.user!, id);
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': file.mimeType,
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'Content-Length': String(file.bytes.byteLength),
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
      },
    });
  });
}

async function uploadedForm(request: NextRequest, allowedFields: string[]) {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;'))
    throw new AuthError(415, 'FILE_REQUIRED', 'Выберите файл работы.');
  const limit = maxSubmissionBytes + 64 * 1024;
  if (Number(request.headers.get('content-length')) > limit)
    throw new AuthError(
      413,
      'FILE_TOO_LARGE',
      `Файл больше ${maxSubmissionBytes / (1024 * 1024)} МБ.`,
    );
  const reader = request.body?.getReader();
  if (!reader) throw new AuthError(422, 'FILE_REQUIRED', 'Выберите файл работы.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new AuthError(
          413,
          'FILE_TOO_LARGE',
          `Файл больше ${maxSubmissionBytes / (1024 * 1024)} МБ.`,
        );
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  let form: FormData;
  try {
    form = await new Response(Buffer.concat(chunks), {
      headers: { 'Content-Type': contentType },
    }).formData();
  } catch {
    throw new AuthError(422, 'INVALID_UPLOAD', 'Не удалось прочитать файл. Выберите его ещё раз.');
  }
  const file = form.get('file');
  const keys = Array.from(form.keys());
  if (
    keys.some((key) => !allowedFields.includes(key)) ||
    new Set(keys).size !== keys.length ||
    !file || typeof file === 'string' ||
    !file.size
  ) {
    throw new AuthError(422, 'FILE_REQUIRED', 'Выберите один непустой файл работы.');
  }
  return {
    form,
    file: {
      name: file.name,
      mimeType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    },
  };
}

export function submissionMutation(request: NextRequest, assignmentId: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    if (session.user!.role !== 'student')
      throw new AuthError(403, 'STUDENT_REQUIRED', 'Сдавать работу может только студент.');
    const upload = await uploadedForm(request, ['file']);
    return json(await saveSubmission(session.user!, assignmentId, upload.file));
  });
}

export function materialMutation(request: NextRequest) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    if (!isInstructorRole(session.user!.role))
      throw new AuthError(403, 'TEACHER_REQUIRED', 'Материалы публикует преподаватель предмета.');
    const upload = await uploadedForm(request, ['file', 'title', 'subjectId']);
    return json(
      await saveMaterial(
        session.user!,
        { title: upload.form.get('title'), subjectId: upload.form.get('subjectId') },
        upload.file,
      ),
    );
  });
}

export function materialDeletion(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await mutationSession(request, true);
    await body(request, []);
    return json(await deleteMaterial(session.user!, id));
  });
}

export function announcementMutation(request: NextRequest) {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin');
    const input = await body(request, ['title', 'body']);
    return json(await saveAnnouncement(session.user!, input));
  });
}

export function announcementDeletion(request: NextRequest, id: string) {
  return execute(request, async () => {
    const session = await sessionForRoles(request, 'admin');
    await body(request, []);
    return json(await deleteAnnouncement(session.user!, id));
  });
}

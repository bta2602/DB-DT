import { createHash, randomUUID } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { deanBuildingSql, deanGroupSql } from '../../database/university-directory.mjs';
import { AuthError } from './auth-store.mjs';
import { generateGeminiResponse } from './gemini-client.mjs';
import { lessonInterval, lessonPeriod } from './lesson-rules.mjs';
import {
  draftOptions,
  draftStrategies,
  scheduleDraftPlan,
  shiftDate,
  monday,
  dayMs,
} from './schedule-draft-plan.mjs';

const fail = (status, code, message) => {
  throw new AuthError(status, code, message);
};
const invalidRange = 'Выберите будущие даты одного семестра, дни недели и допустимый диапазон пар.';
const forbidden = () =>
  fail(403, 'SCHEDULE_SCOPE', 'Нет доступа к расписанию этой группы или корпуса.');
async function authorizedGroup(db, actor, opts) {
  const account = await db.prepare('SELECT role FROM auth_users WHERE id=?').get(actor.id);
  if (!account || !['admin', 'dean'].includes(account.role)) forbidden();
  const dean = account.role === 'dean';
  const [group, building] = await Promise.all([
    db
      .prepare(
        `SELECT id,name,language,program,intake_year FROM school_groups WHERE id=? ${dean ? 'AND id IN (' + deanGroupSql + ')' : ''}`,
      )
      .get(opts.groupId, ...(dean ? [actor.id] : [])),
    db
      .prepare(
        `SELECT id,name FROM school_buildings WHERE id=? ${dean ? 'AND id IN (' + deanBuildingSql + ')' : ''}`,
      )
      .get(opts.buildingId, ...(dean ? [actor.id] : [])),
  ]);
  if (!group || !building) forbidden();
  if (dean && lessonPeriod(opts.start).semester !== 1)
    fail(403, 'DEAN_FIRST_SEMESTER_ONLY', 'Декан может добавлять занятия только в первый семестр.');
  if (!group.language || !group.program || group.intake_year == null)
    fail(422, 'GROUP_NOT_READY', 'Для группы укажите специальность, язык и год поступления.');
  return group;
}
async function context(db, actor, opts) {
  const group = await authorizedGroup(db, actor, opts),
    term = lessonPeriod(opts.start);
  const from = lessonInterval(monday(opts.start), 'p1').startsAt;
  const until = lessonInterval(shiftDate(monday(opts.end), 7), 'p1').startsAt;
  const [plan, teachers, rooms, meetings] = await Promise.all([
    db
      .prepare(
        'SELECT s.id,s.name FROM school_group_subjects gs JOIN school_subjects s ON s.id=gs.subject_id WHERE gs.group_id=? AND gs.academic_year=? AND gs.semester=? ORDER BY s.id',
      )
      .all(group.id, term.academicYear, term.semester),
    db
      .prepare(
        `SELECT ta.subject_id AS subjectId,u.id,u.name FROM school_teaching_assignments ta JOIN auth_users u ON ta.teacher_id=u.id AND u.role IN ('teacher','dean')
      JOIN school_teacher_subjects ts ON ts.teacher_id=u.id AND ts.subject_id=ta.subject_id
      JOIN school_teacher_languages lang ON lang.teacher_id=u.id AND lang.language=?
      WHERE ta.group_id=? ORDER BY u.id`,
      )
      .all(group.language, group.id),
    db
      .prepare(
        `SELECT r.id,r.name,r.capacity,r.type FROM school_rooms r JOIN school_room_buildings rb ON rb.room_id=r.id
      WHERE rb.building_id=? AND r.capacity>=(SELECT COUNT(*) FROM auth_users WHERE role='student' AND group_id=?) ORDER BY r.id`,
      )
      .all(opts.buildingId, group.id),
    db
      .prepare(
        `SELECT l.id,l.group_id AS groupId,l.subject_id AS subjectId,l.teacher_id AS teacherId,l.kind,l.room_id AS roomId,
      rb.building_id AS buildingId,COALESCE(l.starts_at,p.starts_at) AS effectiveStart,l.ends_at AS endsAt
      FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
      LEFT JOIN school_room_buildings rb ON rb.room_id=COALESCE(l.room_id,p.room_id)
      WHERE l.archived_at IS NULL AND l.status='scheduled' AND (l.practice_id IS NULL OR (p.archived_at IS NULL AND p.status='scheduled'))
      AND COALESCE(l.starts_at,p.starts_at)<? AND COALESCE(l.ends_at,p.ends_at)>?
      AND (l.group_id=? OR rb.building_id=? OR l.teacher_id IN (SELECT teacher_id FROM school_teaching_assignments WHERE group_id=?))
      ORDER BY l.id`,
      )
      .all(until, from, group.id, opts.buildingId, group.id),
  ]);
  if (!plan.length)
    fail(422, 'NO_CURRICULUM', 'Для этой группы в выбранном семестре ещё нет учебного плана.');
  const weeks = 1 + (Date.parse(monday(opts.end)) - Date.parse(monday(opts.start))) / (7 * dayMs);
  if (weeks * plan.length * 3 > 1000)
    fail(422, 'PLAN_TOO_LARGE', 'Сократите период. За один раз можно рассчитать до 1000 занятий.');
  return {
    group,
    rooms,
    meetings,
    subjects: plan.map((s) => ({ ...s, teachers: teachers.filter((t) => t.subjectId === s.id) })),
  };
}
function signature(rows) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        rows.map((r) => [
          r.kind,
          r.date,
          r.slotId,
          r.subjectId,
          r.teacherId,
          r.roomId,
          r.practiceId,
          r.practiceKey,
        ]),
      ),
    )
    .digest('hex');
}
export async function previewScheduleDraft(
  actor,
  input,
  { now = Date.now(), key = process.env.GEMINI_API_KEY, generate = generateGeminiResponse } = {},
) {
  let opts;
  try {
    opts = draftOptions(input, now);
  } catch {
    fail(422, 'INVALID_SCHEDULE_PERIOD', invalidRange);
  }
  const db = await getDatabase(),
    ctx = await context(db, actor, opts);
  const variants = draftStrategies.map((strategy) => scheduleDraftPlan(ctx, opts, strategy, now));
  const minMissing = Math.min(...variants.map((v) => v.skips.length));
  const eligible = draftStrategies.filter((_, i) => variants[i].skips.length === minMissing);
  let strategy = eligible.includes(opts.goal) ? opts.goal : eligible[0],
    source = 'algorithm';
  if (key?.trim() && variants.some((v) => v.rows.length)) {
    const result = await generate(
      key.trim(),
      'Choose one feasible university timetable. Prefer more completed lessons, then the requested priority. Balanced means a lower daily peak, compact means fewer gaps and days, early means earlier classes. Break ties in favour of the requested strategy. Return only one of the supplied strategy identifiers as plain text.',
      [
        {
          role: 'user',
          text: JSON.stringify({
            priority: opts.goal,
            candidates: eligible.map((s) => ({
              strategy: s,
              ...variants[draftStrategies.indexOf(s)].metrics,
            })),
          }),
        },
      ],
    );
    const suggestion = result.text?.trim().replace(/^[\x22\x27]|[\x22\x27]$/g, '');
    if (eligible.includes(suggestion)) {
      strategy = suggestion;
      source = 'gemini';
    }
  }
  const variant = variants[draftStrategies.indexOf(strategy)],
    expires = now + 20 * 60_000;
  const draftId = variant.rows.length ? randomUUID() : null;
  if (draftId) {
    await runTransaction(async (tx) => {
      await authorizedGroup(tx, actor, opts);
      await tx
        .prepare('DELETE FROM school_schedule_drafts WHERE expires_at<?')
        .run(Date.now() - dayMs);
      await tx
        .prepare(
          'INSERT INTO school_schedule_drafts(id,actor_id,options_json,strategy,plan_hash,expires_at) VALUES(?,?,?,?,?,?)',
        )
        .run(draftId, actor.id, JSON.stringify(opts), strategy, signature(variant.rows), expires);
    });
  }
  return { draftId, expires, source, strategy, ...variant };
}
export async function confirmScheduleDraft(actor, id, { now = Date.now() } = {}) {
  return runTransaction(async (db) => {
    const draft = await db
      .prepare('SELECT * FROM school_schedule_drafts WHERE id=? AND actor_id=?')
      .get(id, actor.id);
    if (!draft) fail(404, 'DRAFT_MISSING', 'Черновик расписания не найден.');
    const opts = JSON.parse(draft.options_json);
    await authorizedGroup(db, actor, opts);
    if (draft.committed_count != null)
      return { count: Number(draft.committed_count), repeated: true };
    if (Number(draft.expires_at) <= now)
      fail(409, 'DRAFT_EXPIRED', 'Срок черновика истёк. Сформируйте новый вариант.');
    const ctx = await context(db, actor, opts),
      variant = scheduleDraftPlan(ctx, opts, draft.strategy, now);
    if (!variant.rows.length || signature(variant.rows) !== draft.plan_hash)
      fail(409, 'DRAFT_CHANGED', 'Доступность занятий изменилась. Сформируйте новый вариант.');
    const term = lessonPeriod(opts.start);
    const storedTerm = !!(await db
      .prepare("SELECT 1 FROM studyhub_settings WHERE key='academic_data_v1'")
      .get());
    const ids = new Map(variant.rows.map((row) => [row.key, randomUUID()]));
    // Insert all practices before their independent work. Shared transactions serialize
    // this batch with ordinary lesson writes and roll it back in full on any conflict.
    for (const cluster of [
      variant.rows.filter((r) => r.kind !== 'srsp'),
      variant.rows.filter((r) => r.kind === 'srsp'),
    ]) {
      for (let i = 0; i < cluster.length; i += 35) {
        const batch = cluster.slice(i, i + 35);
        const values = batch.map((row) => {
          const interval = row.slotId ? lessonInterval(row.date, row.slotId) : null;
          return [
            ids.get(row.key),
            row.subjectId,
            opts.groupId,
            row.teacherId,
            row.roomId,
            interval?.startsAt ?? null,
            interval?.endsAt ?? null,
            row.kind,
            'scheduled',
            row.slotId,
            row.practiceId || ids.get(row.practiceKey) || null,
            ...(storedTerm ? [term.academicYear, term.semester] : []),
          ];
        });
        await db
          .prepare(
            `INSERT INTO school_lessons(id,subject_id,group_id,teacher_id,room_id,starts_at,ends_at,kind,status,slot_id,practice_id${storedTerm ? ',academic_year,semester' : ''})
          VALUES ${values.map((row) => '(' + row.map(() => '?').join(',') + ')').join(',')}`,
          )
          .run(...values.flat());
      }
    }
    await db
      .prepare('UPDATE school_schedule_drafts SET committed_count=? WHERE id=?')
      .run(variant.rows.length, id);
    return { count: variant.rows.length, repeated: false };
  });
}

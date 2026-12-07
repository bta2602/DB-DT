import { createHash, randomUUID } from 'node:crypto';
import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { deanBuildingSql, deanGroupSql } from '../../database/university-directory.mjs';
import { AuthError } from './auth-store.mjs';
import { generateGeminiResponse } from './gemini-client.mjs';
import { semesterCalendar, semesterCalendarKey } from './semester-journal.mjs';
import { groupCalendarKey } from './term-calendar.mjs';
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
async function authorizedGroups(db, actor, opts) {
  const account = await db.prepare('SELECT role FROM auth_users WHERE id=?').get(actor.id);
  if (!account || !['admin', 'dean'].includes(account.role)) forbidden();
  const dean = account.role === 'dean';
  const schoolScope = opts.scope === 'school';
  const groups = await db
    .prepare(
      `SELECT g.id, g.name, g.program, g.language, g.intake_year, g.admission_track,
    fb.building_id AS homeBuilding, (SELECT COUNT(*) FROM auth_users u WHERE u.role='student' AND u.group_id=g.id) AS size
    FROM school_groups g LEFT JOIN school_programs p ON p.code=g.program
    LEFT JOIN school_faculty_buildings fb ON fb.faculty_id=p.faculty_id
    WHERE ${schoolScope ? 'p.faculty_id=?' : 'g.id=?'} ${dean ? 'AND g.id IN (' + deanGroupSql + ')' : ''}
    ORDER BY g.id`,
    )
    .all(schoolScope ? opts.schoolId : opts.groupId, ...(dean ? [actor.id] : []));
  if (!groups.length) forbidden();
  if (opts.buildingId) {
    // Validate old single-group clients and saved drafts against the previous building permission.
    const permitted = await db
      .prepare(
        `SELECT id FROM school_buildings WHERE id=? ${dean ? 'AND id IN (' + deanBuildingSql + ')' : ''}`,
      )
      .get(opts.buildingId, ...(dean ? [actor.id] : []));
    if (!permitted) forbidden();
  }
  if (groups.some((g) => !g.language || !g.program || g.intake_year == null))
    fail(422, 'GROUP_NOT_READY', 'Для группы укажите специальность, язык и год поступления.');
  return groups;
}

function subjectBuilding(subject, home) {
  const name = subject.name.toLowerCase();
  if (
    /физкультур|физическ\S* (?:культур|воспит)|дене (?:шынықтыру|тәрбиесі)|physical (?:education|training)/.test(
      name,
    )
  )
    return 'aiu-building-2';
  if (/баз[а-я]* данных|деректер (?:база|қор)|дерекқор|\bdatabase(?:s)?\b/.test(name))
    return 'aiu-building-7';
  return home;
}

const markers = (ids) => ids.map(() => '?').join(',');
function grouped(items, key) {
  const result = new Map();
  for (const item of items) {
    const id = key(item);
    if (!result.has(id)) result.set(id, []);
    result.get(id).push(item);
  }
  return result;
}
async function context(db, actor, opts) {
  const groups = await authorizedGroups(db, actor, opts);
  const groupIds = groups.map((g) => g.id),
    inGroups = markers(groupIds);
  const [plans, teachers, allRooms, calendar] = await Promise.all([
    db
      .prepare(
        `SELECT gs.group_id AS groupId,s.id,s.name,sb.building_id AS buildingId FROM school_group_subjects gs
      JOIN school_subjects s ON s.id=gs.subject_id
      LEFT JOIN school_subject_buildings sb ON sb.subject_id=s.id WHERE gs.group_id IN (${inGroups}) AND gs.academic_year=? AND gs.semester=?
      ORDER BY gs.group_id,s.id`,
      )
      .all(...groupIds, opts.academicYear, opts.semester),
    db
      .prepare(
        `WITH teacher_schools AS (
          SELECT DISTINCT ta.teacher_id,owner.faculty_id FROM school_teaching_assignments ta
          JOIN school_groups member ON member.id=ta.group_id JOIN school_programs owner ON owner.code=member.program
          UNION SELECT dean_id,id FROM school_faculties WHERE dean_id IS NOT NULL
        )
        SELECT gs.group_id AS groupId,gs.subject_id AS subjectId,u.id,u.name,
          CASE WHEN assigned.teacher_id IS NULL THEN 0 ELSE 1 END AS assigned
        FROM school_group_subjects gs JOIN school_groups g ON g.id=gs.group_id
        LEFT JOIN school_programs p ON p.code=g.program
        JOIN school_teacher_subjects ts ON ts.subject_id=gs.subject_id
        JOIN auth_users u ON u.id=ts.teacher_id AND u.role IN ('teacher','dean')
        JOIN school_teacher_languages lang ON lang.teacher_id=u.id AND lang.language=g.language
        LEFT JOIN school_teaching_assignments assigned ON assigned.teacher_id=u.id
          AND assigned.subject_id=gs.subject_id AND assigned.group_id=g.id
        WHERE gs.group_id IN (${inGroups}) AND gs.academic_year=? AND gs.semester=?
        AND (assigned.teacher_id IS NOT NULL
          OR EXISTS (SELECT 1 FROM teacher_schools own WHERE own.teacher_id=u.id AND own.faculty_id=p.faculty_id)
          OR NOT EXISTS (SELECT 1 FROM teacher_schools member WHERE member.teacher_id=u.id))
        ORDER BY u.id`,
      )
      .all(...groupIds, opts.academicYear, opts.semester),
    db
      .prepare(
        `SELECT r.id,r.name,r.capacity,r.type,rb.building_id AS buildingId,b.name AS building
      FROM school_rooms r JOIN school_room_buildings rb ON rb.room_id=r.id JOIN school_buildings b ON b.id=rb.building_id ORDER BY r.id`,
      )
      .all(),
    db
      .prepare('SELECT key,value FROM studyhub_settings WHERE key=? OR key LIKE ?')
      .all(semesterCalendarKey(opts), semesterCalendarKey(opts) + ':course:%'),
  ]);
  if (!plans.length)
    fail(422, 'NO_CURRICULUM', 'В выбранном семестре для этих групп нет учебного плана.');
  const ids = new Set(plans.map((p) => p.id));
  if (opts.subjectIds.some((id) => !ids.has(id)))
    fail(422, 'INVALID_SUBJECT', 'Предмет отсутствует в учебном плане выбранных групп и семестра.');
  const selected = new Set(opts.subjectIds);
  const coursesByGroup = grouped(
    plans.filter((p) => !selected.size || selected.has(p.id)),
    (p) => p.groupId,
  );
  const teachersByCourse = grouped(teachers, (t) => JSON.stringify([t.groupId, t.subjectId]));
  const roomsByBuilding = grouped(allRooms, (r) => r.buildingId);
  const neededBuildings = new Set(),
    neededTeachers = new Set();
  for (const g of groups) {
    g.subjects = (coursesByGroup.get(g.id) ?? []).map((s) => {
      const specialBuilding = subjectBuilding(s, null);
      const buildingId = s.buildingId ?? specialBuilding ?? g.homeBuilding ?? opts.buildingId;
      if (buildingId) neededBuildings.add(buildingId);
      const candidates = teachersByCourse.get(JSON.stringify([g.id, s.id])) ?? [];
      const assigned = candidates.filter((t) => t.assigned);
      const eligible = assigned.length ? assigned : candidates;
      for (const t of eligible) neededTeachers.add(t.id);
      const rooms = (roomsByBuilding.get(buildingId) ?? []).filter(
        (r) => r.capacity >= Number(g.size),
      );
      const isSport = specialBuilding === 'aiu-building-2';
      const isDb = specialBuilding === 'aiu-building-7';
      const priority = (room, kind) => {
        if (kind === 'practice' && isSport && /спорт|gym|sport/i.test(room.name)) return 2;
        if (kind === 'practice' && isDb && room.type === 'computer') return 2;
        return Number(room.type === (kind === 'lecture' ? 'lecture' : 'ordinary'));
      };
      const roomOrder = (kind) =>
        [...rooms].sort(
          (a, b) =>
            priority(b, kind) - priority(a, kind) ||
            a.capacity - b.capacity ||
            a.id.localeCompare(b.id),
        );
      return {
        ...s,
        buildingId,
        teachers: eligible,
        rooms: { lecture: roomOrder('lecture'), practice: roomOrder('practice') },
      };
    });
  }
  const settings = new Map(calendar.map((entry) => [entry.key, entry.value]));
  for (const group of groups) {
    const saved =
      settings.get(groupCalendarKey(opts, group)) ?? settings.get(semesterCalendarKey(opts));
    if (opts.useCalendar || (saved && JSON.parse(saved).enforceTeachingDays))
      group.calendar = semesterCalendar(opts, saved);
  }
  const windows = groups.flatMap((g) => g.calendar?.weeks ?? []);
  const weeks = windows.length
    ? windows.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    : null;
  const start = weeks && weeks[0].start > opts.start ? weeks[0].start : opts.start;
  const end = weeks && weeks.at(-1).end < opts.end ? weeks.at(-1).end : opts.end;
  if (end < start)
    fail(422, 'NO_TEACHING_WEEKS', 'В выбранном периоде нет предстоящих учебных недель.');
  const selectors = [`l.group_id IN (${inGroups})`],
    args = [...groupIds];
  for (const [column, values] of [
    ['rb.building_id', neededBuildings],
    ['l.teacher_id', neededTeachers],
  ]) {
    if (!values.size) continue;
    selectors.push(`${column} IN (${markers([...values])})`);
    args.push(...values);
  }
  const from = new Date(monday(start) + 'T00:00:00+05:00').toISOString(),
    until = new Date(shiftDate(monday(end), 7) + 'T00:00:00+05:00').toISOString();
  const meetings = await db
    .prepare(
      `SELECT l.id,l.group_id AS groupId,l.subject_id AS subjectId,l.teacher_id AS teacherId,
    l.kind,l.room_id AS roomId, rb.building_id AS buildingId,COALESCE(l.starts_at,p.starts_at) AS effectiveStart,COALESCE(l.ends_at,p.ends_at) AS endsAt
    FROM school_lessons l LEFT JOIN school_lessons p ON p.id=l.practice_id
    LEFT JOIN school_room_buildings rb ON rb.room_id=COALESCE(l.room_id,p.room_id)
    WHERE l.archived_at IS NULL AND l.status='scheduled' AND (l.practice_id IS NULL OR (p.archived_at IS NULL AND p.status='scheduled'))
    AND COALESCE(l.starts_at,p.starts_at)<? AND COALESCE(l.ends_at,p.ends_at)>? AND (${selectors.join(' OR ')})
    ORDER BY l.id`,
    )
    .all(until, from, ...args);
  return { groups, meetings, weeks };
}
function signature(rows) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        rows.map((r) => [
          r.groupId,
          r.buildingId,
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
      await authorizedGroups(tx, actor, opts);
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
  const groupSummary = ctx.groups.map((g) => ({
    groupId: g.id,
    group: g.name,
    planned: 0,
    skipped: 0,
  }));
  const byId = new Map(groupSummary.map((g) => [g.groupId, g]));
  for (const row of variant.rows) byId.get(row.groupId).planned++;
  for (const skip of variant.skips) byId.get(skip.groupId).skipped++;
  return {
    draftId,
    expires,
    source,
    strategy,
    ...variant,
    groupSummary,
    totalRows: variant.rows.length,
    totalSkips: variant.skips.length,
    rows: variant.rows.slice(0, 400),
    skips: variant.skips.slice(0, 200),
  };
}
export async function confirmScheduleDraft(actor, id, { now = Date.now() } = {}) {
  return runTransaction(async (db) => {
    const draft = await db
      .prepare('SELECT * FROM school_schedule_drafts WHERE id=? AND actor_id=?')
      .get(id, actor.id);
    if (!draft) fail(404, 'DRAFT_MISSING', 'Черновик расписания не найден.');
    const stored = JSON.parse(draft.options_json);
    const opts = stored.scope
      ? stored
      : draftOptions(stored, Date.parse(stored.start + 'T00:00:00+05:00'));
    if (draft.committed_count != null) {
      await authorizedGroups(db, actor, opts);
      return { count: Number(draft.committed_count), repeated: true };
    }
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
    // A newly matched qualified instructor needs the same journal access as an
    // explicitly assigned one. Grant it only for groups and subjects actually published.
    const uniqueAssignments = new Map();
    for (const row of variant.rows) {
      const assignment = [row.teacherId, row.groupId, row.subjectId];
      uniqueAssignments.set(JSON.stringify(assignment), assignment);
    }
    const assignments = [...uniqueAssignments.values()];
    for (let n = 0; n < assignments.length; n += 240) {
      const batch = assignments.slice(n, n + 240);
      await db
        .prepare(
          `INSERT INTO school_teaching_assignments (teacher_id,group_id,subject_id)
        VALUES ${batch.map(() => '(?,?,?)').join(',')} ON CONFLICT DO NOTHING`,
        )
        .run(...batch.flat());
    }
    // Insert all practices before their independent work. Shared transactions serialize
    // this batch with ordinary lesson writes and roll it back in full on any conflict.
    const batchSize = db.dialect === 'postgres' ? 500 : 70;
    for (const cluster of [
      variant.rows.filter((r) => r.kind !== 'srsp'),
      variant.rows.filter((r) => r.kind === 'srsp'),
    ]) {
      for (let i = 0; i < cluster.length; i += batchSize) {
        const batch = cluster.slice(i, i + batchSize);
        const values = batch.map((row) => {
          const interval = row.slotId ? lessonInterval(row.date, row.slotId) : null;
          return [
            ids.get(row.key),
            row.subjectId,
            row.groupId,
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

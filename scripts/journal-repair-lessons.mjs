import { createHash } from 'node:crypto';
import { campusDate, lessonInterval, lessonSlots } from '../lib/studyhub/lesson-rules.mjs';
import { groupCalendarKey } from '../lib/studyhub/term-calendar.mjs';
const period = { academicYear: 2026, semester: 1 };
const key = (l) => l.group_id + '/' + l.subject_id + '/' + l.kind;
const dayAfter = (d) => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const idFor = (key) => 'jr26-' + createHash('sha256').update(key).digest('hex').slice(0, 24);
export async function repairLessons(db, { planOnly = false } = {}) {
  const get = async (sql) => (await db.query(sql)).rows;
  const settings = new Map(
    (await get("SELECT key,value FROM studyhub_settings WHERE key LIKE 'calendar:2026:1%'")).map(
      (r) => [r.key, r.value],
    ),
  );
  const groups = await get('SELECT * FROM school_groups');
  const calendars = new Map(
    groups.map((g) => [
      g.id,
      JSON.parse(settings.get(groupCalendarKey(period, g)) || settings.get('calendar:2026:1')),
    ]),
  );
  const plans = await get(
    'SELECT * FROM school_group_subjects WHERE academic_year=2026 AND semester=1 ORDER BY group_id,subject_id',
  );
  const lessons = [];
  let last = '';
  while (true) {
    const page = (
      await db.query(
        "SELECT * FROM school_lessons WHERE academic_year=2026 AND semester=1 AND archived_at IS NULL AND status='scheduled' AND id>$1 ORDER BY id LIMIT 1000",
        [last],
      )
    ).rows;
    lessons.push(...page);
    if (page.length < 1000) break;
    last = page.at(-1).id;
  }
  const rooms = await get(
    'SELECT r.*,rb.building_id FROM school_rooms r JOIN school_room_buildings rb ON rb.room_id=r.id',
  );
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const weekOf = (l) =>
    calendars
      .get(l.group_id)
      .weeks.findIndex(
        (w) =>
          w.start <= campusDate(l.starts_at || byId.get(l.practice_id)?.starts_at) &&
          w.end >= campusDate(l.starts_at || byId.get(l.practice_id)?.starts_at),
      ) + 1;
  const buckets = new Map(),
    teachers = new Map();
  for (const l of lessons) {
    const k = key(l);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(l);
    teachers.set(l.group_id + '/' + l.subject_id, l.teacher_id);
  }
  const canonical = new Map(),
    surplus = [],
    missing = [];
  for (const p of plans)
    for (const kind of ['lecture', 'practice', 'srsp']) {
      const k = key({ ...p, kind }),
        available = buckets.get(k) || [],
        extras = [];
      for (let week = 1; week <= 14; week++) {
        const rows = available.filter((l) => weekOf(l) === week);
        if (rows.length) canonical.set(k + '/' + week, rows[0]);
        if (rows.length > 1) extras.push(...rows.slice(1));
      }
      for (let week = 1; week <= 14; week++)
        if (!canonical.has(k + '/' + week)) {
          const reused = extras.shift();
          const template =
            available[0] ||
            lessons.find((l) => l.group_id === p.group_id && l.subject_id === p.subject_id);
          if (!template) throw Error('No course template ' + k);
          const row = reused
            ? { ...reused }
            : {
                ...template,
                id: idFor(k + '/' + week),
                kind,
                practice_id: null,
                version: 1,
                attendance_version: 1,
                note: '',
                starts_at: null,
                ends_at: null,
              };
          row.targetWeek = week;
          row.isNew = !reused;
          canonical.set(k + '/' + week, row);
          missing.push(row);
        }
      surplus.push(...extras.map((l) => ({ ...l, keeper: canonical.get(k + '/' + weekOf(l)).id })));
    }
  const moving = new Set([...missing, ...surplus].map((r) => r.id)),
    occupied = new Map();
  const add = (l) => {
    const d = campusDate(l.starts_at);
    if (!occupied.has(d)) occupied.set(d, []);
    occupied.get(d).push(l);
  };
  for (const l of lessons) if (l.kind !== 'srsp' && !moving.has(l.id)) add(l);
  const changes = [];
  for (const l of missing
    .filter((l) => l.kind !== 'srsp')
    .sort((a, b) => a.targetWeek - b.targetWeek || a.group_id.localeCompare(b.group_id))) {
    const c = calendars.get(l.group_id),
      w = c.weeks[l.targetWeek - 1];
    const preferred =
      roomById.get(l.room_id) ||
      roomById.get(
        lessons.find((x) => x.group_id === l.group_id && x.subject_id === l.subject_id && x.room_id)
          ?.room_id,
      );
    if (!preferred) throw Error('No course room ' + l.id);
    const candidates = rooms.filter(
      (r) =>
        r.building_id === preferred.building_id &&
        r.type === preferred.type &&
        r.capacity >= preferred.capacity,
    );
    candidates.sort((a, b) => Number(b.id === preferred.id) - Number(a.id === preferred.id));
    let choice;
    for (let d = w.start; d <= w.end && !choice; d = dayAfter(d)) {
      if (new Date(d).getUTCDay() === 0 || (c.daysOff || []).includes(d)) continue;
      for (let slot = 1; slot <= lessonSlots.length && !choice; slot++) {
        const same = occupied.get(d) || [];
        if (
          same.some(
            (o) =>
              (o.group_id === l.group_id || o.teacher_id === l.teacher_id) &&
              (o.slot_id === 'p' + slot ||
                (roomById.get(o.room_id)?.building_id !== preferred.building_id &&
                  Math.abs(Number(o.slot_id.slice(1)) - slot) < 3)),
          )
        )
          continue;
        const room = candidates.find(
          (r) => !same.some((o) => o.room_id === r.id && o.slot_id === 'p' + slot),
        );
        if (room) choice = { ...lessonInterval(d, 'p' + slot), room };
      }
    }
    if (!choice)
      throw Error(
        'No conflict-free slot for ' +
          l.group_id +
          '/' +
          l.subject_id +
          '/' +
          l.kind +
          '/week' +
          l.targetWeek,
      );
    Object.assign(l, {
      starts_at: choice.startsAt,
      ends_at: choice.endsAt,
      slot_id: choice.slotId,
      room_id: choice.room.id,
      practice_id: null,
    });
    add(l);
    changes.push(l);
  }
  // Every SRSP follows its canonical practice, including practices moved into an empty week.
  for (const [cell, l] of canonical)
    if (l.kind === 'srsp') {
      const p = canonical.get(cell.replace('/srsp/', '/practice/'));
      if (!p) throw Error('Missing practice ' + cell);
      if (l.practice_id !== p.id || l.isNew) {
        Object.assign(l, {
          practice_id: p.id,
          starts_at: null,
          ends_at: null,
          slot_id: null,
          room_id: null,
        });
        changes.push(l);
      }
    }
  const report = {
    plannedCells: canonical.size,
    newLessons: changes.filter((l) => l.isNew).length,
    changedExisting: changes.filter((l) => !l.isNew).length,
    mergedDuplicates: surplus.length,
  };
  if (planOnly) return report;
  // Merge repeated controls in the same weekly cell. All work and files retain their IDs.
  await db.query('DROP INDEX IF EXISTS school_assignments_lesson');
  await db.query('CREATE INDEX school_assignments_lesson ON school_assignments(lesson_id)');
  await db.query(
    `CREATE TEMP TABLE repair_merged(id text PRIMARY KEY, keeper text) ON COMMIT DROP`,
  );
  await db.query(
    `INSERT INTO repair_merged SELECT id,keeper FROM jsonb_to_recordset($1::jsonb) x(id text,keeper text)`,
    [JSON.stringify(surplus)],
  );
  await db.query(`CREATE TEMP TABLE repair_assignment_cells ON COMMIT DROP AS
    SELECT DISTINCT coalesce(m.keeper,a.lesson_id) lesson_id FROM school_assignments a
    LEFT JOIN repair_merged m ON m.id=a.lesson_id`);
  await db.query('CREATE UNIQUE INDEX ON repair_assignment_cells(lesson_id)');
  await db.query(`CREATE TEMP TABLE repair_transferred_marks ON COMMIT DROP AS
    SELECT coalesce(m.keeper,g.lesson_id) lesson_id,g.student_id,round(avg(g.grade))::int grade
    FROM school_grades g LEFT JOIN repair_merged m ON m.id=g.lesson_id
    JOIN repair_assignment_cells a ON a.lesson_id=coalesce(m.keeper,g.lesson_id)
    WHERE g.status='graded' GROUP BY 1,2`);
  await db.query(`DELETE FROM school_grades g USING repair_assignment_cells a
    WHERE g.lesson_id=a.lesson_id AND g.status IN ('graded','not_required')`);
  await db.query(`INSERT INTO school_grades(lesson_id,student_id,grade,status,version)
    SELECT m.keeper,g.student_id,g.grade,g.status,g.version FROM school_grades g JOIN repair_merged m ON m.id=g.lesson_id
    WHERE g.status NOT IN ('graded','not_required') OR NOT EXISTS
      (SELECT 1 FROM repair_assignment_cells a WHERE a.lesson_id=m.keeper)
    ON CONFLICT(lesson_id,student_id) DO UPDATE SET
    grade=CASE WHEN school_grades.status='graded' AND excluded.status='graded' THEN round((school_grades.grade+excluded.grade)::numeric/2)::int
      WHEN excluded.status='graded' THEN excluded.grade ELSE school_grades.grade END,
    status=CASE WHEN excluded.status='graded' OR school_grades.status='unmarked' THEN excluded.status ELSE school_grades.status END,
    version=school_grades.version+1`);
  await db.query(
    `INSERT INTO school_attendance SELECT m.keeper,a.student_id,a.status FROM school_attendance a JOIN repair_merged m ON m.id=a.lesson_id ON CONFLICT DO NOTHING`,
  );
  await db.query(
    `UPDATE school_assignments a SET lesson_id=m.keeper,version=a.version+1 FROM repair_merged m WHERE a.lesson_id=m.id`,
  );
  await db.query(
    `UPDATE school_lessons l SET practice_id=m.keeper,version=l.version+1 FROM repair_merged m WHERE l.practice_id=m.id`,
  );
  await db.query(`DELETE FROM school_grades g USING repair_merged m WHERE g.lesson_id=m.id`);
  await db.query(`DELETE FROM school_attendance a USING repair_merged m WHERE a.lesson_id=m.id`);
  await db.query(`DELETE FROM school_lessons l USING repair_merged m WHERE l.id=m.id`);
  // Release old slots together before placing the already checked replacements.
  // Otherwise row-level overlap checks can see a slot awaiting its own move.
  await db.query(`UPDATE school_lessons SET status='cancelled' WHERE id=ANY($1::text[])`, [
    changes.filter((l) => !l.isNew && l.kind !== 'srsp').map((l) => l.id),
  ]);
  for (let start = 0; start < changes.length; start += 500) {
    const chunk = changes.slice(start, start + 500);
    await db.query(
      `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,
     version,attendance_version,practice_id,slot_id,academic_year,semester,archived_at)
     SELECT id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,'scheduled',note,version,attendance_version,practice_id,slot_id,2026,1,NULL
     FROM jsonb_to_recordset($1::jsonb) AS x(id text,group_id text,subject_id text,teacher_id text,room_id text,
       starts_at text,ends_at text,kind text,note text,version int,attendance_version int,practice_id text,slot_id text)
     ON CONFLICT(id) DO UPDATE SET starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,room_id=EXCLUDED.room_id,
       slot_id=EXCLUDED.slot_id,practice_id=EXCLUDED.practice_id,status='scheduled',version=school_lessons.version+1`,
      [JSON.stringify(chunk)],
    );
  }
  return report;
}

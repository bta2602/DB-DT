import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';
import {
  assignSpringSpecialisms,
  springModules,
} from '../database/seeds/experiment-spring-curriculum.mjs';

const mode = process.argv[2];
assert(
  process.argv.length === 3 && ['--check', '--apply'].includes(mode),
  'Choose --check or --apply',
);
const url = new URL(process.env.DATABASE_URL);
assert(
  url.pathname === '/studyhub_experiment' && url.hostname.endsWith('.neon.tech'),
  'Unexpected target',
);
url.searchParams.set('sslmode', 'verify-full');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const change = async (sql, args = []) => (await db.query(sql, args)).rowCount;
const marker = 'demo-spring-curriculum-2026-v1';
const idFor = (name) =>
  'aiu-spring-' + createHash('sha256').update(name).digest('hex').slice(0, 20);
const seedGroups = "g.id ~ '^(g26-|aiu-group-|x[12]-aiu-group-)'";

async function setPlans() {
  const groups = await rows(`SELECT g.id,g.program,g.course,g.admission_track FROM school_groups g
    WHERE ${seedGroups} AND EXISTS(SELECT FROM school_group_subjects gs WHERE gs.group_id=g.id AND gs.semester=1 AND gs.academic_year=2026) ORDER BY g.id`);
  assert(groups.length, 'No experimental cohorts');
  const specs = groups.flatMap((g) =>
    springModules(g.program, g.course, g.admission_track).map((m) => ({
      gid: g.id,
      title: m.name,
      anchor: m.anchor,
      new_id: idFor(m.name),
    })),
  );
  await db.query(
    `CREATE TEMP TABLE spring_specs ON COMMIT DROP AS SELECT x.*, NULL::text subject_id FROM
    jsonb_to_recordset($1::jsonb) x(gid text,title text,anchor text,new_id text)`,
    [JSON.stringify(specs)],
  );
  const [{ applied }] = await rows(
    'SELECT EXISTS(SELECT FROM studyhub_settings WHERE key=$1) applied',
    [marker],
  );
  const result = {
    streams: groups.length,
    newSubjects: 0,
    qualifications: 0,
    added: 0,
    removed: 0,
    assignments: 0,
  };
  if (!applied) {
    const [future] =
      await rows(`SELECT EXISTS(SELECT FROM school_lessons l JOIN spring_specs x ON x.gid=l.group_id
      WHERE l.academic_year=2026 AND l.semester=2 LIMIT 1) scheduled,
      EXISTS(SELECT FROM school_period_marks m JOIN spring_specs x ON x.gid=m.group_id WHERE m.academic_year=2026 AND m.semester=2) graded,
      EXISTS(SELECT FROM school_assignments a JOIN spring_specs x ON x.gid=a.group_id WHERE left(a.due_at,10) BETWEEN '2027-01-01' AND '2027-08-31') assigned`);
    assert(
      !future.scheduled && !future.graded && !future.assigned,
      'Spring records already published; review changes before altering the plan',
    );
    result.newSubjects = await change(`INSERT INTO school_subjects(id,name,name_key)
      SELECT DISTINCT x.new_id,x.title,lower(x.title) FROM spring_specs x
      WHERE NOT EXISTS (SELECT FROM school_subjects s WHERE s.name_key=lower(x.title))
      ON CONFLICT(name_key) DO NOTHING`);
  }
  await db.query(
    'UPDATE spring_specs x SET subject_id=s.id FROM school_subjects s WHERE s.name_key=lower(x.title)',
  );
  if (!applied) {
    result.added =
      await change(`INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester)
      SELECT gid,subject_id,2026,2 FROM spring_specs ON CONFLICT DO NOTHING`);
    // The original spring seed copied autumn wholesale. Only remove such copies.
    result.removed =
      await change(`DELETE FROM school_group_subjects spring USING school_group_subjects fall
      WHERE fall.semester=1 AND spring.semester=2 AND spring.academic_year=2026 AND fall.academic_year=spring.academic_year
      AND spring.group_id=fall.group_id AND spring.subject_id=fall.subject_id
      AND EXISTS(SELECT FROM spring_specs x WHERE x.gid=spring.group_id)
      AND NOT EXISTS(SELECT FROM spring_specs x WHERE x.gid=spring.group_id AND x.subject_id=spring.subject_id)`);
    await db.query(`INSERT INTO school_subject_buildings(subject_id,building_id)
      SELECT DISTINCT x.subject_id,sb.building_id FROM spring_specs x
      JOIN school_subjects a ON a.name_key=lower(x.anchor) JOIN school_subject_buildings sb ON sb.subject_id=a.id
      WHERE x.subject_id=x.new_id ON CONFLICT(subject_id) DO NOTHING`);
    const needs = await rows(`SELECT DISTINCT x.subject_id,g.program,g.language,x.anchor
      FROM spring_specs x JOIN school_groups g ON g.id=x.gid WHERE x.subject_id=x.new_id
      ORDER BY x.subject_id,g.program,g.language`);
    const currentStaff =
      await rows(`SELECT DISTINCT ta.teacher_id,permitted.code program,s.name,lang.language,
      (SELECT count(*)::int FROM school_teacher_subjects all_q WHERE all_q.teacher_id=ta.teacher_id) subject_count
      FROM school_teaching_assignments ta JOIN school_groups g ON g.id=ta.group_id
      JOIN school_programs home ON home.code=g.program JOIN school_programs permitted ON permitted.faculty_id=home.faculty_id
      JOIN auth_users t ON t.id=ta.teacher_id AND t.role IN ('teacher','dean') AND t.email LIKE '%@studyhub.test'
      JOIN school_teacher_subjects q ON q.teacher_id=t.id AND q.subject_id=ta.subject_id
      JOIN school_subjects s ON s.id=q.subject_id JOIN school_teacher_languages lang ON lang.teacher_id=t.id
      ORDER BY ta.teacher_id,permitted.code,s.name,lang.language`);
    const newQualifications = assignSpringSpecialisms(needs, currentStaff);
    result.qualifications = await change(
      `INSERT INTO school_teacher_subjects(teacher_id,subject_id)
      SELECT teacher_id,subject_id FROM jsonb_to_recordset($1::jsonb) x(teacher_id text,subject_id text)
      ON CONFLICT DO NOTHING`,
      [JSON.stringify(newQualifications)],
    );
    const candidates =
      await rows(`WITH schools AS (SELECT DISTINCT ta.teacher_id,sp.faculty_id FROM school_teaching_assignments ta
      JOIN school_groups gg ON gg.id=ta.group_id JOIN school_programs sp ON sp.code=gg.program)
      SELECT DISTINCT x.gid,x.subject_id,t.id teacher_id,
        EXISTS(SELECT FROM school_teaching_assignments keep WHERE keep.teacher_id=t.id AND keep.group_id=x.gid AND keep.subject_id=x.subject_id) AS assigned
      FROM spring_specs x JOIN school_groups g ON g.id=x.gid JOIN school_programs p ON p.code=g.program
      JOIN school_teacher_subjects q ON q.subject_id=x.subject_id JOIN schools own ON own.teacher_id=q.teacher_id AND own.faculty_id=p.faculty_id
      JOIN school_teacher_languages lang ON lang.teacher_id=q.teacher_id AND lang.language=g.language
      JOIN auth_users t ON t.id=q.teacher_id AND t.role IN ('teacher','dean') AND t.email LIKE '%@studyhub.test'
      ORDER BY x.gid,x.subject_id,t.id`);
    const pairs = Map.groupBy(candidates, (r) => r.gid + ':' + r.subject_id);
    assert.equal(
      pairs.size,
      specs.length,
      'Some spring modules lack qualified same-school staff in the teaching language',
    );
    const load = new Map();
    const records = [];
    for (const list of pairs.values()) {
      for (const row of list.filter((r) => r.assigned))
        load.set(row.teacher_id, (load.get(row.teacher_id) ?? 0) + 1);
    }
    for (const list of [...pairs.values()].sort((a, b) => a.length - b.length)) {
      if (list.some((row) => row.assigned)) continue;
      const pick = list.reduce((best, row) =>
        (load.get(row.teacher_id) ?? 0) < (load.get(best.teacher_id) ?? 0) ? row : best,
      );
      load.set(pick.teacher_id, (load.get(pick.teacher_id) ?? 0) + 1);
      records.push(pick);
    }
    result.assignments = await change(
      `INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
      SELECT teacher_id,gid,subject_id FROM jsonb_to_recordset($1::jsonb) x(teacher_id text,gid text,subject_id text)
      ON CONFLICT DO NOTHING`,
      [JSON.stringify(records)],
    );
    await db.query('INSERT INTO studyhub_settings(key,value) VALUES($1,$2)', [marker, '1']);
  }
  const [check] =
    await rows(`SELECT count(DISTINCT x.subject_id)::int AS subjects,count(*)::int AS plan_rows,
    count(*) FILTER(WHERE NOT EXISTS (SELECT FROM school_group_subjects c WHERE c.group_id=x.gid AND c.subject_id=x.subject_id AND c.academic_year=2026 AND c.semester=2))::int AS missing_plans,
    count(*) FILTER(WHERE NOT EXISTS (SELECT FROM school_teaching_assignments ta JOIN school_teacher_languages lang ON lang.teacher_id=ta.teacher_id AND lang.language=g.language
      JOIN school_teacher_subjects q ON q.teacher_id=ta.teacher_id AND q.subject_id=x.subject_id WHERE ta.group_id=x.gid AND ta.subject_id=x.subject_id))::int AS missing_staff,
    count(*) FILTER(WHERE NOT EXISTS (SELECT FROM school_subject_buildings sb JOIN school_room_buildings rb ON rb.building_id=sb.building_id JOIN school_rooms r ON r.id=rb.room_id
      WHERE sb.subject_id=x.subject_id AND r.capacity >= (SELECT count(*) FROM auth_users u WHERE u.group_id=x.gid AND u.role='student')))::int AS missing_venues
    FROM spring_specs x JOIN school_groups g ON g.id=x.gid`);
  if (!applied)
    assert.equal(
      check.missing_plans + check.missing_staff + check.missing_venues,
      0,
      'Incomplete syllabus coverage: ' + JSON.stringify(check),
    );
  return { ...result, ...check };
}

async function assignAvailableLabs() {
  // The time, teacher, group and building are fixed. Prefer the smallest room
  // that fits after seating the largest simultaneous groups.
  const work = await rows(`WITH labs AS (
    SELECT l.id, l.starts_at,l.ends_at,l.room_id AS old_room,rb.building_id,
      (SELECT count(*) FROM auth_users u WHERE u.role='student' AND u.group_id=l.group_id) AS students
    FROM school_lessons l JOIN school_groups g ON g.id=l.group_id JOIN school_subjects s ON s.id=l.subject_id
    JOIN school_rooms r ON r.id=l.room_id JOIN school_room_buildings rb ON rb.room_id=r.id
    WHERE ${seedGroups} AND s.name_key='базы данных' AND l.kind='practice' AND l.status='scheduled' AND l.archived_at IS NULL
    AND l.academic_year=2026 AND l.semester=1 AND r.type <> 'computer' AND rb.building_id='aiu-building-7'
  ) SELECT l.*, ARRAY(SELECT r.id FROM school_rooms r JOIN school_room_buildings rb ON rb.room_id=r.id
    WHERE r.type='computer' AND rb.building_id=l.building_id AND r.capacity>=l.students
    AND NOT EXISTS(SELECT FROM school_lessons busy WHERE busy.room_id=r.id AND busy.archived_at IS NULL AND busy.status='scheduled'
      AND busy.starts_at < l.ends_at AND busy.ends_at > l.starts_at)
    ORDER BY r.capacity,r.id) available
  FROM labs l ORDER BY l.starts_at,students DESC,l.id`);
  const occupied = new Map();
  const moves = [];
  for (const lab of work) {
    const room = lab.available.find((id) => !occupied.has(id) || occupied.get(id) <= lab.starts_at);
    if (!room) continue;
    occupied.set(room, lab.ends_at);
    moves.push({ id: lab.id, old_room: lab.old_room, room });
  }
  const moved = await change(
    `UPDATE school_lessons l SET room_id=x.room,version=l.version+1
    FROM jsonb_to_recordset($1::jsonb) x(id text,old_room text,room text) WHERE l.id=x.id AND l.room_id=x.old_room`,
    [JSON.stringify(moves)],
  );
  assert.equal(moved, moves.length);
  const [conflicts] = await rows(
    `SELECT count(*)::int n FROM school_lessons l JOIN school_lessons b ON b.id<>l.id AND b.room_id=l.room_id
    AND b.starts_at<l.ends_at AND b.ends_at>l.starts_at AND b.archived_at IS NULL AND b.status='scheduled'
    WHERE l.id=ANY($1::text[])`,
    [moves.map((row) => row.id)],
  );
  assert.equal(conflicts.n, 0);
  return { examined: work.length, moved, withoutAvailableRoom: work.length - moved };
}

await db.connect();
try {
  await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
  await db.query("SET LOCAL statement_timeout='120s'");
  await db.query("SET LOCAL lock_timeout='8s'");
  const [target] =
    await rows(`SELECT current_database() db,current_setting('neon.branch_id',true) branch,current_setting('neon.project_id',true) project,
    EXISTS(SELECT FROM studyhub_settings WHERE key='aiu_journal_2026') seeded`);
  assert.equal(target.db, 'studyhub_experiment');
  assert.equal(target.project, 'spring-lab-59208673');
  assert.equal(target.branch, process.env.STUDYHUB_REHEARSAL_BRANCH || 'br-gentle-bread-bh2t27bb');
  assert.equal(target.seeded, true);
  await db.query('SELECT pg_advisory_xact_lock(62846321)');
  const curriculum = await setPlans();
  const computerRooms = await assignAvailableLabs();
  await db.query(mode === '--check' ? 'ROLLBACK' : 'COMMIT');
  console.log(JSON.stringify({ mode, branch: target.branch, curriculum, computerRooms }));
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally {
  await db.end();
}

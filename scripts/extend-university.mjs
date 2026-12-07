import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { accountHashes, target } from './aiu-experiment-access.mjs';
import { extendedPrograms } from '../database/seeds/extended-curricula.mjs';
import { extendedRoster } from '../database/seeds/extended-roster.mjs';
import { planSubgroupAssignments, studentSubgroupsSchema } from '../database/student-subgroups.mjs';
import { extendTimetable } from '../database/seeds/extended-timetable.mjs';
import { makeCase, zip } from '../database/seeds/aiu-coursework.mjs';
import { postgresStudyProgramsUpgrade } from '../database/migrations/study-programs.mjs';

const marker = 'aiu_2026_extended_curriculum_v2';
const args = process.argv.slice(2);
if (
  !(args.length === 1 && args[0] === '--check') &&
  !(args.length === 2 && args[0] === '--accounts-out')
)
  throw Error('Use --check or --accounts-out <private file outside the repository>.');
const url = new URL(process.env.DATABASE_URL);
if (
  !url.hostname.endsWith('.neon.tech') ||
  url.pathname !== '/studyhub_experiment' ||
  url.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Expected verified TLS to the experimental database.');
url.hostname = url.hostname.replace('-pooler.', '.');
const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 20000 });
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const installed = async () =>
  Boolean((await rows('SELECT 1 FROM studyhub_settings WHERE key=$1', [marker])).length);
async function temporary(name, schema, records) {
  await db.query('CREATE TEMP TABLE ' + name + ' (' + schema + ') ON COMMIT DROP');
  for (let i = 0; i < records.length; i += 1000)
    await db.query(
      'INSERT INTO ' + name + ' SELECT * FROM jsonb_populate_recordset(null::' + name + ',$1)',
      [JSON.stringify(records.slice(i, i + 1000))],
    );
}
async function report() {
  const metrics = await rows(`SELECT
    (SELECT count(*)::int FROM auth_users WHERE role='student') students,
    (SELECT count(*)::int FROM auth_users WHERE role='teacher') teachers,
    (SELECT count(*)::int FROM school_groups) groups,
    (SELECT count(*)::int FROM school_subjects) subjects,
    (SELECT count(*)::int FROM school_lessons) lessons,
    (SELECT count(*)::int FROM school_assignments) assignments,
    pg_size_pretty(pg_database_size(current_database())) storage`);
  const programs =
    await rows(`SELECT p.code,count(distinct g.id)::int groups,count(u.id)::int students
    FROM school_programs p JOIN school_groups g ON g.program=p.code LEFT JOIN auth_users u ON u.group_id=g.id AND u.role='student'
    GROUP BY p.code ORDER BY p.code`);
  console.log(JSON.stringify({ metrics: metrics[0], programs }));
  return metrics[0];
}
async function addCampusCatalog(groups, people) {
  for (const p of extendedPrograms) {
    await db.query(
      `INSERT INTO school_programs(code,official_code,name,faculty_id) VALUES ($1,$2,$3,$4)
      ON CONFLICT(code) DO NOTHING`,
      [p.code.toUpperCase(), p.officialCode, p.name, 'aiu-school-' + p.school],
    );
    for (const [i, c] of p.courses.entries())
      await db.query('INSERT INTO school_subjects(id,name,name_key) VALUES($1,$2,$3)', [
        'sub26-' + p.code + '-' + i,
        c.name,
        c.name.toLocaleLowerCase('ru'),
      ]);
  }
  await temporary(
    'term_groups',
    'id text,name text,program text,intake_year int,language text,admission_track text,section_no int,curator_id text',
    groups,
  );
  await temporary(
    'term_people',
    'id text,email text,role text,group_id text,name text,family_name text,given_name text,patronymic text,password_hash text',
    people,
  );
  await db.query(`CREATE UNIQUE INDEX ON term_people(id);
    INSERT INTO auth_users(id,email,role,name,family_name,given_name,patronymic,password_hash,created_at)
    SELECT id,email,role,name,family_name,given_name,patronymic,password_hash,1787529600000 FROM term_people WHERE role='teacher';
    INSERT INTO school_groups(id,name,name_key,program,course,intake_year,language,admission_track,section_no,curator_id)
    SELECT id,name,lower(name),program,2027-intake_year,intake_year,language,admission_track,section_no,curator_id FROM term_groups;
    INSERT INTO auth_users(id,email,role,name,family_name,given_name,patronymic,password_hash,group_id,created_at)
    SELECT id,email,role,name,family_name,given_name,patronymic,password_hash,group_id,1787529600000 FROM term_people WHERE role='student';
    INSERT INTO school_teacher_languages(teacher_id,language) SELECT p.id,l.lang FROM term_people p
      CROSS JOIN (VALUES('kk'),('ru')) l(lang) WHERE p.role='teacher';`);
  const largestIT = await rows(`SELECT max(total)::int AS size FROM (
      SELECT count(*) AS total FROM auth_users u JOIN school_groups g ON g.id=u.group_id
      JOIN school_programs p ON p.code=g.program
      WHERE u.role='student' AND p.faculty_id='aiu-school-ds' GROUP BY g.id
    ) cohorts`);
  const buildings = await rows(
    `SELECT fb.faculty_id, b.* FROM school_faculty_buildings fb JOIN school_buildings b ON b.id=fb.building_id`,
  );
  for (const b of buildings) {
    const school = b.faculty_id.replace('aiu-school-', '');
    const count = school === 'ds' ? 12 : 6;
    for (let i = 1; i <= count; i++) {
      const id = 'rm26-' + school + '-' + i,
        number = String(500 + i),
        name = 'Ауд. ' + number + ' · ' + b.name + ' · ' + b.address.replace(/^Астана, /, '');
      await db.query(
        'INSERT INTO school_rooms(id,name,name_key,number,floor,type,capacity) VALUES ($1,$2,$3,$4,5,$5,$6)',
        [
          id,
          name,
          name.toLocaleLowerCase('ru'),
          number,
          school === 'ds' && i % 2 ? 'computer' : i % 2 ? 'ordinary' : 'lecture',
          school === 'ds' && i <= 6 ? Math.max(45, largestIT[0]?.size ?? 0) : 45,
        ],
      );
      await db.query('INSERT INTO school_room_buildings(room_id,building_id) VALUES($1,$2)', [
        id,
        b.id,
      ]);
    }
  }
  await db.query(`WITH required AS (
      SELECT l.room_id,max(g.size)::int needed FROM school_lessons l JOIN (
        SELECT u.group_id,count(*) size FROM auth_users u JOIN (SELECT DISTINCT group_id FROM term_people) x USING(group_id)
        WHERE u.role='student' GROUP BY u.group_id
      ) g ON g.group_id=l.group_id WHERE l.room_id IS NOT NULL AND l.archived_at IS NULL GROUP BY l.room_id
    ) UPDATE school_rooms r SET capacity=required.needed,version=version+1 FROM required
      WHERE r.id=required.room_id AND r.capacity<required.needed`);
}
async function buildTerm(groups, staff) {
  const programs = new Map(extendedPrograms.map((p) => [p.code, p]));
  const allocations = [];
  for (const [groupIndex, g] of groups.entries()) {
    const code = g.program.toLowerCase(),
      p = programs.get(code),
      teachers = staff.get(code);
    const newGroup = g.id.startsWith('g26-');
    for (let ordinal = newGroup ? 0 : 4; ordinal < 8; ordinal++) {
      const subject =
        ordinal < 4
          ? 'aiu-subject-' + p.school + '-' + (ordinal + 1)
          : 'sub26-' + code + '-' + (ordinal - 4);
      allocations.push({
        group: g.id,
        school: p.school,
        groupIndex,
        ordinal,
        subject,
        size: g.size,
        teacher: teachers[(ordinal + (Math.floor(groupIndex / 4) % 2) * 4) % 8],
      });
    }
  }
  await temporary('term_allocations', '"group" text,subject text,teacher text', allocations);
  await db.query(`INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester) SELECT "group",subject,2026,1 FROM term_allocations;
    INSERT INTO school_teacher_subjects(teacher_id,subject_id) SELECT DISTINCT teacher,subject FROM term_allocations ON CONFLICT DO NOTHING;
    INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) SELECT teacher,"group",subject FROM term_allocations;`);
  const rooms =
    await rows(`SELECT r.id,r.capacity,replace(f.faculty_id,'aiu-school-','') school FROM school_rooms r
    JOIN school_room_buildings b ON b.room_id=r.id JOIN school_faculty_buildings f ON f.building_id=b.building_id ORDER BY r.id`);
  const existing = await rows(
    "SELECT group_id,teacher_id,room_id,starts_at,ends_at FROM school_lessons WHERE kind<>'srsp' AND status='scheduled' AND archived_at IS NULL",
  );
  function courseCases(id, i, week) {
    if (id.startsWith('sub26-')) {
      const [, code, num] = id.split('-');
      const task = programs.get(code).courses[Number(num)].tasks[i];
      return {
        ...task,
        steps: [task.brief, 'Приложите решение и поясните, как проверили результат.'],
      };
    }
    const sample = makeCase(id.slice('aiu-subject-'.length), 1, week);
    return {
      title: sample.title + ' · ' + ['Разбор задачи', 'Проверка метода', 'Итоговый кейс'][i],
      brief: sample.source,
      steps: [
        sample.instruction,
        'Приведите способ независимой проверки и поясните ограничения решения.',
        'Сдайте отчёт с результатом и выводами.',
      ],
      answer: sample.answer + ' ' + sample.check,
    };
  }
  const { lessons, assignments } = extendTimetable({ existing, rooms, allocations, courseCases });
  await temporary(
    'term_lessons',
    'id text,group_id text,subject_id text,teacher_id text,room_id text,starts_at text,ends_at text,kind text,practice_id text,slot_id text',
    lessons,
  );
  await db.query('CREATE UNIQUE INDEX ON term_lessons(id); ANALYZE term_lessons');
  for (const independent of [false, true])
    await db.query(
      `INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,practice_id,slot_id,status,academic_year,semester)
      SELECT id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,practice_id,slot_id,'scheduled',2026,1 FROM term_lessons WHERE (kind='srsp')=$1`,
      [independent],
    );
  await temporary(
    'term_work',
    'id text,group_id text,subject_id text,teacher_id text,lesson_id text,type text,title text,description text,steps jsonb,answer text,due_at text',
    assignments,
  );
  await db.query(`INSERT INTO school_assignments(id,group_id,subject_id,teacher_id,lesson_id,type,title,description,steps_json,due_at)
    SELECT id,group_id,subject_id,teacher_id,lesson_id,type,title,description,steps::text,due_at FROM term_work`);
  console.log(
    'Scheduled ' + lessons.length + ' classes and ' + assignments.length + ' assignments.',
  );
}
async function pastCoursework() {
  const prior = await rows(`WITH tasks AS (
      SELECT a.id,a.group_id,a.subject_id,row_number() OVER(PARTITION BY a.group_id,a.subject_id ORDER BY a.due_at)::int week
      FROM school_assignments a WHERE a.id ~ '^(x[12]-)?aiu-task-'
    ), roster AS (
      SELECT u.id,u.group_id,row_number() OVER(PARTITION BY u.group_id ORDER BY u.family_name,u.given_name,u.id)::int variant
      FROM auth_users u WHERE u.role='student'
    ) SELECT t.id AS assignment_id,r.id AS student_id,r.variant,t.week,t.subject_id FROM tasks t
      JOIN roster r ON t.group_id=r.group_id JOIN term_people n ON n.id=r.id`);
  await temporary(
    'prior_solutions',
    'assignment_id text,student_id text,answer text',
    prior.map((s) => ({
      ...s,
      answer: makeCase(s.subject_id.slice('aiu-subject-'.length), s.variant, s.week).answer,
    })),
  );
  await db.query('CREATE UNIQUE INDEX ON prior_solutions(assignment_id,student_id)');
  for (const subject of new Set(prior.map((s) => s.subject_id))) {
    const maxVariant = prior.reduce(
      (n, row) => (row.subject_id === subject ? Math.max(n, row.variant) : n),
      30,
    );
    const code = subject.slice('aiu-subject-'.length),
      files = {};
    for (let week = 1; week <= 15; week++)
      files['week-' + String(week).padStart(2, '0') + '.txt'] = Array.from(
        { length: maxVariant },
        (_, i) => i + 1 + '. ' + makeCase(code, i + 1, week).source,
      ).join('\r\n\r\n');
    const contents = zip(files),
      id = 'ref26-' + code;
    await db.query(
      'INSERT INTO school_files(id,name,mime_type,contents,bytes) VALUES($1,$2,$3,$4,$5)',
      [
        id,
        'Практикум — варианты 1–' + maxVariant + '.zip',
        'application/zip',
        contents,
        contents.length,
      ],
    );
    await db.query(
      'INSERT INTO school_materials(id,subject_id,title,file_id) VALUES ($1,$2,$3,$1)',
      [id, subject, 'Практикум на семестр · варианты 1–' + maxVariant],
    );
  }
}
async function run() {
  await db.connect();
  await target(db);
  if (args[0] === '--check' || (await installed())) {
    await report();
    return;
  }
  if (!(await rows("SELECT 1 FROM studyhub_settings WHERE key='aiu_enrollment_2026_v1'")).length)
    throw Error('Previous experimental academic year required.');
  const original =
    await rows(`SELECT g.*,count(u.id)::int size FROM school_groups g LEFT JOIN auth_users u
    ON u.group_id=g.id AND u.role='student' WHERE g.id ~ '^(x[12]-)?aiu-group-(ds|fin|geo|gd)-[1-4]$' GROUP BY g.id ORDER BY g.id`);
  if (original.length !== 48) throw Error('Expected the 48 original academic cohorts.');
  const { people, groups, staff } = extendedRoster(extendedPrograms, original);
  console.log(
    'Preparing ' + people.length + ' private demo accounts and ' + groups.length + ' groups.',
  );
  await accountHashes(people, args[1], true);
  await db.query('BEGIN');
  await db.query(
    "SET LOCAL lock_timeout='20s'; SET LOCAL statement_timeout='8min'; SELECT pg_advisory_xact_lock(62846321)",
  );
  await target(db);
  if (!(await installed())) {
    await db.query(postgresStudyProgramsUpgrade);
    await addCampusCatalog(groups, people);
    const allGroups =
      await rows(`SELECT g.*,count(u.id)::int size FROM school_groups g JOIN auth_users u ON u.group_id=g.id AND u.role='student'
      WHERE g.id ~ '^(x[12]-)?aiu-group-(ds|fin|geo|gd)-[1-4]$' OR g.id IN(SELECT id FROM term_groups)
      GROUP BY g.id ORDER BY g.id`);
    await buildTerm(allGroups, staff);
    await pastCoursework();
    await db.query(
      await readFile(
        new URL('../database/seeds/extended-assessments.sql', import.meta.url),
        'utf8',
      ),
    );
    await db.query(studentSubgroupsSchema);
    const seats = planSubgroupAssignments(
      await rows(`SELECT u.id,u.group_id,m.subgroup,m.seat
      FROM auth_users u LEFT JOIN school_student_subgroups m ON m.student_id=u.id AND m.group_id=u.group_id
      WHERE u.role='student' AND u.group_id IS NOT NULL`),
    );
    await temporary(
      'term_seats',
      'student_id text,group_id text,subgroup int,seat int',
      seats.map(([student_id, group_id, subgroup, seat]) => ({
        student_id,
        group_id,
        subgroup,
        seat,
      })),
    );
    await db.query(
      'INSERT INTO school_student_subgroups(student_id,group_id,subgroup,seat) SELECT * FROM term_seats',
    );
    const stats = await report();
    if (stats.students <= 2000 || stats.groups < 90) throw Error('Enrollment target was missed.');
    await db.query('INSERT INTO studyhub_settings(key,value) VALUES($1,$2)', [
      marker,
      JSON.stringify(stats),
    ]);
  }
  await db.query('COMMIT');
  console.log('Committed the experiment curriculum.');
}
try {
  await run();
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(
    e.code ?? e.name,
    String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}

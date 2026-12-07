// Expand the 2026 AIU experimental journal in place. The four original demo accounts stay valid.
// node --env-file=.env.local scripts/expand-aiu.mjs --accounts-out <private-file-outside-repo>
// node --env-file=.env.local scripts/expand-aiu.mjs --check
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { academicStudentName } from '../database/seeds/academic-data.mjs';
import { makeCase, zip } from '../database/seeds/aiu-coursework.mjs';
import { postgresAdmissionUpgrade } from '../database/migrations/group-admission.mjs';
import { hashPassword } from '../lib/studyhub/auth-store.mjs';
import { joinUserName, splitLegacyName } from '../lib/studyhub/user-names.mjs';
import { studyProgramPrefixes } from '../lib/studyhub/study-programs.mjs';

const marker = 'aiu_enrollment_2026_v1';
const programs = ['ds', 'fin', 'geo', 'gd'];
const weekEnd = '2026-12-05T23:59:59+05:00';

function groupName(program, year, language, college) {
  return (
    studyProgramPrefixes[program] +
    '-' +
    String(year).slice(-2) +
    (language === 'kk' ? 'А' : 'Б') +
    (college ? ' ТиПО' : '')
  );
}

async function target(db) {
  const {
    rows: [row],
  } = await db.query(`SELECT current_database() db,
    current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch,
    EXISTS (SELECT 1 FROM studyhub_settings WHERE key='aiu_journal_2026') aiu`);
  if (
    row.db !== 'studyhub_experiment' ||
    row.project !== 'spring-lab-59208673' ||
    row.branch !== 'br-gentle-bread-bh2t27bb' ||
    !row.aiu
  )
    throw Error('Expected the isolated AIU 2026 experiment database.');
}

function roster() {
  const people = [],
    groups = [],
    nameIndex = { kk: 0, ru: 0 };
  function person(id, role, email, language, groupId = null) {
    const name = splitLegacyName(academicStudentName(nameIndex[language]++, language));
    people.push({
      id,
      role,
      email: email + '@studyhub.test',
      group_id: groupId,
      name: joinUserName(name),
      given_name: name.givenName,
      family_name: name.familyName,
      patronymic: name.patronymic,
    });
  }
  for (const wave of [1, 2]) {
    for (const [school, program] of programs.entries()) {
      const originalTeachers = [
        'aiu-dean-' + program,
        ...Array.from({ length: 7 }, (_, i) => 'aiu-teacher-' + program + '-' + (i + 1)),
      ];
      for (const [index, source] of originalTeachers.entries())
        person(
          'x' + wave + '-' + source,
          'teacher',
          'instructor.' + program + '.' + wave + '.' + (index + 1),
          index % 3 === 0 ? 'ru' : 'kk',
        );
      for (let i = 1; i <= 4; i++) {
        const language = i % 2 === 1 ? 'kk' : 'ru';
        const year = (i <= 2 ? 2026 : 2025) - (wave === 1 ? 2 : 0);
        const originalId = 'aiu-group-' + program + '-' + i;
        const id = 'x' + wave + '-' + originalId;
        const count = 24 + ((wave + school + i) % 4);
        groups.push({
          id,
          source: originalId,
          wave,
          template: i,
          year,
          track: wave === 1 ? 'school' : 'college',
          name: groupName(program.toUpperCase(), year, language, wave === 2),
        });
        for (let j = 1; j <= count; j++)
          person(
            id + '-' + j,
            'student',
            'cohort.' + program + '.' + wave + '.' + i + '.' + j,
            language === 'kk' || j % 3 === 0 ? 'kk' : 'ru',
            id,
          );
      }
    }
  }
  return { people, groups };
}

async function accountHashes(people, filename) {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const location = relative(repo, resolve(filename));
  if (
    !location.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) &&
    !isAbsolute(location)
  )
    throw Error('Keep the private credential file outside the repository.');
  let records;
  try {
    records = JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    records = people.map(({ email, role, name }) => ({
      email,
      role,
      name,
      password: randomBytes(20).toString('base64url'),
    }));
    await writeFile(filename, JSON.stringify(records, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  const byEmail = new Map(records.map((record) => [record.email, record]));
  if (byEmail.size !== people.length) throw Error('Unexpected credential manifest.');
  for (let i = 0; i < people.length; i += 2) {
    await Promise.all(
      people.slice(i, i + 2).map(async (person) => {
        const record = byEmail.get(person.email);
        if (
          !record ||
          record.role !== person.role ||
          typeof record.password !== 'string' ||
          record.password.length < 20
        )
          throw Error('Credential manifest does not match the expected cohorts.');
        person.password_hash = await hashPassword(record.password);
      }),
    );
  }
}

async function coursework(db) {
  const { rows: assignments } = await db.query(
    `SELECT * FROM expanded_work ORDER BY group_id,subject_id,week`,
  );
  const { rows: students } = await db.query(`SELECT id,name,group_id,
    row_number() OVER (PARTITION BY group_id ORDER BY family_name,given_name,id)::int variant
    FROM auth_users WHERE group_id IN (SELECT id FROM expanded_groups)`);
  const { rows: subjects } = await db.query('SELECT id,name FROM school_subjects ORDER BY id');
  const rosterByGroup = Map.groupBy(students, (row) => row.group_id);
  // Extend the subject handouts with all 27 variants used by the enlarged cohorts.
  for (const { id, name } of subjects) {
    if (!id.startsWith('aiu-subject-')) continue;
    const code = id.replace('aiu-subject-', ''),
      files = {};
    for (let week = 1; week <= 15; week++) {
      const variants = Array.from(
        { length: 27 },
        (_, i) => i + 1 + '. ' + makeCase(code, i + 1, week).source,
      );
      files['week-' + String(week).padStart(2, '0') + '.txt'] = [name, ...variants].join(
        '\r\n\r\n',
      );
    }
    const contents = zip(files),
      fileId = 'x-guide-' + code;
    await db.query(
      'INSERT INTO school_files(id,name,mime_type,contents,bytes) VALUES ($1,$2,$3,$4,$5)',
      [fileId, 'Варианты 1–27 — ' + name + '.zip', 'application/zip', contents, contents.length],
    );
    await db.query(
      'INSERT INTO school_materials(id,subject_id,title,file_id) VALUES ($1,$2,$3,$4)',
      ['x-material-' + code, id, 'Практикум на семестр · варианты 1–27', fileId],
    );
  }

  let files = [],
    submissions = [];
  async function flush() {
    if (!files.length) return;
    await db.query(
      `INSERT INTO school_files(id,name,mime_type,contents,bytes)
      SELECT id,name,mime,decode(data,'base64'),bytes FROM jsonb_to_recordset($1)
      AS f(id text,name text,mime text,data text,bytes integer)`,
      [JSON.stringify(files)],
    );
    await db.query(
      `INSERT INTO school_submissions(id,assignment_id,student_id,file_id,status,submitted_at,grade,comment)
      SELECT id,assignment_id,student_id,file_id,'reviewed',submitted_at,grade,comment FROM jsonb_to_recordset($1)
      AS s(id text,assignment_id text,student_id text,file_id text,submitted_at text,grade integer,comment text)`,
      [JSON.stringify(submissions)],
    );
    files = [];
    submissions = [];
  }
  for (const a of assignments) {
    if (Date.parse(a.ends_at) > Date.parse(weekEnd)) continue;
    const code = a.subject_id.replace('aiu-subject-', '');
    for (const student of rosterByGroup.get(a.group_id)) {
      const v = student.variant,
        task = makeCase(code, v, a.week);
      const grade = 55 + ((v * 7 + a.week * 3 + code.length) % 31) + ((v + a.week) % 13);
      const title = a.title + ' · вариант ' + v;
      const report = [title, student.name + ' · ' + a.group_name, task.source, task.answer];
      if (grade >= 75) report.push(task.check);
      if (grade >= 90) report.push(task.limit);
      const extras = Object.keys(task.files).length > 0;
      const body = extras
        ? zip({ 'report.txt': report.join('\r\n\r\n'), ...task.files })
        : Buffer.from(report.join('\r\n\r\n'));
      const identity = a.id + '-' + student.id,
        fileId = 'f-' + identity;
      files.push({
        id: fileId,
        name: 'Работа-' + a.week + '-' + code + '-' + v + (extras ? '.zip' : '.txt'),
        mime: extras ? 'application/zip' : 'text/plain',
        data: body.toString('base64'),
        bytes: body.length,
      });
      const open = Date.parse(a.ends_at),
        deadline = Math.min(Date.parse(a.due_at), Date.parse(weekEnd));
      submissions.push({
        id: 's-' + identity,
        assignment_id: a.id,
        student_id: student.id,
        file_id: fileId,
        submitted_at: new Date(open + (deadline - open) * (0.25 + 0.01 * (v % 40))).toISOString(),
        grade,
        comment:
          grade >= 90
            ? 'Решение и независимая проверка приняты. ' + task.check
            : grade >= 75
              ? 'Решение принято. При доработке учтите ограничение: ' + task.limit
              : 'Отразите в работе проверку результата: ' + task.check,
      });
      if (files.length === 800) await flush();
    }
  }
  await flush();
}

async function report(db) {
  const {
    rows: [r],
  } = await db.query(`SELECT
    (SELECT count(*)::int FROM auth_users WHERE role='student') students,
    (SELECT count(*)::int FROM auth_users WHERE role='teacher') teachers,
    (SELECT count(*)::int FROM auth_users WHERE role='dean') deans,
    (SELECT count(*)::int FROM school_groups) groups,
    (SELECT count(*)::int FROM school_rooms) rooms,
    (SELECT count(*)::int FROM school_buildings) buildings,
    (SELECT count(*)::int FROM school_lessons) lessons,
    (SELECT count(*)::int FROM school_grades WHERE status='graded') grades,
    (SELECT count(*)::int FROM school_assignments) assignments,
    (SELECT count(*)::int FROM school_submissions WHERE status='reviewed') reviewed,
    (SELECT max(n)::int FROM (SELECT count(*) n FROM school_assignments a JOIN school_submissions s
      ON s.assignment_id=a.id GROUP BY a.teacher_id) t) max_reviews_per_teacher,
    (SELECT count(*)::int FROM school_lessons WHERE kind='srsp' AND (room_id IS NOT NULL OR starts_at IS NOT NULL OR ends_at IS NOT NULL OR slot_id IS NOT NULL)) invalid_srsp`);
  console.log(JSON.stringify(r));
  return r;
}

const args = process.argv.slice(2);
if (
  !(args.length === 1 && args[0] === '--check') &&
  !(args.length === 2 && args[0] === '--accounts-out')
)
  throw Error('Use --check or --accounts-out <private file>.');
const connection = new URL(process.env.DATABASE_URL);
if (
  !connection.hostname.endsWith('.neon.tech') ||
  connection.pathname !== '/studyhub_experiment' ||
  connection.searchParams.get('sslmode') !== 'verify-full'
)
  throw Error('Expected the verified TLS endpoint of the AIU experiment.');
connection.hostname = connection.hostname.replace('-pooler.', '.');
const db = new pg.Client({
  connectionString: connection.toString(),
  connectionTimeoutMillis: 20000,
});
try {
  await db.connect();
  await target(db);
  const installed = async () =>
    (await db.query('SELECT 1 FROM studyhub_settings WHERE key=$1', [marker])).rowCount > 0;
  if (args[0] === '--check' || (await installed())) await report(db);
  else {
    const { people, groups } = roster();
    console.log('Preparing individual credentials for ' + people.length + ' new accounts.');
    await accountHashes(people, args[1]);
    await db.query('BEGIN');
    await db.query(
      "SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='8min'; SELECT pg_advisory_xact_lock(62846321)",
    );
    await target(db);
    if (!(await installed())) {
      await db.query(postgresAdmissionUpgrade);
      await db.query(
        `CREATE TEMP TABLE expanded_groups ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset($1)
        AS g(id text,source text,wave int,template int,year int,track text,name text)`,
        [JSON.stringify(groups)],
      );
      await db.query(
        `CREATE TEMP TABLE expanded_people ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset($1)
        AS p(id text,email text,role text,group_id text,name text,family_name text,given_name text,patronymic text,password_hash text)`,
        [JSON.stringify(people)],
      );
      const sql = await readFile(
        new URL('../database/seeds/expand-aiu.sql', import.meta.url),
        'utf8',
      );
      await db.query(sql);
      await coursework(db);
      const finalize = await readFile(
        new URL('../database/seeds/verify-aiu-expansion.sql', import.meta.url),
        'utf8',
      );
      await db.query(finalize);
      const metrics = await report(db);
      if (metrics.students <= 1000 || metrics.invalid_srsp)
        throw Error('Expansion validation failed.');
      await db.query('INSERT INTO studyhub_settings(key,value) VALUES ($1,$2)', [
        marker,
        JSON.stringify(metrics),
      ]);
    }
    await db.query('COMMIT');
    console.log('Verified and committed experiment expansion.');
  }
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(
    error.code ?? error.name,
    String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'),
  );
  process.exitCode = 1;
} finally {
  await db.end();
}

import assert from 'node:assert/strict';
import { crc32, inflateRawSync } from 'node:zlib';
import pg from 'pg';
import { makeCase, zip } from '../database/seeds/aiu-coursework.mjs';

const mode = process.argv[2];
assert(process.argv.length === 3 && ['--apply', '--check'].includes(mode));
const url = new URL(process.env.DATABASE_URL);
assert(
  url.hostname.endsWith('.neon.tech') &&
    url.pathname === '/studyhub_experiment' &&
    url.searchParams.get('sslmode') === 'verify-full',
);
const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 15_000 });
const query = (sql, args) => client.query(sql, args);
const ids = Object.freeze(['Исходный кейс', 'Второй набор', 'Контрольная серия', 'Итоговый кейс']);

function inspectZip(buffer, contents) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  assert.equal(buffer.readUInt16LE(end + 10), Object.keys(contents).length);
  let central = buffer.readUInt32LE(end + 16);
  for (const [name, text] of Object.entries(contents)) {
    assert.equal(buffer.readUInt32LE(central), 0x02014b50);
    const size = buffer.readUInt32LE(central + 20),
      crc = buffer.readUInt32LE(central + 16);
    const nameLen = buffer.readUInt16LE(central + 28),
      extra = buffer.readUInt16LE(central + 30),
      comment = buffer.readUInt16LE(central + 32);
    const local = buffer.readUInt32LE(central + 42);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    assert.equal(buffer.readUInt32LE(local + 14), crc);
    assert.equal(buffer.subarray(central + 46, central + 46 + nameLen).toString(), name);
    const first = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const uncompressed = inflateRawSync(buffer.subarray(first, first + size), {
      maxOutputLength: 256_000,
    });
    assert(uncompressed.equals(Buffer.from(text)));
    assert.equal(crc32(uncompressed), crc);
    central += 46 + nameLen + extra + comment;
  }
  assert.equal(central, end);
}

function individualized(file) {
  const code = /^aiu-subject-((?:ds|fin|geo|gd)-[1-4])$/.exec(file.subject)?.[1];
  const week = Number(file.title.match(/ (\d{1,2})$/u)?.[1]);
  if (!code || !Number.isInteger(week) || week < 1 || week > 15) return null;
  const task = makeCase(code, file.variant, week),
    phase = ids[Math.floor((week - 1) / 4)];
  if (file.title !== task.title + ' · ' + phase + ' ' + week) return null;
  if (!file.body.equals(Buffer.from(file.title + '\n' + task.answer))) return null;
  const sections = [
    file.title,
    'Вариант ' + file.variant,
    'Исходные данные\n' + task.source,
    'Решение\n' + task.answer,
  ];
  if (file.status === 'revision') sections.push('Что осталось проверить\n' + task.check);
  else {
    sections.push('Проверка решения\n' + task.check);
    if (file.grade >= 85) sections.push('Граница применимости\n' + task.limit);
    // A second, explicitly labelled input exposes why two variants can have the same final answer.
    const followUp = makeCase(code, file.variant + 11, week);
    sections.push(
      'Контрольный пример\n' + followUp.source + (file.grade >= 75 ? '\n' + followUp.answer : ''),
    );
  }
  const report = sections.join('\r\n\r\n') + '\r\n';
  if (!Object.keys(task.files).length)
    return { buffer: Buffer.from(report), extension: 'txt', mime: 'text/plain' };
  const entries = { 'report.txt': report, ...task.files },
    buffer = zip(entries);
  inspectZip(buffer, entries);
  return { buffer, extension: 'zip', mime: 'application/zip' };
}

try {
  await client.connect();
  await query(
    mode === '--check'
      ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
      : 'BEGIN ISOLATION LEVEL SERIALIZABLE',
  );
  const [target] = (
    await query(`SELECT current_database() db,current_setting('neon.project_id') project,
   current_setting('neon.branch_id') branch,EXISTS(SELECT FROM studyhub_settings WHERE key='aiu_2026_extended_curriculum_v2') seeded`)
  ).rows;
  assert.equal(target.db, 'studyhub_experiment');
  assert.equal(target.project, 'spring-lab-59208673');
  assert.equal(target.branch, process.env.STUDYHUB_REHEARSAL_BRANCH || 'br-gentle-bread-bh2t27bb');
  assert.equal(target.seeded, true);
  await query("SET LOCAL statement_timeout='100s'");
  if (mode === '--apply') {
    await query('SELECT pg_advisory_xact_lock(62846321)');
    await query(
      'LOCK TABLE school_files,school_submissions,school_assignments,school_materials,school_assignment_files IN SHARE ROW EXCLUSIVE MODE',
    );
  }
  const { rows } = await query(`WITH roster AS (
   SELECT u.id,row_number() OVER(PARTITION BY u.group_id ORDER BY u.family_name,u.given_name,u.id)::int variant
   FROM auth_users u WHERE u.role='student' AND u.email LIKE '%@studyhub.test'
     AND u.id ~ '^(aiu-student-|x[12]-aiu-group-|u26-[0-9a-z]+$)'
 ), fingerprints AS MATERIALIZED (
   SELECT s.file_id,s.assignment_id,s.student_id,s.id AS submission,md5(f.contents) hash
   FROM school_submissions s JOIN school_files f ON f.id=s.file_id WHERE s.assignment_id LIKE 'aiu-task-%'
 ), clusters AS (SELECT assignment_id,hash FROM fingerprints GROUP BY 1,2 HAVING count(*)>1)
 SELECT f.id,a.id AS task,a.title,a.subject_id AS subject,s.status,s.grade,r.variant,f.contents body
 FROM fingerprints x JOIN clusters c ON c.assignment_id=x.assignment_id AND c.hash=x.hash
 JOIN school_files f ON f.id=x.file_id JOIN school_assignments a ON a.id=x.assignment_id
 JOIN school_submissions s ON s.id=x.submission JOIN roster r ON r.id=s.student_id
 JOIN school_lessons l ON l.id=a.lesson_id AND l.academic_year=2026 AND l.semester=1 AND l.group_id=a.group_id
 WHERE s.id='r'||substr(md5(a.id||'/'||s.student_id),1,22) AND s.file_id='f'||s.id AND s.student_id ~ '^u26-[0-9a-z]+$'
   AND f.mime_type='text/plain' AND f.name='Отчёт.txt' AND f.bytes=octet_length(f.contents)
   AND NOT EXISTS(SELECT FROM school_submissions b WHERE b.file_id=f.id AND b.id<>s.id)
   AND NOT EXISTS(SELECT FROM school_materials m WHERE m.file_id=f.id)
   AND NOT EXISTS(SELECT FROM school_assignment_files v WHERE v.file_id=f.id) ORDER BY f.id`);
  const changes = [],
    touched = new Set();
  let txt = 0,
    zips = 0;
  for (const file of rows) {
    const output = individualized(file);
    if (!output) continue;
    if (output.extension === 'zip') zips++;
    else txt++;
    changes.push({
      id: file.id,
      name: 'Решение-вариант-' + file.variant + '.' + output.extension,
      mime: output.mime,
      data: output.buffer.toString('base64'),
    });
    touched.add(file.task);
  }
  if (mode === '--apply')
    for (let i = 0; i < changes.length; i += 250) {
      const batch = changes.slice(i, i + 250);
      const result = await query(
        `UPDATE school_files f SET name=x.name,mime_type=x.mime,contents=decode(x.data,'base64'),bytes=octet_length(decode(x.data,'base64'))
     FROM jsonb_to_recordset($1::jsonb) AS x(id text,name text,mime text,data text) WHERE x.id=f.id`,
        [JSON.stringify(batch)],
      );
      assert.equal(result.rowCount, batch.length);
    }
  await query('COMMIT');
  console.log(
    JSON.stringify({
      mode,
      branch: target.branch,
      assignments: touched.size,
      eligibleFiles: rows.length,
      reconstructed: changes.length,
      txt,
      zips,
    }),
  );
} catch (e) {
  await query('ROLLBACK').catch(() => {});
  console.error(
    e.code ?? e.name,
    String(e.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[connection]'),
  );
  process.exitCode = 1;
} finally {
  await client.end();
}

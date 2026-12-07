import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { normalizeGroupCohorts } from '../database/migrations/group-cohorts.mjs';
import { syncStudentSubgroups } from '../database/student-subgroups.mjs';
import { cohortId, cohortOptions, cohortMembers, groupSearchKey } from '../lib/studyhub/group-cohorts.mjs';

test('one official cohort preserves teaching streams, seats and independent college enrollment', async () => {
  process.env.DATABASE_URL = '';
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-cohort-normalization-'));
  process.env.STUDYHUB_DATA_DIR = dir;
  try {
    const db = await getDatabase();
    const group = (id, name, track, section) =>
      db
        .prepare(
          "INSERT INTO school_groups(id,name,name_key,course,program,intake_year,language,admission_track,section_no) VALUES(?,?,?,1,'DS',2025,'kk',?,?)",
        )
        .run(id, name, name.toLowerCase(), track, section);
    await group('base', 'DS-25А', 'school', 1);
    await group('parallel', 'DS-25А-2', 'school', 2);
    await group('college', 'DS-25А ТиПО', 'college', 1);
    const enroll = (id, group) =>
      db
        .prepare(
          "INSERT INTO auth_users(id,name,email,role,password_hash,created_at,group_id) VALUES (?,?,?,'student','unused',0,?)",
        )
        .run(id, id, id + '@example.test', group);
    for (let i = 0; i < 52; i++)
      await enroll('s' + String(i).padStart(2, '0'), i < 24 ? 'base' : 'parallel');
    await db.transaction(syncStudentSubgroups);
    const snapshot = () =>
      db
        .prepare(
          'SELECT student_id,group_id,subgroup,seat FROM school_student_subgroups ORDER BY student_id',
        )
        .all();
    const original = await snapshot();
    assert.equal(original.length, 28);
    const canon = async () => db.prepare('SELECT id FROM school_cohorts ORDER BY id').all();
    assert.equal((await db.transaction(normalizeGroupCohorts)).linked, 1);
    assert.deepEqual(
      (await canon()).map((r) => r.id),
      ['base', 'college'],
    );
    assert.equal(
      (await db.prepare("SELECT name FROM school_groups WHERE id='parallel'").get()).name,
      'DS-25А',
    );
    assert.deepEqual((await db.prepare('SELECT id FROM school_academic_groups ORDER BY id').all()).map(row => row.id), ['base','college']);
    const normalized = await snapshot();
    assert.equal(normalized.length, 52);
    const seats = new Map(normalized.map((s) => [s.student_id, s]));
    for (const old of original) {
      const current = seats.get(old.student_id);
      assert.equal(current.subgroup, old.subgroup + 1);
      assert.equal(current.seat, old.seat);
      assert.equal(current.group_id, old.group_id);
    }
    assert.equal((await db.transaction(normalizeGroupCohorts)).linked, 0);
    assert.deepEqual(await snapshot(), normalized);
    await enroll('extra1', 'base');
    await enroll('extra2', 'base');
    await db.transaction((tx) => syncStudentSubgroups(tx, 'base'));
    assert.equal(
      (
        await db
          .prepare("SELECT subgroup FROM school_student_subgroups WHERE student_id='extra2'")
          .get()
      ).subgroup,
      4,
    );
    assert.equal(
      (
        await db
          .prepare(
            'SELECT max(n) as n FROM (SELECT count(*) n FROM school_student_subgroups GROUP BY subgroup) totals',
          )
          .get()
      ).n <= 25,
      true,
    );
    assert.deepEqual(
      (await snapshot()).filter((r) => r.student_id.startsWith('s')),
      normalized,
    );
    await assert.rejects(group('again', 'DS-25А-3', 'school', 3));
    const physical = [
      { id: 'parallel', cohortId: 'base', name: 'DS-25А' },
      { id: 'base', cohortId: 'base', name: 'DS-25А' },
      { id: 'college', name: 'DS-25А ТиПО' },
    ];
    assert.deepEqual(
      cohortOptions(physical).map((g) => g.id),
      ['base', 'college'],
    );
    assert.equal(cohortId(physical[0]), 'base');
    assert.deepEqual(
      cohortMembers(physical, 'base').map((g) => g.id),
      ['parallel', 'base'],
    );
    assert.equal(cohortOptions(physical.slice(0, 1))[0].id, 'base');
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

test('group search accepts either keyboard for the enrolment suffix', () => {
  assert.equal(groupSearchKey(' DS‑26A '), groupSearchKey('DS-26А'));
  assert.equal(groupSearchKey('DS-26B ТиПО'), groupSearchKey('DS-26Б ТиПО'));
  assert.notEqual(groupSearchKey('DS-26А'), groupSearchKey('DS-26А ТиПО'));
});

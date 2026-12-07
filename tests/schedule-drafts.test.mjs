import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase, closeDatabase } from '../database/connection.mjs';
import { previewScheduleDraft, confirmScheduleDraft } from '../lib/studyhub/schedule-drafts.mjs';
import { draftOptions } from '../lib/studyhub/schedule-draft-plan.mjs';
import { lessonInterval } from '../lib/studyhub/lesson-rules.mjs';

const now = Date.parse('2027-09-12T10:00:00+05:00');
const input = {
  groupId: 'group-a',
  buildingId: 'building-a',
  start: '2027-09-13',
  end: '2027-09-17',
  weekdays: [1, 2, 3, 4, 5],
  firstSlot: 1,
  lastSlot: 4,
  goal: 'balanced',
};
const actor = { id: 'dean-a' },
  admin = { id: 'admin' };
test('schedule periods stay in one future semester, with explicit days and time windows', () => {
  for (const change of [
    { start: '2027-09-10' },
    { end: '2028-01-01' },
    { weekdays: [] },
    { weekdays: [8] },
    { firstSlot: 6, lastSlot: 5 },
    { goal: 'unknown' },
  ])
    assert.throws(() => draftOptions({ ...input, ...change }, now));
  assert.equal(draftOptions({ ...input, end: '2027-12-24' }, now).end, '2027-12-24');
});
test('AI planning keeps scope, separates independent study, detects stale drafts and atomically publishes once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-schedule-drafts-'));
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = dir;
  process.env.STUDYHUB_DEMO_MODE = 'false';
  try {
    const db = await getDatabase();
    for (const [id, role] of [
      ['dean-a', 'dean'],
      ['dean-b', 'dean'],
      ['teacher', 'teacher'],
      ['student', 'student'],
      ['admin', 'admin'],
    ]) {
      await db
        .prepare(
          'INSERT INTO auth_users(id,name,email,role,password_hash,created_at) VALUES(?,?,?,?,?,?)',
        )
        .run(id, 'Private name ' + id, id + '@test.invalid', role, 'unused', 0);
    }
    await db.exec(`
  INSERT INTO school_buildings(id,name,address) VALUES('building-a','A','Private address A'),('building-b','B','Private address B');
  INSERT INTO school_faculties(id,name,abbreviation,dean_id) VALUES('faculty-a','School A','S-A','dean-a'),('faculty-b','School B','S-B','dean-b');
  INSERT INTO school_programs(code,official_code,name,faculty_id) VALUES('DS','01','DS','faculty-a'),('FIN','02','FIN','faculty-b');
  INSERT INTO school_faculty_buildings(faculty_id,building_id) VALUES('faculty-a','building-a'),('faculty-b','building-b');
  INSERT INTO school_groups(id,name,name_key,course,program,intake_year,language) VALUES('group-a','A','a',1,'DS',2027,'ru'),('group-b','B','b',1,'FIN',2027,'ru');
  UPDATE auth_users SET group_id='group-a' WHERE id='student';
  INSERT INTO school_subjects(id,name,name_key) VALUES('course','Course A','c'),('unassigned','Course B','d');
  INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester) VALUES('group-a','course',2027,1),('group-a','unassigned',2027,1),('group-b','course',2027,1);
  INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES('teacher','course');
  INSERT INTO school_teacher_languages(teacher_id,language) VALUES('teacher','ru');
  INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id) VALUES('teacher','group-a','course'),('teacher','group-b','course');
  INSERT INTO school_rooms(id,name,name_key,capacity,type) VALUES('room-a','Private room A','room-a',25,'lecture'),('room-b','Private room B','room-b',15,'ordinary');
  INSERT INTO school_room_buildings(room_id,building_id) VALUES('room-a','building-a'),('room-b','building-b');
  `);
    const generate = async (key, instructions, turns) => {
      const packet = JSON.parse(turns[0].text);
      assert.equal(packet.priority, 'balanced');
      for (const blocked of ['Private', 'building-a', 'group-a', 'teacher', 'course'])
        assert.ok(!turns[0].text.includes(blocked));
      return { text: 'balanced' };
    };
    const options = { now, key: 'test', generate },
      count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM school_lessons').get()).n;
    await assert.rejects(() => previewScheduleDraft({ id: 'teacher' }, input, options), {
      status: 403,
    });
    await assert.rejects(
      () => previewScheduleDraft(actor, { ...input, groupId: 'group-b' }, options),
      { status: 403 },
    );
    await assert.rejects(
      () => previewScheduleDraft(actor, { ...input, buildingId: 'building-b' }, options),
      { status: 403 },
    );
    const preview = await previewScheduleDraft(actor, input, options);
    assert.equal(preview.source, 'gemini');
    assert.equal(preview.rows.length, 3);
    assert.equal(preview.skips.length, 3);
    assert.equal(await count(), 0);
    await assert.rejects(() => confirmScheduleDraft(admin, preview.draftId, { now }), {
      status: 404,
    });
    const reserved = preview.rows[0],
      interval = lessonInterval(reserved.date, reserved.slotId);
    await db
      .prepare(
        "INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,kind,status,room_id,slot_id,starts_at,ends_at) VALUES('existing','group-b','course','teacher','lecture','scheduled','room-b',?,?,?)",
      )
      .run(reserved.slotId, interval.startsAt, interval.endsAt);
    await assert.rejects(() => confirmScheduleDraft(actor, preview.draftId, { now }), {
      code: 'DRAFT_CHANGED',
    });
    assert.equal(await count(), 1);
    const replacement = await previewScheduleDraft(actor, input, { ...options, key: '' });
    assert.equal(replacement.source, 'algorithm');
    assert.ok(
      replacement.rows
        .filter((r) => r.slotId)
        .every((r) => r.date !== reserved.date || r.slotId !== reserved.slotId),
    );
    await db.prepare("UPDATE school_faculties SET dean_id=NULL WHERE id='faculty-a'").run();
    await assert.rejects(() => confirmScheduleDraft(actor, replacement.draftId, { now }), {
      status: 403,
    });
    await db.prepare("UPDATE school_faculties SET dean_id='dean-a' WHERE id='faculty-a'").run();
    const [a, b] = await Promise.all([
      confirmScheduleDraft(actor, replacement.draftId, { now }),
      confirmScheduleDraft(actor, replacement.draftId, { now }),
    ]);
    assert.equal(a.count, 3);
    assert.equal(b.count, 3);
    assert.notEqual(a.repeated, b.repeated);
    assert.equal(await count(), 4);
    const independent = await db
      .prepare(
        "SELECT s.starts_at,s.ends_at,s.room_id,p.kind FROM school_lessons s JOIN school_lessons p ON p.id=s.practice_id WHERE s.kind='srsp'",
      )
      .get();
    assert.deepEqual(
      [independent.starts_at, independent.ends_at, independent.room_id, independent.kind],
      [null, null, null, 'practice'],
    );
    const covered = await previewScheduleDraft(admin, input, options);
    assert.equal(covered.covered, 3);
    assert.equal(covered.rows.length, 0);
    assert.equal(covered.draftId, null);
    const rollback = await previewScheduleDraft(
      admin,
      { ...input, start: '2027-09-20', end: '2027-09-22' },
      options,
    );
    await db.exec(
      "CREATE TRIGGER cancel_batch BEFORE INSERT ON school_lessons WHEN NEW.kind='srsp' BEGIN SELECT RAISE(ABORT,'Test rollback'); END;",
    );
    await assert.rejects(() => confirmScheduleDraft(admin, rollback.draftId, { now }));
    assert.equal(await count(), 4);
    await db.exec('DROP TRIGGER cancel_batch');
    assert.equal((await confirmScheduleDraft(admin, rollback.draftId, { now })).count, 3);
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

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
    // Two groups in the same school share one instructor. PE and databases must use
    // their subject buildings even when the school's home building differs.
    await db.exec(`
      INSERT INTO school_buildings(id,name,address) VALUES('aiu-building-2','Campus 2','2'),('aiu-building-7','Campus 7','7');
      INSERT INTO school_rooms(id,name,name_key,capacity,type) VALUES('gym','Gym','gym',30,'ordinary'),('lab','Lab','lab',30,'ordinary'),
      ('gen','Ordinary','gen',25,'ordinary'),('pc','Computer lab','pc',35,'computer');
      INSERT INTO school_room_buildings(room_id,building_id) VALUES('gym','aiu-building-2'),('lab','aiu-building-7'),('gen','aiu-building-2'),('pc','aiu-building-7');
      INSERT INTO school_groups(id,name,name_key,course,program,intake_year,language) VALUES('group-a2','A2','a2',1,'DS',2027,'ru');
      INSERT INTO school_subjects(id,name,name_key) VALUES('db','Базы данных','db'),('pe','Физическая культура','pe');
      INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester)
        SELECT g.id,s.id,2027,2 FROM school_groups g CROSS JOIN school_subjects s WHERE g.id IN ('group-a','group-a2') AND s.id IN ('pe','db');
      INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES('teacher','db'),('teacher','pe');
      INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
        SELECT 'teacher',group_id,subject_id FROM school_group_subjects WHERE academic_year=2027 AND semester=2;`);
    const modern = {
      scope: 'school',
      schoolId: 'faculty-a',
      academicYear: 2027,
      semester: 2,
      start: '2028-01-10',
      end: '2028-01-16',
      subjectIds: [],
      weekdays: [1, 2],
      firstSlot: 1,
      lastSlot: 8,
      slotIndexes: [1, 2, 3, 4, 5, 7, 8],
      goal: 'early',
    };
    const plain = { now, key: '' };
    const query = (change = {}) => previewScheduleDraft(actor, { ...modern, ...change }, plain);
    await assert.rejects(() => query({ schoolId: 'faculty-b' }), { status: 403 });
    await assert.rejects(() => query({ subjectIds: ['unassigned'] }), { status: 422 });
    await assert.rejects(() => query({ buildingId: 'aiu-building-2' }), { status: 422 });
    await assert.rejects(() => query({ slotIndexes: [1, 1] }), { status: 422 });
    const shared = await query();
    assert.equal(shared.totalRows, 12);
    assert.equal(shared.totalSkips, 0);
    assert.deepEqual(
      shared.groupSummary.map((g) => g.planned),
      [6, 6],
    );
    const physical = shared.rows.filter((row) => row.kind !== 'srsp');
    for (const row of physical) {
      assert.equal(row.teacherId, 'teacher');
      if (row.kind === 'practice') assert.equal(row.roomId, row.subjectId === 'pe' ? 'gym' : 'pc');
      assert.equal(row.buildingId, row.subjectId === 'pe' ? 'aiu-building-2' : 'aiu-building-7');
      assert.ok(modern.slotIndexes.includes(Number(row.slotId.slice(1))));
    }
    for (const [index, row] of physical.entries()) {
      for (const other of physical.slice(index + 1)) {
        if (row.date !== other.date) continue;
        const separation = Math.abs(Number(row.slotId.slice(1)) - Number(other.slotId.slice(1)));
        assert.ok(separation >= (row.buildingId === other.buildingId ? 1 : 3));
      }
    }
    const single = await query({ subjectIds: ['pe'], weekdays: [1], slotIndexes: [2] });
    assert.equal(single.totalRows, 1);
    assert.ok(single.rows.every((r) => r.subjectId === 'pe' && r.slotId === 'p2'));
    // A lesson outside the selected period numbers still reserves two transfer slots
    // for the same teacher, including when the existing class belongs to another school.
    const morning = lessonInterval('2028-01-10', 'p1');
    await db
      .prepare(
        "INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,kind,status,room_id,slot_id,starts_at,ends_at) VALUES('offsite','group-b','course','teacher','lecture','scheduled','lab','p1',?,?)",
      )
      .run(morning.startsAt, morning.endsAt);
    await assert.rejects(() => confirmScheduleDraft(actor, single.draftId, { now }), {
      code: 'DRAFT_CHANGED',
    });
    assert.equal(
      (await query({ subjectIds: ['pe'], weekdays: [1], slotIndexes: [2, 3] })).totalRows,
      0,
    );
    assert.equal(
      (await query({ subjectIds: ['pe'], weekdays: [1], slotIndexes: [4] })).rows[0].slotId,
      'p4',
    );
    // Isolate group travel as well: a different instructor travels nowhere, but
    // the group cannot move from its previous room unless two periods are free.
    await db.exec(
      "UPDATE school_lessons SET group_id='group-a',teacher_id='dean-a',kind='practice' WHERE id='offsite'",
    );
    const groupQuery = {
      scope: 'group',
      groupId: 'group-a',
      schoolId: undefined,
      subjectIds: ['pe'],
      weekdays: [1],
    };
    assert.equal((await query({ ...groupQuery, slotIndexes: [2, 3] })).totalRows, 0);
    assert.equal((await query({ ...groupQuery, slotIndexes: [4] })).rows[0].slotId, 'p4');
    const future = await query();
    const result = await confirmScheduleDraft(actor, future.draftId, { now });
    assert.equal(result.count, future.totalRows);
    const wrong = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM school_lessons s JOIN school_lessons p ON p.id=s.practice_id WHERE s.kind='srsp' AND (s.group_id<>p.group_id OR s.subject_id<>p.subject_id)",
      )
      .get();
    assert.equal(wrong.n, 0);
    assert.equal((await query()).covered, 12);
    await db.exec(`
      INSERT INTO auth_users(id,name,role,email,password_hash,created_at) VALUES
        ('auto','Unassigned','teacher','auto@test.invalid','unused',0),
        ('a-kk','Other language','teacher','kk@test.invalid','unused',0);
      INSERT INTO school_subjects(id,name,name_key) VALUES('optional','Optional','optional');
      INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester) VALUES('group-a','optional',2027,2);
      INSERT INTO school_teacher_subjects(teacher_id,subject_id) VALUES('auto','optional'),('dean-b','optional'),('a-kk','optional');
      INSERT INTO school_teacher_languages(teacher_id,language) VALUES('auto','ru'),('dean-b','ru'),('a-kk','kk');
    `);
    const autoQuery = {
      ...groupQuery,
      subjectIds: ['optional'],
      start: '2028-01-17',
      end: '2028-01-21',
    };
    const automatic = await query(autoQuery);
    assert.equal(automatic.totalRows, 3);
    assert.ok(automatic.rows.every((r) => r.teacherId === 'auto'));
    const assigned = async () =>
      Number(
        (
          await db
            .prepare(
              "SELECT COUNT(*) AS n FROM school_teaching_assignments WHERE subject_id='optional' AND group_id='group-a'",
            )
            .get()
        ).n,
      );
    assert.equal(await assigned(), 0);
    // Qualifying a previously ineligible preferred teacher invalidates the saved selection.
    await db.exec(
      "INSERT INTO school_teaching_assignments VALUES('teacher','group-a','optional'); INSERT INTO school_teacher_subjects VALUES('teacher','optional')",
    );
    await assert.rejects(() => confirmScheduleDraft(actor, automatic.draftId, { now }), {
      code: 'DRAFT_CHANGED',
    });
    assert.ok((await query(autoQuery)).rows.every((r) => r.teacherId === 'teacher'));
    await db.exec(
      "DELETE FROM school_teacher_subjects WHERE teacher_id='teacher' AND subject_id='optional'; DELETE FROM school_teaching_assignments WHERE teacher_id='teacher' AND subject_id='optional'",
    );
    const autoConfirmed = await query(autoQuery);
    await db.exec(
      "CREATE TRIGGER reject_auto_batch BEFORE INSERT ON school_lessons WHEN NEW.subject_id='optional' BEGIN SELECT RAISE(ABORT,'Test rollback'); END;",
    );
    await assert.rejects(() => confirmScheduleDraft(actor, autoConfirmed.draftId, { now }));
    assert.equal(await assigned(), 0);
    await db.exec('DROP TRIGGER reject_auto_batch');
    assert.equal((await confirmScheduleDraft(actor, autoConfirmed.draftId, { now })).count, 3);
    assert.equal(await assigned(), 1);
    // The same shared discipline keeps its configured campus for groups in two different faculties.
    await db.exec(
      "INSERT INTO school_subject_buildings(subject_id,building_id) VALUES ('course','aiu-building-7')",
    );
    for (const groupId of ['group-a', 'group-b']) {
      const sharedCourse = await previewScheduleDraft(
        admin,
        {
          ...modern,
          scope: 'group',
          groupId,
          schoolId: undefined,
          semester: 1,
          start: '2027-10-04',
          end: '2027-10-08',
          subjectIds: ['course'],
        },
        plain,
      );
      assert.equal(sharedCourse.totalRows, 3);
      assert.ok(
        sharedCourse.rows
          .filter((r) => r.kind !== 'srsp')
          .every((r) => r.buildingId === 'aiu-building-7'),
      );
    }
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, getDatabase } from '../database/connection.mjs';
import { listNotifications, readNotifications } from '../lib/studyhub/notifications.mjs';
import { reviewSubmission, saveDirectory } from '../lib/studyhub/auth-store.mjs';

test('the notification feed scopes real events, decisions and receipts to the active profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studyhub-notices-'));
  process.env.STUDYHUB_DATA_DIR = dir;
  process.env.DATABASE_URL = '';
  const actors = [
    ['student', 'student', 'group'],
    ['peer', 'student', 'group'],
    ['new', 'student', null],
    ['teacher', 'teacher', null],
    ['dean', 'dean', null],
    ['other', 'dean', null],
    ['admin', 'admin', null],
  ].map(([id, role, groupId]) => ({ id, role, groupId }));
  const [student, peer, unassigned, teacher, dean, foreignDean, admin] = actors;
  const kinds = async (actor) =>
    (await listNotifications(actor)).items.map((item) => item.kind).sort();
  try {
    const db = await getDatabase();
    await db.exec(
      "INSERT INTO school_groups(id,name,name_key,course,program) VALUES('group','Group','group',1,'DS')",
    );
    for (const user of actors)
      await db
        .prepare(
          `INSERT INTO auth_users(id,email,name,role,group_id,password_hash,created_at)
        VALUES(?,?,?,?,?,'unused',0)`,
        )
        .run(user.id, user.id + '@example.test', user.id, user.role, user.groupId);
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const tomorrow = new Date(Date.now() + 86400000).toISOString();
    await db.exec(`INSERT INTO school_faculties(id,name,abbreviation,dean_id) VALUES ('f','School','F','dean');
      INSERT INTO school_programs(code,official_code,name,faculty_id) VALUES ('DS','123','DS','f');
      INSERT INTO school_subjects(id,name,name_key) VALUES('course','Subject','subject');
      INSERT INTO school_teaching_assignments VALUES('teacher','group','course');
      INSERT INTO school_files(id,name,mime_type,contents,bytes) VALUES('file','test.txt','text/plain',X'41',1);`);
    await db
      .prepare("INSERT INTO auth_registration_consents VALUES('new','v1','v1',?)")
      .run(yesterday);
    await db
      .prepare("INSERT INTO school_announcements VALUES('notice','News','News body',?)")
      .run(yesterday);
    await db
      .prepare("INSERT INTO school_announcements VALUES('scheduled','Future','Later',?)")
      .run(tomorrow);
    await db
      .prepare(
        `INSERT INTO school_assignments(id,subject_id,group_id,teacher_id,title,type,description,steps_json,due_at)
      VALUES ('work','course','group','teacher','Task','practice','Description','[]',?)`,
      )
      .run(tomorrow);
    await db
      .prepare(
        `INSERT INTO school_work_notifications VALUES ('publication','work',NULL,'assignment',?)`,
      )
      .run(yesterday);
    await db
      .prepare(
        `INSERT INTO school_submissions(id,assignment_id,student_id,file_id,status,submitted_at)
      VALUES ('submission','work','student','file','submitted',?)`,
      )
      .run(yesterday);
    await db
      .prepare(
        `INSERT INTO school_grade_permissions
      (id,teacher_id,student_id,group_id,subject_id,target_key,target_day,target_label,reason,status,created_at)
      VALUES('permission','teacher','student','group','course','lesson:x','2020-01-01','Practice','Correction','pending',?)`,
      )
      .run(yesterday);
    assert.deepEqual(await kinds(student), ['announcement', 'assignment']);
    assert.deepEqual(await kinds(peer), ['announcement', 'assignment', 'deadline']);
    assert.deepEqual(await kinds(unassigned), ['announcement', 'welcome']);
    assert.deepEqual(await kinds(teacher), ['announcement', 'submission']);
    assert.deepEqual(await kinds(dean), ['announcement', 'permission']);
    assert.deepEqual(await kinds(foreignDean), ['announcement']);
    assert.deepEqual(await kinds(admin), ['announcement', 'permission', 'registration']);
    await saveDirectory(
      admin,
      'users',
      {
        email: 'new@example.test',
        role: 'student',
        groupId: 'group',
        version: 1,
      },
      unassigned.id,
    );
    const enrolled = await listNotifications({ ...unassigned, groupId: 'group' });
    assert.equal(enrolled.items.find((item) => item.kind === 'enrolled').href, '/schedule');
    assert.deepEqual(await kinds(admin), ['announcement', 'permission']);

    await reviewSubmission(teacher, 'submission', {
      action: 'return',
      version: 1,
      comment: 'Please revise',
    });
    assert.deepEqual(await kinds(student), ['announcement', 'assignment', 'deadline', 'revision']);
    assert.deepEqual(await kinds(peer), ['announcement', 'assignment', 'deadline']);
    assert.deepEqual(await kinds(teacher), ['announcement']);
    const notice = (await listNotifications(student)).items.find(
      (item) => item.kind === 'revision',
    );
    assert.equal(notice.href, '/tasks?assignment=work');
    await readNotifications(peer, [notice.key]);
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS n FROM auth_notification_reads').get()).n,
      0,
    );
    await readNotifications(student, [notice.key]);
    await readNotifications(student, [notice.key]);
    await closeDatabase();
    assert.equal(
      (await listNotifications(student)).items.find((item) => item.key === notice.key).read,
      true,
    );
    assert.deepEqual(await kinds(foreignDean), ['announcement']);
  } finally {
    await closeDatabase();
    await rm(dir, { recursive: true, force: true });
  }
});

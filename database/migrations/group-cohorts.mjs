import { academicGroupReportView } from './academic-data.mjs';
import {
  cohortSchema,
  cohortDirectoryView,
  officialGroupIndex,
  preventNewSections,
} from '../group-cohorts.mjs';
import { SUBGROUP_CAPACITY, syncStudentSubgroups } from '../student-subgroups.mjs';

// Run inside one serialized transaction. Existing teaching/group and student IDs never move.
export async function normalizeGroupCohorts(db) {
  await db.exec(cohortSchema);
  const missing = await db
    .prepare(
      `SELECT extra.id,main.id AS parent,main.name
    FROM school_groups extra
    LEFT JOIN school_groups main ON main.section_no=1 AND main.program=extra.program
      AND main.intake_year=extra.intake_year AND main.language=extra.language AND main.admission_track=extra.admission_track
    LEFT JOIN school_group_streams mapped ON mapped.group_id=extra.id
    WHERE extra.section_no>1 AND mapped.group_id IS NULL ORDER BY main.id,extra.section_no`,
    )
    .all();
  if (missing.some((row) => !row.parent))
    throw Error('A teaching stream has no matching official cohort');
  const parents = new Map();
  for (const row of missing) {
    if (!parents.has(row.parent)) parents.set(row.parent, [row.parent]);
    parents.get(row.parent).push(row.id);
  }
  for (const [parent, ids] of parents) {
    const occupied = await db
      .prepare('SELECT MAX(subgroup) AS n FROM school_stream_subgroups WHERE cohort_id=?')
      .get(parent);
    let number = Number(occupied.n ?? 0);
    for (const id of ids) {
      if (await db.prepare('SELECT 1 FROM school_group_streams WHERE group_id=?').get(id)) continue;
      await db
        .prepare('INSERT INTO school_group_streams(group_id,cohort_id) VALUES (?,?)')
        .run(id, parent);
      const { n } = await db
        .prepare("SELECT COUNT(*) AS n FROM auth_users WHERE role='student' AND group_id=?")
        .get(id);
      const previous = await db
        .prepare(
          'SELECT student_id,subgroup,seat FROM school_student_subgroups WHERE group_id=? ORDER BY subgroup,seat',
        )
        .all(id);
      const oldNumbers = [...new Set(previous.map((member) => Number(member.subgroup)))];
      const required = Math.max(1, Math.ceil(Number(n) / SUBGROUP_CAPACITY), oldNumbers.length);
      const replacement = new Map();
      for (let i = 0; i < required; i++) {
        number++;
        await db
          .prepare(
            'INSERT INTO school_stream_subgroups(group_id,cohort_id,subgroup) VALUES (?,?,?)',
          )
          .run(id, parent, number);
        if (i < oldNumbers.length) replacement.set(oldNumbers[i], number);
      }
      // Preserve existing seats and memberships while giving parallel classes disjoint numbers.
      if (
        previous.some(
          (member) => replacement.get(Number(member.subgroup)) !== Number(member.subgroup),
        )
      ) {
        await db.prepare('DELETE FROM school_student_subgroups WHERE group_id=?').run(id);
        for (let start = 0; start < previous.length; start += 100) {
          const batch = previous.slice(start, start + 100);
          await db
            .prepare(
              'INSERT INTO school_student_subgroups(student_id,group_id,subgroup,seat) VALUES ' +
                batch.map(() => '(?,?,?,?)').join(','),
            )
            .run(
              ...batch.flatMap((member) => [
                member.student_id,
                id,
                replacement.get(Number(member.subgroup)),
                member.seat,
              ]),
            );
        }
      }
      if (id !== parent)
        await db
          .prepare(
            `UPDATE school_groups SET name=(SELECT g.name FROM school_groups g WHERE g.id=?),
        name_key=?, version=version+1 WHERE id=?`,
          )
          .run(parent, 'stream:' + id, id);
    }
  }
  await syncStudentSubgroups(db);
  await db.exec(officialGroupIndex);
  await db.exec(cohortDirectoryView(db.dialect));
  await refreshGroupReport(db);
  await db.exec(preventNewSections(db.dialect));
  const invalid = await db
    .prepare(
      `SELECT 1 FROM auth_users u JOIN school_group_streams st ON st.group_id=u.group_id
    LEFT JOIN school_student_subgroups m ON m.student_id=u.id AND m.group_id=u.group_id
    LEFT JOIN school_stream_subgroups n ON n.group_id=st.group_id AND n.subgroup=m.subgroup
    WHERE u.role='student' AND n.subgroup IS NULL LIMIT 1`,
    )
    .get();
  if (invalid) throw Error('Student subgroup is not reserved for the teaching stream');
  return { linked: missing.length };
}

export async function refreshGroupReport(db) {
  const view = academicGroupReportView(db.dialect, true);
  if (db.dialect === 'postgres') {
    await db.exec(view.replace('CREATE VIEW', 'CREATE OR REPLACE VIEW'));
  } else {
    await db.exec('DROP VIEW IF EXISTS school_academic_groups;' + view);
  }
}

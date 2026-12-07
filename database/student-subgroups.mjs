export const SUBGROUP_CAPACITY = 25;

export const studentSubgroupsSchema = `
  CREATE TABLE IF NOT EXISTS school_student_subgroups (
    student_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL REFERENCES school_groups(id) ON DELETE CASCADE,
    subgroup INTEGER NOT NULL CHECK(subgroup >= 1 AND subgroup=CAST(subgroup AS INTEGER)),
    seat INTEGER NOT NULL CHECK(seat BETWEEN 1 AND ${SUBGROUP_CAPACITY} AND seat=CAST(seat AS INTEGER)),
    UNIQUE(group_id, subgroup, seat)
  );
`;

// Call inside the same serialized transaction as enrollment or a bulk roster import.
export async function syncStudentSubgroups(db, groupId) {
  const args = groupId ? [groupId] : [];
  await db
    .prepare(
      `DELETE FROM school_student_subgroups
    WHERE NOT EXISTS (SELECT 1 FROM auth_users u WHERE u.id=school_student_subgroups.student_id
      AND u.role='student' AND u.group_id=school_student_subgroups.group_id)`,
    )
    .run();
  const roster = await db
    .prepare(
      `SELECT u.id,u.group_id,m.subgroup,m.seat
    FROM auth_users u LEFT JOIN school_student_subgroups m ON m.student_id=u.id
    WHERE u.role='student' AND u.group_id IS NOT NULL ${groupId ? 'AND u.group_id=?' : ''}`,
    )
    .all(...args);
  const inserts = planSubgroupAssignments(roster);
  // Keep each statement below the SQLite parameter limit and batch network writes for Postgres.
  for (let start = 0; start < inserts.length; start += 150) {
    const batch = inserts.slice(start, start + 150);
    await db
      .prepare(
        `INSERT INTO school_student_subgroups(student_id,group_id,subgroup,seat)
      VALUES ${batch.map(() => '(?,?,?,?)').join(',')}`,
      )
      .run(...batch.flat());
  }
  return inserts.length;
}

export function planSubgroupAssignments(roster) {
  const groups = new Map();
  // Assign in stable ID order independently of database collation or a change to a student's name.
  for (const row of [...roster].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (!groups.has(row.group_id)) groups.set(row.group_id, []);
    groups.get(row.group_id).push(row);
  }
  const inserts = [];
  for (const [group, members] of groups) {
    const seats = new Map();
    for (const member of members) {
      if (member.subgroup == null) continue;
      const number = Number(member.subgroup);
      if (!seats.has(number)) seats.set(number, new Set());
      seats.get(number).add(Number(member.seat));
    }
    if (members.length <= SUBGROUP_CAPACITY && !seats.size) continue;
    for (let number = 1; number <= Math.ceil(members.length / SUBGROUP_CAPACITY); number++) {
      if (!seats.has(number)) seats.set(number, new Set());
    }
    for (const member of members) {
      if (member.subgroup != null) continue;
      const [subgroup, occupied] = [...seats].sort(
        ([a, left], [b, right]) => left.size - right.size || a - b,
      )[0];
      let seat = 1;
      while (occupied.has(seat)) seat++;
      occupied.add(seat);
      inserts.push([member.id, group, subgroup, seat]);
    }
  }
  return inserts;
}

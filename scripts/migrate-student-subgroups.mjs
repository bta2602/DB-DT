import { getDatabase } from '../database/connection.mjs';
import { studentSubgroupsSchema, syncStudentSubgroups } from '../database/student-subgroups.mjs';

const db = await getDatabase();
try {
  const count = await db.transaction(async (tx) => {
    await tx.exec(studentSubgroupsSchema);
    await syncStudentSubgroups(tx);
    return (await tx.prepare('SELECT count(*) AS total FROM school_student_subgroups').get()).total;
  });
  console.log('Students assigned to subgroups:', Number(count));
} finally {
  await db.close();
}

import { academicStudentName } from './academic-data.mjs';
import { joinUserName, splitLegacyName } from '../../lib/studyhub/user-names.mjs';

// Only untouched profiles reproduced exactly by the expansion seed are eligible.
export async function diversifyDemoNames(client) {
  const { rows } = await client.query(`SELECT u.id,u.name,
     (u.id ~ '^u26-[0-9a-z]+$' AND u.email LIKE 'enrollment.%@studyhub.test' AND u.version=1
      AND NOT EXISTS(SELECT 1 FROM school_issued_records r WHERE r.user_id=u.id)
      AND NOT EXISTS(SELECT 1 FROM auth_profile_corrections c WHERE c.account_id=u.id)) AS eligible
    FROM auth_users u WHERE u.role='student' ORDER BY u.id`);
  const occupied = new Set(rows.map((row) => row.name));
  const kept = new Set();
  const candidates = [];
  for (const row of rows) {
    const index = row.eligible ? 2800 + parseInt(row.id.slice(4), 36) : 0;
    const language =
      row.eligible &&
      ['kk', 'ru'].find(
        (lang) => joinUserName(splitLegacyName(academicStudentName(index, lang))) === row.name,
      );
    if (language) candidates.push({ ...row, index, language });
    else kept.add(row.name);
  }
  const changes = [];
  for (const row of candidates) {
    if (!kept.has(row.name)) {
      kept.add(row.name);
      continue;
    }
    for (let offset = 1; offset <= 40; offset++) {
      const parts = splitLegacyName(academicStudentName(row.index, row.language, offset));
      const name = joinUserName(parts);
      if (occupied.has(name)) continue;
      occupied.add(name);
      changes.push({ id: row.id, name, patronymic: parts.patronymic });
      break;
    }
  }
  const updated = await client.query(
    `UPDATE auth_users u SET name=x.name,patronymic=x.patronymic,version=u.version+1
    FROM jsonb_to_recordset($1::jsonb) x(id text,name text,patronymic text)
    WHERE u.id=x.id AND u.version=1`,
    [JSON.stringify(changes)],
  );
  if (updated.rowCount !== changes.length) throw Error('Demo identities changed during update');
  return changes.length;
}

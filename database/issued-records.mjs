import { formatFullDate } from '../lib/studyhub/client-utils.ts';

export const issuedRecordsSchema = `
  CREATE TABLE IF NOT EXISTS school_issued_records (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    digest TEXT NOT NULL,
    origin TEXT NOT NULL,
    document TEXT NOT NULL,
    issued_at TEXT NOT NULL DEFAULT '',
    UNIQUE(user_id,digest)
  );
`;

// Old snapshots contain only the date printed on the document. Preserve that
// precision; new issues store the campus date and exact time with its offset.
const calendars = new Map();
export function legacyRecordDay(document) {
  const { language, record } = JSON.parse(document);
  const label = record?.date?.split(' · ').at(-1)?.replace(/\s+/gu, ' ').trim();
  const year = label?.match(/\b(\d{4})\b/u)?.[1];
  if (!year || !['kk', 'ru', 'en'].includes(language)) return '';
  const key = year + language;
  if (!calendars.has(key)) {
    const dates = new Map();
    for (
      let day = new Date(year + '-01-01T12:00:00Z');
      day.getUTCFullYear() === Number(year);
      day.setUTCDate(day.getUTCDate() + 1)
    ) {
      const iso = day.toISOString().slice(0, 10);
      dates.set(formatFullDate(iso, language, 'long').replace(/\s+/gu, ' '), iso);
    }
    calendars.set(key, dates);
  }
  return calendars.get(key).get(label) ?? '';
}

export const issuedHistoryIndex = `CREATE INDEX IF NOT EXISTS issued_records_owner_history
  ON school_issued_records(user_id, issued_at DESC, token DESC);`;
export const issuedHistoryUpgrade =
  "ALTER TABLE school_issued_records ADD COLUMN IF NOT EXISTS issued_at TEXT NOT NULL DEFAULT '';";

export function migrateSqliteIssuedHistory(sqlite) {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    if (
      !sqlite
        .prepare('PRAGMA table_info(school_issued_records)')
        .all()
        .some((c) => c.name === 'issued_at')
    ) {
      sqlite.exec(
        "ALTER TABLE school_issued_records ADD COLUMN issued_at TEXT NOT NULL DEFAULT ''",
      );
    }
    const update = sqlite.prepare('UPDATE school_issued_records SET issued_at=? WHERE token=?');
    for (const row of sqlite
      .prepare("SELECT token,document FROM school_issued_records WHERE issued_at=''")
      .all()) {
      const day = legacyRecordDay(row.document);
      if (day) update.run(day, row.token);
    }
    sqlite.exec(issuedHistoryIndex);
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

// Run inside the operator's transaction after checking the target database.
export async function migratePostgresIssuedHistory(client) {
  await client.query(issuedHistoryUpgrade);
  // An older application instance may still insert a snapshot during rollout.
  await client.query(`ALTER TABLE school_issued_records ALTER COLUMN issued_at SET DEFAULT
    (to_char(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Qyzylorda','YYYY-MM-DD"T"HH24:MI:SS.MS') || '+05:00')`);
  const { rows } = await client.query(
    "SELECT token,document FROM school_issued_records WHERE issued_at=''",
  );
  const dates = rows
    .map(({ token, document }) => [token, legacyRecordDay(document)])
    .filter(([, day]) => day);
  if (dates.length) {
    await client.query(
      `UPDATE school_issued_records r SET issued_at=d.day
      FROM unnest($1::text[], $2::text[]) d(token,day) WHERE d.token=r.token AND r.issued_at=''`,
      [dates.map(([token]) => token), dates.map(([, day]) => day)],
    );
  }
  await client.query(issuedHistoryIndex);
}

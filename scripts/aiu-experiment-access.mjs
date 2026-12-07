import { generateAccountPassword } from './account-password.mjs';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../lib/studyhub/auth-store.mjs';

export async function target(db) {
  const {
    rows: [row],
  } = await db.query(`SELECT current_database() db,
    current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch,
    EXISTS (SELECT 1 FROM studyhub_settings WHERE key='aiu_journal_2026') aiu`);
  if (
    row.db !== 'studyhub_experiment' ||
    row.project !== 'spring-lab-59208673' ||
    row.branch !== 'br-gentle-bread-bh2t27bb' ||
    !row.aiu
  )
    throw Error('Expected the isolated AIU 2026 experiment database.');
}

export async function accountHashes(people, filename, reuse = false) {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const location = relative(repo, resolve(filename));
  if (
    !location.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) &&
    !isAbsolute(location)
  )
    throw Error('Keep the private credential file outside the repository.');
  let records;
  try {
    records = JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    records = people.map(({ email, role, name }) => ({
      email,
      role,
      name,
      password: generateAccountPassword(20),
    }));
    await writeFile(filename, JSON.stringify(records, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  const digest = createHash('sha256').update(JSON.stringify(records)).digest('hex');
  const cacheFile = filename + '.scrypt';
  let cache;
  if (reuse) {
    try {
      cache = JSON.parse(await readFile(cacheFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const byEmail = new Map(records.map((record) => [record.email, record]));
  if (byEmail.size !== people.length) throw Error('Unexpected credential manifest.');
  for (let i = 0; i < people.length; i += 2) {
    await Promise.all(
      people.slice(i, i + 2).map(async (person) => {
        const record = byEmail.get(person.email);
        if (
          !record ||
          record.role !== person.role ||
          typeof record.password !== 'string' ||
          record.password.length < 20
        )
          throw Error('Credential manifest does not match the expected cohorts.');
        const saved = cache?.digest === digest ? cache.hashes?.[person.email] : null;
        person.password_hash =
          typeof saved === 'string' && saved.startsWith('scrypt$32768$8$3$')
            ? saved
            : await hashPassword(record.password);
      }),
    );
  }
  if (reuse && cache?.digest !== digest) {
    const hashes = Object.fromEntries(people.map((p) => [p.email, p.password_hash]));
    await writeFile(cacheFile, JSON.stringify({ digest, hashes }), { mode: 0o600 });
  }
}

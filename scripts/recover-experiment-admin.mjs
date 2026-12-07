// For the operator of the experiment when its only administrator is locked out.
// After verifying ownership: node --env-file=.env.local scripts/recover-experiment-admin.mjs <sign-in email>
import { createInterface } from 'node:readline/promises';
import pg from 'pg';
import { target } from './aiu-experiment-access.mjs';
import { closeDatabase } from '../database/connection.mjs';
import { normalizeEmail } from '../lib/studyhub/auth-store.mjs';
import { reviewRecovery } from '../lib/studyhub/password-recovery.mjs';

if (!process.stdin.isTTY || !process.stdout.isTTY || !process.env.DATABASE_URL)
  throw new Error('Откройте интерактивный терминал с подключением к экспериментальной базе.');
const email = normalizeEmail(process.argv[2]);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  await client.connect();
  await target(client);
  const {
    rows: [admin],
  } = await client.query("SELECT id FROM auth_users WHERE role='admin' AND email=$1", [email]);
  if (!admin) throw new Error('Администратор с таким адресом не найден.');
  if (
    (
      await terminal.question('Личность владельца проверена? Введите ДА для выдачи кода: ')
    ).trim() === 'ДА'
  ) {
    const { code } = await reviewRecovery(admin, {
      userId: admin.id,
      action: 'issue',
      verified: true,
    });
    console.log('Передайте код владельцу лично. Срок действия — 20 минут.\n' + code);
  }
} finally {
  terminal.close();
  await client.end();
  await closeDatabase();
}

import { getDatabase, closeDatabase, databaseErrorInfo } from '../database/connection.mjs';
import { migratePostgresAccountsAndAina } from '../database/migrations/accounts-and-aina.mjs';
import { assertMaintenanceTarget } from './postgres-target.mjs';

const args = process.argv.slice(2);
if (args.length !== 3 || args[0] !== '--host' || args[2] !== '--apply')
  throw new Error('Укажите --host <прямой хост базы> --apply.');
const directUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_DATABASE_URL;
assertMaintenanceTarget(directUrl, args[1]);
const url = new URL(directUrl);
if (!url.port) url.port = '5432';
process.env.DATABASE_URL = url.href;
try {
  const db = await getDatabase();
  const assigned = await db.transaction(migratePostgresAccountsAndAina);
  console.log(
    'Схема аккаунтов и учебного кабинета обновлена. Новых назначений в подгруппы:',
    assigned,
  );
} catch (error) {
  console.error('Ошибка миграции PostgreSQL:', databaseErrorInfo(error));
  process.exitCode = 1;
} finally {
  await closeDatabase();
}

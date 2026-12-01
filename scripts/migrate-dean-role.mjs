import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { migratePostgresDeanRole } from '../database/migrations/dean-role.mjs';
import { assertMaintenanceTarget } from './postgres-target.mjs';

export function parseDeanTarget(args, env = process.env) {
  const [hostFlag, host, applyFlag] = args;
  if (args.length !== 3 || hostFlag !== '--host' || applyFlag !== '--apply')
    throw new Error(
      'Команда: node --env-file=<приватный файл> scripts/migrate-dean-role.mjs --host <проверенный хост> --apply',
    );

  let url;
  try {
    url = new URL(env.DATABASE_URL_UNPOOLED || env.DIRECT_DATABASE_URL);
  } catch {
    throw new Error('Укажите DATABASE_URL_UNPOOLED или DIRECT_DATABASE_URL.');
  }
  assertMaintenanceTarget(url, host);

  // Pin the verified port so PGPORT cannot select a different endpoint.
  if (!url.port) url.port = '5432';
  return url.href;
}

export async function main(args = process.argv.slice(2), env = process.env) {
  const connectionString = parseDeanTarget(args, env);
  const client = new Client({ connectionString, connectionTimeoutMillis: 15000 });
  try {
    await client.connect();
    await migratePostgresDeanRole(client);
    console.log('Роль dean доступна в PostgreSQL.');
  } catch (error) {
    throw new Error(
      String(error.message)
        .replaceAll(connectionString, '[database URL]')
        .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[database URL]'),
    );
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

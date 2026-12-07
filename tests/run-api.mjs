import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { TestClient } from './http-client.mjs';
import { setApiFixturePasswords } from './api-accounts.mjs';

// Tests always get a new database; presentation data and .env.local are untouched.
const root = fileURLToPath(new URL('../', import.meta.url));
const nextBin = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const directory = await mkdtemp(join(tmpdir(), 'studyhub-api-tests-'));
const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const baseUrl = `http://127.0.0.1:${port}`;
const environment = {
  ...process.env,
  // Keep tests on their temporary SQLite database, even when .env.local configures Postgres.
  DATABASE_URL: '',
  STUDYHUB_DATA_DIR: directory,
  STUDYHUB_DEMO_MODE: 'false',
  STUDYHUB_ORIGIN: baseUrl,
  TEST_BASE_URL: baseUrl,
  NEXT_TELEMETRY_DISABLED: '1',
};
let server;
let serverOutput = '';
let passed = false;

async function run(args, extraEnvironment = {}) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...environment, ...extraEnvironment },
    stdio: 'inherit',
    windowsHide: true,
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error(`Test command failed: ${args[0]} (exit ${code})`);
}

async function startServer(demoMode = 'false', dataDirectory = directory) {
  serverOutput = '';
  server = spawn(
    process.execPath,
    [nextBin, 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    {
      cwd: root,
      env: { ...environment, STUDYHUB_DEMO_MODE: demoMode, STUDYHUB_DATA_DIR: dataDirectory },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  for (const stream of [server.stdout, server.stderr]) {
    stream.on('data', (chunk) => {
      serverOutput = (serverOutput + chunk).slice(-12000);
    });
  }
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Test server exited: ${server.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/session`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {
      /* The listening socket may not be ready yet. */
    }
    await delay(300);
  }
  throw new Error('Test server did not become ready within 60 seconds.');
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const stopped = once(server, 'exit');
  server.kill();
  const finished = await Promise.race([stopped.then(() => true), delay(5000).then(() => false)]);
  if (!finished) {
    server.kill('SIGKILL');
    await stopped;
  }
  server = null;
}

try {
  await access(join(root, '.next', 'BUILD_ID')).catch(() => {
    throw new Error('Run npm run build before npm test.');
  });
  await run(
    [
      '--test',
      '--test-reporter=spec',
      'tests/browser-storage.test.mjs',
      'tests/schedule-preferences.test.mjs',
      'tests/password-policy.test.mjs',
      'tests/password-recovery.test.mjs',
      'tests/teacher-filters.test.mjs',
      'tests/journal-columns.test.mjs',
      'tests/student-journal.test.mjs',
      'tests/grade-scale.test.mjs',
      'tests/student-subjects.test.mjs',
      'tests/student-task-filters.test.mjs',
      'tests/demo-academic.test.mjs',
      'tests/schedule-filters.test.mjs',
      'tests/deadlines.test.mjs',
      'tests/grading.test.mjs',
      'tests/period-marks.test.mjs',
      'tests/assessment-controls.test.mjs',
      'tests/grade-permissions.test.mjs',
      'tests/profile-photo.test.mjs',
      'tests/profile-corrections.test.mjs',
      'tests/notifications.test.mjs',
      'tests/support-history.test.mjs',
      'tests/experiment-birth-dates.test.mjs',
      'tests/registration-documents.test.mjs',
      'tests/schedule-drafts.test.mjs',
      'tests/extended-timetable.test.mjs',
      'tests/experiment-spring-curriculum.test.mjs',
      'tests/sample-reports.test.mjs',
      'tests/gemini-support.test.mjs',
      'tests/support-scope.test.mjs',
      'tests/workspace-statistics.test.mjs',
      'tests/student-subgroups.test.mjs',
      'tests/group-cohorts.test.mjs',
      'tests/cohort-directory.test.mjs',
      'tests/campus-filters.test.mjs',
      'tests/academic-coach.test.mjs',
      'tests/wellbeing-support.test.mjs',
      'tests/final-grade.test.mjs',
      'tests/postgres-target.test.mjs',
      'tests/i18n.test.mjs',
      'tests/storage.test.mjs',
      'tests/academic-rules.test.mjs',
      'tests/academic-migration.test.mjs',
      'tests/academic-client.test.mjs',
      'tests/lesson-archive-backend.test.mjs',
      'tests/lesson-display.test.mjs',
      'tests/user-names.test.mjs',
    ],
    {
      STUDYHUB_TEST_STORAGE_DIR: join(directory, 'ordinary-database'),
    },
  );
  await run(['--test', '--test-reporter=spec', 'tests/seed-upgrade.test.mjs'], {
    STUDYHUB_TEST_SEED_DIR: directory,
  });
  process.env.DATABASE_URL = '';
  process.env.STUDYHUB_DATA_DIR = directory;
  const { getDatabase, closeDatabase } = await import('../database/connection.mjs');
  try {
    const db = await getDatabase();
    environment.STUDYHUB_TEST_ACCOUNTS = await setApiFixturePasswords(db);
  } finally {
    await closeDatabase();
  }
  await startServer();
  await run(['--test', '--test-reporter=spec', 'tests/api.test.mjs']);
  await run(['--test', '--test-reporter=spec', 'tests/academic-api.test.mjs']);
  await run(['--test', '--test-reporter=spec', 'tests/lesson-archive-api.test.mjs']);
  await run(['--test', '--test-reporter=spec', 'tests/issued-records-api.test.mjs']);

  // Keep the cookie and expected records in memory, then restart the real process.
  const client = new TestClient(baseUrl);
  const { admin } = JSON.parse(environment.STUDYHUB_TEST_ACCOUNTS);
  const session = await client.login(admin.email, admin.password);
  const before = await client.bootstrap();
  await stopServer();
  await startServer();
  assert.equal((await client.session()).user.id, session.user.id);
  assert.deepEqual(await client.bootstrap(), before);
  console.log('PASS: all data and the server session survive restart.');

  await stopServer();
  const personalDirectory = join(directory, 'personal-accounts');
  await startServer('false', personalDirectory);
  const normal = new TestClient(baseUrl);
  assert.equal((await normal.session()).demoEnabled, false);
  await normal.call('/api/auth/demo', { method: 'POST', body: { role: 'admin' } }, 404);
  await run(['--test', 'tests/account-modes-api.test.mjs'], {
    STUDYHUB_DEMO_MODE: 'false',
    STUDYHUB_DATA_DIR: personalDirectory,
  });
  passed = true;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  if (serverOutput) console.error(serverOutput);
  console.error(`Test database retained for diagnosis: ${directory}`);
  process.exitCode = 1;
} finally {
  await stopServer();
  if (passed) {
    const ownedDirectory = await realpath(directory);
    const temporaryRoot = await realpath(tmpdir());
    if (
      dirname(ownedDirectory) !== temporaryRoot ||
      !basename(ownedDirectory).startsWith('studyhub-api-tests-')
    ) {
      throw new Error('Unexpected temporary directory; cleanup refused.');
    }
    await rm(ownedDirectory, { recursive: true, force: true });
  }
}

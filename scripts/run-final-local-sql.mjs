import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import process from 'node:process';
import console from 'node:console';

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'apps/api/migrations/manifest.json'), 'utf8'));
assert.ok(
  manifest.every((migration) => migration.version <= 13),
  'Migration 0014 is not authorized',
);
const temporary = resolve(mkdtempSync(join(tmpdir(), 'is488-final-sql-')));
assert.ok(temporary.startsWith(resolve(tmpdir()) + sep));
assert.ok(temporary.split(sep).at(-1).startsWith('is488-final-sql-'));
const data = join(temporary, 'pgdata');
const bin = process.env.IS488_PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin';
const executable = (name) => join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
const server = createServer();
await new Promise((resolvePort, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolvePort);
});
const port = server.address().port;
await new Promise((done) => server.close(done));
let started = false;
let startAttempted = false;
let stopped = false;
let failure;
try {
  const initialized = spawnSync(
    executable('initdb'),
    ['-D', data, '-U', 'is488_test_admin', '--auth=trust', '--encoding=UTF8', '--locale=C'],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  assert.equal(initialized.status, 0, 'Unable to initialize the isolated PostgreSQL cluster');
  startAttempted = true;
  const start = spawnSync(
    executable('pg_ctl'),
    [
      'start',
      '-D',
      data,
      '-l',
      join(temporary, 'postgres.log'),
      '-o',
      `-h 127.0.0.1 -p ${port} -k ${JSON.stringify(temporary)}`,
      '-w',
      '-t',
      '20',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  assert.equal(start.status, 0, 'Unable to start the isolated PostgreSQL cluster');
  started = true;
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/vitest/vitest.mjs'),
      'run',
      'apps/api/src/infrastructure/postgresql/postgresql.sql.test.ts',
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        IS488_SQL_TEST: '1',
        IS488_SQL_HOST: '127.0.0.1',
        IS488_SQL_PORT: String(port),
        IS488_SQL_ADMIN_USER: 'is488_test_admin',
        IS488_SQL_DATA_DIR: data,
      },
      stdio: 'inherit',
      windowsHide: true,
    },
  );
  assert.equal(result.status, 0, 'The isolated PostgreSQL suite failed');
} catch (error) {
  failure = error;
} finally {
  if (started) {
    const stopResult = spawnSync(
      executable('pg_ctl'),
      ['stop', '-D', data, '-m', 'fast', '-w', '-t', '15'],
      { windowsHide: true, timeout: 20000 },
    );
    stopped = stopResult.status === 0;
    if (!stopped) failure ??= new Error('Failed to stop the isolated PostgreSQL cluster');
  }
  if (!startAttempted || stopped) {
    try {
      rmSync(temporary, { recursive: true, force: true });
    } catch (error) {
      failure ??= error;
    }
  }
}
if (failure) throw failure;
console.log('Isolated SQL profile completed');

import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';
import { Buffer } from 'node:buffer';
const { Headers, Request } = globalThis;
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createTcpServer } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import { setTimeout } from 'node:timers';
import { randomBytes, randomUUID } from 'node:crypto';

const root = process.cwd();
const pgBin = process.env.IS488_PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin';
const initdb = join(pgBin, process.platform === 'win32' ? 'initdb.exe' : 'initdb');
const pgctl = join(pgBin, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
const openssl =
  process.env.IS488_OPENSSL_BIN ??
  (existsSync('C:/Program Files/Git/usr/bin/openssl.exe')
    ? 'C:/Program Files/Git/usr/bin/openssl.exe'
    : 'openssl');
const k6Bin =
  process.env.IS488_K6_BIN ??
  (existsSync('C:/Program Files/k6/k6.exe') ? 'C:/Program Files/k6/k6.exe' : 'k6');

const require = createRequire(join(root, 'apps/api/package.json'));
const { Client } = require('pg');
const { build } = require('esbuild');
const { hashPassword } = await import(pathToFileURL(require.resolve('better-auth/crypto')));

function freePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createTcpServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

const tempRoot = mkdtempSync(join(tmpdir(), 'is488-k6-local-'));
const dataDir = join(tempRoot, 'pgdata');
const logFile = join(tempRoot, 'postgres.log');
const auditFile = join(tempRoot, 'migrations.jsonl');
const certFile = join(tempRoot, 'cert.pem');
const keyFile = join(tempRoot, 'key.pem');
const bundledWorker = join(tempRoot, 'session.cjs');
const evidenceDir = resolve(root, 'evidence/epic-009-load');
mkdirSync(evidenceDir, { recursive: true });

const fastMode = process.env.K6_LOCAL_FAST === '1';
const profiles = (process.env.K6_PROFILES ?? 'smoke,target')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

let pgStarted = false;
let admin;
let seedClient;
let httpsServer;

try {
  const certGen = spawnSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyFile,
      '-out',
      certFile,
      '-days',
      '7',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 20000 },
  );
  assert.equal(certGen.status, 0, `OpenSSL cert generation failed: ${certGen.stderr}`);

  const pgPort = await freePort();
  const initRes = spawnSync(
    initdb,
    ['-D', dataDir, '-U', 'is488_k6_admin', '--auth=trust', '--encoding=UTF8', '--locale=C'],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(initRes.status, 0, `initdb failed: ${initRes.stderr}`);

  const startRes = spawnSync(
    pgctl,
    [
      'start',
      '-D',
      dataDir,
      '-l',
      logFile,
      '-o',
      `-h 127.0.0.1 -p ${pgPort} -c max_connections=200`,
      '-w',
      '-t',
      '20',
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(startRes.status, 0, `pg_ctl start failed: ${startRes.stderr}`);
  pgStarted = true;

  admin = new Client({
    host: '127.0.0.1',
    port: pgPort,
    user: 'is488_k6_admin',
    database: 'postgres',
  });
  await admin.connect();
  await admin.query(
    'CREATE ROLE is488_k6_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query(
    'CREATE ROLE is488_k6_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query('CREATE DATABASE is488_k6 OWNER is488_k6_migrator');
  await admin.query('REVOKE ALL ON DATABASE is488_k6 FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE is488_k6 TO is488_k6_runtime');
  const dbPriv = new Client({
    host: '127.0.0.1',
    port: pgPort,
    database: 'is488_k6',
    user: 'is488_k6_admin',
  });
  await dbPriv.connect();
  await dbPriv.query('ALTER SCHEMA public OWNER TO is488_k6_migrator');
  await dbPriv.query('REVOKE ALL ON SCHEMA public FROM PUBLIC, is488_k6_runtime');
  await dbPriv.query('GRANT USAGE ON SCHEMA public TO is488_k6_runtime');
  await dbPriv.end();

  const { run } = await import(pathToFileURL(resolve(root, 'apps/api/migrations/runner.ts')).href);
  const migResult = await run('apply', {
    connection: {
      host: '127.0.0.1',
      port: pgPort,
      database: 'is488_k6',
      user: 'is488_k6_migrator',
    },
    runtimeRole: 'is488_k6_runtime',
    directory: resolve(root, 'apps/api/migrations'),
    auditFile,
  });
  assert.equal(migResult.closeConfirmed, true);

  seedClient = new Client({
    host: '127.0.0.1',
    port: pgPort,
    database: 'is488_k6',
    user: 'is488_k6_admin',
  });
  await seedClient.connect();

  const password = randomBytes(24).toString('base64url');
  const hashed = await hashPassword(password);
  const users = [];
  for (let i = 0; i < 5; i++) {
    const id = randomUUID();
    const email = `k6-student-${i}@synthetic.example.test`;
    users.push({ id, email });
    await seedClient.query(
      'INSERT INTO public.auth_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
      [id, `K6 Synthetic Student ${i}`, email],
    );
    await seedClient.query(
      'INSERT INTO public.auth_account(id,"accountId","providerId","userId",password,"updatedAt") VALUES($1,$2::text,\'credential\',$2::uuid,$3,now())',
      [randomUUID(), id, hashed],
    );
    await seedClient.query(
      "INSERT INTO public.auth_role_grants(user_id,role,active,granted_by) VALUES($1,'student',true,'k6-local')",
      [id],
    );
  }

  const teacherId = randomUUID();
  await seedClient.query(
    'INSERT INTO public.auth_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
    [teacherId, 'K6 Synthetic Teacher', 'k6-teacher@synthetic.example.test'],
  );
  await seedClient.query(
    "INSERT INTO public.auth_role_grants(user_id,role,active,granted_by) VALUES($1,'teacher',true,'k6-local')",
    [teacherId],
  );

  const projectIds = [];
  const columnIds = [];
  const taskIds = [];

  for (let i = 0; i < users.length; i++) {
    const pid = randomUUID();
    const bid = randomUUID();
    const colId = randomUUID();
    const tid = randomUUID();
    const rid = randomUUID();
    const aid = randomUUID();
    projectIds.push(pid);
    columnIds.push(colId);
    taskIds.push(tid);

    await seedClient.query(
      `INSERT INTO public.projects(id,title,description,course_code,status,start_date,target_date,creator_id,created_at,updated_at)
       VALUES($1,$2,'K6 synthetic load project','IS488','active',now(),now() + interval '30 days',$3,now(),now())`,
      [pid, `Proyecto K6 ${i}`, users[i].id],
    );
    await seedClient.query(
      `INSERT INTO public.project_memberships(id,project_id,user_id,role,status,joined_at,updated_at)
       VALUES($1,$2,$3,'owner','active',now(),now())`,
      [randomUUID(), pid, users[i].id],
    );
    await seedClient.query(
      'INSERT INTO public.boards(id,project_id,created_at,updated_at) VALUES($1,$2,now(),now())',
      [bid, pid],
    );
    await seedClient.query(
      `INSERT INTO public.board_columns(id,project_id,board_id,name,category,order_index,created_at,updated_at)
       VALUES($1,$2,$3,'Por hacer','TODO',0,now(),now())`,
      [colId, pid, bid],
    );
    await seedClient.query(
      `INSERT INTO public.tasks(id,project_id,column_id,title,description,priority,order_index,labels,creator_id,created_at,updated_at)
       VALUES($1,$2,$3,$4,'Tarea base sintética k6','MEDIUM',0,'{k6}',$5,now(),now())`,
      [tid, pid, colId, `Tarea base K6 ${i}`, users[i].id],
    );
    await seedClient.query(
      `INSERT INTO public.teacher_review_requests(id,project_id,requester_id,title,description,status)
       VALUES($1,$2,$3,'Revisión K6','Descripción sintética de revisión para carga','APPROVED')`,
      [rid, pid, users[i].id],
    );
    await seedClient.query(
      `INSERT INTO public.teacher_review_actions(id,review_request_id,sequence_number,actor_id,actor_role,action_type,status,comment)
       VALUES($1,$2,1,$3,'teacher','TEACHER_RESPONSE','APPROVED','Observación sintética')`,
      [aid, rid, teacherId],
    );
    await seedClient.query(
      `INSERT INTO public.internal_notifications(id,recipient_user_id,project_id,review_id,response_action_id,reviewer_id,response_status)
       VALUES($1,$2,$3,$4,$5,$6,'APPROVED')`,
      [randomUUID(), users[i].id, pid, rid, aid, teacherId],
    );
  }

  await build({
    entryPoints: [resolve(root, 'apps/api/src/infrastructure/auth/session-worker.ts')],
    outfile: bundledWorker,
    bundle: true,
    external: ['pg', 'better-auth', 'better-auth/*', 'kysely', 'hono', 'hono/*', 'zod', 'jose'],
    plugins: [
      {
        name: 'workspace-api-dependencies',
        setup(builder) {
          builder.onResolve({ filter: /^(pg|better-auth|kysely|hono|zod|jose)(\/|$)/ }, (args) => ({
            path: require.resolve(args.path),
            external: true,
          }));
        },
      },
    ],
    platform: 'node',
    format: 'cjs',
  });

  const bundledApp = join(tempRoot, 'app.cjs');
  await build({
    entryPoints: [resolve(root, 'apps/api/src/infrastructure/http/app.ts')],
    outfile: bundledApp,
    bundle: true,
    external: ['pg', 'better-auth', 'better-auth/*', 'kysely', 'hono', 'hono/*', 'zod', 'jose'],
    plugins: [
      {
        name: 'workspace-api-dependencies',
        setup(builder) {
          builder.onResolve({ filter: /^(pg|better-auth|kysely|hono|zod|jose)(\/|$)/ }, (args) => ({
            path: require.resolve(args.path),
            external: true,
          }));
        },
      },
    ],
    platform: 'node',
    format: 'cjs',
  });

  const { sessionFetch } = require(bundledWorker);
  const { createApp } = require(bundledApp);
  const publicApp = createApp({ nodeEnv: 'development', persistence: { mode: 'memory' } });
  const workerEnv = {
    AUTH_MODE: 'session',
    NODE_ENV: 'development',
    AUTH_SECRET: randomBytes(48).toString('base64url'),
    DATABASE_URL: `postgresql://is488_k6_runtime@127.0.0.1:${pgPort}/is488_k6`,
  };

  let origin = '';
  httpsServer = createHttpsServer(
    {
      cert: readFileSync(certFile),
      key: readFileSync(keyFile),
    },
    async (incoming, outgoing) => {
      try {
        const chunks = [];
        for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined)
            headers.set(name, Array.isArray(value) ? value.join(',') : value);
        }
        const request = new Request(origin + incoming.url, {
          method: incoming.method,
          headers,
          ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Buffer.concat(chunks) }),
        });
        const pathname = new URL(request.url).pathname;
        const response =
          pathname === '/api/health' || pathname === '/api/openapi.json'
            ? await publicApp.fetch(request)
            : await sessionFetch(request, { ...workerEnv, AUTH_ORIGIN: origin });
        const output = Object.fromEntries(response.headers);
        const cookies = response.headers.getSetCookie();
        if (cookies.length) output['set-cookie'] = cookies;
        outgoing.writeHead(response.status, output);
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      } catch {
        outgoing.writeHead(500);
        outgoing.end();
      }
    },
  );

  await new Promise((done) => httpsServer.listen(0, '127.0.0.1', done));
  origin = `https://127.0.0.1:${httpsServer.address().port}`;

  // Autenticar las 5 cuentas sintéticas una sola vez para reutilizar sesiones reales en auth_session.
  // Better Auth limita /sign-in/email a 3 intentos por ventana de 10s; espaciar en lotes de 2.
  const sessionCookies = [];
  for (let i = 0; i < users.length; i++) {
    if (i > 0 && i % 2 === 0) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 11000));
    }
    const u = users[i];
    const loginRes = await sessionFetch(
      new Request(`${origin}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: u.email, password }),
      }),
      { ...workerEnv, AUTH_ORIGIN: origin },
    );
    assert.equal(loginRes.status, 200, `Synthetic login failed for ${u.email}`);
    const cookieHeader = loginRes.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    assert.ok(cookieHeader.includes('session_token'), 'Session cookie missing');
    sessionCookies.push(cookieHeader);
  }

  const runRecords = [];

  for (const profile of profiles) {
    const summaryPath = join(evidenceDir, `local-${profile}-summary.json`);
    const scriptPath =
      profile === 'smoke'
        ? resolve(root, 'tests/load/k6/smoke.js')
        : resolve(root, 'tests/load/k6/api-load.js');

    const args = ['run', '--summary-export', summaryPath, scriptPath];
    const k6Env = {
      ...process.env,
      BASE_URL: origin,
      K6_PROFILE: profile,
      K6_LOCAL_FAST: fastMode ? '1' : '0',
      K6_SMOKE_DURATION: fastMode ? '15s' : '30s',
      K6_SESSION_COOKIES: JSON.stringify(sessionCookies),
      K6_PROJECT_IDS: JSON.stringify(projectIds),
      K6_COLUMN_IDS: JSON.stringify(columnIds),
      K6_TASK_IDS: JSON.stringify(taskIds),
    };

    console.log(`\n=== Running k6 profile=${profile} (fast=${fastMode}) against ${origin} ===`);
    const exitCode = await new Promise((resolveExit, rejectExit) => {
      const child = spawn(k6Bin, args, {
        cwd: root,
        env: k6Env,
        stdio: 'inherit',
        windowsHide: true,
      });
      child.on('error', rejectExit);
      child.on('exit', (code) => resolveExit(code ?? 1));
    });
    assert.ok(
      exitCode === 0 || exitCode === 99,
      `k6 profile ${profile} crashed with unexpected exit code ${exitCode}`,
    );

    const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
    const metrics = summary.metrics ?? {};
    runRecords.push({
      profile,
      exitCode,
      thresholdsPassed: exitCode === 0,
      fastLocalDuration: fastMode,
      summaryFile: `evidence/epic-009-load/local-${profile}-summary.json`,
      httpReqs: metrics.http_reqs?.count ?? 0,
      httpReqFailedRate: metrics.http_req_failed?.value ?? 0,
      httpReqDurationP95Ms: metrics.http_req_duration?.['p(95)'] ?? null,
      readP95Ms: metrics['http_req_duration{kind:read}']?.['p(95)'] ?? null,
      publicP95Ms: metrics['http_req_duration{kind:public}']?.['p(95)'] ?? null,
      writeP95Ms: metrics['http_req_duration{kind:write}']?.['p(95)'] ?? null,
      checksPassed: metrics.checks?.passes ?? 0,
      checksFailed: metrics.checks?.fails ?? 0,
    });
  }

  const consolidated = {
    at: new Date().toISOString(),
    environment:
      'local_loopback_ephemeral_postgresql_18 + sessionFetch + Better Auth (NOT remote staging/Hyperdrive)',
    externalProvidersContacted: false,
    googleLoadTested: false,
    openRouterLoadTested: false,
    runs: runRecords,
  };

  writeFileSync(
    join(evidenceDir, 'local-results.json'),
    JSON.stringify(consolidated, null, 2) + '\n',
  );
  console.log(
    '\nConsolidated k6 local evidence written to evidence/epic-009-load/local-results.json',
  );
} finally {
  if (httpsServer) {
    await new Promise((done) => {
      httpsServer.close(done);
      httpsServer.closeAllConnections();
    });
  }
  if (seedClient) await seedClient.end().catch(() => {});
  if (admin) await admin.end().catch(() => {});
  if (pgStarted) {
    spawnSync(pgctl, ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '15'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  }
  rmSync(tempRoot, { recursive: true, force: true });
}

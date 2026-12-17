import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';
import { Buffer } from 'node:buffer';
/* global localStorage, window, document, Event */
const { Headers, Request } = globalThis;
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createTcpServer } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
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

const playwrightModule =
  process.env.IS488_PLAYWRIGHT_MODULE ??
  'C:/Users/fritz/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
function resolveChromiumExecutable() {
  if (process.env.IS488_CHROMIUM_EXECUTABLE) return process.env.IS488_CHROMIUM_EXECUTABLE;
  const localAppData = process.env.LOCALAPPDATA;
  const candidates = [
    localAppData ? join(localAppData, 'ms-playwright/chromium-1228/chrome-win64/chrome.exe') : null,
    localAppData
      ? join(
          localAppData,
          'ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe',
        )
      : null,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}
const chromiumExecutable = resolveChromiumExecutable();

const require = createRequire(join(root, 'apps/api/package.json'));
const { Client } = require('pg');
const { build } = require('esbuild');
const { hashPassword } = await import(pathToFileURL(require.resolve('better-auth/crypto')));
const { createServer: createVite } = await import(
  pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href
);
const { chromium } = await import(pathToFileURL(playwrightModule).href);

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

const tempRoot = mkdtempSync(join(tmpdir(), 'is488-e2e-'));
const dataDir = join(tempRoot, 'pgdata');
const logFile = join(tempRoot, 'postgres.log');
const auditFile = join(tempRoot, 'migrations.jsonl');
const certFile = join(tempRoot, 'cert.pem');
const keyFile = join(tempRoot, 'key.pem');
const bundledWorker = join(tempRoot, 'session.cjs');
const evidenceDir = resolve(root, process.env.IS488_E2E_EVIDENCE_DIR ?? 'evidence/epic-009-e2e');
mkdirSync(evidenceDir, { recursive: true });

let pgStarted = false;
let admin;
let sqlClient;
let httpsServer;
let vite;
let browser;
const checks = [];

function recordCheck(name, details = {}) {
  checks.push({ name, passed: true, ...details });
  console.log(`PASS ${name}`);
}

let failure;

try {
  const migrations = JSON.parse(
    readFileSync(resolve(root, 'apps/api/migrations/manifest.json'), 'utf8'),
  );
  assert.ok(
    migrations.every((migration) => migration.version <= 13),
    'Migration 0014 is not authorized',
  );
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
  assert.equal(certGen.status, 0, `OpenSSL failed: ${certGen.stderr}`);

  const pgPort = await freePort();
  const initRes = spawnSync(
    initdb,
    ['-D', dataDir, '-U', 'is488_e2e_admin', '--auth=trust', '--encoding=UTF8', '--locale=C'],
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
      `-h 127.0.0.1 -p ${pgPort} -k ${JSON.stringify(tempRoot)}`,
      '-w',
      '-t',
      '20',
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  if (startRes.status !== 0) {
    const rawPostgresLog = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
    const logWasTruncated = rawPostgresLog.length > 20000;
    const postgresLog = rawPostgresLog
      .slice(-20000)
      .replace(/(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s]+@/gi, '$1[REDACTED]@')
      .replace(/((?:AUTH_SECRET|OPENROUTER_API_KEY|DATABASE_URL)\s*[=:]\s*)\S+/gi, '$1[REDACTED]');
    const diagnosticFile = join(evidenceDir, `postgres-startup-${randomUUID()}.log`);
    if (postgresLog) {
      writeFileSync(
        diagnosticFile,
        `${logWasTruncated ? '[Earlier PostgreSQL log output truncated]\n' : ''}${postgresLog}`,
      );
    }
    assert.equal(
      startRes.status,
      0,
      [
        `pg_ctl start failed: ${startRes.stderr || '(no stderr)'}`,
        postgresLog
          ? `PostgreSQL server log:\n${postgresLog}`
          : 'PostgreSQL server log was not created.',
        postgresLog ? `Server log evidence: ${diagnosticFile}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
  pgStarted = true;

  admin = new Client({
    host: '127.0.0.1',
    port: pgPort,
    user: 'is488_e2e_admin',
    database: 'postgres',
  });
  await admin.connect();
  await admin.query(
    'CREATE ROLE is488_e2e_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query(
    'CREATE ROLE is488_e2e_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query('CREATE DATABASE is488_e2e OWNER is488_e2e_migrator');
  await admin.query('REVOKE ALL ON DATABASE is488_e2e FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE is488_e2e TO is488_e2e_runtime');
  const dbPriv = new Client({
    host: '127.0.0.1',
    port: pgPort,
    database: 'is488_e2e',
    user: 'is488_e2e_admin',
  });
  await dbPriv.connect();
  await dbPriv.query('ALTER SCHEMA public OWNER TO is488_e2e_migrator');
  await dbPriv.query('REVOKE ALL ON SCHEMA public FROM PUBLIC, is488_e2e_runtime');
  await dbPriv.query('GRANT USAGE ON SCHEMA public TO is488_e2e_runtime');
  await dbPriv.end();

  const { run } = await import(pathToFileURL(resolve(root, 'apps/api/migrations/runner.ts')).href);
  const mig = await run('apply', {
    connection: {
      host: '127.0.0.1',
      port: pgPort,
      database: 'is488_e2e',
      user: 'is488_e2e_migrator',
    },
    runtimeRole: 'is488_e2e_runtime',
    directory: resolve(root, 'apps/api/migrations'),
    auditFile,
  });
  assert.equal(mig.closeConfirmed, true);

  sqlClient = new Client({
    host: '127.0.0.1',
    port: pgPort,
    database: 'is488_e2e',
    user: 'is488_e2e_admin',
  });
  await sqlClient.connect();

  const password = randomBytes(24).toString('base64url');
  const hashed = await hashPassword(password);
  const actors = {};
  for (const [key, role] of [
    ['studentA', 'student'],
    ['studentB', 'student'],
    ['teacher', 'teacher'],
  ]) {
    const id = randomUUID();
    const email = `e2e-${key.toLowerCase()}@synthetic.example.test`;
    actors[key] = { id, email };
    await sqlClient.query(
      'INSERT INTO public.auth_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
      [id, `E2E ${key}`, email],
    );
    await sqlClient.query(
      'INSERT INTO public.auth_account(id,"accountId","providerId","userId",password,"updatedAt") VALUES($1,$2::text,\'credential\',$2::uuid,$3,now())',
      [randomUUID(), id, hashed],
    );
    await sqlClient.query(
      "INSERT INTO public.auth_role_grants(user_id,role,active,granted_by) VALUES($1,$2,true,'e2e-suite')",
      [id, role],
    );
  }

  const participant = {
    id: randomUUID(),
    email: `e2e-${randomUUID()}@unsch.edu.pe`,
    name: 'Participante sintético E2E',
  };
  await sqlClient.query(
    'INSERT INTO public.auth_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
    [participant.id, participant.name, participant.email],
  );
  await sqlClient.query(
    "INSERT INTO public.auth_role_grants(user_id,role,active,granted_by) VALUES($1,'student',true,'e2e-suite')",
    [participant.id],
  );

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

  const { sessionFetch } = require(bundledWorker);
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
  const { createApp } = require(bundledApp);
  const publicApp = createApp({ nodeEnv: 'development', persistence: { mode: 'memory' } });

  process.chdir(join(root, 'apps/web'));
  vite = await createVite({
    root: join(root, 'apps/web'),
    configFile: join(root, 'apps/web/vite.config.ts'),
    server: { middlewareMode: true, hmr: false },
    mode: 'development',
  });

  const workerEnv = {
    AUTH_MODE: 'session',
    NODE_ENV: 'development',
    AUTH_SECRET: randomBytes(48).toString('base64url'),
    DATABASE_URL: `postgresql://is488_e2e_runtime@127.0.0.1:${pgPort}/is488_e2e`,
  };

  let origin = '';
  httpsServer = createHttpsServer(
    {
      cert: readFileSync(certFile),
      key: readFileSync(keyFile),
    },
    async (incoming, outgoing) => {
      if (!incoming.url.startsWith('/api/')) {
        vite.middlewares(incoming, outgoing);
        return;
      }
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
        if (response.status >= 400) {
          console.error(`API ${incoming.method} ${incoming.url} -> ${response.status}`);
        }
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

  browser = await chromium.launch({
    headless: true,
    ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
  });

  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1366, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (err) => console.error('PAGEERROR:', err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error')
      console.error('CONSOLE ERROR:', msg.text().replace(/([?&]token=)[^\s&']+/gi, '$1[REDACTED]'));
  });

  // 1. Login real en navegador y comprobación de cookies seguras
  await page.goto(origin);
  await page.getByLabel('Correo', { exact: true }).fill(actors.studentA.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByTestId('session-user').waitFor();

  const cookies = await context.cookies();
  const sessionCookie = cookies.find((c) => c.name.includes('session_token'));
  assert.ok(sessionCookie && sessionCookie.httpOnly && sessionCookie.secure);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).length), 0);
  const forgedDev = await page.evaluate(async () => {
    const r = await globalThis.fetch('/api/projects', {
      headers: {
        'X-Dev-User-Id': '11111111-1111-4111-8111-111111111111',
        'X-Dev-User-Role': 'admin',
      },
    });
    return r.status;
  });
  assert.equal(forgedDev, 401);
  recordCheck('1. Secure session login, HttpOnly cookie, zero localStorage, dev headers rejected');

  await page.getByRole('button', { name: 'Mi cuenta', exact: true }).click();
  await page.getByText('Google institucional no está vinculado.').waitFor();
  await page.getByRole('button', { name: 'Vincular Google institucional' }).waitFor();
  await page.screenshot({ path: join(evidenceDir, '04-account-desktop.png'), fullPage: true });
  recordCheck('1a. Account shows real PostgreSQL Google-link state');

  // 2. Creación de proyecto en UI y verificación en PostgreSQL
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.getByRole('button', { name: /Crear Proyecto|Nuevo Proyecto/i }).click();
  await page.getByLabel(/Título del proyecto/i).fill('Proyecto E2E Integral IS488');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(
    await page.getByLabel(/Título del proyecto/i).inputValue(),
    'Proyecto E2E Integral IS488',
  );
  await page.getByLabel(/Código de curso/i).fill('IS488');
  await page.getByRole('button', { name: /Guardar Proyecto/i }).click();
  await page.getByText('Proyecto E2E Integral IS488').waitFor();

  const projectsRes = await context.request.get(`${origin}/api/projects`);
  assert.equal(projectsRes.status(), 200);
  assert.ok((projectsRes.headers()['cache-control'] || '').includes('no-store'));
  assert.ok((projectsRes.headers()['vary'] || '').includes('Cookie'));
  const projects = await projectsRes.json();
  assert.equal(projects.length, 1);
  const projectId = projects[0].id;
  recordCheck('2. Project creation via real UI + PostgreSQL + private cache headers');

  // 3. Abrir tablero Kanban, crear tarea, moverla vía API con X-Correlation-ID, recargar y validar persistencia
  await page.getByRole('button', { name: 'Ver detalle e integrantes', exact: true }).click();
  await page.getByTestId('kanban-board').waitFor();
  await page.getByRole('button', { name: 'Agregar Integrante', exact: true }).click();
  await page.getByLabel('Correo institucional *').fill(participant.email.toUpperCase());
  await page.getByRole('dialog').getByRole('button', { name: 'Agregar Integrante' }).click();
  await page.getByTestId(`member-row-${participant.id}`).getByText(participant.name).waitFor();
  const membersRes = await context.request.get(`${origin}/api/projects/${projectId}/members`);
  assert.equal(membersRes.status(), 200);
  assert.ok(
    (await membersRes.json()).some(
      (member) => member.userId === participant.id && member.name === participant.name,
    ),
  );
  const persistedMembership = await sqlClient.query(
    'SELECT 1 FROM public.project_memberships WHERE project_id=$1 AND user_id=$2',
    [projectId, participant.id],
  );
  assert.equal(persistedMembership.rowCount, 1);
  assert.equal(await page.getByText(participant.id, { exact: true }).count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(evidenceDir, '05-project-mobile.png'), fullPage: true });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.setViewportSize({ width: 1366, height: 900 });
  recordCheck('2a. Institutional email, resolved name, PostgreSQL membership and mobile width');
  await page.screenshot({ path: join(evidenceDir, '01-kanban-board.png'), fullPage: true });

  const boardRes = await context.request.get(`${origin}/api/projects/${projectId}/board`);
  const board = await boardRes.json();
  assert.ok(board.columns.length >= 3);
  const todoCol = board.columns[0];
  const progressCol = board.columns[1];

  const correlationId = randomUUID();
  const createdTaskRes = await context.request.post(`${origin}/api/projects/${projectId}/tasks`, {
    data: {
      title: 'Implementar pruebas E2E reales',
      description: 'Validación integral sin mocks',
      columnId: todoCol.id,
      priority: 'HIGH',
      assigneeIds: [actors.studentA.id],
    },
    headers: { Origin: origin, 'X-Correlation-ID': correlationId },
  });
  assert.equal(createdTaskRes.status(), 201);
  const createdTask = await createdTaskRes.json();

  const moveRes = await context.request.post(
    `${origin}/api/projects/${projectId}/tasks/${createdTask.id}/move`,
    {
      data: { destinationColumnId: progressCol.id, destinationIndex: 0 },
      headers: { Origin: origin, 'X-Correlation-ID': correlationId },
    },
  );
  assert.equal(moveRes.status(), 200);

  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('session-user').waitFor();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.getByRole('button', { name: 'Ver detalle e integrantes', exact: true }).click();
  await page.getByTestId(`task-card-${createdTask.id}`).waitFor();

  const activityRes = await context.request.get(
    `${origin}/api/projects/${projectId}/tasks/${createdTask.id}/activity`,
  );
  assert.equal(activityRes.status(), 200);
  const activity = await activityRes.json();
  assert.ok(activity.some((ev) => ev.action === 'CREATED' && ev.correlationId === correlationId));
  assert.ok(activity.some((ev) => ev.action === 'MOVED' && ev.correlationId === correlationId));

  // Vista Lista paginada y filtros
  await page.getByRole('button', { name: 'Lista', exact: true }).click();
  await page.getByText('Implementar pruebas E2E reales').waitFor();
  const assigneeFilter = page.getByRole('combobox', { name: 'Responsable', exact: true });
  assert.match(await assigneeFilter.ariaSnapshot(), /combobox "Responsable"/);
  await assigneeFilter.selectOption({ label: 'E2E studentA' });
  const filteredRequest = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === `/api/projects/${projectId}/tasks` &&
      url.searchParams.get('assigneeId') === actors.studentA.id
    );
  });
  await page.getByRole('button', { name: 'Aplicar filtros' }).click();
  assert.equal((await filteredRequest).status(), 200);
  await page.getByText('Implementar pruebas E2E reales').waitFor();
  assert.equal(await page.getByRole('option', { name: actors.studentA.id }).count(), 0);
  await page.screenshot({ path: join(evidenceDir, '02-task-list-view.png'), fullPage: true });
  recordCheck('3. Kanban persistence across reload, task list view, and correlated audit history');

  // 4. Degradación controlada del Asistente IA (OPENROUTER_API_KEY ausente -> 503 controlado)
  const aiRes = await context.request.post(`${origin}/api/projects/${projectId}/ai/analysis`, {
    data: { focus: 'full' },
    headers: { Origin: origin },
  });
  assert.equal(aiRes.status(), 503);
  assert.ok((aiRes.headers()['cache-control'] || '').includes('no-store'));
  const aiBody = await aiRes.json();
  assert.equal(aiBody.error, 'Service Unavailable');
  recordCheck('4. AI assistant degrades gracefully with 503 without impacting Kanban');

  // 5. Flujo de revisión docente, aislamiento horizontal/vertical y notificaciones internas
  await sqlClient.query(
    'INSERT INTO public.teacher_project_assignments(teacher_user_id,project_id) VALUES($1,$2)',
    [actors.teacher.id, projectId],
  );
  const reviewRes = await context.request.post(`${origin}/api/projects/${projectId}/reviews`, {
    data: {
      title: 'Entrega E2E Módulo Kanban',
      description: 'Se adjunta enlace de repositorio con evidencia de pruebas.',
      evidenceUrl: 'https://github.com/Fritzi-FY/Sistema_De_Seguimiento_De_Proyectos_Academicos',
    },
    headers: { Origin: origin },
  });
  assert.equal(reviewRes.status(), 201);
  const review = await reviewRes.json();

  // Caso negativo vertical: studentA no puede aprobar su propia revisión
  const selfApprove = await context.request.post(
    `${origin}/api/projects/${projectId}/reviews/${review.id}/response`,
    {
      data: { status: 'APPROVED', observation: 'Intento no autorizado' },
      headers: { Origin: origin },
    },
  );
  assert.equal(selfApprove.status(), 403);

  // Cerrar sesión de studentA e iniciar como teacher
  await page.getByTestId('logout').click();
  await page.waitForTimeout(4000);
  await page.getByLabel('Correo', { exact: true }).waitFor();
  await page.getByLabel('Correo', { exact: true }).fill(actors.teacher.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByTestId('session-user').waitFor();

  const teacherApprove = await context.request.post(
    `${origin}/api/projects/${projectId}/reviews/${review.id}/response`,
    {
      data: { status: 'APPROVED', observation: 'Flujo E2E validado correctamente.' },
      headers: { Origin: origin },
    },
  );
  assert.equal(teacherApprove.status(), 200);

  // Verificar que studentB (no miembro) recibe 404 horizontal
  await page.getByTestId('logout').click();
  await page.waitForTimeout(4000);
  await page.getByLabel('Correo', { exact: true }).waitFor();
  await page.getByLabel('Correo', { exact: true }).fill(actors.studentB.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByTestId('session-user').waitFor();
  const outsiderBoard = await context.request.get(`${origin}/api/projects/${projectId}/board`);
  assert.equal(outsiderBoard.status(), 404);
  const outsiderMembers = await context.request.get(`${origin}/api/projects/${projectId}/members`);
  assert.equal(outsiderMembers.status(), 404);
  const outsiderAdd = await context.request.post(`${origin}/api/projects/${projectId}/members`, {
    data: { email: participant.email, role: 'collaborator' },
    headers: { Origin: origin },
  });
  assert.ok([403, 404].includes(outsiderAdd.status()));
  assert.equal((await outsiderAdd.text()).includes(participant.name), false);

  // Reingresar studentA y comprobar notificación en UI (espaciar >10s por rate-limit Better Auth en /sign-in/email)
  await page.getByTestId('logout').click();
  await page.waitForTimeout(11500);
  await page.getByLabel('Correo', { exact: true }).waitFor();
  await page.getByLabel('Correo', { exact: true }).fill(actors.studentA.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.getByTestId('session-user').waitFor();
  await page.getByRole('button', { name: 'Notificaciones', exact: true }).click();
  await page.getByRole('status').filter({ hasText: '1 notificaciones' }).waitFor();
  await page.getByRole('heading', { name: 'Revisión aprobada' }).waitFor();
  await page.screenshot({
    path: join(evidenceDir, '03-student-notifications.png'),
    fullPage: true,
  });
  recordCheck('5. Teacher review, vertical/horizontal isolation, and student inbox notification');

  // 6. Verificar política OpenAPI pública vs rutas privadas
  const specRes = await context.request.get(`${origin}/api/openapi.json`);
  assert.equal(specRes.status(), 200);
  assert.ok((specRes.headers()['cache-control'] || '').includes('public'));
  recordCheck('6. Public OpenAPI selective caching verified');
} catch (err) {
  failure = err;
  console.error(err);
} finally {
  process.chdir(root);
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (httpsServer) {
    await new Promise((done) => {
      httpsServer.close(done);
      httpsServer.closeAllConnections();
    });
  }
  if (sqlClient) await sqlClient.end().catch(() => {});
  if (admin) await admin.end().catch(() => {});
  if (pgStarted) {
    spawnSync(pgctl, ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '15'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  }
  rmSync(tempRoot, { recursive: true, force: true });

  writeFileSync(
    join(evidenceDir, 'results.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        environment:
          'local_ephemeral_postgresql_18 + Vite + sessionFetch + Chromium_Playwright_real',
        httpMocksUsed: false,
        externalProvidersContacted: false,
        passed: !failure,
        checks,
        failure: failure ? { name: failure.name, message: failure.message } : null,
      },
      null,
      2,
    ) + '\n',
  );
}

if (failure) process.exitCode = 1;

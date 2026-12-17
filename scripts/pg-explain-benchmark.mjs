import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = process.cwd();
const pgBin = process.env.IS488_PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin';
const initdb = join(pgBin, process.platform === 'win32' ? 'initdb.exe' : 'initdb');
const pgctl = join(pgBin, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
const require = createRequire(join(root, 'apps/api/package.json'));
const { Client } = require('pg');

function freePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

function summarizePlan(planJson) {
  const rootPlan = planJson[0];
  const executionTimeMs = Number(rootPlan['Execution Time'] ?? 0);
  const planningTimeMs = Number(rootPlan['Planning Time'] ?? 0);
  const nodeTypes = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    nodeTypes.push({
      nodeType: node['Node Type'],
      relation: node['Relation Name'] ?? null,
      index: node['Index Name'] ?? null,
      actualRows: node['Actual Rows'],
      sharedHit: node['Shared Hit Blocks'] ?? 0,
      sharedRead: node['Shared Read Blocks'] ?? 0,
    });
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) walk(child);
    }
  }
  walk(rootPlan.Plan);
  return { executionTimeMs, planningTimeMs, nodes: nodeTypes };
}

async function runExplain(client, name, sql, params) {
  const res = await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, params);
  return {
    name,
    ...summarizePlan(res.rows[0]['QUERY PLAN']),
  };
}

const tempRoot = mkdtempSync(join(tmpdir(), 'is488-pg-explain-'));
const dataDir = join(tempRoot, 'pgdata');
const logFile = join(tempRoot, 'postgres.log');
const auditFile = join(tempRoot, 'migrations.jsonl');
const evidenceDir = resolve(root, 'evidence/epic-009-scalability');
mkdirSync(evidenceDir, { recursive: true });

let port = 0;
let clusterStarted = false;
let admin;
let runtime;

try {
  port = await freePort();
  assert.ok(port > 0, 'Ephemeral port required');

  const initRes = spawnSync(
    initdb,
    ['-D', dataDir, '-U', 'is488_bench_admin', '--auth=trust', '--encoding=UTF8', '--locale=C'],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(initRes.status, 0, `initdb failed: ${initRes.stderr}`);

  const startRes = spawnSync(
    pgctl,
    ['start', '-D', dataDir, '-l', logFile, '-o', `-h 127.0.0.1 -p ${port}`, '-w', '-t', '20'],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(startRes.status, 0, `pg_ctl start failed: ${startRes.stderr}`);
  clusterStarted = true;

  const base = { host: '127.0.0.1', port, user: 'is488_bench_admin', database: 'postgres' };
  admin = new Client(base);
  await admin.connect();

  await admin.query(
    'CREATE ROLE is488_bench_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query(
    'CREATE ROLE is488_bench_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  );
  await admin.query('CREATE DATABASE is488_bench OWNER is488_bench_migrator');
  await admin.query('REVOKE ALL ON DATABASE is488_bench FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE is488_bench TO is488_bench_runtime');
  const dbPriv = new Client({
    host: '127.0.0.1',
    port,
    database: 'is488_bench',
    user: 'is488_bench_admin',
  });
  await dbPriv.connect();
  await dbPriv.query('ALTER SCHEMA public OWNER TO is488_bench_migrator');
  await dbPriv.query('REVOKE ALL ON SCHEMA public FROM PUBLIC, is488_bench_runtime');
  await dbPriv.query('GRANT USAGE ON SCHEMA public TO is488_bench_runtime');
  await dbPriv.end();

  const { run } = await import(pathToFileURL(resolve(root, 'apps/api/migrations/runner.ts')).href);
  const migResult = await run('apply', {
    connection: { host: '127.0.0.1', port, database: 'is488_bench', user: 'is488_bench_migrator' },
    runtimeRole: 'is488_bench_runtime',
    directory: resolve(root, 'apps/api/migrations'),
    auditFile,
  });
  assert.equal(migResult.closeConfirmed, true);

  const seedClient = new Client({
    host: '127.0.0.1',
    port,
    database: 'is488_bench',
    user: 'is488_bench_admin',
  });
  await seedClient.connect();

  const studentA = randomUUID();
  const studentB = randomUUID();
  const teacherId = randomUUID();
  for (const [id, email, name] of [
    [studentA, 'bench-a@synthetic.example.test', 'Bench Student A'],
    [studentB, 'bench-b@synthetic.example.test', 'Bench Student B'],
    [teacherId, 'bench-t@synthetic.example.test', 'Bench Teacher'],
  ]) {
    await seedClient.query(
      'INSERT INTO public.auth_user(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
      [id, name, email],
    );
  }

  const projectIds = [];
  const columnIdsByProject = [];
  const taskIds = [];

  for (let i = 0; i < 60; i++) {
    const pid = randomUUID();
    const bid = randomUUID();
    projectIds.push(pid);
    const owner = i % 2 === 0 ? studentA : studentB;
    await seedClient.query(
      `INSERT INTO public.projects(id,title,description,course_code,status,start_date,target_date,creator_id,created_at,updated_at)
       VALUES($1,$2,'Benchmark synthetic project','IS488','active',now(),now() + interval '30 days',$3,now(),now())`,
      [pid, `Proyecto Benchmark ${i}`, owner],
    );
    await seedClient.query(
      `INSERT INTO public.project_memberships(id,project_id,user_id,role,status,joined_at,updated_at)
       VALUES($1,$2,$3,'owner','active',now(),now())`,
      [randomUUID(), pid, owner],
    );
    if (i < 25 && owner === studentB) {
      await seedClient.query(
        `INSERT INTO public.project_memberships(id,project_id,user_id,role,status,joined_at,updated_at)
         VALUES($1,$2,$3,'collaborator','active',now(),now())`,
        [randomUUID(), pid, studentA],
      );
    }
    await seedClient.query(
      'INSERT INTO public.boards(id,project_id,created_at,updated_at) VALUES($1,$2,now(),now())',
      [bid, pid],
    );
    const cols = [];
    for (let c = 0; c < 3; c++) {
      const cid = randomUUID();
      cols.push(cid);
      await seedClient.query(
        `INSERT INTO public.board_columns(id,project_id,board_id,name,category,order_index,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,now(),now())`,
        [cid, pid, bid, `Col ${c}`, ['TODO', 'IN_PROGRESS', 'DONE'][c], c],
      );
    }
    columnIdsByProject.push({ pid, cols });

    // 30 tareas por proyecto = 1800 tareas
    for (let t = 0; t < 30; t++) {
      const tid = randomUUID();
      taskIds.push({ tid, pid });
      const colId = cols[t % 3];
      await seedClient.query(
        `INSERT INTO public.tasks(id,project_id,column_id,title,description,priority,order_index,labels,creator_id,created_at,updated_at)
         VALUES($1,$2,$3,$4,'Descripción de tarea sintética para benchmark',$5,$6,'{backend,is488}',$7,now(),now())`,
        [tid, pid, colId, `Tarea ${i}-${t}`, ['LOW', 'MEDIUM', 'HIGH', 'URGENT'][t % 4], t, owner],
      );
      await seedClient.query(
        'INSERT INTO public.task_assignees(task_id,project_id,user_id,position) VALUES($1,$2,$3,0)',
        [tid, pid, owner],
      );
      await seedClient.query(
        `INSERT INTO public.task_activity(id,project_id,task_id,actor_id,action,to_column_id,created_at)
         VALUES($1,$2,$3,$4,'CREATED',$5,now())`,
        [randomUUID(), pid, tid, owner, colId],
      );
    }

    // Revisiones y notificaciones internas (10 por proyecto = 600 notificaciones)
    for (let r = 0; r < 10; r++) {
      const rid = randomUUID();
      const aid = randomUUID();
      await seedClient.query(
        `INSERT INTO public.teacher_review_requests(id,project_id,requester_id,title,description,status)
         VALUES($1,$2,$3,$4,'Descripción sintética de revisión para benchmark','APPROVED')`,
        [rid, pid, studentA, `Revisión ${i}-${r}`],
      );
      await seedClient.query(
        `INSERT INTO public.teacher_review_actions(id,review_request_id,sequence_number,actor_id,actor_role,action_type,status,comment)
         VALUES($1,$2,1,$3,'teacher','TEACHER_RESPONSE','APPROVED','Aprobado sintético benchmark')`,
        [aid, rid, teacherId],
      );
      await seedClient.query(
        `INSERT INTO public.internal_notifications(id,recipient_user_id,project_id,review_id,response_action_id,reviewer_id,response_status)
         VALUES($1,$2,$3,$4,$5,$6,'APPROVED')`,
        [randomUUID(), studentA, pid, rid, aid, teacherId],
      );
    }
  }

  await seedClient.query('ANALYZE');

  runtime = new Client({
    host: '127.0.0.1',
    port,
    database: 'is488_bench',
    user: 'is488_bench_runtime',
  });
  await runtime.connect();

  const targetProject = columnIdsByProject[0].pid;
  const targetTask = taskIds[0].tid;
  const batchIds = projectIds.slice(0, 25);

  const queries = [
    {
      name: 'projects_batch_find_by_ids',
      sql: 'SELECT id, title, description, course_code AS "courseCode", status, start_date AS "startDate", target_date AS "targetDate", creator_id AS "creatorId", created_at AS "createdAt", updated_at AS "updatedAt" FROM public.projects WHERE id = ANY($1::uuid[]) ORDER BY created_at,id',
      params: [batchIds],
    },
    {
      name: 'kanban_tasks_paginated_list',
      sql: `WITH filtered AS MATERIALIZED (
              SELECT t.*, COALESCE((SELECT array_agg(a.user_id ORDER BY a.position) FROM public.task_assignees a WHERE a.task_id=t.id),'{}'::text[]) AS assignee_ids
              FROM public.tasks t WHERE t.project_id=$1 AND NOT t.deleted
            )
            SELECT (SELECT count(*)::int FROM filtered) AS total,
              COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.column_id,p.order_index,p.created_at)
              FROM (SELECT * FROM filtered ORDER BY column_id,order_index,created_at LIMIT $2 OFFSET $3) p),'[]'::jsonb) AS items`,
      params: [targetProject, 20, 0],
    },
    {
      name: 'task_activity_history',
      sql: 'SELECT * FROM public.task_activity WHERE task_id=$1 ORDER BY created_at DESC,id',
      params: [targetTask],
    },
    {
      name: 'student_review_notifications_cursor_page',
      sql: `SELECT n.id, n.project_id AS "projectId", n.review_id AS "reviewId",
              n.response_action_id AS "responseActionId", n.response_status AS status,
              to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
            FROM public.internal_notifications n
            JOIN public.teacher_review_requests r
              ON r.id = n.review_id AND r.project_id = n.project_id AND r.requester_id = n.recipient_user_id
            WHERE n.recipient_user_id = $1 AND n.kind = 'TEACHER_REVIEW_COMPLETED'
              AND EXISTS (SELECT 1 FROM public.project_memberships m
                WHERE m.project_id = n.project_id AND m.user_id = $1 AND m.status = 'active')
            ORDER BY n.created_at DESC, n.id DESC LIMIT $2`,
      params: [studentA, 21],
    },
  ];

  const baseline = [];
  for (const q of queries) {
    baseline.push(await runExplain(runtime, q.name, q.sql, q.params));
  }

  // Evaluar mejora con índice compuesto candidato (documentado para migración 0014+ post-D09)
  await seedClient.query(
    `CREATE INDEX internal_notifications_recipient_kind_order_idx
     ON public.internal_notifications (recipient_user_id, kind, created_at DESC, id DESC)`,
  );
  await seedClient.query('ANALYZE public.internal_notifications');

  const withCandidateIndex = await runExplain(
    runtime,
    'student_review_notifications_cursor_page_with_0014_index',
    queries[3].sql,
    queries[3].params,
  );

  await seedClient.end();

  const report = {
    at: new Date().toISOString(),
    environment: 'isolated_ephemeral_postgresql_18_local',
    dataset: {
      projects: 60,
      tasks: 1800,
      taskActivityEvents: 1800,
      internalNotifications: 600,
    },
    baselinePlans: baseline,
    candidateMigration0014Comparison: {
      proposedIndex:
        'CREATE INDEX internal_notifications_recipient_kind_order_idx ON public.internal_notifications (recipient_user_id, kind, created_at DESC, id DESC);',
      note: 'Reserved for migration >= 0014 after D09 (0010-0013) merges to avoid manifest/version collision.',
      afterIndex: withCandidateIndex,
    },
    workerConnectionStrategy: {
      runtime: 'Cloudflare Workers + Hyperdrive',
      designNote:
        'Hyperdrive manages edge connection pooling across Worker isolates. Individual Worker requests open short-lived request-scoped SqlSession connections and close them on response end to respect workerd per-request I/O isolation.',
    },
  };

  writeFileSync(
    join(evidenceDir, 'pg-explain-metrics.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log('PG EXPLAIN benchmark completed:', join(evidenceDir, 'pg-explain-metrics.json'));
  for (const item of [...baseline, withCandidateIndex]) {
    console.log(
      ` - ${item.name}: exec=${item.executionTimeMs}ms plan=${item.planningTimeMs}ms topNode=${item.nodes[0]?.nodeType}`,
    );
  }
} finally {
  if (runtime) await runtime.end().catch(() => {});
  if (admin) await admin.end().catch(() => {});
  if (clusterStarted) {
    spawnSync(pgctl, ['stop', '-D', dataDir, '-m', 'fast', '-w', '-t', '15'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  }
  rmSync(tempRoot, { recursive: true, force: true });
}

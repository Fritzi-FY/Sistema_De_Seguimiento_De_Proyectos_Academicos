import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { consumeExactOAuthState, type OAuthStateSnapshot } from './oauth-state-exact-store.js';

it.skipIf(process.env.IS488_OAUTH_SQL_TEST !== '1')(
  'consumes exact OAuth state once on an explicitly isolated PostgreSQL target',
  async () => {
    const host = process.env.IS488_OAUTH_SQL_HOST;
    const port = Number(process.env.IS488_OAUTH_SQL_PORT);
    const database = process.env.IS488_OAUTH_SQL_DATABASE;
    const user = process.env.IS488_OAUTH_SQL_USER;
    const dataDirectory = process.env.IS488_OAUTH_SQL_DATA_DIR;
    const adminUser = process.env.IS488_OAUTH_SQL_ADMIN_USER;
    if (
      !host ||
      !['127.0.0.1', 'localhost', '::1'].includes(host) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !database?.startsWith('is488_oauth_test_') ||
      !user ||
      !adminUser ||
      !dataDirectory
    )
      throw new Error(
        'Explicit isolated OAuth SQL host, port, database, user and data directory required',
      );

    const connection = {
      host,
      port,
      database,
      user,
      password: process.env.IS488_OAUTH_SQL_PASSWORD,
      connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=12000 -c lock_timeout=10000',
    };
    const poolA = new Pool({ ...connection, max: 1 });
    const poolB = new Pool({ ...connection, max: 1 });
    const admin = new Pool({
      ...connection,
      user: adminUser,
      password: process.env.IS488_OAUTH_SQL_ADMIN_PASSWORD,
      max: 1,
    });
    const a = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: poolA }) });
    const b = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: poolB }) });
    const runId = randomUUID();
    const ids: string[] = [];
    let bClosed = false;
    const normalize = (path: string) =>
      path.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
    const checkTarget = async () => {
      const result = await admin.query(
        "SELECT current_database() AS name, current_user AS actor, current_setting('data_directory') AS dir, inet_server_port() AS port, current_setting('server_version_num')::int AS version",
      );
      expect(result.rows[0]?.name).toBe(database);
      expect(result.rows[0]?.actor).toBe(adminUser);
      expect(result.rows[0]?.port).toBe(port);
      expect(result.rows[0]?.version).toBeGreaterThanOrEqual(180000);
      expect(result.rows[0]?.version).toBeLessThan(190000);
      expect(normalize(result.rows[0]?.dir ?? '')).toBe(normalize(dataDirectory));
      expect(
        (await sql<{ actor: string }>`SELECT current_user AS actor`.execute(a)).rows[0]?.actor,
      ).toBe(user);
    };
    const create = async (kind: string, expiresAt = new Date(Date.now() + 60_000)) => {
      const row: OAuthStateSnapshot = {
        id: randomUUID(),
        identifier: `auth-state:${runId}:${kind}`,
        value: JSON.stringify({ runId, kind }),
        expiresAt,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      ids.push(row.id);
      await sql`INSERT INTO public.auth_verification
      (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${row.id}::uuid, ${row.identifier}, ${row.value}, ${row.expiresAt}, ${row.createdAt}, ${row.updatedAt})`.execute(
        a,
      );
      return row;
    };
    try {
      await checkTarget();
      const index = await sql<{ valid: boolean; unique: boolean; definition: string }>`
      SELECT indisvalid AS valid, indisunique AS "unique", pg_get_indexdef(indexrelid) AS definition FROM pg_index
      WHERE indexrelid = to_regclass('public.auth_verification_oauth_state_identifier_unique')
    `.execute(a);
      expect(index.rows[0]?.valid).toBe(true);
      expect(index.rows[0]?.unique).toBe(true);
      expect(index.rows[0]?.definition).toContain('auth-state:');
      expect(index.rows[0]?.definition).toContain('auth_verification');
      expect(index.rows[0]?.definition).toContain('identifier');
      const privileges = await admin.query(
        `SELECT
      has_table_privilege($1, 'public.auth_verification', 'SELECT') AS can_select,
      has_table_privilege($1, 'public.auth_verification', 'INSERT') AS can_insert,
      has_table_privilege($1, 'public.auth_verification', 'UPDATE') AS can_update,
      has_table_privilege($1, 'public.auth_verification', 'DELETE') AS can_delete,
      has_table_privilege($1, 'public.auth_verification', 'DELETE WITH GRANT OPTION') AS delegate,
      has_schema_privilege($1, 'public', 'CREATE') AS schema_create,
      has_database_privilege($1, current_database(), 'CREATE,TEMPORARY') AS database_create,
      (SELECT pg_get_userbyid(relowner) = $1 FROM pg_class WHERE oid='public.auth_verification'::regclass) AS owner`,
        [user],
      );
      expect(privileges.rows[0]).toEqual({
        can_select: true,
        can_insert: true,
        can_update: true,
        can_delete: true,
        delegate: false,
        schema_create: false,
        database_create: false,
        owner: false,
      });

      const valid = await create('valid');
      const dates =
        await sql<OAuthStateSnapshot>`SELECT id, identifier, value, "expiresAt", "createdAt", "updatedAt" FROM public.auth_verification WHERE id = ${valid.id}::uuid`.execute(
          a,
        );
      expect(dates.rows[0]).toEqual(valid);
      expect(await consumeExactOAuthState(a, valid)).toBe('consumed');
      expect(await consumeExactOAuthState(b, valid)).toBe('rejected');

      const concurrent = await create('concurrent');
      const pidA = (await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(a)).rows[0]!
        .pid;
      const pidB = (await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(b)).rows[0]!
        .pid;
      expect(pidA).not.toBe(pidB);
      const locker = await admin.connect();
      let operations: Promise<PromiseSettledResult<'consumed' | 'rejected'>[]> | undefined;
      let coordinationError: unknown;
      try {
        await locker.query('BEGIN');
        await locker.query("SET LOCAL lock_timeout = '10s'");
        await locker.query('SELECT id FROM public.auth_verification WHERE id=$1 FOR UPDATE', [
          concurrent.id,
        ]);
        operations = Promise.allSettled([
          consumeExactOAuthState(a, concurrent),
          consumeExactOAuthState(b, concurrent),
        ]);
        const deadline = Date.now() + 8000;
        let waiting = 0;
        while (Date.now() < deadline && waiting !== 2) {
          const result = await locker.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = ANY($1::int[]) AND wait_event_type='Lock'",
            [[pidA, pidB]],
          );
          waiting = result.rows[0].n;
          if (waiting !== 2) await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(waiting, 'both independent PostgreSQL backends must be blocked on the fixture').toBe(
          2,
        );
      } catch (error) {
        coordinationError = error;
      } finally {
        await locker.query('ROLLBACK');
        locker.release();
      }
      const settled = operations ? await operations : [];
      if (coordinationError) throw coordinationError;
      expect(settled).toHaveLength(2);
      expect(settled.every((result) => result.status === 'fulfilled')).toBe(true);
      const results = settled.map((result) =>
        result.status === 'fulfilled' ? result.value : 'error',
      );
      expect(results.filter((result) => result === 'consumed')).toHaveLength(1);
      expect(results.filter((result) => result === 'rejected')).toHaveLength(1);

      const changed = await create('changed');
      await sql`UPDATE public.auth_verification SET value = 'changed' WHERE id = ${changed.id}::uuid`.execute(
        a,
      );
      expect(await consumeExactOAuthState(a, changed)).toBe('rejected');
      expect(
        (
          await sql<{
            value: string;
          }>`SELECT value FROM public.auth_verification WHERE id = ${changed.id}::uuid`.execute(a)
        ).rows[0]?.value,
      ).toBe('changed');

      const original = await create('replacement');
      await sql`DELETE FROM public.auth_verification WHERE id = ${original.id}::uuid`.execute(a);
      const replacement = { ...original, id: randomUUID() };
      ids.push(replacement.id);
      await sql`INSERT INTO public.auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${replacement.id}::uuid, ${replacement.identifier}, ${replacement.value}, ${replacement.expiresAt}, ${replacement.createdAt}, ${replacement.updatedAt})`.execute(
        a,
      );
      expect(await consumeExactOAuthState(a, original)).toBe('rejected');
      expect(
        (
          await sql<{
            id: string;
          }>`SELECT id FROM public.auth_verification WHERE id = ${replacement.id}::uuid`.execute(a)
        ).rows,
      ).toHaveLength(1);

      const expired = await create('expired', new Date(Date.now() - 60_000));
      expect(await consumeExactOAuthState(a, expired)).toBe('rejected');

      const duplicate = await create('duplicate');
      await expect(
        sql`INSERT INTO public.auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${randomUUID()}::uuid, ${duplicate.identifier}, 'other', ${duplicate.expiresAt}, ${duplicate.createdAt}, ${duplicate.updatedAt})`.execute(
          b,
        ),
      ).rejects.toMatchObject({ code: '23505' });
      expect(
        await consumeExactOAuthState(a, { ...duplicate, identifier: `reset-password:${runId}` }),
      ).toBe('rejected');
      const retained = await sql<{
        value: string;
      }>`SELECT value FROM public.auth_verification WHERE id = ${duplicate.id}::uuid`.execute(a);
      expect(retained.rows[0]?.value).toBe(duplicate.value);

      const unrelatedIds = [randomUUID(), randomUUID()];
      ids.push(...unrelatedIds);
      for (const id of unrelatedIds)
        await sql`INSERT INTO public.auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${id}::uuid, ${`reset-password:${runId}`}, 'synthetic', ${duplicate.expiresAt}, ${duplicate.createdAt}, ${duplicate.updatedAt})`.execute(
          a,
        );
      expect(
        (
          await sql<{
            id: string;
          }>`SELECT id FROM public.auth_verification WHERE identifier = ${`reset-password:${runId}`}`.execute(
            a,
          )
        ).rows,
      ).toHaveLength(2);

      const uncertain = await create('uncertain');
      const loseConfirmation = a.withPlugin({
        transformQuery(args) {
          return args.node;
        },
        async transformResult() {
          throw new Error('synthetic lost confirmation after SQL result');
        },
      });
      await expect(consumeExactOAuthState(loseConfirmation, uncertain)).rejects.toThrow(
        'synthetic lost confirmation',
      );
      expect(
        (
          await sql<{
            id: string;
          }>`SELECT id FROM public.auth_verification WHERE id = ${uncertain.id}::uuid`.execute(a)
        ).rows,
      ).toHaveLength(0);

      await b.destroy();
      bClosed = true;
      await expect(consumeExactOAuthState(b, duplicate)).rejects.toThrow();
      expect(
        (
          await sql<{
            id: string;
          }>`SELECT id FROM public.auth_verification WHERE id = ${duplicate.id}::uuid`.execute(a)
        ).rows,
      ).toHaveLength(1);
    } finally {
      try {
        await checkTarget();
        for (const id of ids)
          await sql`DELETE FROM public.auth_verification WHERE id = ${id}::uuid AND (identifier LIKE ${`auth-state:${runId}:%`} OR identifier = ${`reset-password:${runId}`})`.execute(
            a,
          );
      } finally {
        await Promise.all([a.destroy(), ...(bClosed ? [] : [b.destroy()]), admin.end()]);
      }
    }
  },
  30000,
);

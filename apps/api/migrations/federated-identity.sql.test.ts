import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { expect, it } from 'vitest';

it.skipIf(process.env.IS488_FEDERATION_SQL_TEST !== '1')(
  'checks migration 0011 in a dedicated empty PostgreSQL database',
  async () => {
    const host = process.env.IS488_FEDERATION_SQL_HOST;
    const port = Number(process.env.IS488_FEDERATION_SQL_PORT);
    const database = process.env.IS488_FEDERATION_SQL_DATABASE;
    const user = process.env.IS488_FEDERATION_SQL_USER;
    const dataDirectory = process.env.IS488_FEDERATION_SQL_DATA_DIR;
    if (
      !host ||
      !['127.0.0.1', 'localhost', '::1'].includes(host) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !database?.startsWith('is488_federation_test_') ||
      !user ||
      !dataDirectory
    )
      throw new Error('Explicit isolated federation SQL target required');
    const pool = new Pool({
      host,
      port,
      database,
      user,
      password: process.env.IS488_FEDERATION_SQL_PASSWORD,
      max: 1,
      connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=12000 -c lock_timeout=5000',
    });
    const client = await pool.connect();
    let transaction = false;
    try {
      const target = await client.query(
        "SELECT current_database() AS name, current_user AS actor, current_setting('data_directory') AS dir, inet_server_port() AS port, current_setting('server_version_num')::int AS version, to_regclass('public.auth_user') AS users, to_regclass('public.auth_account') AS accounts, to_regclass('public.auth_session') AS sessions, to_regclass('public.auth_link_intents') AS intents",
      );
      const normalize = (value: string) =>
        value.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
      expect(target.rows[0].name).toBe(database);
      expect(target.rows[0].actor).toBe(user);
      expect(target.rows[0].port).toBe(port);
      expect(normalize(target.rows[0].dir)).toBe(normalize(dataDirectory));
      expect(target.rows[0].version).toBeGreaterThanOrEqual(180000);
      expect(target.rows[0].version).toBeLessThan(190000);
      expect(target.rows[0].users).toBeNull();
      expect(target.rows[0].accounts).toBeNull();
      expect(target.rows[0].sessions).toBeNull();
      expect(target.rows[0].intents).toBeNull();
      await client.query('BEGIN');
      transaction = true;
      await client.query('CREATE TABLE public.auth_user (id uuid PRIMARY KEY)');
      await client.query(
        'CREATE TABLE public.auth_account (id integer PRIMARY KEY, "providerId" text NOT NULL, "accountId" text NOT NULL, "userId" uuid NOT NULL REFERENCES public.auth_user(id))',
      );
      await client.query(
        'CREATE TABLE public.auth_session (id uuid PRIMARY KEY, "userId" uuid NOT NULL REFERENCES public.auth_user(id), "expiresAt" timestamptz NOT NULL)',
      );
      const a = '11111111-1111-4111-8111-111111111111';
      const b = '22222222-2222-4222-8222-222222222222';
      await client.query('INSERT INTO public.auth_user VALUES ($1), ($2)', [a, b]);
      await client.query(
        'INSERT INTO public.auth_account VALUES (1, $1, $2, $3), (2, $1, $2, $4)',
        ['google', 'subject', a, b],
      );
      const migration = readFileSync(
        new URL('./sql/0011_federated_identity_uniqueness.sql', import.meta.url),
        'utf8',
      );
      await client.query('SAVEPOINT duplicated');
      await expect(client.query(migration)).rejects.toMatchObject({ code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT duplicated');
      expect(
        (await client.query('SELECT id FROM public.auth_account ORDER BY id')).rows,
      ).toHaveLength(2);
      await client.query('DELETE FROM public.auth_account WHERE id=2');
      await client.query(migration);
      const index = await client.query(`SELECT i.indisvalid AS valid, i.indisready AS ready,
      i.indisunique AS "unique", i.indnkeyatts AS keys, pg_get_expr(i.indpred, i.indrelid) AS predicate
      FROM pg_catalog.pg_index i
      WHERE i.indexrelid = pg_catalog.to_regclass('public.auth_account_federated_identity_unique')`);
      expect(index.rows).toHaveLength(1);
      expect(index.rows[0]).toMatchObject({
        valid: true,
        ready: true,
        unique: true,
        keys: 2,
        predicate: '("providerId" <> \'credential\'::text)',
      });
      await client.query('SAVEPOINT conflict');
      await expect(
        client.query('INSERT INTO public.auth_account VALUES (2, $1, $2, $3)', [
          'google',
          'subject',
          b,
        ]),
      ).rejects.toMatchObject({ code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT conflict');
      await client.query(
        'INSERT INTO public.auth_account VALUES (3, $1, $2, $3), (4, $1, $2, $4)',
        ['credential', 'existing', a, b],
      );
      await client.query('SAVEPOINT foreign_key');
      await expect(
        client.query('INSERT INTO public.auth_account VALUES (5, $1, $2, $3)', [
          'google',
          'other',
          '33333333-3333-4333-8333-333333333333',
        ]),
      ).rejects.toMatchObject({ code: '23503' });
      await client.query('ROLLBACK TO SAVEPOINT foreign_key');
      expect(
        (await client.query('SELECT id FROM public.auth_account ORDER BY id')).rows,
      ).toHaveLength(3);
      const session = '44444444-4444-4444-8444-444444444444';
      await client.query(
        "INSERT INTO public.auth_session VALUES ($1, $2, now() + interval '8 hours')",
        [session, a],
      );
      await client.query(
        readFileSync(new URL('./sql/0012_link_intents.sql', import.meta.url), 'utf8'),
      );
      expect(
        (await client.query('SELECT auth_method FROM public.auth_session WHERE id=$1', [session]))
          .rows[0]?.auth_method,
      ).toBeNull();
      await client.query('SAVEPOINT wrong_owner');
      await expect(
        client.query(
          `INSERT INTO public.auth_link_intents(session_id,user_id,purpose,reauthenticated_at,expires_at)
      VALUES ($1,$2,'google-link',now(),now()+interval '300 seconds')`,
          [session, b],
        ),
      ).rejects.toMatchObject({ code: '23503' });
      await client.query('ROLLBACK TO SAVEPOINT wrong_owner');
      await client.query('SAVEPOINT excessive_duration');
      await expect(
        client.query(
          `INSERT INTO public.auth_link_intents(session_id,user_id,purpose,reauthenticated_at,expires_at)
      VALUES ($1,$2,'google-link',now(),now()+interval '301 seconds')`,
          [session, a],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await client.query('ROLLBACK TO SAVEPOINT excessive_duration');
      await client.query(
        `INSERT INTO public.auth_link_intents(session_id,user_id,purpose,reauthenticated_at,expires_at,state_digest,state_bound_at)
      VALUES ($1,$2,'google-link',now(),now()+interval '300 seconds',$3,now())`,
        [session, a, 'a'.repeat(64)],
      );
      await client.query('SAVEPOINT reused_state');
      await expect(
        client.query(
          `INSERT INTO public.auth_link_intents(session_id,user_id,purpose,reauthenticated_at,expires_at,state_digest,state_bound_at)
      VALUES ($1,$2,'google-link',now(),now()+interval '300 seconds',$3,now())`,
          [session, a, 'a'.repeat(64)],
        ),
      ).rejects.toMatchObject({ code: '23505' });
      await client.query('ROLLBACK TO SAVEPOINT reused_state');
      await client.query('ROLLBACK');
      transaction = false;
      const after = await client.query(
        "SELECT to_regclass('public.auth_user') AS users, to_regclass('public.auth_account') AS accounts, to_regclass('public.auth_session') AS sessions, to_regclass('public.auth_link_intents') AS intents",
      );
      expect(after.rows[0]).toEqual({ users: null, accounts: null, sessions: null, intents: null });
    } finally {
      if (transaction) await client.query('ROLLBACK');
      client.release();
      await pool.end();
    }
  },
);

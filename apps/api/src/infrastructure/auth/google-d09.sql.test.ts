import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Pool } from 'pg';
import { afterEach, expect, it, vi } from 'vitest';
import { BetterAuthSessionAdapter } from './better-auth.adapter.js';
import {
  issueGoogleFirstActivationAuthorization,
  provisionGoogleFirstActivationUser,
  revokeGoogleFirstActivationAuthorization,
} from './google-activation-admin.js';
import { activateInstitutionalGoogleIdentity } from './oauth-callback-composition.js';
import { authRoute } from './session-worker.js';

afterEach(() => vi.unstubAllGlobals());

it.skipIf(process.env.IS488_D09_SQL_TEST !== '1')(
  'verifies migration 0013, least-privilege runtime ACL, CLI admin, concurrent D09 activations and D07/D08 preservation in isolated PostgreSQL',
  async () => {
    const host = process.env.IS488_D09_SQL_HOST;
    const port = Number(process.env.IS488_D09_SQL_PORT);
    const database = process.env.IS488_D09_SQL_DATABASE;
    const user = process.env.IS488_D09_SQL_USER;
    const dataDirectory = process.env.IS488_D09_SQL_DATA_DIR;
    const adminUser = process.env.IS488_D09_SQL_ADMIN_USER;
    if (
      !host ||
      !['127.0.0.1', 'localhost', '::1'].includes(host) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !database?.startsWith('is488_d09_test_') ||
      !user ||
      !adminUser ||
      !dataDirectory
    ) {
      throw new Error('Explicit isolated D09 SQL target required');
    }

    const connection = {
      host,
      port,
      database,
      user,
      password: process.env.IS488_D09_SQL_PASSWORD,
      connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=12000 -c lock_timeout=10000',
    };
    const poolA = new Pool({ ...connection, max: 2 });
    const poolB = new Pool({ ...connection, max: 2 });
    const admin = new Pool({
      ...connection,
      user: adminUser,
      password: process.env.IS488_D09_SQL_ADMIN_PASSWORD,
      max: 1,
    });

    const origin = 'https://app.example.test';
    const issuer = 'https://accounts.google.com';
    const tokenEndpoint = 'https://oauth2.googleapis.com/token';
    const jwksUri = 'https://www.googleapis.com/oauth2/v3/certs';
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'd09-sql', alg: 'RS256', use: 'sig' };
    let nonce = '';
    let challenge = '';
    let tokenEmail = '';
    let tokenSub = '';
    let tokenHd: string | undefined = 'unsch.edu.pe';

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.url === `${issuer}/.well-known/openid-configuration`) {
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/o/oauth2/v2/auth`,
          token_endpoint: tokenEndpoint,
          jwks_uri: jwksUri,
          id_token_signing_alg_values_supported: ['RS256'],
        });
      }
      if (req.url === jwksUri) return Response.json({ keys: [jwk] });
      if (req.url !== tokenEndpoint) throw new Error(`Unexpected fetch: ${req.url}`);
      const body = new URLSearchParams(await req.text());
      const verifier = body.get('code_verifier') ?? '';
      if (createHash('sha256').update(verifier).digest('base64url') !== challenge) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      const idToken = await new SignJWT({
        sub: tokenSub,
        email: tokenEmail,
        email_verified: true,
        ...(tokenHd ? { hd: tokenHd } : {}),
        nonce,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'd09-sql' })
        .setIssuer(issuer)
        .setAudience('synthetic-client')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
      return Response.json({ id_token: idToken, access_token: 'synthetic-access' });
    });

    try {
      const normalize = (p: string) => p.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
      const check = await admin.query(
        "SELECT current_database() AS name, current_setting('data_directory') AS dir, inet_server_port() AS port",
      );
      expect(check.rows[0]?.name).toBe(database);
      expect(check.rows[0]?.port).toBe(port);
      expect(normalize(check.rows[0]?.dir ?? '')).toBe(normalize(dataDirectory));

      // Verify runtime least-privilege on auth_activation_authorizations (SELECT, UPDATE only; no INSERT/DELETE)
      const privs = await admin.query(
        `SELECT
           has_table_privilege($1, 'public.auth_activation_authorizations', 'SELECT') AS can_select,
           has_table_privilege($1, 'public.auth_activation_authorizations', 'UPDATE') AS can_update,
           has_table_privilege($1, 'public.auth_activation_authorizations', 'INSERT') AS can_insert,
           has_table_privilege($1, 'public.auth_activation_authorizations', 'DELETE') AS can_delete`,
        [user],
      );
      expect(privs.rows[0]).toEqual({
        can_select: true,
        can_update: true,
        can_insert: false,
        can_delete: false,
      });

      const runId = randomUUID();
      const studentEmail = `d09-student-${runId}@unsch.edu.pe`;
      const teacherEmail = `d09-teacher-${runId}@unsch.edu.pe`;
      const expiredEmail = `d09-expired-${runId}@unsch.edu.pe`;
      const revokedEmail = `d09-revoked-${runId}@unsch.edu.pe`;
      const credEmail = `d09-cred-${runId}@unsch.edu.pe`;
      const rollbackEmail = `d09-rollback-${runId}@unsch.edu.pe`;

      // DN-02 max 30 days enforcement
      await expect(
        provisionGoogleFirstActivationUser(admin, {
          email: studentEmail,
          name: 'Invalid TTL',
          role: 'student',
          issuedBy: 'sql-admin',
          ttlDays: 31,
        }),
      ).rejects.toThrow();

      // Provision student & teacher (DN-01 emailVerified=false)
      const student = await provisionGoogleFirstActivationUser(admin, {
        email: studentEmail,
        name: 'D09 Student',
        role: 'student',
        issuedBy: 'sql-admin',
      });
      const teacher = await provisionGoogleFirstActivationUser(admin, {
        email: teacherEmail,
        name: 'D09 Teacher',
        role: 'teacher',
        issuedBy: 'sql-admin',
        ttlDays: 30,
      });
      expect(
        (
          await admin.query('SELECT "emailVerified" FROM public.auth_user WHERE id=$1', [
            student.userId,
          ])
        ).rows[0]?.emailVerified,
      ).toBe(false);

      // G11: Associate pre-existing project membership with student UUID prior to activation
      const projectId = randomUUID();
      await admin.query(
        `INSERT INTO public.projects (id, title, description, course_code, status, start_date, target_date, creator_id, created_at, updated_at)
         VALUES ($1, 'D09 History Project', NULL, 'IS488', 'active', '2026-01-01', '2026-12-31', $2::text, '2026-01-01', '2026-01-01')`,
        [projectId, student.userId],
      );
      await admin.query(
        `INSERT INTO public.project_memberships (id, project_id, user_id, role, status, joined_at, updated_at)
         VALUES ($1, $2, $3::text, 'owner', 'active', '2026-01-01', '2026-01-01')`,
        [randomUUID(), projectId, student.userId],
      );

      // G08: Concurrent D09 activations on independent pools A & B compete on FOR UPDATE OF a, u
      const pidA = (await poolA.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid as number;
      const pidB = (await poolB.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid as number;
      expect(pidA).not.toBe(pidB);

      const locker = await admin.connect();
      let concurrentResults: PromiseSettledResult<{ status: string; userId?: string }>[] = [];
      try {
        await locker.query('BEGIN');
        await locker.query("SET LOCAL lock_timeout = '10s'");
        await locker.query(
          'SELECT id FROM public.auth_activation_authorizations WHERE id=$1 FOR UPDATE',
          [student.authorizationId],
        );
        const race = Promise.allSettled([
          activateInstitutionalGoogleIdentity(poolA, {
            subject: `sub-student-${runId}`,
            email: studentEmail,
          }),
          activateInstitutionalGoogleIdentity(poolB, {
            subject: `sub-student-${runId}`,
            email: studentEmail,
          }),
        ]);
        const deadline = Date.now() + 8000;
        let waiting = 0;
        while (Date.now() < deadline && waiting !== 2) {
          const r = await locker.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = ANY($1::int[]) AND wait_event_type='Lock'",
            [[pidA, pidB]],
          );
          waiting = r.rows[0].n;
          if (waiting !== 2) await new Promise((resolve) => setTimeout(resolve, 40));
        }
        expect(waiting).toBe(2);
        await locker.query('COMMIT');
        concurrentResults = await race;
      } finally {
        locker.release();
      }
      expect(concurrentResults.every((r) => r.status === 'fulfilled')).toBe(true);
      const outcomes = concurrentResults.map((r) =>
        r.status === 'fulfilled' ? r.value.status : 'error',
      );
      expect(outcomes.filter((s) => s === 'activated')).toHaveLength(1);
      expect(outcomes.filter((s) => s === 'rejected')).toHaveLength(1);
      expect(
        (
          await admin.query('SELECT "emailVerified" FROM public.auth_user WHERE id=$1', [
            student.userId,
          ])
        ).rows[0]?.emailVerified,
      ).toBe(true);
      expect(
        (
          await poolA.query(
            'SELECT project_id FROM public.project_memberships WHERE user_id=$1 AND status=$2',
            [student.userId, 'active'],
          )
        ).rows[0]?.project_id,
      ).toBe(projectId);

      // G02 + G03 + G11 + G13: Full Better Auth HTTP flow for teacher first-activation & subsequent login
      const settings = {
        origin,
        secret: 'synthetic-secret-for-tests-only-123456789',
        linkingSchemaReady: true,
        activationSchemaReady: true,
        mail: { sendVerification: async () => {} },
      };
      const adapterA = new BetterAuthSessionAdapter(poolA, settings);
      const adapterB = new BetterAuthSessionAdapter(poolB, settings);
      await adapterA.ready();
      await adapterB.ready();

      const oauthA = adapterA.googleRoutes('synthetic-client', 'synthetic-secret');
      const oauthB = adapterB.googleRoutes('synthetic-client', 'synthetic-secret');

      const startRes = await authRoute(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
        }),
        adapterA,
        oauthA,
      );
      expect(startRes.status).toBe(200);
      const startUrl = new URL(((await startRes.json()) as { url: string }).url);
      const state = startUrl.searchParams.get('state')!;
      nonce = startUrl.searchParams.get('nonce') ?? '';
      challenge = startUrl.searchParams.get('code_challenge') ?? '';
      tokenSub = `sub-teacher-${runId}`;
      tokenEmail = teacherEmail;
      tokenHd = 'unsch.edu.pe';
      const stateCookie = startRes.headers
        .getSetCookie()
        .map((c) => c.split(';', 1)[0])
        .join('; ');

      const cbRes = await authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=teacher-code&state=${encodeURIComponent(state)}`,
          { headers: { cookie: stateCookie } },
        ),
        adapterB,
        oauthB,
      );
      expect(cbRes.status).toBe(302);
      expect(new URL(cbRes.headers.get('location')!, origin).href).toBe(`${origin}/`);
      const sessionCookie = cbRes.headers
        .getSetCookie()
        .map((c) => c.split(';', 1)[0])
        .join('; ');
      const meRes = await authRoute(
        new Request(`${origin}/api/auth/me`, { headers: { cookie: sessionCookie } }),
        adapterA,
      );
      expect(meRes.status).toBe(200);
      expect(await meRes.json()).toMatchObject({ userId: teacher.userId, role: 'teacher' });

      // G06: Expired authorization rejected
      const expired = await provisionGoogleFirstActivationUser(admin, {
        email: expiredEmail,
        name: 'Expired',
        role: 'student',
        issuedBy: 'sql-admin',
      });
      await admin.query(
        `UPDATE public.auth_activation_authorizations SET issued_at = now() - interval '8 days', expires_at = now() - interval '1 minute' WHERE id=$1`,
        [expired.authorizationId],
      );
      expect(
        await activateInstitutionalGoogleIdentity(poolA, {
          subject: `sub-expired-${runId}`,
          email: expiredEmail,
        }),
      ).toEqual({ status: 'rejected' });

      // G07: Revoked authorization rejected via CLI helper
      const revoked = await provisionGoogleFirstActivationUser(admin, {
        email: revokedEmail,
        name: 'Revoked',
        role: 'student',
        issuedBy: 'sql-admin',
      });
      const revokeOutcome = await revokeGoogleFirstActivationAuthorization(admin, {
        email: revokedEmail,
        revokedBy: 'sql-admin',
      });
      expect(revokeOutcome.revokedCount).toBe(1);
      expect(
        await activateInstitutionalGoogleIdentity(poolA, {
          subject: `sub-revoked-${runId}`,
          email: revokedEmail,
        }),
      ).toEqual({ status: 'rejected' });
      expect(revoked.userId).toBeTruthy();

      // G09: Existing Google subject cannot activate another user
      const extraEmail = `d09-extra-${runId}@unsch.edu.pe`;
      await provisionGoogleFirstActivationUser(admin, {
        email: extraEmail,
        name: 'Extra User',
        role: 'student',
        issuedBy: 'sql-admin',
      });
      expect(
        await activateInstitutionalGoogleIdentity(poolA, {
          subject: `sub-student-${runId}`,
          email: extraEmail,
        }),
      ).toEqual({ status: 'rejected' });

      // G10: Credentialed user rejected by CLI issue and by D09 activation
      const credId = randomUUID();
      const credPass = 'password-preserved-1234';
      await admin.query(
        `INSERT INTO public.auth_user (id, name, email, "emailVerified") VALUES ($1, 'Cred User', $2, true)`,
        [credId, credEmail],
      );
      await admin.query(
        `INSERT INTO public.auth_account (id, "accountId", "providerId", "userId", password, "updatedAt") VALUES ($1, $2::text, 'credential', $2::uuid, $3, now())`,
        [randomUUID(), credId, await hashPassword(credPass)],
      );
      await admin.query(
        `INSERT INTO public.auth_role_grants (user_id, role, active, granted_by) VALUES ($1, 'student', true, 'sql-admin')`,
        [credId],
      );
      await expect(
        issueGoogleFirstActivationAuthorization(admin, { email: credEmail, issuedBy: 'sql-admin' }),
      ).rejects.toThrow();
      expect(
        await activateInstitutionalGoogleIdentity(poolA, {
          subject: `sub-cred-${runId}`,
          email: credEmail,
        }),
      ).toEqual({ status: 'rejected' });

      // G13: Password login remains intact
      const pwdLogin = await authRoute(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ email: credEmail, password: credPass }),
        }),
        adapterA,
      );
      expect(pwdLogin.status).toBe(200);

      // G12: Transactional rollback on CHECK/constraint violation leaves no partial rows
      const rollbackUser = await provisionGoogleFirstActivationUser(admin, {
        email: rollbackEmail,
        name: 'Rollback User',
        role: 'student',
        issuedBy: 'sql-admin',
      });
      await admin.query(
        `INSERT INTO public.auth_account (id, "accountId", "providerId", "userId", "updatedAt")
         VALUES ($1, $2::text, 'credential', $2::uuid, now())`,
        [randomUUID(), rollbackUser.userId],
      );
      expect(
        await activateInstitutionalGoogleIdentity(poolA, {
          subject: `sub-rollback-${runId}`,
          email: rollbackEmail,
        }),
      ).toEqual({ status: 'rejected' });
      expect(
        (
          await admin.query('SELECT "emailVerified" FROM public.auth_user WHERE id=$1', [
            rollbackUser.userId,
          ])
        ).rows[0]?.emailVerified,
      ).toBe(false);
    } finally {
      await poolA.end();
      await poolB.end();
      await admin.end();
    }
  },
);

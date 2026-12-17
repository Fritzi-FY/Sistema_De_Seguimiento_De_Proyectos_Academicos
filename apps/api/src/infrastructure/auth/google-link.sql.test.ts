import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Pool } from 'pg';
import { afterEach, expect, it, vi } from 'vitest';
import { BetterAuthSessionAdapter } from './better-auth.adapter.js';
import { commitGoogleLinkIdentity } from './oauth-callback-composition.js';
import { authRoute } from './session-worker.js';

afterEach(() => vi.unstubAllGlobals());

it.skipIf(process.env.IS488_OAUTH_SQL_TEST !== '1')(
  'links a Google identity to the exact password-authenticated UUID in isolated PostgreSQL',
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
    ) {
      throw new Error('Explicit isolated OAuth SQL target required');
    }

    const connection = {
      host,
      port,
      database,
      user,
      password: process.env.IS488_OAUTH_SQL_PASSWORD,
      connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=12000 -c lock_timeout=10000',
    };
    const poolA = new Pool({ ...connection, max: 2 });
    const poolB = new Pool({ ...connection, max: 2 });
    const admin = new Pool({
      ...connection,
      user: adminUser,
      password: process.env.IS488_OAUTH_SQL_ADMIN_PASSWORD,
      max: 1,
    });

    const origin = 'https://app.example.test';
    const issuer = 'https://accounts.google.com';
    const tokenEndpoint = 'https://oauth2.googleapis.com/token';
    const jwksUri = 'https://www.googleapis.com/oauth2/v3/certs';
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'sql-test', alg: 'RS256', use: 'sig' };
    let nonce = '';
    let challenge = '';
    const runSuffix = randomUUID();
    const fixedSub = `sql-google-sub-${runSuffix}`;
    const primaryEmail = `sql-student-${runSuffix}@unsch.edu.pe`;
    const otherEmail = `other-student-${runSuffix}@unsch.edu.pe`;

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
        sub: fixedSub,
        email: primaryEmail,
        email_verified: true,
        hd: 'unsch.edu.pe',
        nonce,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'sql-test' })
        .setIssuer(issuer)
        .setAudience('synthetic-client')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
      return Response.json({ id_token: idToken, access_token: 'synthetic-access' });
    });

    const userId = randomUUID();
    const otherUserId = randomUUID();
    const password = 'synthetic-sql-password-1234';
    const passwordHash = await hashPassword(password);
    try {
      const normalize = (p: string) => p.replaceAll('\\', '/').toLowerCase().replace(/\/+$/, '');
      const check = await admin.query(
        "SELECT current_database() AS name, current_setting('data_directory') AS dir, inet_server_port() AS port",
      );
      expect(check.rows[0]?.name).toBe(database);
      expect(check.rows[0]?.port).toBe(port);
      expect(normalize(check.rows[0]?.dir ?? '')).toBe(normalize(dataDirectory));

      await admin.query(
        `INSERT INTO public.auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
         VALUES ($1, 'SQL Student', $3, true, now(), now()),
                ($2, 'Other Student', $4, true, now(), now())`,
        [userId, otherUserId, primaryEmail, otherEmail],
      );
      await admin.query(
        `INSERT INTO public.auth_account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
         VALUES ($1, $2::text, 'credential', $2::uuid, $4, now(), now()),
                ($3, $5::text, 'credential', $5::uuid, $4, now(), now())`,
        [randomUUID(), userId, randomUUID(), passwordHash, otherUserId],
      );
      await admin.query(
        `INSERT INTO public.auth_role_grants (user_id, role, active, granted_by)
         VALUES ($1, 'student', true, 'sql-test-admin'),
                ($2, 'student', true, 'sql-test-admin')`,
        [userId, otherUserId],
      );

      const settings = {
        origin,
        secret: 'synthetic-secret-for-tests-only-123456789',
        linkingSchemaReady: true,
        mail: { sendVerification: async () => {} },
      };
      const adapterA = new BetterAuthSessionAdapter(poolA, settings);
      const adapterB = new BetterAuthSessionAdapter(poolB, settings);
      await adapterA.ready();
      await adapterB.ready();

      const loginRes = await authRoute(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ email: primaryEmail, password }),
        }),
        adapterA,
      );
      expect(loginRes.status).toBe(200);
      const sessionCookie = loginRes.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');

      const linkA = adapterA.googleLinkRoutes('synthetic-client', 'synthetic-secret');
      const linkB = adapterB.googleLinkRoutes('synthetic-client', 'synthetic-secret');
      const oauthA = adapterA.googleRoutes('synthetic-client', 'synthetic-secret');
      const oauthB = adapterB.googleRoutes('synthetic-client', 'synthetic-secret');

      const reauthRes = await authRoute(
        new Request(`${origin}/api/auth/identities/reauthenticate`, {
          method: 'POST',
          headers: { origin, cookie: sessionCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
        }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(reauthRes.status).toBe(200);
      const { intentId } = (await reauthRes.json()) as { intentId: string };

      const startRes = await authRoute(
        new Request(`${origin}/api/auth/identities/google/start`, {
          method: 'POST',
          headers: { origin, cookie: sessionCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ intentId }),
        }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(startRes.status).toBe(200);
      const authUrl = new URL(((await startRes.json()) as { url: string }).url);
      const state = authUrl.searchParams.get('state')!;
      nonce = authUrl.searchParams.get('nonce') ?? '';
      challenge = authUrl.searchParams.get('code_challenge') ?? '';
      const cookies = [
        sessionCookie,
        ...startRes.headers.getSetCookie().map((item) => item.split(';', 1)[0]),
      ].join('; ');

      // Concurrent callback race across two independent pools
      const cbReq = () =>
        authRoute(
          new Request(
            `${origin}/api/auth/callback/google?code=sql-code&state=${encodeURIComponent(state)}`,
            {
              headers: { cookie: cookies },
            },
          ),
          adapterB,
          oauthB,
          linkB,
        );
      const [r1, r2] = await Promise.all([cbReq(), cbReq()]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([302, 403]);

      const accounts = await admin.query(
        'SELECT "userId", "accountId" FROM public.auth_account WHERE "providerId"=\'google\' AND "userId"=$1',
        [userId],
      );
      expect(accounts.rows).toHaveLength(1);
      expect(accounts.rows[0]?.accountId).toBe(fixedSub);

      // Linking did not create extra sessions or users
      const sessionsAfterLink = await admin.query(
        'SELECT id, auth_method FROM public.auth_session WHERE "userId"=$1',
        [userId],
      );
      expect(sessionsAfterLink.rows).toHaveLength(1);
      expect(sessionsAfterLink.rows[0]?.auth_method).toBe('password');

      // Google login resolves to the exact same UUID
      const socialStart = await authRoute(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
        }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(socialStart.status).toBe(200);
      const socialUrl = new URL(((await socialStart.json()) as { url: string }).url);
      const loginState = socialUrl.searchParams.get('state')!;
      nonce = socialUrl.searchParams.get('nonce') ?? '';
      challenge = socialUrl.searchParams.get('code_challenge') ?? '';
      const loginCookie = socialStart.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');
      const socialCb = await authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=sql-login&state=${encodeURIComponent(loginState)}`,
          {
            headers: { cookie: loginCookie },
          },
        ),
        adapterB,
        oauthB,
        linkB,
      );
      expect(socialCb.status).toBe(302);
      const googleCookie = socialCb.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');
      const meRes = await authRoute(
        new Request(`${origin}/api/auth/me`, { headers: { cookie: googleCookie } }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(meRes.status).toBe(200);
      expect(((await meRes.json()) as { userId: string }).userId).toBe(userId);

      // Competing UUID attempt for the same Google subject is rejected without reassignment
      const otherLogin = await authRoute(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ email: otherEmail, password }),
        }),
        adapterA,
      );
      expect(otherLogin.status).toBe(200);
      const otherCookie = otherLogin.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');
      const otherReauth = await authRoute(
        new Request(`${origin}/api/auth/identities/reauthenticate`, {
          method: 'POST',
          headers: { origin, cookie: otherCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ password }),
        }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(otherReauth.status).toBe(200);
      const otherIntentId = ((await otherReauth.json()) as { intentId: string }).intentId;
      const otherStart = await authRoute(
        new Request(`${origin}/api/auth/identities/google/start`, {
          method: 'POST',
          headers: { origin, cookie: otherCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ intentId: otherIntentId }),
        }),
        adapterA,
        oauthA,
        linkA,
      );
      expect(otherStart.status).toBe(200);
      const otherUrl = new URL(((await otherStart.json()) as { url: string }).url);
      const otherState = otherUrl.searchParams.get('state')!;
      nonce = otherUrl.searchParams.get('nonce') ?? '';
      challenge = otherUrl.searchParams.get('code_challenge') ?? '';
      const otherCb = await authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=other-code&state=${encodeURIComponent(otherState)}`,
          {
            headers: {
              cookie: [
                otherCookie,
                ...otherStart.headers.getSetCookie().map((item) => item.split(';', 1)[0]),
              ].join('; '),
            },
          },
        ),
        adapterB,
        oauthB,
        linkB,
      );
      expect(otherCb.status).toBe(403);
      const ownerAfterRace = await admin.query(
        'SELECT "userId" FROM public.auth_account WHERE "providerId"=\'google\' AND "accountId"=$1',
        [fixedSub],
      );
      expect(ownerAfterRace.rows).toHaveLength(1);
      expect(ownerAfterRace.rows[0]?.userId).toBe(userId);

      // D08 300s expiration and D07 revocation at persistence boundary
      const expiredIntentId = randomUUID();
      const otherSessRow = await admin.query(
        'SELECT id FROM public.auth_session WHERE "userId"=$1 LIMIT 1',
        [otherUserId],
      );
      const otherSessionId = String(otherSessRow.rows[0]?.id);
      const expiredDigest = createHash('sha256').update(`expired-state-${runSuffix}`).digest('hex');
      await admin.query(
        `INSERT INTO public.auth_link_intents(id, session_id, user_id, purpose, reauthenticated_at, expires_at, state_digest, state_bound_at, state_consumed_at)
         VALUES ($1, $2, $3, 'google-link', now() - interval '301 seconds', now() - interval '1 second', $4, now() - interval '300 seconds', now() - interval '2 seconds')`,
        [expiredIntentId, otherSessionId, otherUserId, expiredDigest],
      );
      expect(
        await commitGoogleLinkIdentity(poolB, {
          intentId: expiredIntentId,
          sessionId: otherSessionId,
          userId: otherUserId,
          stateDigest: expiredDigest,
          subject: 'fresh-sub-after-expiry',
        }),
      ).toBe('rejected');

      // D07 grant revoked denies session use
      await admin.query('UPDATE public.auth_role_grants SET active=false WHERE user_id=$1', [
        userId,
      ]);
      const meRevoked = await authRoute(
        new Request(`${origin}/api/auth/me`, { headers: { cookie: googleCookie } }),
        adapterB,
        oauthB,
        linkB,
      );
      expect(meRevoked.status).toBe(401);
    } finally {
      await admin
        .query('DELETE FROM public.auth_role_grants WHERE user_id = ANY($1::uuid[])', [
          [userId, otherUserId],
        ])
        .catch(() => {});
      await admin
        .query('DELETE FROM public.auth_user WHERE id = ANY($1::uuid[])', [[userId, otherUserId]])
        .catch(() => {});
      await poolA.end();
      await poolB.end();
      await admin.end();
    }
  },
);

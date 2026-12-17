import { createHash, randomUUID } from 'node:crypto';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { hashPassword } from 'better-auth/crypto';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Pool, PoolClient } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IdentitySessionPort } from '@is488/shared';
import { authOptions } from './better-auth.adapter.js';
import { createOAuthDiagnostics } from './oauth-diagnostics.js';
import {
  activateInstitutionalGoogleIdentity,
  oauthCallbackOptions,
} from './oauth-callback-composition.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';
import { authRoute, sessionFetch } from './session-worker.js';

const origin = 'https://app.example.test';
const issuer = 'https://accounts.google.com';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const jwksUri = 'https://www.googleapis.com/oauth2/v3/certs';

afterEach(() => vi.unstubAllGlobals());

describe('Institutional Google D09 first-activation & UX safety (G01-G15)', () => {
  it('covers G01-G11, G13, G15 synthetic end-to-end flows with Better Auth', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'd09-key', alg: 'RS256', use: 'sig' };
    let nonce = '';
    let challenge = '';
    let exchanges = 0;
    let forgedToken = false;
    let nextClaims: { sub: string; email: string; email_verified: boolean; hd?: string } = {
      sub: 'google-sub-student-1',
      email: 'new.student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    };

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
      exchanges++;
      const body = new URLSearchParams(await req.text());
      const verifier = body.get('code_verifier') ?? '';
      if (createHash('sha256').update(verifier).digest('base64url') !== challenge) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      const idToken = await new SignJWT({
        ...nextClaims,
        nonce,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'd09-key' })
        .setIssuer(issuer)
        .setAudience('synthetic-client')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);
      const parts = idToken.split('.');
      const delivered = forgedToken ? `${parts[0]}.${parts[1]}.invalidsignature` : idToken;
      return Response.json({
        id_token: delivered,
        access_token: 'synthetic-provider-access-secret',
      });
    });

    const database: {
      auth_user: Array<Record<string, unknown>>;
      auth_session: Array<Record<string, unknown>>;
      auth_account: Array<Record<string, unknown>>;
      auth_verification: OAuthStateSnapshot[];
      auth_rate_limit: Array<Record<string, unknown>>;
    } = {
      auth_user: [],
      auth_session: [],
      auth_account: [],
      auth_verification: [],
      auth_rate_limit: [],
    };
    const grants: Array<{
      user_id: string;
      role: 'student' | 'teacher' | 'admin';
      active: boolean;
    }> = [];
    const authorizations: Array<{
      id: string;
      user_id: string;
      expected_email: string;
      expires_at: number;
      revoked_at: number | null;
      consumed_at: number | null;
      consumed_account_id: string | null;
    }> = [];

    const mockPool = {
      query: async (sqlText: string, values: unknown[] = []) => {
        if (sqlText.includes('FROM public.auth_role_grants')) {
          const userId = String(values[0]);
          const matched = grants.filter((g) => g.user_id === userId && g.active);
          return { rows: matched, rowCount: matched.length };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Pool;

    const factory = memoryAdapter(database);
    const baseOptions: BetterAuthOptions = {
      ...authOptions(mockPool, {
        origin,
        secret: 'synthetic-secret-for-tests-only-123456789',
        linkingSchemaReady: true,
        mail: { sendVerification: async () => {} },
      }),
      database: factory,
      rateLimit: { enabled: false },
      emailAndPassword: { enabled: true, minPasswordLength: 12, requireEmailVerification: false },
    };

    const startAuth = betterAuth({
      ...baseOptions,
      plugins: [
        genericOAuth({
          config: [
            {
              providerId: 'google',
              clientId: 'synthetic-client',
              clientSecret: 'synthetic-secret',
              discoveryUrl: `${issuer}/.well-known/openid-configuration`,
              scopes: ['openid', 'email', 'profile'],
              pkce: true,
              requireIdTokenVerification: true,
              disableImplicitSignUp: true,
              disableSignUp: true,
              requireEmailVerification: true,
            },
          ],
        }),
      ],
    });
    const ctx = await startAuth.$context;

    const studentUuid = randomUUID();
    const teacherUuid = randomUUID();
    const expiredUuid = randomUUID();
    const revokedUuid = randomUUID();
    const credentialedUuid = randomUUID();

    const now = Date.now();
    database.auth_user.push(
      {
        id: studentUuid,
        name: 'Student D09',
        email: 'new.student@unsch.edu.pe',
        emailVerified: false,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
      {
        id: teacherUuid,
        name: 'Teacher D09',
        email: 'new.teacher@unsch.edu.pe',
        emailVerified: false,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
      {
        id: expiredUuid,
        name: 'Expired D09',
        email: 'expired.student@unsch.edu.pe',
        emailVerified: false,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
      {
        id: revokedUuid,
        name: 'Revoked D09',
        email: 'revoked.student@unsch.edu.pe',
        emailVerified: false,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
      {
        id: credentialedUuid,
        name: 'Credentialed User',
        email: 'cred.user@unsch.edu.pe',
        emailVerified: true,
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
    );
    grants.push(
      { user_id: studentUuid, role: 'student', active: true },
      { user_id: teacherUuid, role: 'teacher', active: true },
      { user_id: expiredUuid, role: 'student', active: true },
      { user_id: revokedUuid, role: 'student', active: true },
      { user_id: credentialedUuid, role: 'student', active: true },
    );
    const pwdHash = await hashPassword('existing-password-1234');
    database.auth_account.push({
      id: randomUUID(),
      accountId: credentialedUuid,
      providerId: 'credential',
      userId: credentialedUuid,
      password: pwdHash,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    authorizations.push(
      {
        id: randomUUID(),
        user_id: studentUuid,
        expected_email: 'new.student@unsch.edu.pe',
        expires_at: now + 7 * 86400_000,
        revoked_at: null,
        consumed_at: null,
        consumed_account_id: null,
      },
      {
        id: randomUUID(),
        user_id: teacherUuid,
        expected_email: 'new.teacher@unsch.edu.pe',
        expires_at: now + 7 * 86400_000,
        revoked_at: null,
        consumed_at: null,
        consumed_account_id: null,
      },
      {
        id: randomUUID(),
        user_id: expiredUuid,
        expected_email: 'expired.student@unsch.edu.pe',
        expires_at: now - 1000,
        revoked_at: null,
        consumed_at: null,
        consumed_account_id: null,
      },
      {
        id: randomUUID(),
        user_id: revokedUuid,
        expected_email: 'revoked.student@unsch.edu.pe',
        expires_at: now + 7 * 86400_000,
        revoked_at: now - 500,
        consumed_at: null,
        consumed_account_id: null,
      },
    );

    let failSessionCreationOnce = false;
    const identity: IdentitySessionPort = {
      current: async (headers) => {
        const s = await startAuth.api.getSession({ headers });
        if (!s || !s.user.emailVerified) return null;
        const g = grants.find((row) => row.user_id === s.user.id && row.active);
        if (!g) return null;
        return {
          userId: s.user.id,
          role: g.role,
          email: s.user.email,
          name: s.user.name,
          expiresAt: s.session.expiresAt.toISOString(),
        };
      },
      login: async (input, headers) =>
        startAuth.handler(
          new Request(`${origin}/api/auth/sign-in/email`, {
            method: 'POST',
            headers: new Headers({
              ...Object.fromEntries(headers),
              'content-type': 'application/json',
              origin,
            }),
            body: JSON.stringify({ ...input, rememberMe: false }),
          }),
        ),
      logout: async () => new Response(null, { status: 204 }),
      requestVerification: async () => {},
      confirmVerification: async () => false,
    };

    const callbackWithDiag = async (req: Request, diag = createOAuthDiagnostics()) => {
      const state = new URL(req.url).searchParams.get('state')!;
      const cbOptions = oauthCallbackOptions({
        base: baseOptions,
        adapter: factory(baseOptions),
        state,
        origin,
        clientId: 'synthetic-client',
        clientSecret: 'synthetic-secret',
        diag,
        consumeExact: async (expected) => {
          const rows = database.auth_verification.filter(
            (r) => r.identifier === expected.identifier,
          );
          const row = rows[0];
          if (rows.length !== 1 || !row || row.id !== expected.id) return 'rejected';
          database.auth_verification.splice(database.auth_verification.indexOf(row), 1);
          return 'consumed';
        },
        authorizeIdentity: async (subject) => {
          const acc = database.auth_account.find(
            (a) => a.providerId === 'google' && a.accountId === subject,
          );
          if (!acc) return null;
          const userRow = database.auth_user.find((u) => u.id === acc.userId);
          const g = grants.find((row) => row.user_id === acc.userId && row.active);
          return userRow?.emailVerified === true && g ? String(acc.userId) : null;
        },
        activateIdentity: async ({ sub, email }) => {
          const normalized = email.trim().toLowerCase();
          const authz = authorizations.find(
            (a) =>
              a.expected_email === normalized &&
              a.revoked_at === null &&
              a.consumed_at === null &&
              a.expires_at > Date.now(),
          );
          if (!authz) return null;
          const userRow = database.auth_user.find(
            (u) => u.id === authz.user_id && String(u.email).toLowerCase() === normalized,
          );
          const grant = grants.find((g) => g.user_id === authz.user_id && g.active);
          if (!userRow || userRow.emailVerified !== false || !grant) return null;
          const conflict = database.auth_account.some(
            (a) => a.userId === authz.user_id || (a.providerId === 'google' && a.accountId === sub),
          );
          if (conflict) return null;
          const accountId = randomUUID();
          database.auth_account.push({
            id: accountId,
            providerId: 'google',
            accountId: sub,
            userId: authz.user_id,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          authz.consumed_at = Date.now();
          authz.consumed_account_id = accountId;
          userRow.emailVerified = true;
          return authz.user_id;
        },
      });
      if (failSessionCreationOnce) {
        failSessionCreationOnce = false;
        const origBefore = cbOptions.databaseHooks!.session!.create!.before!;
        cbOptions.databaseHooks!.session!.create!.before = async (...args) => {
          await origBefore(...args);
          return false;
        };
      }
      return betterAuth(cbOptions).handler(req);
    };
    const oauthRoutes = {
      origin,
      start: (req: Request) => startAuth.handler(req),
      callback: (req: Request) => callbackWithDiag(req),
    };

    const runSocialFlow = async (claims: typeof nextClaims) => {
      nextClaims = claims;
      const start = await authRoute(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
        }),
        identity,
        oauthRoutes,
      );
      expect(start.status).toBe(200);
      const url = new URL(((await start.json()) as { url: string }).url);
      const state = url.searchParams.get('state')!;
      nonce = url.searchParams.get('nonce') ?? '';
      challenge = url.searchParams.get('code_challenge') ?? '';
      const cookie = start.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');
      const diag = createOAuthDiagnostics();
      const cb = await authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=synthetic-code&state=${encodeURIComponent(state)}`,
          { headers: { cookie } },
        ),
        identity,
        { origin, start: oauthRoutes.start, callback: (req) => callbackWithDiag(req, diag) },
        undefined,
        diag,
      );
      return { cb, state, cookie };
    };

    forgedToken = true;
    const beforeForged = JSON.stringify({
      users: database.auth_user,
      accounts: database.auth_account,
      authorizations,
    });
    const forged = await runSocialFlow({
      sub: 'google-sub-student-1',
      email: 'new.student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(
      new URL(forged.cb.headers.get('location')!, origin).searchParams.get('auth_error'),
    ).toBeTruthy();
    expect(database.auth_session).toHaveLength(0);
    expect(
      JSON.stringify({
        users: database.auth_user,
        accounts: database.auth_account,
        authorizations,
      }),
    ).toBe(beforeForged);
    forgedToken = false;

    // G01: First activation of student without password
    const g01 = await runSocialFlow({
      sub: 'google-sub-student-1',
      email: 'new.student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(g01.cb.status).toBe(302);
    expect(new URL(g01.cb.headers.get('location')!, origin).href).toBe(`${origin}/`);
    expect(database.auth_user.find((u) => u.id === studentUuid)?.emailVerified).toBe(true);
    expect(database.auth_session).toHaveLength(1);
    expect(database.auth_session[0]?.userId).toBe(studentUuid);
    expect(database.auth_session[0]?.auth_method).toBe('google');
    const studentCookie = g01.cb.headers
      .getSetCookie()
      .map((item) => item.split(';', 1)[0])
      .join('; ');
    const meStudent = await authRoute(
      new Request(`${origin}/api/auth/me`, { headers: { cookie: studentCookie } }),
      identity,
    );
    expect(await meStudent.json()).toMatchObject({ userId: studentUuid, role: 'student' });

    // G03: Subsequent Google login uses ordinary linked path (Ruta A) preserving UUID
    const g03 = await runSocialFlow({
      sub: 'google-sub-student-1',
      email: 'new.student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(g03.cb.status).toBe(302);
    expect(new URL(g03.cb.headers.get('location')!, origin).href).toBe(`${origin}/`);
    expect(database.auth_session).toHaveLength(2);
    expect(database.auth_session[1]?.userId).toBe(studentUuid);

    // G02 + G11: Teacher first activation preserves teacher role and handles post-commit session failure recovery
    failSessionCreationOnce = true;
    const g02FailedSession = await runSocialFlow({
      sub: 'google-sub-teacher-1',
      email: 'new.teacher@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(g02FailedSession.cb.status).toBe(302);
    expect(g02FailedSession.cb.headers.get('location')).toBe(
      `${origin}/?auth_error=auth_unavailable`,
    );
    // Binding was committed and authorization consumed, so retry enters Ruta A without repeating D09
    const g02Retry = await runSocialFlow({
      sub: 'google-sub-teacher-1',
      email: 'new.teacher@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(g02Retry.cb.status).toBe(302);
    expect(new URL(g02Retry.cb.headers.get('location')!, origin).href).toBe(`${origin}/`);
    const teacherCookie = g02Retry.cb.headers
      .getSetCookie()
      .map((item) => item.split(';', 1)[0])
      .join('; ');
    const meTeacher = await authRoute(
      new Request(`${origin}/api/auth/me`, { headers: { cookie: teacherCookie } }),
      identity,
    );
    expect(await meTeacher.json()).toMatchObject({ userId: teacherUuid, role: 'teacher' });

    // G08: Concurrent activations on same pending D09 identity yield at most 1 activation and 1 session
    const raceUuid = randomUUID();
    const raceEmail = 'race.student@unsch.edu.pe';
    database.auth_user.push({
      id: raceUuid,
      name: 'Race Student',
      email: raceEmail,
      emailVerified: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    grants.push({ user_id: raceUuid, role: 'student', active: true });
    authorizations.push({
      id: randomUUID(),
      user_id: raceUuid,
      expected_email: raceEmail,
      expires_at: now + 7 * 86400_000,
      revoked_at: null,
      consumed_at: null,
      consumed_account_id: null,
    });
    nextClaims = {
      sub: 'google-sub-race-1',
      email: raceEmail,
      email_verified: true,
      hd: 'unsch.edu.pe',
    };
    const raceStart = await authRoute(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
      }),
      identity,
      oauthRoutes,
    );
    const raceUrl = new URL(((await raceStart.json()) as { url: string }).url);
    const raceState = raceUrl.searchParams.get('state')!;
    nonce = raceUrl.searchParams.get('nonce') ?? '';
    challenge = raceUrl.searchParams.get('code_challenge') ?? '';
    const raceCookie = raceStart.headers
      .getSetCookie()
      .map((item) => item.split(';', 1)[0])
      .join('; ');
    const raceDiag1 = createOAuthDiagnostics();
    const raceDiag2 = createOAuthDiagnostics();
    const raceResults = await Promise.all([
      authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=race-code&state=${encodeURIComponent(raceState)}`,
          { headers: { cookie: raceCookie } },
        ),
        identity,
        { origin, start: oauthRoutes.start, callback: (req) => callbackWithDiag(req, raceDiag1) },
        undefined,
        raceDiag1,
      ),
      authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=race-code&state=${encodeURIComponent(raceState)}`,
          { headers: { cookie: raceCookie } },
        ),
        identity,
        { origin, start: oauthRoutes.start, callback: (req) => callbackWithDiag(req, raceDiag2) },
        undefined,
        raceDiag2,
      ),
    ]);
    expect(
      raceResults.filter((r) => new URL(r.headers.get('location')!, origin).href === `${origin}/`),
    ).toHaveLength(1);
    expect(
      raceResults.filter((r) =>
        r.headers.get('location')?.includes('auth_error=oauth_state_invalid'),
      ),
    ).toHaveLength(1);
    expect(database.auth_account.filter((a) => a.userId === raceUuid)).toHaveLength(1);
    expect(database.auth_session.filter((s) => s.userId === raceUuid)).toHaveLength(1);

    // G09: Subject already linked to studentUuid cannot be claimed by another pending D09 user (otherUuid)
    const otherUuid = randomUUID();
    const otherEmail = 'other.pending@unsch.edu.pe';
    database.auth_user.push({
      id: otherUuid,
      name: 'Other Pending',
      email: otherEmail,
      emailVerified: false,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    grants.push({ user_id: otherUuid, role: 'student', active: true });
    authorizations.push({
      id: randomUUID(),
      user_id: otherUuid,
      expected_email: otherEmail,
      expires_at: now + 7 * 86400_000,
      revoked_at: null,
      consumed_at: null,
      consumed_account_id: null,
    });
    // Direct activation attempt for otherEmail using student's already-linked sub must reject without altering either UUID
    const g09Callback = await runSocialFlow({
      sub: 'google-sub-student-1',
      email: otherEmail,
      email_verified: true,
      hd: 'unsch.edu.pe',
    });
    expect(g09Callback.cb.status).toBe(302);
    expect(database.auth_user.find((u) => u.id === otherUuid)?.emailVerified).toBe(false);
    expect(database.auth_account.filter((a) => a.userId === otherUuid)).toHaveLength(0);
    expect(
      database.auth_account.filter(
        (a) => a.providerId === 'google' && a.accountId === 'google-sub-student-1',
      ),
    ).toHaveLength(1);
    expect(
      database.auth_account.find(
        (a) => a.providerId === 'google' && a.accountId === 'google-sub-student-1',
      )?.userId,
    ).toBe(studentUuid);

    // G04, G05, G06, G07, G10, G15: All rejections redirect safely without traces/secrets or partial mutations
    const usersBefore = database.auth_user.length;
    const accountsBefore = database.auth_account.length;
    const sessionsBefore = database.auth_session.length;

    const rejections: Array<{ label: string; claims: typeof nextClaims }> = [
      {
        label: 'G04 unpreauthorized institutional user',
        claims: {
          sub: 'sub-unauth',
          email: 'unauth@unsch.edu.pe',
          email_verified: true,
          hd: 'unsch.edu.pe',
        },
      },
      {
        label: 'G05 personal gmail account',
        claims: { sub: 'sub-gmail', email: 'someone@gmail.com', email_verified: true },
      },
      {
        label: 'G06 expired authorization',
        claims: {
          sub: 'sub-expired',
          email: 'expired.student@unsch.edu.pe',
          email_verified: true,
          hd: 'unsch.edu.pe',
        },
      },
      {
        label: 'G07 revoked authorization',
        claims: {
          sub: 'sub-revoked',
          email: 'revoked.student@unsch.edu.pe',
          email_verified: true,
          hd: 'unsch.edu.pe',
        },
      },
      {
        label: 'G10 matching email with existing credential user',
        claims: {
          sub: 'sub-cred-hijack',
          email: 'cred.user@unsch.edu.pe',
          email_verified: true,
          hd: 'unsch.edu.pe',
        },
      },
    ];

    for (const item of rejections) {
      const { cb } = await runSocialFlow(item.claims);
      expect(cb.status, item.label).toBe(302);
      const loc = cb.headers.get('location') ?? '';
      expect(loc, item.label).toMatch(
        /^https:\/\/app\.example\.test\/\?auth_error=(institutional_access_denied|oauth_state_invalid|auth_unavailable)$/,
      );
      const bodyText = await cb.text();
      expect(bodyText).not.toContain('trace');
      expect(bodyText).not.toContain('synthetic-provider-access-secret');
    }
    expect(database.auth_user).toHaveLength(usersBefore);
    expect(database.auth_account).toHaveLength(accountsBefore);
    expect(database.auth_session).toHaveLength(sessionsBefore);

    // G13: Password login remains functional & Google consent cancellation redirects to oauth_cancelled without code exchange
    const exchangesBeforeCancel = exchanges;
    const cancelRes = await authRoute(
      new Request(`${origin}/api/auth/callback/google?error=access_denied&state=cancelled-state`),
      identity,
      oauthRoutes,
    );
    expect(cancelRes.status).toBe(302);
    expect(cancelRes.headers.get('location')).toBe(`${origin}/?auth_error=oauth_cancelled`);
    expect(exchanges).toBe(exchangesBeforeCancel);

    const passwordRes = await authRoute(
      new Request(`${origin}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'cred.user@unsch.edu.pe',
          password: 'existing-password-1234',
        }),
      }),
      identity,
    );
    expect(passwordRes.status).toBe(200);
    expect(ctx).toBeTruthy();
  });

  it('enforces G12 rollback without partial effects and G15 safe error redirect on unhandled callback failure', async () => {
    const queries: string[] = [];
    const client = {
      query: async (sqlText: string) => {
        queries.push(sqlText);
        if (sqlText === 'BEGIN' || sqlText === 'ROLLBACK') return { rows: [], rowCount: 0 };
        if (sqlText.includes('FROM public.auth_activation_authorizations')) {
          return {
            rows: [
              {
                authorizationId: '11111111-1111-4111-8111-111111111111',
                userId: '22222222-2222-4222-8222-222222222222',
                emailVerified: false,
                instant: new Date(),
              },
            ],
            rowCount: 1,
          };
        }
        if (sqlText.includes('FROM public.auth_account')) return { rows: [], rowCount: 0 };
        if (sqlText.includes('INSERT INTO public.auth_account')) {
          return { rows: [{ id: '33333333-3333-4333-8333-333333333333' }], rowCount: 1 };
        }
        if (sqlText.includes('UPDATE public.auth_activation_authorizations')) {
          throw new Error('simulated storage interruption');
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => {},
    } as unknown as PoolClient;

    await expect(
      activateInstitutionalGoogleIdentity({ connect: async () => client } as unknown as Pool, {
        subject: 'sub-tx-fail',
        email: 'student@unsch.edu.pe',
      }),
    ).rejects.toThrow('simulated storage interruption');
    expect(queries).toContain('ROLLBACK');
    expect(queries).not.toContain('COMMIT');

    // G15: Even in QA production mode, callback failure redirects cleanly without exposing trace/JSON
    const unhandledCallbackRes = await sessionFetch(
      new Request(`${origin}/api/auth/callback/google?code=c1&state=s1`),
      {
        AUTH_ORIGIN: origin,
        AUTH_SECRET: 'x'.repeat(48),
        NODE_ENV: 'production',
        AUTH_RELEASE_STAGE: 'qa',
        AUTH_GOOGLE_ENABLED: 'true',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        HYPERDRIVE: { connectionString: 'postgresql://127.0.0.1:1/unreachable' },
      },
    );
    expect(unhandledCallbackRes.status).toBe(302);
    expect(unhandledCallbackRes.headers.get('location')).toBe(
      `${origin}/?auth_error=auth_unavailable`,
    );
    expect(await unhandledCallbackRes.text()).toBe('');
  });
});

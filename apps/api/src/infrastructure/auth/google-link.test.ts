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
import { googleOidcConfig } from './google-oidc.js';
import {
  commitGoogleLinkIdentity,
  consumeLinkOAuthState,
  oauthCallbackOptions,
} from './oauth-callback-composition.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';
import { authRoute, sessionFetch } from './session-worker.js';

const origin = 'https://app.example.test';
const issuer = 'https://accounts.google.com';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const jwksUri = 'https://www.googleapis.com/oauth2/v3/certs';

afterEach(() => vi.unstubAllGlobals());

describe('Institutional Google linking flow (F01-F17)', () => {
  it.each([false, true])(
    'checks linking through the real composition (forged token: %s)',
    async (forgedToken) => {
      const { publicKey, privateKey } = await generateKeyPair('RS256');
      const jwk = { ...(await exportJWK(publicKey)), kid: 'synthetic', alg: 'RS256', use: 'sig' };
      let nonce = '';
      let challenge = '';
      let exchanges = 0;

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
          sub: 'google-sub-unsch-001',
          email: 'student@unsch.edu.pe',
          email_verified: true,
          hd: 'unsch.edu.pe',
          nonce,
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
          .setIssuer(issuer)
          .setAudience('synthetic-client')
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(privateKey);
        const parts = idToken.split('.');
        const delivered = forgedToken ? `${parts[0]}.${parts[1]}.invalidsignature` : idToken;
        return Response.json({ id_token: delivered, access_token: 'synthetic-access' });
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
      const grants: Array<{ user_id: string; role: string; active: boolean }> = [];
      const linkIntents: Array<{
        id: string;
        session_id: string;
        user_id: string;
        purpose: 'google-link';
        reauthenticated_at: number;
        expires_at: number;
        state_digest: string | null;
        state_bound_at: number | null;
        state_consumed_at: number | null;
        linked_at: number | null;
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
      expect(baseOptions.socialProviders ?? {}).toEqual({});

      const provider = googleOidcConfig({
        clientId: 'synthetic-client',
        clientSecret: 'synthetic-secret',
        institutionalDomain: 'unsch.edu.pe',
      });
      const auth = betterAuth({ ...baseOptions, plugins: [genericOAuth({ config: [provider] })] });
      const ctx = await auth.$context;

      const createdUser = await ctx.internalAdapter.createUser(
        { email: 'student@unsch.edu.pe', emailVerified: true, name: 'Estudiante UNSCH' },
        undefined as never,
      );
      const targetUuid = createdUser.id;
      grants.push({ user_id: targetUuid, role: 'student', active: true });

      const passwordHash = await hashPassword('synthetic-password-123');
      await ctx.internalAdapter.createAccount({
        userId: targetUuid,
        providerId: 'credential',
        accountId: targetUuid,
        password: passwordHash,
      });

      const identity: IdentitySessionPort = {
        current: async (headers) => {
          const s = await auth.api.getSession({ headers });
          if (!s || !s.user.emailVerified) return null;
          const g = grants.find((row) => row.user_id === s.user.id && row.active);
          if (!g) return null;
          return {
            userId: s.user.id,
            role: g.role as 'student',
            email: s.user.email,
            name: s.user.name,
            expiresAt: s.session.expiresAt.toISOString(),
          };
        },
        login: async (input, headers) =>
          auth.handler(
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

      // 1. Password login
      const loginRes = await authRoute(
        new Request(`${origin}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({
            email: 'student@unsch.edu.pe',
            password: 'synthetic-password-123',
          }),
        }),
        identity,
      );
      expect(loginRes.status).toBe(200);
      expect(database.auth_session).toHaveLength(1);
      const passwordSession = database.auth_session[0]!;
      expect(passwordSession.auth_method).toBe('password');
      const sessionCookie = loginRes.headers
        .getSetCookie()
        .map((item) => item.split(';', 1)[0])
        .join('; ');
      const originalSessionExpiresAt = (passwordSession.expiresAt as Date).getTime();

      const serverNow = Date.now();
      const linking = {
        origin,
        async isLinkState(state: string): Promise<boolean | null> {
          const digest = createHash('sha256').update(state).digest('hex');
          const matches = linkIntents.filter((i) => i.state_digest === digest);
          return matches.length === 0 ? false : matches.length === 1 ? true : null;
        },
        async reauthenticate(headers: Headers, password: string): Promise<string | null> {
          const current = await auth.api.getSession({ headers });
          if (!current || !current.user.emailVerified) return null;
          const sess = database.auth_session.find((s) => s.id === current.session.id);
          const grant = grants.find((g) => g.user_id === current.user.id && g.active);
          if (!sess || sess.auth_method !== 'password' || !grant) return null;
          const verifyRes = await auth.handler(
            new Request(`${origin}/api/auth/verify-password`, {
              method: 'POST',
              headers: new Headers({
                ...Object.fromEntries(headers),
                'content-type': 'application/json',
                origin,
              }),
              body: JSON.stringify({ password }),
            }),
          );
          if (!verifyRes.ok) return null;
          const verified = (await verifyRes.json()) as { status?: unknown };
          if (verified.status !== true) return null;
          const intentId = randomUUID();
          linkIntents.push({
            id: intentId,
            session_id: current.session.id,
            user_id: current.user.id,
            purpose: 'google-link',
            reauthenticated_at: serverNow,
            expires_at: Math.min(serverNow + 300_000, (sess.expiresAt as Date).getTime()),
            state_digest: null,
            state_bound_at: null,
            state_consumed_at: null,
            linked_at: null,
          });
          return intentId;
        },
        async start(headers: Headers, intentId: string): Promise<Response | null> {
          const current = await auth.api.getSession({ headers });
          if (!current) return null;
          const intent = linkIntents.find(
            (i) =>
              i.id === intentId &&
              i.session_id === current.session.id &&
              i.user_id === current.user.id &&
              i.state_digest === null &&
              i.expires_at > serverNow,
          );
          if (!intent) return null;
          const started = await auth.handler(
            new Request(`${origin}/api/auth/link-social`, {
              method: 'POST',
              headers: new Headers({
                ...Object.fromEntries(headers),
                'content-type': 'application/json',
                origin,
              }),
              body: JSON.stringify({
                provider: 'google',
                callbackURL: origin,
                disableRedirect: true,
              }),
            }),
          );
          if (!started.ok) return null;
          const payload = (await started.json()) as { url: string };
          const dest = new URL(payload.url);
          const state = dest.searchParams.get('state')!;
          intent.state_digest = createHash('sha256').update(state).digest('hex');
          intent.state_bound_at = serverNow;
          return new Response(JSON.stringify({ url: dest.href, redirect: false }), {
            status: 200,
            headers: new Headers({
              ...Object.fromEntries(started.headers),
              'content-type': 'application/json',
              'cache-control': 'private, no-store',
            }),
          });
        },
        async callback(request: Request): Promise<Response> {
          const state = new URL(request.url).searchParams.get('state')!;
          const digest = createHash('sha256').update(state).digest('hex');
          let consumedIntent: (typeof linkIntents)[number] | undefined;
          let outcome = 'rejected' as 'linked' | 'rejected';
          const cbOptions = oauthCallbackOptions({
            base: baseOptions,
            adapter: factory(baseOptions),
            state,
            origin,
            clientId: 'synthetic-client',
            clientSecret: 'synthetic-secret',
            consumeExact: async (expected) => {
              const rows = database.auth_verification.filter(
                (r) => r.identifier === expected.identifier,
              );
              const row = rows[0];
              if (rows.length !== 1 || !row || row.id !== expected.id) return 'rejected';
              const intent = linkIntents.find(
                (i) =>
                  i.state_digest === digest &&
                  i.state_consumed_at === null &&
                  i.linked_at === null &&
                  i.expires_at > serverNow &&
                  grants.some((g) => g.user_id === i.user_id && g.active),
              );
              if (!intent) return 'rejected';
              database.auth_verification.splice(database.auth_verification.indexOf(row), 1);
              intent.state_consumed_at = serverNow;
              consumedIntent = intent;
              return 'consumed';
            },
            authorizeIdentity: async () => null,
            linkIdentity: async (profile) => {
              if (!consumedIntent) return 'rejected';
              const existing = database.auth_account.find(
                (a) => a.providerId === 'google' && a.accountId === profile.sub,
              );
              if (existing) return 'rejected';
              database.auth_account.push({
                id: randomUUID(),
                providerId: 'google',
                accountId: profile.sub,
                userId: consumedIntent.user_id,
                createdAt: new Date(serverNow),
                updatedAt: new Date(serverNow),
              });
              consumedIntent.linked_at = serverNow;
              outcome = 'linked';
              return 'linked';
            },
          });
          await betterAuth(cbOptions).handler(request);
          if (outcome === 'linked') {
            return new Response(null, {
              status: 302,
              headers: { location: `${origin}/`, 'cache-control': 'private, no-store' },
            });
          }
          return new Response(JSON.stringify({ error: 'Access denied' }), {
            status: 403,
            headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' },
          });
        },
      };

      const oauthLogin = {
        origin,
        start: (req: Request) => auth.handler(req),
        callback: async (req: Request) => {
          const state = new URL(req.url).searchParams.get('state')!;
          const cbOptions = oauthCallbackOptions({
            base: baseOptions,
            adapter: factory(baseOptions),
            state,
            origin,
            clientId: 'synthetic-client',
            clientSecret: 'synthetic-secret',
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
              const g = grants.find((row) => row.user_id === acc.userId && row.active);
              return g ? String(acc.userId) : null;
            },
          });
          return betterAuth(cbOptions).handler(req);
        },
      };

      // 2. Reauthenticate
      const reauthRes = await authRoute(
        new Request(`${origin}/api/auth/identities/reauthenticate`, {
          method: 'POST',
          headers: { origin, cookie: sessionCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ password: 'synthetic-password-123' }),
        }),
        identity,
        oauthLogin,
        linking,
      );
      expect(reauthRes.status).toBe(200);
      expect(reauthRes.headers.get('cache-control')).toBe('private, no-store');
      const { intentId } = (await reauthRes.json()) as { intentId: string };
      expect(database.auth_session).toHaveLength(1);

      // 3. Start linking OAuth
      const startRes = await authRoute(
        new Request(`${origin}/api/auth/identities/google/start`, {
          method: 'POST',
          headers: { origin, cookie: sessionCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ intentId }),
        }),
        identity,
        oauthLogin,
        linking,
      );
      expect(startRes.status).toBe(200);
      const startBody = (await startRes.json()) as { url: string };
      const authUrl = new URL(startBody.url);
      const linkState = authUrl.searchParams.get('state')!;
      nonce = authUrl.searchParams.get('nonce') ?? '';
      challenge = authUrl.searchParams.get('code_challenge') ?? '';
      const linkCookies = [
        sessionCookie,
        ...startRes.headers.getSetCookie().map((item) => item.split(';', 1)[0]),
      ].join('; ');

      // 4. Callback linking -> links to same UUID without creating user/session
      const linkCbRes = await authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=synthetic-code&state=${encodeURIComponent(linkState)}`,
          {
            headers: { cookie: linkCookies },
          },
        ),
        identity,
        oauthLogin,
        linking,
      );
      expect(linkCbRes.status).toBe(302);
      if (forgedToken) {
        expect(
          new URL(linkCbRes.headers.get('location')!, origin).searchParams.get('auth_error'),
        ).toBeTruthy();
        expect(database.auth_user).toHaveLength(1);
        expect(database.auth_session).toHaveLength(1);
        expect(database.auth_account.some((account) => account.providerId === 'google')).toBe(
          false,
        );
        expect(linkIntents.every((intent) => intent.linked_at === null)).toBe(true);
        return;
      }
      expect(linkCbRes.headers.get('location')).toBe(`${origin}/`);
      expect(linkCbRes.headers.get('cache-control')).toBe('private, no-store');
      expect(linkCbRes.headers.getSetCookie()).toHaveLength(0);
      expect(exchanges).toBe(1);
      expect(database.auth_user).toHaveLength(1);
      expect(database.auth_session).toHaveLength(1);
      expect((database.auth_session[0]!.expiresAt as Date).getTime()).toBe(
        originalSessionExpiresAt,
      );
      expect(
        database.auth_account.some(
          (a) =>
            a.providerId === 'google' &&
            a.accountId === 'google-sub-unsch-001' &&
            a.userId === targetUuid,
        ),
      ).toBe(true);

      // 5. Subsequent Google login resolves to the exact same UUID
      const socialStart = await authRoute(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
        }),
        identity,
        oauthLogin,
        linking,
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
          `${origin}/api/auth/callback/google?code=login-code&state=${encodeURIComponent(loginState)}`,
          {
            headers: { cookie: loginCookie },
          },
        ),
        identity,
        oauthLogin,
        linking,
      );
      expect(socialCb.status).toBe(302);
      expect(database.auth_session).toHaveLength(2);
      expect(database.auth_session[1]!.userId).toBe(targetUuid);

      const meRes = await authRoute(
        new Request(`${origin}/api/auth/me`, {
          headers: {
            cookie: socialCb.headers
              .getSetCookie()
              .map((item) => item.split(';', 1)[0])
              .join('; '),
          },
        }),
        identity,
        oauthLogin,
        linking,
      );
      expect(meRes.status).toBe(200);
      expect(((await meRes.json()) as { userId: string }).userId).toBe(targetUuid);
    },
  );

  it('denies callback when isLinkState returns null (classification/storage error) without calling ordinary login', async () => {
    let loginCallbackCalls = 0;
    const oauthLogin = {
      origin,
      start: async () => new Response(),
      callback: async () => {
        loginCallbackCalls++;
        return new Response();
      },
    };
    const linking = {
      origin,
      reauthenticate: async () => null,
      start: async () => null,
      isLinkState: async () => null,
      callback: async () => new Response(),
    };
    const res = await authRoute(
      new Request(`${origin}/api/auth/callback/google?code=abc&state=xyz`),
      {} as IdentitySessionPort,
      oauthLogin,
      linking,
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(loginCallbackCalls).toBe(0);
  });

  it('enforces D06/D07/D08 transactional invariants in consumeLinkOAuthState and commitGoogleLinkIdentity (F01-F17)', async () => {
    const intentId = '11111111-1111-4111-8111-111111111111';
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const userId = '33333333-3333-4333-8333-333333333333';
    const state = 'synthetic-state-value';
    const stateDigest = createHash('sha256').update(state).digest('hex');

    const snapshot: OAuthStateSnapshot = {
      id: '44444444-4444-4444-8444-444444444444',
      identifier: `auth-state:${state}`,
      value: JSON.stringify({
        oauthState: state,
        codeVerifier: 'verifier',
        expiresAt: Date.now() + 60_000,
        link: { userId, email: 'student@unsch.edu.pe' },
      }),
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const makeTxPool = (behavior: {
      stateDeleted?: boolean;
      intentConsumed?: boolean;
      intentRevalidated?: boolean;
      existingAccount?: boolean;
      conflict23505?: boolean;
    }) => {
      const queries: string[] = [];
      const client = {
        query: async (sqlText: string) => {
          queries.push(sqlText);
          if (sqlText === 'BEGIN' || sqlText === 'COMMIT' || sqlText === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          if (sqlText.includes('DELETE FROM public.auth_verification')) {
            return behavior.stateDeleted
              ? { rows: [{ id: snapshot.id }], rowCount: 1 }
              : { rows: [], rowCount: 0 };
          }
          if (sqlText.includes('UPDATE public.auth_link_intents i')) {
            return behavior.intentConsumed
              ? { rows: [{ id: intentId, sessionId, userId }], rowCount: 1 }
              : { rows: [], rowCount: 0 };
          }
          if (sqlText.includes('FOR UPDATE OF i')) {
            return behavior.intentRevalidated
              ? { rows: [{ id: intentId, userId, instant: new Date() }], rowCount: 1 }
              : { rows: [], rowCount: 0 };
          }
          if (sqlText.includes('FROM public.auth_account')) {
            return behavior.existingAccount
              ? {
                  rows: [{ id: 'acc-1', userId: '99999999-9999-4999-8999-999999999999' }],
                  rowCount: 1,
                }
              : { rows: [], rowCount: 0 };
          }
          if (sqlText.includes('INSERT INTO public.auth_account')) {
            if (behavior.conflict23505) {
              const err = new Error('duplicate key') as Error & { code: string };
              err.code = '23505';
              throw err;
            }
            return { rows: [], rowCount: 1 };
          }
          if (sqlText.includes('UPDATE public.auth_link_intents')) {
            return { rows: [{ id: intentId }], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => {},
      } as unknown as PoolClient;
      return {
        queries,
        pool: { connect: async () => client } as unknown as Pool,
      };
    };

    // Consume rejects and rolls back if D08 intent is expired/revoked/missing even if state was present
    const badIntent = makeTxPool({ stateDeleted: true, intentConsumed: false });
    expect(await consumeLinkOAuthState(badIntent.pool, state, snapshot)).toEqual({
      status: 'rejected',
    });
    expect(badIntent.queries).toContain('ROLLBACK');
    expect(badIntent.queries).not.toContain('COMMIT');

    // Consume succeeds atomically when both state and D08 intent are valid
    const goodConsume = makeTxPool({ stateDeleted: true, intentConsumed: true });
    expect(await consumeLinkOAuthState(goodConsume.pool, state, snapshot)).toEqual({
      status: 'consumed',
      intent: { intentId, sessionId, userId, stateDigest },
    });
    expect(goodConsume.queries).toContain('COMMIT');

    // Final commit rejects if D07/D08 revalidation fails
    const revokedGrant = makeTxPool({ intentRevalidated: false });
    expect(
      await commitGoogleLinkIdentity(revokedGrant.pool, {
        intentId,
        sessionId,
        userId,
        stateDigest,
        subject: 'google-sub-1',
      }),
    ).toBe('rejected');
    expect(revokedGrant.queries).toContain('ROLLBACK');

    // Final commit rejects if Google subject belongs to another UUID
    const otherOwner = makeTxPool({ intentRevalidated: true, existingAccount: true });
    expect(
      await commitGoogleLinkIdentity(otherOwner.pool, {
        intentId,
        sessionId,
        userId,
        stateDigest,
        subject: 'google-sub-1',
      }),
    ).toBe('rejected');
    expect(otherOwner.queries).toContain('ROLLBACK');

    // Final commit handles concurrent 23505 cleanly with rollback
    const concurrentRace = makeTxPool({
      intentRevalidated: true,
      existingAccount: false,
      conflict23505: true,
    });
    expect(
      await commitGoogleLinkIdentity(concurrentRace.pool, {
        intentId,
        sessionId,
        userId,
        stateDigest,
        subject: 'google-sub-1',
      }),
    ).toBe('rejected');
    expect(concurrentRace.queries).toContain('ROLLBACK');

    // Final commit succeeds cleanly
    const validCommit = makeTxPool({ intentRevalidated: true, existingAccount: false });
    expect(
      await commitGoogleLinkIdentity(validCommit.pool, {
        intentId,
        sessionId,
        userId,
        stateDigest,
        subject: 'google-sub-1',
      }),
    ).toBe('linked');
    expect(validCommit.queries).toContain('COMMIT');
  });

  it('keeps real Google routes disabled in production even when AUTH_GOOGLE_ENABLED=true, and gates QA via AUTH_RELEASE_STAGE=qa (F17)', async () => {
    const prodRes = await sessionFetch(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
      }),
      {
        AUTH_ORIGIN: origin,
        AUTH_SECRET: 'x'.repeat(48),
        NODE_ENV: 'production',
        AUTH_GOOGLE_ENABLED: 'true',
        GOOGLE_CLIENT_ID: 'synthetic-client',
        GOOGLE_CLIENT_SECRET: 'synthetic-secret',
      },
    );
    expect(prodRes.status).toBe(503);

    const qaDisabledRes = await sessionFetch(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
      }),
      {
        AUTH_ORIGIN: origin,
        AUTH_SECRET: 'x'.repeat(48),
        NODE_ENV: 'production',
        AUTH_RELEASE_STAGE: 'qa',
        AUTH_GOOGLE_ENABLED: 'false',
        GOOGLE_CLIENT_ID: 'synthetic-client',
        GOOGLE_CLIENT_SECRET: 'synthetic-secret',
      },
    );
    expect(qaDisabledRes.status).toBe(503);
  });

  it('accepts standard Google callback query parameters (scope, authuser, hd, prompt) and rejects unexpected ones', async () => {
    let seenUrl = '';
    const oauthLogin = {
      origin,
      start: async () => new Response(),
      callback: async (req: Request) => {
        seenUrl = req.url;
        return new Response(null, { status: 302, headers: { location: `${origin}/` } });
      },
    };
    const okRes = await authRoute(
      new Request(
        `${origin}/api/auth/callback/google?state=st1&code=cd1&scope=email+profile+openid&authuser=0&hd=unsch.edu.pe&prompt=none`,
      ),
      {} as IdentitySessionPort,
      oauthLogin,
    );
    expect(okRes.status).toBe(302);
    expect(seenUrl).toContain('hd=unsch.edu.pe');

    const badRes = await authRoute(
      new Request(`${origin}/api/auth/callback/google?state=st1&code=cd1&unexpected=1`),
      {} as IdentitySessionPort,
      oauthLogin,
    );
    expect(badRes.status).toBe(400);
  });
});

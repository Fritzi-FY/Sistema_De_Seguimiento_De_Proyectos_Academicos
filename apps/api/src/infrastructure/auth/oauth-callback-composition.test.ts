import { createHash } from 'node:crypto';
import { betterAuth, type BetterAuthOptions, type DBAdapter } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, expect, it, vi } from 'vitest';
import type { IdentitySessionPort } from '@is488/shared';
import { googleOidcConfig } from './google-oidc.js';
import { oauthCallbackOptions } from './oauth-callback-composition.js';
import { authRoute } from './session-worker.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';

const origin = 'https://app.example.test';
const issuer = 'https://accounts.google.com';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const jwks = 'https://www.googleapis.com/oauth2/v3/certs';

afterEach(() => vi.unstubAllGlobals());

it('exercises valid, replay, replacement and swallowed second-read failures through Better Auth', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'synthetic', alg: 'RS256', use: 'sig' };
  let nonce = '';
  let challenge = '';
  let exchanges = 0;
  let forgedToken = false;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    if (req.url === `${issuer}/.well-known/openid-configuration`)
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/o/oauth2/v2/auth`,
        token_endpoint: tokenEndpoint,
        jwks_uri: jwks,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    if (req.url === jwks) return Response.json({ keys: [key] });
    if (req.url !== tokenEndpoint) throw new Error('Unexpected network request');
    exchanges++;
    const body = new URLSearchParams(await req.text());
    const verifier = body.get('code_verifier') ?? '';
    if (createHash('sha256').update(verifier).digest('base64url') !== challenge)
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const idToken = await new SignJWT({
      sub: 'synthetic-subject',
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

  async function scenario(
    fault:
      | 'none'
      | 'forged'
      | 'concurrent'
      | 'replace'
      | 'modified'
      | 'empty'
      | 'throw'
      | 'duplicate'
      | 'expired'
      | 'cookie'
      | 'unknownIdentity'
      | 'duplicateIdentity'
      | 'missingUser'
      | 'unverified'
      | 'missingGrant'
      | 'inactiveGrant'
      | 'invalidGrant'
      | 'ambiguousGrant'
      | 'storageError'
      | 'revoked',
  ) {
    forgedToken = fault === 'forged';
    const database: {
      user: object[];
      session: object[];
      account: object[];
      verification: OAuthStateSnapshot[];
    } = {
      user: [],
      session: [],
      account: [],
      verification: [],
    };
    const factory = memoryAdapter(database);
    const base: BetterAuthOptions = {
      baseURL: origin,
      secret: 'synthetic-secret-for-tests-only-123456789',
      database: factory,
      account: { accountLinking: { enabled: false } },
      telemetry: { enabled: false },
      logger: { disabled: true },
    };
    const provider = googleOidcConfig({
      clientId: 'synthetic-client',
      clientSecret: 'synthetic-secret',
      institutionalDomain: 'unsch.edu.pe',
    });
    const startAuth = betterAuth({ ...base, plugins: [genericOAuth({ config: [provider] })] });
    const context = await startAuth.$context;
    const user = await context.internalAdapter.createUser(
      { email: 'student@unsch.edu.pe', emailVerified: true, name: 'Synthetic' },
      undefined as never,
    );
    await context.internalAdapter.createAccount({
      userId: user.id,
      providerId: 'google',
      accountId: 'synthetic-subject',
    });
    if (fault === 'unknownIdentity') database.account.length = 0;
    if (fault === 'duplicateIdentity')
      database.account.push({ ...database.account[0], id: 'duplicate-account' });
    if (fault === 'missingUser') database.user.length = 0;
    if (fault === 'unverified')
      (database.user[0] as { emailVerified: boolean }).emailVerified = false;
    const grants =
      fault === 'missingGrant'
        ? []
        : [
            {
              userId: user.id,
              role: fault === 'invalidGrant' ? 'invalid' : 'student',
              active: fault !== 'inactiveGrant',
            },
          ];
    if (fault === 'ambiguousGrant') grants.push({ ...grants[0]! });
    let callbackHandler: (request: Request) => Promise<Response> = async () => {
      throw new Error('Callback not configured');
    };
    const routes = {
      origin,
      start: (request: Request) => startAuth.handler(request),
      callback: (request: Request) => callbackHandler(request),
    };
    const identity = {} as IdentitySessionPort;
    const start = await authRoute(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
      }),
      identity,
      routes,
    );
    expect(start.status).toBe(200);
    const url = new URL(((await start.json()) as { url: string }).url);
    const state = url.searchParams.get('state');
    nonce = url.searchParams.get('nonce') ?? '';
    challenge = url.searchParams.get('code_challenge') ?? '';
    expect(state && nonce && challenge).toBeTruthy();
    const cookie = start.headers
      .getSetCookie()
      .map((item) => item.split(';', 1)[0])
      .join('; ');
    let reads = 0;
    const adapter = factory(base);
    const instrumented: DBAdapter = {
      ...adapter,
      async findMany<T>(data: Parameters<DBAdapter['findMany']>[0]): Promise<T[]> {
        const isState =
          data.model === 'verification' &&
          data.where?.some(
            (item) => item.field === 'identifier' && item.value === `auth-state:${state}`,
          );
        if (isState && ++reads === 2) {
          if (fault === 'empty') return [];
          if (fault === 'throw') throw new Error('synthetic second read failure');
          if (fault === 'replace')
            database.verification[0] = {
              ...database.verification[0]!,
              id: '22222222-2222-4222-8222-222222222222',
            };
          if (fault === 'modified')
            database.verification[0] = { ...database.verification[0]!, value: 'modified' };
        }
        return adapter.findMany<T>(data);
      },
    };
    let arrivals = 0;
    let releaseConsumers!: () => void;
    const bothAtConsumption = new Promise<void>((resolve) => {
      releaseConsumers = resolve;
    });
    const consumeExact = async (expected: OAuthStateSnapshot): Promise<'consumed' | 'rejected'> => {
      if (fault === 'concurrent') {
        if (++arrivals === 2) releaseConsumers();
        await bothAtConsumption;
      }
      const rows = database.verification.filter((row) => row.identifier === expected.identifier);
      const row = rows[0];
      if (
        rows.length !== 1 ||
        !row ||
        row.id !== expected.id ||
        row.value !== expected.value ||
        row.expiresAt.getTime() !== expected.expiresAt.getTime() ||
        row.createdAt.getTime() !== expected.createdAt.getTime() ||
        row.updatedAt.getTime() !== expected.updatedAt.getTime() ||
        row.expiresAt.getTime() <= Date.now()
      )
        return 'rejected';
      database.verification.splice(database.verification.indexOf(row), 1);
      return 'consumed';
    };
    if (fault === 'duplicate')
      database.verification.push({ ...database.verification[0]!, id: 'duplicate-id' });
    if (fault === 'expired')
      database.verification[0] = { ...database.verification[0]!, expiresAt: new Date(0) };
    const beforeIdentity = JSON.stringify({ users: database.user, accounts: database.account });
    let authorizationChecks = 0;
    callbackHandler = async (request) => {
      reads = 0;
      const options = oauthCallbackOptions({
        base,
        adapter: instrumented,
        state: state!,
        origin,
        clientId: 'synthetic-client',
        clientSecret: 'synthetic-secret',
        consumeExact,
        authorizeIdentity: async (subject) => {
          authorizationChecks++;
          if (fault === 'storageError') throw new Error('Synthetic authorization storage failure');
          if (fault === 'revoked' && authorizationChecks > 1) return null;
          const accounts = database.account as {
            providerId: string;
            accountId: string;
            userId: string;
          }[];
          const matches = accounts.filter(
            (account) => account.providerId === 'google' && account.accountId === subject,
          );
          if (matches.length !== 1) return null;
          const users = database.user as { id: string; emailVerified: boolean }[];
          const matchedUsers = users.filter((candidate) => candidate.id === matches[0]!.userId);
          const matchedGrants = grants.filter((grant) => grant.userId === matches[0]!.userId);
          return matchedUsers.length === 1 &&
            matchedUsers[0]?.emailVerified === true &&
            matchedGrants.length === 1 &&
            matchedGrants[0]?.active === true &&
            ['student', 'teacher', 'admin'].includes(matchedGrants[0].role)
            ? matches[0]!.userId
            : null;
        },
      });
      expect(options.socialProviders ?? {}).toEqual({});
      expect(options.plugins).toHaveLength(1);
      return betterAuth(options).handler(request);
    };
    const callback = async () =>
      authRoute(
        new Request(
          `${origin}/api/auth/callback/google?code=synthetic-code&state=${encodeURIComponent(state!)}`,
          { headers: { cookie: fault === 'cookie' ? 'invalid=1' : cookie } },
        ),
        identity,
        routes,
      );
    const before = exchanges;
    if (fault === 'concurrent') {
      await Promise.all([callback(), callback()]);
      expect(arrivals).toBe(2);
      expect(exchanges - before).toBe(1);
      expect(database.session).toHaveLength(1);
      return;
    }
    const response = await callback();
    const firstExchanges = exchanges - before;
    if (fault === 'none') {
      expect(new URL(response.headers.get('location')!, origin).href).toBe(`${origin}/`);
      expect(firstExchanges).toBe(1);
      expect(database.session).toHaveLength(1);
      await callback();
      expect(exchanges - before).toBe(1);
      expect(database.session).toHaveLength(1);
      for (const payload of [
        { provider: 'google', callbackURL: 'https://external.example.test', disableRedirect: true },
        { provider: 'google', callbackURL: origin, disableRedirect: true, idToken: 'synthetic' },
        { provider: 'other', callbackURL: origin, disableRedirect: true },
      ]) {
        const rejected = await authRoute(
          new Request(`${origin}/api/auth/sign-in/social`, {
            method: 'POST',
            headers: { origin, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          }),
          identity,
          routes,
        );
        expect(rejected.status).toBe(400);
      }
      const alternative = await authRoute(
        new Request(`${origin}/api/auth/oauth2/callback/google`),
        identity,
        routes,
      );
      expect(alternative.status).toBe(404);
      expect(exchanges - before).toBe(1);
    } else if (
      [
        'unknownIdentity',
        'forged',
        'duplicateIdentity',
        'missingUser',
        'unverified',
        'missingGrant',
        'inactiveGrant',
        'invalidGrant',
        'ambiguousGrant',
        'storageError',
        'revoked',
      ].includes(fault)
    ) {
      expect(firstExchanges).toBe(1);
      expect(database.session).toHaveLength(0);
      if (fault !== 'revoked')
        expect(JSON.stringify({ users: database.user, accounts: database.account })).toBe(
          beforeIdentity,
        );
    } else {
      expect(firstExchanges).toBe(0);
      expect(database.session).toHaveLength(0);
    }
  }
  for (const fault of [
    'none',
    'forged',
    'concurrent',
    'replace',
    'modified',
    'empty',
    'throw',
    'duplicate',
    'expired',
    'cookie',
    'unknownIdentity',
    'duplicateIdentity',
    'missingUser',
    'unverified',
    'missingGrant',
    'inactiveGrant',
    'invalidGrant',
    'ambiguousGrant',
    'storageError',
    'revoked',
  ] as const)
    await scenario(fault);
});

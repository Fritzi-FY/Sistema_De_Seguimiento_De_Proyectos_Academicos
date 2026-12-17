import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { validateAuthorizationCode } from 'better-auth/oauth2';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

// This mock is not process-level network isolation. Run only in an isolated environment.
const config = {
  origin: 'https://app.example.test',
  issuer: 'https://issuer.example.test',
  discovery: 'https://issuer.example.test/.well-known/openid-configuration',
  authorization: 'https://issuer.example.test/authorize',
  token: 'https://issuer.example.test/token',
  jwks: 'https://issuer.example.test/jwks',
  clientId: 'synthetic-client',
  clientSecret: 'synthetic-secret',
  code: 'synthetic-code',
  extra: { audience: 'synthetic-audience' },
};

type TokenObservation = {
  endpoint: string;
  method: string;
  contentType: string | null;
  authorization: string | null;
  body: Record<string, string>;
  verifierMatches: boolean;
};
type Variant = 'default' | 'delegated';
type Fault =
  | 'none'
  | 'wrong-verifier'
  | 'wrong-endpoint'
  | 'signature'
  | 'issuer'
  | 'audience'
  | 'expired'
  | 'nonce';

const challengeFor = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

test('T01–T06: compare default and delegated exchanges with synthetic OIDC', async (t) => {
  const signing = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const publicJwk = {
    ...(await exportJWK(signing.publicKey)),
    kid: 'synthetic',
    alg: 'RS256',
    use: 'sig',
  };
  let current:
    | { nonce: string; challenge: string; fault: Fault; observations: TokenObservation[] }
    | undefined;
  const unexpected: string[] = [];

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url === config.discovery)
      return Response.json({
        issuer: config.issuer,
        authorization_endpoint: config.authorization,
        token_endpoint: config.token,
        jwks_uri: config.jwks,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    if (request.url === config.jwks) return Response.json({ keys: [publicJwk] });
    if (request.url !== config.token) {
      unexpected.push(request.url);
      throw new Error('Unexpected network destination blocked');
    }
    assert.ok(current, 'token request must belong to a fixture');
    const params = new URLSearchParams(await request.text());
    const verifier = params.get('code_verifier') ?? '';
    const verifierMatches = !!verifier && challengeFor(verifier) === current.challenge;
    current.observations.push({
      endpoint: request.url,
      method: request.method,
      contentType: request.headers.get('content-type'),
      authorization: request.headers.get('authorization'),
      body: Object.fromEntries(params.entries()),
      verifierMatches,
    });
    if (!verifierMatches) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const fault = current.fault;
    const idToken = await new SignJWT({
      sub: 'synthetic-subject',
      email: 'student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
      nonce: fault === 'nonce' ? 'incorrect-nonce' : current.nonce,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
      .setIssuer(fault === 'issuer' ? 'https://wrong.example.test' : config.issuer)
      .setAudience(fault === 'audience' ? 'wrong-client' : config.clientId)
      .setIssuedAt()
      .setExpirationTime(fault === 'expired' ? '-1m' : '5m')
      .sign(fault === 'signature' ? other.privateKey : signing.privateKey);
    return Response.json({
      id_token: idToken,
      access_token: 'synthetic-access',
      token_type: 'Bearer',
    });
  });

  async function run(variant: Variant, fault: Fault = 'none') {
    const observations: TokenObservation[] = [];
    current = { nonce: '', challenge: '', fault, observations };
    const database = { user: [], session: [], account: [], verification: [] };
    const provider = {
      providerId: 'google',
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      discoveryUrl: config.discovery,
      scopes: ['openid', 'email', 'profile'],
      pkce: true,
      requireIdTokenVerification: true,
      disableImplicitSignUp: true,
      disableSignUp: true,
      requireEmailVerification: true,
      tokenUrlParams: config.extra,
      ...(variant === 'delegated'
        ? {
            async getToken(data: { code: string; redirectURI: string; codeVerifier?: string }) {
              const endpoint =
                fault === 'wrong-endpoint' ? 'https://unexpected.example.test/token' : config.token;
              if (endpoint !== config.token) throw new Error('Token endpoint rejected');
              return validateAuthorizationCode({
                headers: undefined,
                code: data.code,
                codeVerifier: fault === 'wrong-verifier' ? 'incorrect-verifier' : data.codeVerifier,
                redirectURI: data.redirectURI,
                options: {
                  clientId: config.clientId,
                  clientSecret: config.clientSecret,
                  redirectURI: undefined,
                },
                tokenEndpoint: endpoint,
                authentication: undefined,
                tokenEndpointAuth: undefined,
                additionalParams: config.extra,
              });
            },
          }
        : {}),
    };
    const auth = betterAuth({
      baseURL: config.origin,
      secret: 'synthetic-secret-for-tests-only-123456789',
      database: memoryAdapter(database),
      account: { accountLinking: { enabled: false } },
      plugins: [genericOAuth({ config: [provider] })],
      telemetry: { enabled: false },
      logger: { disabled: true },
    });
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser({
      email: 'student@unsch.edu.pe',
      emailVerified: true,
      name: 'Synthetic Student',
    });
    await context.internalAdapter.createAccount({
      userId: user.id,
      providerId: 'google',
      accountId: 'synthetic-subject',
    });
    const start = await auth.handler(
      new Request(`${config.origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin: config.origin, 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: config.origin,
          disableRedirect: true,
        }),
      }),
    );
    assert.equal(start.status, 200);
    const authorization = new URL((await start.json()).url);
    const state = authorization.searchParams.get('state');
    current.nonce = authorization.searchParams.get('nonce') ?? '';
    current.challenge = authorization.searchParams.get('code_challenge') ?? '';
    assert.ok(state && current.nonce && current.challenge);
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    const cookie = start.headers
      .getSetCookie()
      .map((item) => item.split(';', 1)[0])
      .join('; ');
    assert.ok(cookie);
    const response = await auth.handler(
      new Request(
        `${config.origin}/api/auth/callback/google?code=${config.code}&state=${encodeURIComponent(state)}`,
        { headers: { cookie } },
      ),
    );
    return {
      observations,
      sessions: database.session.length,
      location: response.headers.get('location') ?? '',
    };
  }

  let baseline: Awaited<ReturnType<typeof run>>;
  let delegated: Awaited<ReturnType<typeof run>>;
  await t.test('T01 default exchange sends an authorized request', async () => {
    baseline = await run('default');
    assert.equal(baseline.observations.length, 1);
    assert.equal(baseline.observations[0].verifierMatches, true);
    assert.equal(baseline.sessions, 1);
  });
  await t.test('T02 delegated exchange sends an authorized request', async () => {
    delegated = await run('delegated');
    assert.equal(delegated.observations.length, 1);
    assert.equal(delegated.observations[0].verifierMatches, true);
    assert.equal(delegated.sessions, 1);
  });
  await t.test('T03 compare security-relevant request parameters', () => {
    const a = baseline.observations[0];
    const b = delegated.observations[0];
    assert.equal(a.endpoint, config.token);
    assert.equal(b.endpoint, a.endpoint);
    assert.equal(a.method, 'POST');
    assert.equal(b.method, a.method);
    assert.match(a.contentType ?? '', /^application\/x-www-form-urlencoded(?:;|$)/i);
    assert.equal(b.contentType, a.contentType);
    assert.equal(b.authorization, a.authorization);
    assert.equal(a.body.grant_type, 'authorization_code');
    assert.equal(a.body.code, config.code);
    assert.equal(a.body.client_id, config.clientId);
    assert.equal(a.body.client_secret, config.clientSecret);
    assert.equal(a.authorization, null);
    assert.equal(a.body.redirect_uri, `${config.origin}/api/auth/callback/google`);
    assert.equal(a.body.audience, config.extra.audience);
    assert.ok(a.body.code_verifier && b.body.code_verifier);
    // Each verifier is random; both are separately checked against their own S256 challenge.
    const { code_verifier: verifierA, ...stableA } = a.body;
    const { code_verifier: verifierB, ...stableB } = b.body;
    assert.ok(verifierA && verifierB);
    assert.deepEqual(stableB, stableA);
    assert.equal(a.verifierMatches && b.verifierMatches, true);
  });
  await t.test('T04 provider rejects an incorrect verifier', async () => {
    const result = await run('delegated', 'wrong-verifier');
    assert.equal(result.observations.length, 1);
    assert.equal(result.observations[0].verifierMatches, false);
    assert.equal(result.sessions, 0);
    assert.match(result.location, /error=/);
  });
  await t.test('T05 delegated exchange rejects a different endpoint before network', async () => {
    const before = unexpected.length;
    const result = await run('delegated', 'wrong-endpoint');
    assert.equal(result.observations.length, 0);
    assert.equal(unexpected.length, before);
    assert.equal(result.sessions, 0);
    assert.match(result.location, /error=/);
  });
  await t.test('T06 delegated callback rejects invalid ID tokens and nonce', async () => {
    for (const fault of ['signature', 'issuer', 'audience', 'expired', 'nonce'] as const) {
      const result = await run('delegated', fault);
      assert.equal(result.observations.length, 1, fault);
      assert.equal(result.observations[0].verifierMatches, true, fault);
      assert.equal(result.sessions, 0, fault);
      assert.match(result.location, /error=/, fault);
    }
  });
  assert.deepEqual(unexpected, []);
});

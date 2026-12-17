import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type * as AtomicOAuthState from './atomic-oauth-state.js';
import type * as GoogleOidc from './google-oidc.js';

const installation = process.env['IS488_BETTER_AUTH_PACKAGE'];

test('concurrent OAuth HTTP callbacks consume a state once and create one session', async (t) => {
  assert.ok(installation, 'IS488_BETTER_AUTH_PACKAGE must identify the existing installation');
  const [{ guardOAuthStateConsumption }, { googleOidcConfig }] = await Promise.all([
    import(new URL('./atomic-oauth-state.ts', import.meta.url).href) as Promise<
      typeof AtomicOAuthState
    >,
    import(new URL('./google-oidc.ts', import.meta.url).href) as Promise<typeof GoogleOidc>,
  ]);
  const [{ betterAuth }, { memoryAdapter }, { genericOAuth }] = await Promise.all([
    import(pathToFileURL(join(installation, 'dist/index.mjs')).href),
    import(pathToFileURL(join(installation, 'dist/adapters/memory-adapter/index.mjs')).href),
    import(pathToFileURL(join(installation, 'dist/plugins/generic-oauth/index.mjs')).href),
  ]);
  const issuer = 'https://accounts.google.com';
  const origin = 'https://app.example.test';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'synthetic', alg: 'RS256', use: 'sig' };
  let nonce = '';
  let tokenExchanges = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return Response.json({
        issuer,
        jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
        authorization_endpoint: `${issuer}/o/oauth2/v2/auth`,
        token_endpoint: 'https://oauth2.googleapis.com/token',
        id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
    if (url === 'https://oauth2.googleapis.com/token') {
      tokenExchanges++;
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
      return Response.json({ id_token: idToken, access_token: 'synthetic-access-token' });
    }
    throw new Error(`Unexpected network request: ${url}`);
  });
  const database = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    baseURL: origin,
    secret: 'synthetic-secret-for-tests-only-123456789',
    database: memoryAdapter(database),
    account: { accountLinking: { enabled: false } },
    plugins: [
      genericOAuth({
        config: [
          googleOidcConfig({
            clientId: 'synthetic-client',
            clientSecret: 'synthetic-secret',
            institutionalDomain: 'unsch.edu.pe',
          }),
        ],
      }),
    ],
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
  const context = await auth.$context;
  guardOAuthStateConsumption(context.internalAdapter);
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
    new Request(`${origin}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'google', callbackURL: origin, disableRedirect: true }),
    }),
  );
  assert.equal(start.status, 200);
  const authorizationUrl = new URL((await start.json()).url);
  const state = authorizationUrl.searchParams.get('state');
  nonce = authorizationUrl.searchParams.get('nonce') ?? '';
  assert.ok(state);
  assert.ok(nonce);
  const cookie = start.headers
    .getSetCookie()
    .map((item: string) => item.split(';', 1)[0])
    .join('; ');
  assert.ok(cookie);

  const find = context.internalAdapter.findVerificationValue.bind(context.internalAdapter);
  let reads = 0;
  let releaseReaders: () => void = () => {};
  const bothRead = new Promise<void>((resolve) => {
    releaseReaders = resolve;
  });
  context.internalAdapter.findVerificationValue = async (identifier: string) => {
    const record = await find(identifier);
    reads++;
    if (reads === 2) releaseReaders();
    await bothRead;
    return record;
  };
  const callbackUrl = `${origin}/api/auth/callback/google?code=synthetic-code&state=${state}`;
  const callback = () => auth.handler(new Request(callbackUrl, { headers: { cookie } }));
  const responses = await Promise.all([callback(), callback()]);
  const locations = responses.map((response) => response.headers.get('location') ?? '');
  assert.equal(locations.filter((location) => location === origin).length, 1);
  assert.equal(locations.filter((location) => location.includes('error=')).length, 1);
  assert.equal(tokenExchanges, 1);
  assert.equal(database.session.length, 1);
});

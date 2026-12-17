import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type * as GoogleOidc from './google-oidc.js';

const installation =
  process.env['IS488_BETTER_AUTH_PACKAGE'] ??
  fileURLToPath(new URL('../../../node_modules/better-auth/', import.meta.url));
const load = (path: string) => import(pathToFileURL(join(installation, path)).href);

test('generic Google OIDC verifies the callback and rejects missing or forged ID tokens', async (t) => {
  const { googleOidcConfig } = (await import(
    new URL('./google-oidc.ts', import.meta.url).href
  )) as typeof GoogleOidc;
  const { genericOAuth } = await load('dist/plugins/generic-oauth/index.mjs');
  const { exchangeOAuthCallback } = await load('dist/oauth2/callback.mjs');
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'synthetic', alg: 'RS256', use: 'sig' };
  const issuer = 'https://accounts.google.com';
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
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
    throw new Error(`Unexpected network request: ${url}`);
  });
  const config = googleOidcConfig({
    clientId: 'synthetic-client',
    clientSecret: 'synthetic-secret',
    institutionalDomain: 'unsch.edu.pe',
  });
  const logger = { error() {}, warn() {} };
  const plugin = genericOAuth({ config: [config] });
  const initialized = await plugin.init({ socialProviders: [], logger });
  const provider = initialized.context.socialProviders[0];
  assert.ok(provider, 'Discovery must produce a provider');
  assert.equal(provider.requiresIdTokenNonce, true);
  assert.equal(config.pkce, true);
  assert.equal(config.disableSignUp, true);
  assert.equal(config.disableImplicitSignUp, true);
  const verifier = 'v'.repeat(43);
  const authorizationUrl = await provider.createAuthorizationURL({
    state: 'synthetic-state',
    codeVerifier: verifier,
    idTokenNonce: 'expected-nonce',
    redirectURI: 'https://app.example.test/api/auth/callback/google',
  });
  assert.equal(authorizationUrl.searchParams.get('state'), 'synthetic-state');
  assert.equal(authorizationUrl.searchParams.get('nonce'), 'expected-nonce');
  assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(
    authorizationUrl.searchParams.get('code_challenge'),
    createHash('sha256').update(verifier).digest('base64url'),
  );

  const sign = (
    claims: Record<string, unknown>,
    options: { issuer?: string; audience?: string; expiration?: string } = {},
  ) =>
    new SignJWT({
      sub: 'synthetic-subject',
      email: 'student@unsch.edu.pe',
      email_verified: true,
      hd: 'unsch.edu.pe',
      nonce: 'expected-nonce',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
      .setIssuer(options.issuer ?? issuer)
      .setAudience(options.audience ?? 'synthetic-client')
      .setIssuedAt()
      .setExpirationTime(options.expiration ?? '5m')
      .sign(privateKey);
  const callback = async (idToken?: string) => {
    provider.validateAuthorizationCode = async () => ({ idToken });
    return exchangeOAuthCallback(
      { context: { baseURL: 'https://app.example.test/api/auth', logger } },
      provider,
      {
        code: 'synthetic-code',
        codeVerifier: 'synthetic-verifier',
        idTokenNonce: 'expected-nonce',
      },
    );
  };

  const valid = await sign({ role: 'teacher' });
  const result = await callback(valid);
  assert.equal(result.accountKey?.accountId, 'synthetic-subject');
  assert.equal(result.providerProfile?.iss, issuer);
  assert.equal(result.userInfo?.email, 'student@unsch.edu.pe');
  assert.equal(result.userInfo?.role, undefined);
  provider.validateAuthorizationCode = async () => ({ idToken: valid });
  const missingNonce = await exchangeOAuthCallback(
    { context: { baseURL: 'https://app.example.test/api/auth', logger } },
    provider,
    { code: 'synthetic-code', codeVerifier: verifier },
  );
  assert.ok(missingNonce.error, 'A callback without a state-bound nonce must not be accepted');
  assert.ok((await callback()).error, 'A missing ID token must not be accepted');
  assert.ok((await callback('malformed-token')).error, 'A malformed ID token must not be accepted');
  const parts = valid.split('.');
  const forged = `${parts[0]}.${parts[1]}.${Buffer.from('invalid-signature').toString('base64url')}`;
  assert.ok((await callback(forged)).error, 'A forged ID token must not be accepted');
  assert.ok((await callback(await sign({ nonce: 'wrong-nonce' }))).error);
  assert.ok((await callback(await sign({}, { audience: 'wrong-client' }))).error);
  assert.ok((await callback(await sign({}, { issuer: 'https://attacker.invalid' }))).error);
  assert.ok((await callback(await sign({}, { expiration: '-1m' }))).error);
  assert.ok((await callback(await sign({ email: 'student@example.test' }))).error);
  assert.ok((await callback(await sign({ email_verified: false }))).error);
  assert.ok((await callback(await sign({ hd: 'example.test' }))).error);
  assert.ok((await callback(await sign({ hd: undefined }))).error);
});

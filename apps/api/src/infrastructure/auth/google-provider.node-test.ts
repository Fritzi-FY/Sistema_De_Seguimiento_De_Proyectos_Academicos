import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const installation =
  process.env['IS488_BETTER_AUTH_PACKAGE'] ??
  fileURLToPath(new URL('../../../node_modules/better-auth/', import.meta.url));
const load = (path: string) => import(pathToFileURL(join(installation, path)).href);
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

test('Google callback rejects a forged ID token returned by the token endpoint', async () => {
  const { google } = await load('node_modules/@better-auth/core/dist/social-providers/google.mjs');
  const { exchangeOAuthCallback } = await load('dist/oauth2/callback.mjs');
  const now = Math.floor(Date.now() / 1000);
  const forged = [
    encode({ alg: 'RS256', kid: 'untrusted-key' }),
    encode({
      iss: 'https://attacker.invalid',
      aud: 'wrong-client',
      sub: 'forged-subject',
      email: 'synthetic@unsch.edu.pe',
      email_verified: true,
      nonce: 'wrong-nonce',
      iat: now,
      exp: now + 300,
    }),
    Buffer.from('invalid-signature').toString('base64url'),
  ].join('.');
  const provider = google({ clientId: 'expected-client', clientSecret: 'synthetic-secret' });
  provider.validateAuthorizationCode = async () => ({ idToken: forged });

  const result = await exchangeOAuthCallback(
    { context: { baseURL: 'https://app.example.test/api/auth', logger: { error() {} } } },
    provider,
    { code: 'synthetic-code', codeVerifier: 'synthetic-verifier', idTokenNonce: 'expected-nonce' },
  );

  assert.ok(result.error, 'A forged ID token must not produce an accepted provider identity');
});

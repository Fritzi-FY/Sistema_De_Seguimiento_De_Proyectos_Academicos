import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const installation = process.env['IS488_BETTER_AUTH_PACKAGE'];

test('diagnostic: concurrent OAuth callbacks can read the same state before it is deleted', async () => {
  assert.ok(installation, 'IS488_BETTER_AUTH_PACKAGE must identify the existing installation');
  const { parseGenericState } = await import(
    pathToFileURL(join(installation, 'dist/state.mjs')).href
  );
  const state = 'synthetic-state';
  const record = {
    value: JSON.stringify({
      callbackURL: 'https://app.example.test/',
      codeVerifier: 'synthetic-verifier',
      oauthState: state,
      idTokenNonce: 'synthetic-nonce',
      expiresAt: Date.now() + 60_000,
    }),
  };
  let reads = 0;
  let deletions = 0;
  let releaseReaders: () => void = () => {};
  const bothRead = new Promise<void>((resolve) => {
    releaseReaders = resolve;
  });
  const context = {
    oauthConfig: { storeStateStrategy: 'database', skipStateCookieCheck: false },
    secret: 'synthetic-secret',
    createAuthCookie: () => ({ name: 'state', attributes: {} }),
    internalAdapter: {
      async findVerificationValue() {
        reads++;
        if (reads === 2) releaseReaders();
        await bothRead;
        return record;
      },
      async deleteVerificationByIdentifier() {
        deletions++;
      },
    },
  };
  const callback = () => ({
    context,
    getSignedCookie: async () => state,
    setCookie() {},
  });

  const results = await Promise.all([
    parseGenericState(callback(), state),
    parseGenericState(callback(), state),
  ]);
  assert.equal(reads, 2);
  assert.equal(deletions, 2);
  assert.equal(results.length, 2, 'Both concurrent callbacks passed state validation');
});

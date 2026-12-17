import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as AtomicOAuthState from './atomic-oauth-state.js';

const installation = process.env['IS488_BETTER_AUTH_PACKAGE'];
const { guardOAuthStateConsumption } = (await import(
  new URL('./atomic-oauth-state.ts', import.meta.url).href
)) as typeof AtomicOAuthState;

test('only one concurrent callback consumes a validated OAuth state', async () => {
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
  let available = true;
  let releaseReaders: () => void = () => {};
  const bothRead = new Promise<void>((resolve) => {
    releaseReaders = resolve;
  });
  const unrelatedDeletions: string[] = [];
  const internalAdapter = {
    async findVerificationValue() {
      reads++;
      if (reads === 2) releaseReaders();
      await bothRead;
      return record;
    },
    async deleteVerificationByIdentifier(identifier: string) {
      unrelatedDeletions.push(identifier);
    },
    async consumeVerificationValue() {
      if (!available) return null;
      available = false;
      return record;
    },
  };
  guardOAuthStateConsumption(internalAdapter);
  const context = {
    oauthConfig: { storeStateStrategy: 'database', skipStateCookieCheck: false },
    secret: 'synthetic-secret',
    createAuthCookie: () => ({ name: 'state', attributes: {} }),
    internalAdapter,
  };
  const callback = (cookie: string) => ({
    context,
    getSignedCookie: async () => cookie,
    setCookie() {},
  });
  const results = await Promise.allSettled([
    parseGenericState(callback(state), state),
    parseGenericState(callback(state), state),
  ]);
  assert.equal(reads, 2);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  assert.equal(available, false);

  available = true;
  await assert.rejects(parseGenericState(callback('wrong-cookie'), state));
  assert.equal(available, true, 'An invalid state cookie must not consume the record');
  await internalAdapter.deleteVerificationByIdentifier('verification:other');
  assert.deepEqual(unrelatedDeletions, ['verification:other']);
});

test('Better Auth memory adapter consumes the state once', async () => {
  assert.ok(installation, 'IS488_BETTER_AUTH_PACKAGE must identify the existing installation');
  const [{ betterAuth, parseGenericState }, { memoryAdapter }] = await Promise.all([
    import(pathToFileURL(join(installation, 'dist/index.mjs')).href),
    import(pathToFileURL(join(installation, 'dist/adapters/memory-adapter/index.mjs')).href),
  ]);
  const database = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    baseURL: 'https://app.example.test',
    secret: 'synthetic-secret-for-tests-only-123456789',
    database: memoryAdapter(database),
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
  const context = await auth.$context;
  assert.equal(context.oauthConfig.storeStateStrategy, 'database');
  const state = 'synthetic-state';
  await context.internalAdapter.createVerificationValue({
    identifier: `auth-state:${state}`,
    value: JSON.stringify({
      callbackURL: 'https://app.example.test/',
      codeVerifier: 'synthetic-verifier',
      oauthState: state,
      expiresAt: Date.now() + 60_000,
    }),
    expiresAt: new Date(Date.now() + 60_000),
  });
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
  guardOAuthStateConsumption(context.internalAdapter);
  const callback = () => ({
    context,
    getSignedCookie: async () => state,
    setCookie() {},
  });
  const results = await Promise.allSettled([
    parseGenericState(callback(), state),
    parseGenericState(callback(), state),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  assert.equal(database.verification.length, 0);
});

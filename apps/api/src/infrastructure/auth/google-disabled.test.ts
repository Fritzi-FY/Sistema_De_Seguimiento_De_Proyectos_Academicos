import { expect, it } from 'vitest';
import { authRoute } from './session-worker.js';
import type { IdentitySessionPort } from '@is488/shared';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import type { Pool } from 'pg';
import { authOptions } from './better-auth.adapter.js';

it('fails closed when Google activation is requested before integration is available', async () => {
  const identity: IdentitySessionPort = {
    current: async () => null,
    login: async () => new Response(null, { status: 204 }),
    logout: async () => new Response(null, { status: 204 }),
    requestVerification: async () => {},
    confirmVerification: async () => false,
  };
  const response = await authRoute(
    new Request('https://app.example.test/api/auth/sign-in/social', {
      method: 'POST',
      body: JSON.stringify({ provider: 'google' }),
    }),
    identity,
  );
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const password = await authRoute(
    new Request('https://app.example.test/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.test', password: 'synthetic-password' }),
    }),
    identity,
  );
  expect(password.status).toBe(204);
});

it('marks only sessions created by the password endpoint when the additive schema is available', async () => {
  const origin = 'https://app.example.test';
  const database: Record<string, object[]> = {
    auth_user: [],
    auth_account: [],
    auth_session: [],
    auth_verification: [],
    auth_rate_limit: [],
  };
  const pool = {
    query: async () => ({ rows: [{ role: 'student' }], rowCount: 1 }),
  } as unknown as Pool;
  const base = authOptions(pool, {
    origin,
    secret: 'synthetic-secret-for-tests-only-123456789',
    linkingSchemaReady: true,
    mail: { sendVerification: async () => {} },
  });
  const auth = betterAuth({
    ...base,
    database: memoryAdapter(database),
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true, minPasswordLength: 12, requireEmailVerification: false },
  });
  await auth.api.signUpEmail({
    body: { name: 'Synthetic', email: 'student@example.test', password: 'synthetic-password' },
  });
  for (const session of database.auth_session!)
    expect((session as Record<string, unknown>).auth_method).not.toBe('password');
  const before = database.auth_session!.length;
  const response = await auth.handler(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'student@example.test',
        password: 'synthetic-password',
        rememberMe: false,
      }),
    }),
  );
  expect(response.status).toBe(200);
  expect(database.auth_session).toHaveLength(before + 1);
  expect((database.auth_session![before] as Record<string, unknown>).auth_method).toBe('password');
});

it('preserves Better Auth password login while Google routes are disabled', async () => {
  const origin = 'https://app.example.test';
  const database: { user: object[]; account: object[]; session: object[]; verification: object[] } =
    {
      user: [],
      account: [],
      session: [],
      verification: [],
    };
  const auth = betterAuth({
    baseURL: origin,
    secret: 'synthetic-secret-for-tests-only-123456789',
    database: memoryAdapter(database),
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    session: { disableSessionRefresh: true },
    telemetry: { enabled: false },
    logger: { disabled: true },
  });
  await auth.api.signUpEmail({
    body: {
      name: 'Synthetic',
      email: 'student@example.test',
      password: 'synthetic-password',
    },
  });
  const identity: IdentitySessionPort = {
    current: async () => null,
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
  const response = await authRoute(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@example.test', password: 'synthetic-password' }),
    }),
    identity,
  );
  expect(response.status).toBe(200);
  expect(response.headers.getSetCookie().length).toBeGreaterThan(0);
  const cookie = response.headers
    .getSetCookie()
    .map((item) => item.split(';', 1)[0])
    .join('; ');
  const sessionsBefore = JSON.stringify(database.session);
  const verify = (password: string) =>
    auth.handler(
      new Request(`${origin}/api/auth/verify-password`, {
        method: 'POST',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      }),
    );
  expect((await verify('synthetic-password')).status).toBe(200);
  expect((await verify('incorrect-synthetic-password')).ok).toBe(false);
  expect(JSON.stringify(database.session)).toBe(sessionsBefore);
});

it('restricts synthetic linking requests before delegating to the linking adapter', async () => {
  const origin = 'https://app.example.test';
  const intentId = '11111111-1111-4111-8111-111111111111';
  let reauthCalls = 0;
  let startCalls = 0;
  const linking = {
    origin,
    async isLinkState() {
      return true;
    },
    async reauthenticate(_headers: Headers, password: string) {
      reauthCalls++;
      return password === 'synthetic-password' ? intentId : null;
    },
    async start(_headers: Headers, id: string) {
      startCalls++;
      return id === intentId
        ? new Response('{}', { headers: { 'cache-control': 'private, no-store' } })
        : null;
    },
  };
  const identity = {} as IdentitySessionPort;
  const post = (path: string, body: unknown, requestOrigin = origin) =>
    authRoute(
      new Request(`${origin}${path}`, {
        method: 'POST',
        headers: { origin: requestOrigin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      identity,
      undefined,
      linking,
    );
  expect(
    (
      await post('/api/auth/identities/reauthenticate', {
        password: 'synthetic-password',
        userId: intentId,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await post(
        '/api/auth/identities/reauthenticate',
        { password: 'synthetic-password' },
        'https://other.example.test',
      )
    ).status,
  ).toBe(400);
  expect(reauthCalls).toBe(0);
  const response = await post('/api/auth/identities/reauthenticate', {
    password: 'synthetic-password',
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ intentId });
  expect(
    (await post('/api/auth/identities/google/start', { intentId, state: 'client-chosen' })).status,
  ).toBe(400);
  expect((await post('/api/auth/identities/google/start', { intentId })).status).toBe(200);
  expect(startCalls).toBe(1);
  let callbackCalls = 0;
  const oauth = {
    origin,
    start: async () => new Response(),
    callback: async () => {
      callbackCalls++;
      return new Response();
    },
  };
  const callback = await authRoute(
    new Request(`${origin}/api/auth/callback/google?state=bound&code=synthetic`),
    identity,
    oauth,
    linking,
  );
  expect(callback.status).toBe(503);
  expect(callbackCalls).toBe(0);
});

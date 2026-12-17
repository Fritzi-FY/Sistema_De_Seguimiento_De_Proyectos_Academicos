import { Pool, type ClientConfig } from 'pg';
import {
  LoginRequestSchema,
  VerificationRequestSchema,
  VerificationConfirmSchema,
  normalizeTaskActivityCorrelation,
  type IdentitySessionPort,
  type IdentityMailPort,
} from '@is488/shared';
import { BetterAuthSessionAdapter } from './better-auth.adapter.js';
import {
  createOAuthDiagnostics,
  extractSafeErrorCode,
  safeErrorInfo,
  type ClosedAuthErrorCode,
  type OAuthDiagnostics,
} from './oauth-diagnostics.js';
import { createApp } from '../http/app.js';

export interface SessionEnvironment {
  AUTH_MODE?: string;
  AUTH_RELEASE_STAGE?: string;
  NODE_ENV?: string;
  AUTH_GOOGLE_ENABLED?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  AUTH_ORIGIN?: string;
  AUTH_SECRET?: string;
  AUTH_MAIL_MODE?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  DATABASE_URL?: string;
  HYPERDRIVE?: { connectionString: string };
  ASSETS?: { fetch(request: Request): Promise<Response> };
  VALIDATION_DEPLOYMENT?: string;
}
export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
    },
  });
const CLOSED_AUTH_ERROR_CODES = new Set<ClosedAuthErrorCode>([
  'institutional_access_denied',
  'oauth_state_invalid',
  'auth_unavailable',
  'oauth_cancelled',
]);
function redirectAuthError(origin: string, code: ClosedAuthErrorCode): Response {
  const target = new URL('/', origin);
  target.searchParams.set('auth_error', code);
  return new Response(null, {
    status: 302,
    headers: {
      location: target.href,
      'cache-control': 'private, no-store',
    },
  });
}
function mapCallbackErrorToClosedCode(target: URL, diag?: OAuthDiagnostics): ClosedAuthErrorCode {
  const recorded = diag?.getOutcomeCode();
  if (recorded) return recorded;
  const raw = target.searchParams.get('error');
  if (
    raw &&
    [
      'state_mismatch',
      'state_not_found',
      'state_security_mismatch',
      'state_invalid',
      'state_expired',
    ].includes(raw)
  ) {
    return 'oauth_state_invalid';
  }
  if (
    raw &&
    [
      'access_denied',
      'unable_to_get_user_info',
      'signup_disabled',
      'unable_to_link_account',
      'email_not_found',
    ].includes(raw)
  ) {
    return 'institutional_access_denied';
  }
  return 'auth_unavailable';
}
// D02 and the integrated PostgreSQL validation are required before real production activation.
const GOOGLE_RELEASE_APPROVED: boolean = false;
function isGoogleReleaseApprovedForEnv(env: SessionEnvironment, origin: string): boolean {
  if (GOOGLE_RELEASE_APPROVED) return true;
  return (
    env.AUTH_RELEASE_STAGE === 'qa' &&
    env.NODE_ENV === 'production' &&
    new URL(origin).protocol === 'https:'
  );
}
export async function authRoute(
  request: Request,
  identity: IdentitySessionPort,
  syntheticOAuth?: {
    origin: string;
    start(request: Request): Promise<Response>;
    callback(request: Request): Promise<Response>;
  },
  syntheticLink?: {
    origin: string;
    reauthenticate(headers: Headers, password: string): Promise<string | null>;
    start(headers: Headers, intentId: string): Promise<Response | null>;
    isLinkState(state: string): Promise<boolean | null>;
    callback?(request: Request): Promise<Response>;
  },
  diag?: OAuthDiagnostics,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (
    request.method === 'GET' &&
    path === '/api/auth/callback/google' &&
    ((syntheticOAuth && url.origin === syntheticOAuth.origin) ||
      (syntheticLink && url.origin === syntheticLink.origin))
  ) {
    if (url.searchParams.has('error')) {
      const errorAllowedKeys = new Set([
        'error',
        'error_description',
        'state',
        'iss',
        'authuser',
        'hd',
        'prompt',
        'scope',
      ]);
      const errorKeys = [...url.searchParams.keys()];
      if (
        errorKeys.some((k) => !errorAllowedKeys.has(k)) ||
        url.searchParams.getAll('error').length !== 1 ||
        url.searchParams.has('code')
      ) {
        diag?.emit('STATE_VALIDATION', 'rejected', { reason: 'callback_error_query_invalid' });
        return json({ error: 'Invalid request' }, 400);
      }
      const activeOrigin =
        syntheticOAuth && url.origin === syntheticOAuth.origin
          ? syntheticOAuth.origin
          : syntheticLink?.origin;
      if (!activeOrigin || url.origin !== activeOrigin) {
        return json({ error: 'Request unavailable' }, 503);
      }
      const providerError = url.searchParams.get('error');
      const closedCode: ClosedAuthErrorCode =
        providerError === 'access_denied'
          ? 'oauth_cancelled'
          : providerError === 'server_error' || providerError === 'temporarily_unavailable'
            ? 'auth_unavailable'
            : 'institutional_access_denied';
      diag?.emit('STATE_VALIDATION', 'rejected', {
        reason: 'provider_error_redirect',
        closedCode,
      });
      return redirectAuthError(activeOrigin, closedCode);
    }
    const allowedKeys = new Set(['code', 'state', 'scope', 'authuser', 'hd', 'prompt', 'iss']);
    const keys = [...url.searchParams.keys()];
    const hasUnexpectedParam = keys.some((k) => !allowedKeys.has(k));
    const codeCount = url.searchParams.getAll('code').length;
    const stateCount = url.searchParams.getAll('state').length;
    const hasCode = Boolean(url.searchParams.get('code'));
    const hasState = Boolean(url.searchParams.get('state'));
    if (hasUnexpectedParam || codeCount !== 1 || stateCount !== 1 || !hasCode || !hasState) {
      diag?.emit('STATE_VALIDATION', 'rejected', {
        reason: 'callback_query_invalid',
        hasUnexpectedParam,
        codeCount,
        stateCount,
        hasCode,
        hasState,
      });
      return json({ error: 'Invalid request' }, 400);
    }
    const linkState = syntheticLink
      ? await syntheticLink.isLinkState(url.searchParams.get('state')!)
      : false;
    if (linkState === null) {
      diag?.emit('STATE_CLASSIFICATION', 'rejected', { reason: 'is_link_state_unavailable' });
      return json({ error: 'Request unavailable' }, 503);
    }
    const activeHandler = linkState === true ? syntheticLink?.callback : syntheticOAuth?.callback;
    const activeOrigin = linkState === true ? syntheticLink?.origin : syntheticOAuth?.origin;
    if (!activeHandler || !activeOrigin || url.origin !== activeOrigin) {
      diag?.emit('OAUTH_CONFIG', 'rejected', {
        reason: 'active_handler_unavailable',
        linkState,
        hasActiveHandler: Boolean(activeHandler),
        originMatch: url.origin === activeOrigin,
      });
      return json({ error: 'Request unavailable' }, 503);
    }
    const response = await activeHandler(request);
    const location = response.headers.get('location');
    if (location) {
      const target = new URL(location, activeOrigin);
      const authErrorParam = target.searchParams.get('auth_error');
      const isAllowedErrorRedirect =
        target.origin === activeOrigin &&
        target.pathname === '/' &&
        target.searchParams.size === 1 &&
        authErrorParam !== null &&
        CLOSED_AUTH_ERROR_CODES.has(authErrorParam as ClosedAuthErrorCode);
      const isCleanRootRedirect =
        target.origin === activeOrigin && target.pathname === '/' && target.search === '';
      if (!isCleanRootRedirect && !isAllowedErrorRedirect) {
        const closedCode = mapCallbackErrorToClosedCode(target, diag);
        diag?.emit('SESSION_CREATION', 'rejected', {
          reason: 'callback_redirect_mapped',
          closedCode,
          sameOrigin: target.origin === activeOrigin,
          redirectPathname: target.pathname,
          redirectErrorCode: extractSafeErrorCode(target.searchParams.get('error')),
        });
        return redirectAuthError(activeOrigin, closedCode);
      }
    } else if (response.status >= 400) {
      const closedCode =
        diag?.getOutcomeCode() ??
        (response.status >= 500 ? 'auth_unavailable' : 'institutional_access_denied');
      diag?.emit('SESSION_CREATION', 'rejected', {
        reason: 'callback_error_status_mapped',
        httpStatus: response.status,
        closedCode,
      });
      return redirectAuthError(activeOrigin, closedCode);
    }
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'private, no-store');
    return new Response(response.body, { status: response.status, headers });
  }
  if (path === '/api/auth/me' && request.method === 'GET') {
    const user = await identity.current(request.headers);
    return user ? json(user) : json({ error: 'Unauthorized' }, 401);
  }
  if (request.method !== 'POST') return json({ error: 'Not Found' }, 404);
  if (path === '/api/auth/sign-out') {
    const response = await identity.logout(request.headers);
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'private, no-store');
    return new Response(response.body, { status: response.status, headers });
  }
  // Enforce the bound even when Content-Length is absent or inaccurate.
  const reader = request.body?.getReader();
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  if (reader) {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 8192) {
        await reader.cancel();
        return json({ error: 'Payload too large' }, 413);
      }
      chunks.push(part.value);
    }
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(data));
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  if (
    syntheticLink &&
    ['/api/auth/identities/reauthenticate', '/api/auth/identities/google/start'].includes(path)
  ) {
    if (
      url.origin !== syntheticLink.origin ||
      request.headers.get('origin') !== syntheticLink.origin ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    )
      return json({ error: 'Invalid request' }, 400);
    const payload = body as Record<string, unknown>;
    if (path === '/api/auth/identities/reauthenticate') {
      if (
        Object.keys(payload).length !== 1 ||
        typeof payload.password !== 'string' ||
        payload.password.length < 1 ||
        payload.password.length > 1024
      )
        return json({ error: 'Invalid request' }, 400);
      const intentId = await syntheticLink.reauthenticate(request.headers, payload.password);
      return intentId ? json({ intentId }) : json({ error: 'Access denied' }, 403);
    }
    if (
      Object.keys(payload).length !== 1 ||
      typeof payload.intentId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.intentId)
    )
      return json({ error: 'Invalid request' }, 400);
    return (
      (await syntheticLink.start(request.headers, payload.intentId)) ??
      json({ error: 'Access denied' }, 403)
    );
  }
  if (syntheticOAuth && path === '/api/auth/sign-in/social') {
    if (
      url.origin !== syntheticOAuth.origin ||
      request.headers.get('origin') !== syntheticOAuth.origin ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    )
      return json({ error: 'Invalid request' }, 400);
    const payload = body as Record<string, unknown>;
    if (
      Object.keys(payload).some(
        (key) => !['provider', 'callbackURL', 'disableRedirect'].includes(key),
      ) ||
      payload.provider !== 'google' ||
      payload.callbackURL !== syntheticOAuth.origin ||
      payload.disableRedirect !== true
    )
      return json({ error: 'Invalid request' }, 400);
    const response = await syntheticOAuth.start(
      new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(payload),
      }),
    );
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'private, no-store');
    return new Response(response.body, { status: response.status, headers });
  }
  if (path === '/api/auth/sign-in/email') {
    const parsed = LoginRequestSchema.safeParse(body);
    return parsed.success
      ? identity.login(parsed.data, request.headers)
      : json({ error: 'Invalid request' }, 400);
  }
  if (path === '/api/auth/verification/request') {
    const parsed = VerificationRequestSchema.safeParse(body);
    if (!parsed.success) return json({ error: 'Invalid request' }, 400);
    await identity.requestVerification(parsed.data.email, request.headers);
    return json({ success: true });
  }
  if (path === '/api/auth/verification/confirm') {
    const parsed = VerificationConfirmSchema.safeParse(body);
    if (!parsed.success) return json({ error: 'Invalid request' }, 400);
    return (await identity.confirmVerification(parsed.data.token, request.headers))
      ? json({ success: true })
      : json({ error: 'Invalid verification' }, 400);
  }
  return json({ error: 'Not Found' }, 404);
}

export async function sessionFetch(request: Request, env: SessionEnvironment): Promise<Response> {
  const url = new URL(request.url);
  const correlationId =
    normalizeTaskActivityCorrelation(request.headers.get('X-Correlation-ID')).correlationId ??
    crypto.randomUUID();
  const withCorrelation = (response: Response) => {
    if (response.headers.has('x-correlation-id')) return response;
    const headers = new Headers(response.headers);
    headers.set('x-correlation-id', correlationId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
  if (
    env.AUTH_MODE === 'dev' &&
    env.NODE_ENV === 'development' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    return withCorrelation(
      await createApp({
        nodeEnv: 'development',
        persistenceFromEnvironment: true,
        openRouterApiKey: env.OPENROUTER_API_KEY,
        openRouterModel: env.OPENROUTER_MODEL,
      }).fetch(request, env),
    );
  if (env.AUTH_MODE && env.AUTH_MODE !== 'session')
    return withCorrelation(json({ error: 'Authentication configuration required' }, 503));
  const origin = env.AUTH_ORIGIN;
  if (
    !origin ||
    new URL(origin).protocol !== 'https:' ||
    !env.AUTH_SECRET ||
    env.AUTH_SECRET.length < 32
  )
    return withCorrelation(json({ error: 'Authentication configuration required' }, 503));
  if (url.origin !== origin) return withCorrelation(json({ error: 'Origin rejected' }, 403));
  const api = url.pathname.startsWith('/api/');
  if (!api && !url.pathname.startsWith('/app'))
    return env.ASSETS ? env.ASSETS.fetch(request) : json({ error: 'Not Found' }, 404);
  if (
    [...request.headers.keys()].some(
      (key) => key.toLowerCase().startsWith('x-dev-') || key.toLowerCase().startsWith('cf-access-'),
    )
  )
    return withCorrelation(json({ error: 'Unauthorized' }, 401));
  if (url.pathname === '/api/health' || url.pathname === '/api/openapi.json') {
    const publicApp = createApp({ nodeEnv: env.NODE_ENV, persistence: { mode: 'memory' } });
    return withCorrelation(await publicApp.fetch(request));
  }
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('origin') !== origin)
    return withCorrelation(json({ error: 'Origin rejected' }, 403));
  let connection: ClientConfig;
  if (env.HYPERDRIVE?.connectionString)
    connection = { connectionString: env.HYPERDRIVE.connectionString };
  else {
    if (
      env.NODE_ENV !== 'development' ||
      !env.DATABASE_URL ||
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.DATABASE_URL).hostname)
    )
      return withCorrelation(json({ error: 'SQL configuration required' }, 503));
    connection = { connectionString: env.DATABASE_URL };
  }
  const isAuthRoute = url.pathname.startsWith('/api/auth/');
  const needsAuthSchema =
    isAuthRoute && !['/api/auth/me', '/api/auth/sign-out'].includes(url.pathname);
  const oauthTracePath = [
    '/api/auth/callback/google',
    '/api/auth/sign-in/social',
    '/api/auth/identities/reauthenticate',
    '/api/auth/identities/google/start',
  ].includes(url.pathname);
  const diag = oauthTracePath ? createOAuthDiagnostics() : undefined;
  const pool = new Pool({
    ...connection,
    max: needsAuthSchema ? 2 : 1,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });
  let poolClosed = false;
  const closePool = async () => {
    if (poolClosed) return;
    poolClosed = true;
    try {
      await pool.end();
    } catch {
      console.error(
        JSON.stringify({ stage: 'identity-close', correlationId, outcome: 'unconfirmed' }),
      );
    }
  };
  try {
    const mail: IdentityMailPort = {
      async sendVerification(email, link) {
        if (env.NODE_ENV !== 'development' || env.AUTH_MAIL_MODE !== 'local')
          throw new Error('Mail provider unavailable');
        await pool.query('INSERT INTO public.auth_local_mail(email,url) VALUES ($1,$2)', [
          email,
          link,
        ]);
      },
    };
    let linkingSchemaReady = false;
    let activationSchemaReady = false;
    if (needsAuthSchema) {
      try {
        const schema = await pool.query<{ linkingReady: boolean; activationReady: boolean }>(`SELECT
          (EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
            WHERE attrelid = pg_catalog.to_regclass('public.auth_session')
              AND attname = 'auth_method' AND atttypid = 'text'::regtype AND NOT attisdropped)
          AND pg_catalog.to_regclass('public.auth_link_intents') IS NOT NULL) AS "linkingReady",
          pg_catalog.to_regclass('public.auth_activation_authorizations') IS NOT NULL AS "activationReady"`);
        linkingSchemaReady = schema.rows.length === 1 && schema.rows[0]?.linkingReady === true;
        activationSchemaReady =
          schema.rows.length === 1 && schema.rows[0]?.activationReady === true;
      } catch (error) {
        diag?.emit('OAUTH_CONFIG', 'error', {
          reason: 'linking_schema_probe_failed',
          ...safeErrorInfo(error),
        });
        // A failed optional schema probe leaves linking/activation unavailable, without blocking password access.
      }
    }
    const identity = new BetterAuthSessionAdapter(pool, {
      origin,
      secret: env.AUTH_SECRET,
      mail,
      linkingSchemaReady,
      activationSchemaReady,
      validateSchema: needsAuthSchema,
    });
    await identity.ready({ checkSchema: needsAuthSchema });
    if (isAuthRoute) {
      const releaseApproved = isGoogleReleaseApprovedForEnv(env, origin);
      const googleEnabled = env.AUTH_GOOGLE_ENABLED === 'true';
      const hasClientId = Boolean(env.GOOGLE_CLIENT_ID);
      const hasClientSecret = Boolean(env.GOOGLE_CLIENT_SECRET);
      diag?.emit(
        'OAUTH_CONFIG',
        releaseApproved && googleEnabled && hasClientId && hasClientSecret ? 'ok' : 'rejected',
        {
          path: url.pathname,
          releaseApproved,
          googleEnabled,
          hasClientId,
          hasClientSecret,
          linkingSchemaReady,
          activationSchemaReady,
        },
      );
      const google =
        releaseApproved && googleEnabled && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
          ? identity.googleRoutes(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, diag)
          : undefined;
      const linking =
        releaseApproved && googleEnabled && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
          ? identity.googleLinkRoutes(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, diag)
          : undefined;
      return withCorrelation(await authRoute(request, identity, google, linking, diag));
    }
    const user = await identity.current(request.headers);
    // Release the auth pool immediately before product persistence opens its request-scoped SqlSession.
    await closePool();
    if (!user)
      return withCorrelation(
        api ? json({ error: 'Unauthorized' }, 401) : Response.redirect(origin + '/', 303),
      );
    if (!api) {
      if (!env.ASSETS) return withCorrelation(json({ error: 'Not Found' }, 404));
      const asset = await env.ASSETS.fetch(new Request(origin + '/'));
      const headers = new Headers(asset.headers);
      headers.set('cache-control', 'private, no-store');
      headers.set('x-correlation-id', correlationId);
      return new Response(asset.body, { status: asset.status, headers });
    }
    return withCorrelation(
      await createApp({
        nodeEnv: env.NODE_ENV,
        openRouterApiKey: env.OPENROUTER_API_KEY,
        openRouterModel: env.OPENROUTER_MODEL,
        persistence: { mode: 'postgres', connection },
        enableParticipantDirectory: true,
        authentication: async (c, next) => {
          c.set('user', user);
          c.header('cache-control', 'private, no-store');
          await next();
        },
      }).fetch(request),
    );
  } catch (error) {
    diag?.emit('SESSION_CREATION', 'error', {
      reason: 'unhandled_identity_request_error',
      path: url.pathname,
      httpStatus: 500,
      ...safeErrorInfo(error),
    });
    console.error(
      JSON.stringify({
        stage: 'identity-request',
        correlationId,
        path: url.pathname,
        type: error instanceof Error ? error.name : 'UnknownError',
      }),
    );
    if (request.method === 'GET' && url.pathname === '/api/auth/callback/google') {
      return withCorrelation(
        redirectAuthError(origin, diag?.getOutcomeCode() ?? 'auth_unavailable'),
      );
    }
    return withCorrelation(json({ error: 'Request failed' }, 500));
  } finally {
    await closePool();
  }
}

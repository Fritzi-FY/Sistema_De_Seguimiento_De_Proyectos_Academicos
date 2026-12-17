import { createHash } from 'node:crypto';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError } from 'better-auth/api';
import { PostgresDialect } from 'kysely';
import type { Pool } from 'pg';
import { guardOAuthStateConsumption } from './atomic-oauth-state.js';
import { extractSafeErrorCode, safeErrorInfo, type OAuthDiagnostics } from './oauth-diagnostics.js';
import {
  postgresOAuthCallbackOptions,
  postgresOAuthLinkCallbackOptions,
} from './oauth-callback-composition.js';
import {
  CurrentUserSchema,
  type IdentitySessionPort,
  type IdentityMailPort,
  type LoginRequest,
} from '@is488/shared';

export const MAX_SESSION_SECONDS = 28800;
export function authOptions(
  pool: Pool,
  settings: {
    secret: string;
    origin: string;
    mail: IdentityMailPort;
    linkingSchemaReady?: boolean;
    validateSchema?: boolean;
  },
): BetterAuthOptions {
  return {
    appName: 'IS488',
    baseURL: settings.origin,
    secret: settings.secret,
    database: { dialect: new PostgresDialect({ pool }), type: 'postgres', schemaName: 'public' },
    trustedOrigins: [settings.origin],
    telemetry: { enabled: false },
    logger: { disabled: true },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
    },
    emailVerification: {
      autoSignInAfterVerification: false,
      sendOnSignIn: false,
      expiresIn: 3600,
      async sendVerificationEmail({ user, token }) {
        const allowed = await pool.query(
          'SELECT 1 FROM public.auth_role_grants WHERE user_id=$1 AND active',
          [user.id],
        );
        if (allowed.rowCount === 1)
          await settings.mail.sendVerification(
            user.email,
            settings.origin + '/verify-email?token=' + encodeURIComponent(token),
          );
      },
    },
    user: { modelName: 'auth_user' },
    account: { modelName: 'auth_account', accountLinking: { enabled: false } },
    verification: { modelName: 'auth_verification' },
    session: {
      modelName: 'auth_session',
      expiresIn: MAX_SESSION_SECONDS,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      ...(settings.linkingSchemaReady
        ? {
            additionalFields: {
              authMethod: {
                type: 'string' as const,
                required: false,
                input: false,
                returned: false,
                fieldName: 'auth_method',
              },
            },
          }
        : {}),
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'auth_rate_limit',
      max: 20,
      window: 60,
    },
    advanced: {
      database: {
        generateId: 'uuid',
        ...(settings.validateSchema === false ? { validateSchema: false } : {}),
      },
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/' },
    },
    databaseHooks: {
      session: {
        create: {
          async before(session, context) {
            const allowed = await pool.query(
              'SELECT 1 FROM public.auth_role_grants WHERE user_id=$1 AND active',
              [session.userId],
            );
            if (allowed.rowCount !== 1)
              throw new APIError('FORBIDDEN', { message: 'Access denied' });
            return {
              data: {
                ...session,
                ...(settings.linkingSchemaReady && context?.path === '/sign-in/email'
                  ? { authMethod: 'password' }
                  : {}),
                expiresAt: new Date(
                  Math.min(
                    session.expiresAt.getTime(),
                    session.createdAt.getTime() + MAX_SESSION_SECONDS * 1000,
                  ),
                ),
              },
            };
          },
        },
      },
    },
  };
}

export class BetterAuthSessionAdapter implements IdentitySessionPort {
  private readonly auth;
  constructor(
    private readonly pool: Pool,
    private readonly settings: {
      secret: string;
      origin: string;
      mail: IdentityMailPort;
      linkingSchemaReady?: boolean;
      activationSchemaReady?: boolean;
      validateSchema?: boolean;
    },
  ) {
    this.auth = betterAuth(authOptions(pool, settings));
  }
  async ready(options?: { checkSchema?: boolean }) {
    const context = await this.auth.$context;
    if (context.oauthConfig.storeStateStrategy !== 'database') {
      throw new Error('OAuth state must be stored in the database');
    }
    guardOAuthStateConsumption(context.internalAdapter);
    if (options?.checkSchema !== false) {
      await context.checkSchema?.();
    }
  }
  googleRoutes(clientId: string, clientSecret: string, diag?: OAuthDiagnostics) {
    const build = async (state: string, includeActivation: boolean) =>
      betterAuth(
        await postgresOAuthCallbackOptions({
          base: authOptions(this.pool, this.settings),
          pool: this.pool,
          state,
          origin: this.settings.origin,
          clientId,
          clientSecret,
          activationSchemaReady: includeActivation && this.settings.activationSchemaReady === true,
          diag,
        }),
      );
    const inspectContext = async (
      auth: ReturnType<typeof betterAuth>,
      flow: 'login' | 'link',
      phase: 'start' | 'callback',
    ) => {
      const ctx = await auth.$context;
      diag?.emit('OAUTH_CONFIG', 'ok', {
        flow,
        phase,
        hasGoogleProvider: ctx.socialProviders.some((p) => p.id === 'google'),
        providerCount: ctx.socialProviders.length,
        storeStateStrategy: ctx.oauthConfig.storeStateStrategy,
        skipStateCookieCheck: ctx.oauthConfig.skipStateCookieCheck,
      });
    };
    const inspectResponse = (
      stage: 'SESSION_CREATION' | 'LINK_TRANSACTION',
      flow: 'login' | 'link',
      response: Response,
    ) => {
      const location = response.headers.get('location');
      let redirectPathname: string | undefined;
      let redirectErrorCode: string | undefined;
      let sameOrigin: boolean | undefined;
      if (location) {
        try {
          const target = new URL(location, this.settings.origin);
          sameOrigin = target.origin === this.settings.origin;
          redirectPathname = target.pathname;
          redirectErrorCode = extractSafeErrorCode(target.searchParams.get('error'));
        } catch {
          sameOrigin = false;
        }
      }
      diag?.emit(stage, response.status >= 400 || redirectErrorCode ? 'rejected' : 'ok', {
        flow,
        betterAuthStatus: response.status,
        hasLocation: Boolean(location),
        sameOrigin,
        redirectPathname,
        redirectErrorCode,
        hasSetCookie: response.headers.getSetCookie().length > 0,
      });
    };
    return {
      origin: this.settings.origin,
      start: async (request: Request) => {
        const auth = await build('start-only', false);
        await inspectContext(auth, 'login', 'start');
        const response = await auth.handler(request);
        diag?.emit('OAUTH_CONFIG', response.ok ? 'ok' : 'rejected', {
          flow: 'login',
          phase: 'start_response',
          httpStatus: response.status,
          hasSetCookie: response.headers.getSetCookie().length > 0,
        });
        return response;
      },
      callback: async (request: Request) => {
        const state = new URL(request.url).searchParams.get('state');
        if (!state) return new Response(null, { status: 400 });
        const cookieHeader = request.headers.get('cookie') ?? '';
        diag?.emit('STATE_VALIDATION', 'ok', {
          flow: 'login',
          phase: 'callback_entry',
          hasCookieHeader: Boolean(cookieHeader),
          hasStateCookieName: cookieHeader.includes('state'),
        });
        const auth = await build(state, true);
        await inspectContext(auth, 'login', 'callback');
        const response = await auth.handler(request);
        inspectResponse('SESSION_CREATION', 'login', response);
        return response;
      },
    };
  }
  async reauthenticateForGoogleLink(
    headers: Headers,
    password: string,
    diag?: OAuthDiagnostics,
  ): Promise<string | null> {
    if (!this.settings.linkingSchemaReady) {
      diag?.emit('D08_AUTHORIZATION', 'rejected', {
        phase: 'reauthenticate',
        reason: 'linking_schema_not_ready',
      });
      return null;
    }
    try {
      const current = await this.auth.api.getSession({ headers });
      if (!current || !current.user.emailVerified) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'reauthenticate',
          reason: 'no_verified_session',
          hasSession: Boolean(current),
          emailVerified: current?.user.emailVerified ?? false,
        });
        return null;
      }
      const allowed = await this.pool.query(
        `SELECT s.id FROM public.auth_session s
         JOIN public.auth_user u ON u.id=s."userId"
         JOIN public.auth_role_grants g ON g.user_id=u.id
         WHERE s.id=$1 AND s."userId"=$2 AND s.auth_method='password'
           AND s."expiresAt">clock_timestamp() AND u."emailVerified"=true
           AND g.active=true AND g.role IN ('student','teacher','admin')`,
        [current.session.id, current.user.id],
      );
      if (allowed.rowCount !== 1) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'reauthenticate',
          reason: 'session_not_password_or_grant_invalid',
          rowCount: allowed.rowCount ?? 0,
        });
        return null;
      }
      const verification = await this.auth.handler(
        this.request('verify-password', headers, { password }),
      );
      if (!verification.ok) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'reauthenticate',
          reason: 'verify_password_http_rejected',
          httpStatus: verification.status,
        });
        return null;
      }
      const verified = (await verification.json()) as { status?: unknown };
      if (verified.status !== true) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'reauthenticate',
          reason: 'verify_password_status_false',
        });
        return null;
      }
      const created = await this.pool.query<{ id: string }>(
        `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
         INSERT INTO public.auth_link_intents(session_id,user_id,purpose,reauthenticated_at,expires_at)
         SELECT s.id,u.id,'google-link',t.instant,LEAST(t.instant+interval '300 seconds',s."expiresAt")
         FROM public.auth_session s
         JOIN public.auth_user u ON u.id=s."userId"
         JOIN public.auth_role_grants g ON g.user_id=u.id
         CROSS JOIN current_time_value t
         WHERE s.id=$1 AND s."userId"=$2 AND s.auth_method='password'
           AND s."expiresAt">t.instant AND u."emailVerified"=true
           AND g.active=true AND g.role IN ('student','teacher','admin')
         RETURNING id`,
        [current.session.id, current.user.id],
      );
      const intentId = created.rows.length === 1 ? created.rows[0]!.id : null;
      diag?.emit('D08_AUTHORIZATION', intentId ? 'ok' : 'rejected', {
        phase: 'reauthenticate',
        intentCreated: Boolean(intentId),
        rowsLength: created.rows.length,
      });
      return intentId;
    } catch (error) {
      diag?.emit('D08_AUTHORIZATION', 'error', {
        phase: 'reauthenticate',
        ...safeErrorInfo(error),
      });
      return null;
    }
  }
  async associateGoogleLinkState(
    headers: Headers,
    intentId: string,
    state: string,
    diag?: OAuthDiagnostics,
  ): Promise<boolean> {
    if (
      !this.settings.linkingSchemaReady ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intentId) ||
      !state ||
      state.length > 1024
    ) {
      diag?.emit('D08_AUTHORIZATION', 'rejected', {
        phase: 'associate_state',
        reason: 'invalid_input_or_schema',
      });
      return false;
    }
    try {
      const current = await this.auth.api.getSession({ headers });
      if (!current || !current.user.emailVerified) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'associate_state',
          reason: 'no_verified_session',
        });
        return false;
      }
      const digest = createHash('sha256').update(state).digest('hex');
      const result = await this.pool.query(
        `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
         UPDATE public.auth_link_intents i
         SET state_digest=$1, state_bound_at=t.instant
         FROM public.auth_session s
         JOIN public.auth_user u ON u.id=s."userId"
         JOIN public.auth_role_grants g ON g.user_id=u.id
         CROSS JOIN current_time_value t
         WHERE i.id=$2 AND i.session_id=s.id AND i.user_id=u.id
           AND s.id=$3 AND u.id=$4 AND s.auth_method='password'
           AND s."expiresAt">t.instant AND u."emailVerified"=true
           AND g.active=true AND g.role IN ('student','teacher','admin')
           AND i.purpose='google-link' AND i.expires_at>t.instant
           AND i.reauthenticated_at<=t.instant AND i.state_digest IS NULL
           AND i.state_bound_at IS NULL AND i.state_consumed_at IS NULL AND i.linked_at IS NULL
         RETURNING i.id`,
        [digest, intentId, current.session.id, current.user.id],
      );
      const ok = result.rowCount === 1;
      diag?.emit('D08_AUTHORIZATION', ok ? 'ok' : 'rejected', {
        phase: 'associate_state',
        rowCount: result.rowCount ?? 0,
      });
      return ok;
    } catch (error) {
      diag?.emit('D08_AUTHORIZATION', 'error', {
        phase: 'associate_state',
        ...safeErrorInfo(error),
      });
      return false;
    }
  }
  private async hasAvailableGoogleLinkIntent(
    headers: Headers,
    intentId: string,
    diag?: OAuthDiagnostics,
  ): Promise<boolean> {
    if (
      !this.settings.linkingSchemaReady ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intentId)
    ) {
      diag?.emit('D08_AUTHORIZATION', 'rejected', {
        phase: 'check_intent',
        reason: 'invalid_input_or_schema',
      });
      return false;
    }
    try {
      const current = await this.auth.api.getSession({ headers });
      if (!current || !current.user.emailVerified) {
        diag?.emit('D08_AUTHORIZATION', 'rejected', {
          phase: 'check_intent',
          reason: 'no_verified_session',
        });
        return false;
      }
      const result = await this.pool.query(
        `SELECT i.id FROM public.auth_link_intents i
         JOIN public.auth_session s ON s.id=i.session_id AND s."userId"=i.user_id
         JOIN public.auth_user u ON u.id=i.user_id
         JOIN public.auth_role_grants g ON g.user_id=u.id
         WHERE i.id=$1 AND s.id=$2 AND u.id=$3 AND s.auth_method='password'
           AND s."expiresAt">clock_timestamp() AND u."emailVerified"=true
           AND g.active=true AND g.role IN ('student','teacher','admin')
           AND i.purpose='google-link' AND i.expires_at>clock_timestamp()
           AND i.state_digest IS NULL AND i.state_bound_at IS NULL
           AND i.state_consumed_at IS NULL AND i.linked_at IS NULL`,
        [intentId, current.session.id, current.user.id],
      );
      const ok = result.rowCount === 1;
      diag?.emit('D08_AUTHORIZATION', ok ? 'ok' : 'rejected', {
        phase: 'check_intent',
        rowCount: result.rowCount ?? 0,
      });
      return ok;
    } catch (error) {
      diag?.emit('D08_AUTHORIZATION', 'error', { phase: 'check_intent', ...safeErrorInfo(error) });
      return false;
    }
  }
  googleLinkRoutes(clientId: string, clientSecret: string, diag?: OAuthDiagnostics) {
    return {
      origin: this.settings.origin,
      reauthenticate: async (headers: Headers, password: string) =>
        this.reauthenticateForGoogleLink(headers, password, diag),
      isLinkState: async (state: string): Promise<boolean | null> => {
        try {
          const digest = createHash('sha256').update(state).digest('hex');
          const result = await this.pool.query(
            'SELECT id FROM public.auth_link_intents WHERE state_digest=$1 LIMIT 2',
            [digest],
          );
          const classification =
            result.rows.length === 0 ? false : result.rows.length === 1 ? true : null;
          diag?.emit('STATE_CLASSIFICATION', classification === null ? 'rejected' : 'ok', {
            rowsLength: result.rows.length,
            isLinkState: classification,
          });
          return classification;
        } catch (error) {
          diag?.emit('STATE_CLASSIFICATION', 'error', safeErrorInfo(error));
          return null;
        }
      },
      start: async (headers: Headers, intentId: string): Promise<Response | null> => {
        try {
          if (!(await this.hasAvailableGoogleLinkIntent(headers, intentId, diag))) return null;
          const options = await postgresOAuthCallbackOptions({
            base: authOptions(this.pool, this.settings),
            pool: this.pool,
            state: 'start-only',
            origin: this.settings.origin,
            clientId,
            clientSecret,
            diag,
          });
          const auth = betterAuth(options);
          const ctx = await auth.$context;
          diag?.emit('OAUTH_CONFIG', 'ok', {
            flow: 'link',
            phase: 'start',
            hasGoogleProvider: ctx.socialProviders.some((p) => p.id === 'google'),
            providerCount: ctx.socialProviders.length,
            storeStateStrategy: ctx.oauthConfig.storeStateStrategy,
          });
          const started = await auth.handler(
            this.request('link-social', headers, {
              provider: 'google',
              callbackURL: this.settings.origin,
              disableRedirect: true,
            }),
          );
          if (!started.ok) {
            diag?.emit('OAUTH_CONFIG', 'rejected', {
              flow: 'link',
              phase: 'link_social_start',
              httpStatus: started.status,
            });
            return null;
          }
          const payload = (await started.json()) as { url?: unknown };
          if (typeof payload.url !== 'string') {
            diag?.emit('OAUTH_CONFIG', 'rejected', {
              flow: 'link',
              phase: 'link_social_payload',
              hasUrl: false,
            });
            return null;
          }
          const destination = new URL(payload.url);
          if (
            destination.origin !== 'https://accounts.google.com' ||
            destination.searchParams.getAll('state').length !== 1
          ) {
            diag?.emit('OAUTH_CONFIG', 'rejected', {
              flow: 'link',
              phase: 'link_social_destination',
              googleOrigin: destination.origin === 'https://accounts.google.com',
              stateCount: destination.searchParams.getAll('state').length,
            });
            return null;
          }
          const state = destination.searchParams.get('state');
          if (!state || !(await this.associateGoogleLinkState(headers, intentId, state, diag)))
            return null;
          const responseHeaders = new Headers(started.headers);
          responseHeaders.set('content-type', 'application/json');
          responseHeaders.set('cache-control', 'private, no-store');
          diag?.emit('OAUTH_CONFIG', 'ok', {
            flow: 'link',
            phase: 'start_response',
            hasSetCookie: started.headers.getSetCookie().length > 0,
          });
          return new Response(JSON.stringify({ url: destination.href, redirect: false }), {
            status: 200,
            headers: responseHeaders,
          });
        } catch (error) {
          diag?.emit('OAUTH_CONFIG', 'error', {
            flow: 'link',
            phase: 'start',
            ...safeErrorInfo(error),
          });
          return null;
        }
      },
      callback: async (request: Request): Promise<Response> => {
        if (!this.settings.linkingSchemaReady) {
          diag?.emit('OAUTH_CONFIG', 'rejected', {
            flow: 'link',
            reason: 'linking_schema_not_ready',
          });
          return new Response(JSON.stringify({ error: 'Request unavailable' }), {
            status: 503,
            headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' },
          });
        }
        const state = new URL(request.url).searchParams.get('state');
        if (!state)
          return new Response(null, {
            status: 400,
            headers: { 'cache-control': 'private, no-store' },
          });
        const cookieHeader = request.headers.get('cookie') ?? '';
        diag?.emit('STATE_VALIDATION', 'ok', {
          flow: 'link',
          phase: 'callback_entry',
          hasCookieHeader: Boolean(cookieHeader),
          hasStateCookieName: cookieHeader.includes('state'),
        });
        let outcome = 'rejected' as 'linked' | 'rejected';
        try {
          const options = await postgresOAuthLinkCallbackOptions({
            base: authOptions(this.pool, this.settings),
            pool: this.pool,
            state,
            origin: this.settings.origin,
            clientId,
            clientSecret,
            onOutcome: (value) => {
              outcome = value;
            },
            diag,
          });
          const auth = betterAuth(options);
          const ctx = await auth.$context;
          diag?.emit('OAUTH_CONFIG', 'ok', {
            flow: 'link',
            phase: 'callback',
            hasGoogleProvider: ctx.socialProviders.some((p) => p.id === 'google'),
            providerCount: ctx.socialProviders.length,
            storeStateStrategy: ctx.oauthConfig.storeStateStrategy,
            skipStateCookieCheck: ctx.oauthConfig.skipStateCookieCheck,
          });
          const betterAuthResponse = await auth.handler(request);
          const location = betterAuthResponse.headers.get('location');
          let redirectPathname: string | undefined;
          let redirectErrorCode: string | undefined;
          if (location) {
            try {
              const target = new URL(location, this.settings.origin);
              redirectPathname = target.pathname;
              redirectErrorCode = extractSafeErrorCode(target.searchParams.get('error'));
            } catch {
              // ignore malformed location
            }
          }
          diag?.emit('LINK_TRANSACTION', outcome === 'linked' ? 'ok' : 'rejected', {
            flow: 'link',
            callbackOutcome: outcome,
            betterAuthStatus: betterAuthResponse.status,
            redirectPathname,
            redirectErrorCode,
          });
          if (outcome === 'linked') {
            return new Response(null, {
              status: 302,
              headers: {
                location: `${this.settings.origin}/`,
                'cache-control': 'private, no-store',
              },
            });
          }
          const rejectedTarget = new URL('/', this.settings.origin);
          rejectedTarget.searchParams.set(
            'auth_error',
            diag?.getOutcomeCode() ?? 'institutional_access_denied',
          );
          return new Response(null, {
            status: 302,
            headers: {
              location: rejectedTarget.href,
              'cache-control': 'private, no-store',
            },
          });
        } catch (error) {
          diag?.emit('LINK_TRANSACTION', 'error', {
            flow: 'link',
            phase: 'callback_exception',
            ...safeErrorInfo(error),
          });
          const errorTarget = new URL('/', this.settings.origin);
          errorTarget.searchParams.set('auth_error', diag?.getOutcomeCode() ?? 'auth_unavailable');
          return new Response(null, {
            status: 302,
            headers: {
              location: errorTarget.href,
              'cache-control': 'private, no-store',
            },
          });
        }
      },
    };
  }
  async current(headers: Headers) {
    const value = await this.auth.api.getSession({ headers });
    if (!value || !value.user.emailVerified) return null;
    const grant = (
      await this.pool.query(
        `SELECT g.role, EXISTS (SELECT 1 FROM public.auth_account a
          WHERE a."userId" = g.user_id AND a."providerId" = 'google') AS "googleLinked"
         FROM public.auth_role_grants g WHERE g.user_id=$1 AND g.active`,
        [value.user.id],
      )
    ).rows[0];
    if (!grant) return null;
    return CurrentUserSchema.parse({
      userId: value.user.id,
      role: grant.role,
      email: value.user.email,
      name: value.user.name,
      expiresAt: value.session.expiresAt.toISOString(),
      googleLinked: grant.googleLinked === true,
    });
  }
  private request(path: string, headers: Headers, body: unknown) {
    const next = new Headers(headers);
    next.set('content-type', 'application/json');
    next.delete('content-length');
    return new Request(this.settings.origin + '/api/auth/' + path, {
      method: 'POST',
      headers: next,
      body: JSON.stringify(body),
    });
  }
  async login(input: LoginRequest, headers: Headers) {
    const result = await this.auth.handler(
      this.request('sign-in/email', headers, { ...input, rememberMe: false }),
    );
    const output = new Headers(result.headers);
    output.set('cache-control', 'private, no-store');
    return new Response(
      JSON.stringify(result.ok ? { success: true } : { error: 'Access denied' }),
      { status: result.status, headers: output },
    );
  }
  async logout(headers: Headers) {
    return await this.auth.handler(this.request('sign-out', headers, {}));
  }
  async requestVerification(email: string, headers: Headers) {
    await this.auth.handler(this.request('send-verification-email', headers, { email }));
  }
  async confirmVerification(token: string, headers: Headers) {
    const url = new URL(this.settings.origin + '/api/auth/verify-email');
    url.searchParams.set('token', token);
    const digest = createHash('sha256').update(token).digest('hex');
    if (
      (
        await this.pool.query(
          'SELECT 1 FROM public.auth_verification_consumptions WHERE token_hash=$1',
          [digest],
        )
      ).rowCount
    )
      return false;
    const response = await this.auth.handler(new Request(url, { headers }));
    if (!response.ok) return false;
    const consumed = await this.pool.query(
      'INSERT INTO public.auth_verification_consumptions(token_hash) VALUES ($1) ON CONFLICT DO NOTHING RETURNING token_hash',
      [digest],
    );
    return consumed.rowCount === 1;
  }
}

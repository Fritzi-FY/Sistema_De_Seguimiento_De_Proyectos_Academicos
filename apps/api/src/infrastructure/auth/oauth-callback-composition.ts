import { createHash } from 'node:crypto';
import type { BetterAuthOptions, DBAdapter } from 'better-auth';
import { getAdapter } from 'better-auth/db/adapter';
import { validateAuthorizationCode } from 'better-auth/oauth2';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { Kysely, PostgresDialect, sql } from 'kysely';
import type { Pool } from 'pg';
import { createOAuthExchangeBarrier } from './oauth-exchange-barrier.js';
import { googleOidcConfig } from './google-oidc.js';
import { safeErrorInfo, type OAuthDiagnostics } from './oauth-diagnostics.js';
import { wrapOAuthStateAdapter } from './oauth-state-adapter.js';
import { consumeExactOAuthState, type OAuthStateSnapshot } from './oauth-state-exact-store.js';

/** Callback-only composition. It is not registered with the application router. */
export function oauthCallbackOptions(input: {
  base: BetterAuthOptions;
  adapter: DBAdapter;
  state: string;
  origin: string;
  clientId: string;
  clientSecret: string;
  consumeExact: (snapshot: OAuthStateSnapshot) => Promise<'consumed' | 'rejected'>;
  authorizeIdentity: (subject: string) => Promise<string | null>;
  activateIdentity?: (profile: { sub: string; email: string }) => Promise<string | null>;
  linkIdentity?: (profile: { sub: string; email: string }) => Promise<'linked' | 'rejected'>;
  diag?: OAuthDiagnostics;
}): BetterAuthOptions {
  const identifierStorage = input.base.verification?.storeIdentifier;
  if (
    !input.state ||
    !input.clientId ||
    !input.clientSecret ||
    input.base.plugins?.length ||
    input.base.secondaryStorage ||
    Object.keys(input.base.socialProviders ?? {}).length ||
    (identifierStorage !== undefined && identifierStorage !== 'plain') ||
    input.base.baseURL !== input.origin ||
    new URL(input.origin).origin !== input.origin ||
    new URL(input.origin).protocol !== 'https:'
  ) {
    input.diag?.emit('OAUTH_CONFIG', 'rejected', { reason: 'callback_options_rejected' });
    throw new Error('OAuth callback configuration rejected');
  }
  const redirectURI = `${input.origin}/api/auth/callback/google`;
  const barrier = createOAuthExchangeBarrier({
    state: input.state,
    provider: 'google',
    redirectURI,
    now: Date.now,
    diag: input.diag,
  });
  const provider = googleOidcConfig({
    clientId: input.clientId,
    clientSecret: input.clientSecret,
    institutionalDomain: 'unsch.edu.pe',
    diag: input.diag,
  });
  let authorized: { subject: string; userId: string } | undefined;
  const originalSessionHook = input.base.databaseHooks?.session?.create?.before;
  return {
    ...input.base,
    database: () =>
      wrapOAuthStateAdapter(input.adapter, input.state, barrier, input.consumeExact, input.diag),
    verification: { ...input.base.verification, storeIdentifier: 'plain' },
    account: { ...input.base.account, accountLinking: { enabled: false } },
    databaseHooks: {
      ...input.base.databaseHooks,
      session: {
        ...input.base.databaseHooks?.session,
        create: {
          ...input.base.databaseHooks?.session?.create,
          async before(session, context) {
            if (input.linkIdentity) {
              input.diag?.emit('SESSION_CREATION', 'rejected', {
                reason: 'linking_flow_no_session',
              });
              return false;
            }
            const userMatches = Boolean(authorized && session.userId === authorized.userId);
            const recheckedUserId =
              userMatches && authorized ? await input.authorizeIdentity(authorized.subject) : null;
            const recheckOk = Boolean(authorized && recheckedUserId === authorized.userId);
            if (!userMatches || !recheckOk) {
              input.diag?.emit('SESSION_CREATION', 'rejected', {
                reason: 'session_hook_authorization_rejected',
                hasAuthorized: Boolean(authorized),
                userMatches,
                recheckOk,
              });
              input.diag?.setOutcomeCode('institutional_access_denied');
              return false;
            }
            const result = originalSessionHook
              ? await originalSessionHook(session, context)
              : undefined;
            if (result === false) {
              input.diag?.emit('SESSION_CREATION', 'rejected', { hookApproved: false });
              input.diag?.setOutcomeCode('institutional_access_denied');
              return false;
            }
            const hasAuthMethodField = Boolean(
              input.base.session?.additionalFields &&
              'authMethod' in input.base.session.additionalFields,
            );
            input.diag?.emit('SESSION_CREATION', 'ok', { hookApproved: true });
            if (hasAuthMethodField) {
              const baseData =
                result && typeof result === 'object' && 'data' in result && result.data
                  ? result.data
                  : session;
              return { data: { ...baseData, authMethod: 'google' } };
            }
            return result;
          },
        },
      },
    },
    plugins: [
      genericOAuth({
        config: [
          {
            ...provider,
            async getUserInfo(tokens) {
              input.diag?.emit('OIDC_VALIDATION', 'ok', {
                stagePhase: 'id_token_verified_entering_userinfo',
                hasIdToken: Boolean(tokens.idToken),
                hasAccessToken: Boolean(tokens.accessToken),
              });
              const profile = await provider.getUserInfo(tokens);
              if (!profile) {
                input.diag?.setOutcomeCode('institutional_access_denied');
                return null;
              }
              if (input.linkIdentity) {
                const outcome = await input.linkIdentity({
                  sub: profile.sub,
                  email: profile.email,
                });
                if (outcome !== 'linked') input.diag?.setOutcomeCode('institutional_access_denied');
                return outcome === 'linked' ? profile : null;
              }
              let userId = await input.authorizeIdentity(profile.sub);
              if (!userId && input.activateIdentity) {
                userId = await input.activateIdentity({ sub: profile.sub, email: profile.email });
              }
              if (!userId) {
                input.diag?.setOutcomeCode('institutional_access_denied');
                return null;
              }
              authorized = { subject: profile.sub, userId };
              return profile;
            },
            async getToken(data) {
              return barrier.exchange(data, async (verified) =>
                validateAuthorizationCode({
                  code: verified.code,
                  codeVerifier: verified.codeVerifier,
                  redirectURI: verified.redirectURI,
                  options: { clientId: input.clientId, clientSecret: input.clientSecret },
                  tokenEndpoint: 'https://oauth2.googleapis.com/token',
                }),
              );
            },
          },
        ],
      }),
    ],
  };
}

async function verifyFederatedStorageIndexes(
  db: Kysely<unknown>,
  diag?: OAuthDiagnostics,
  requireActivationIndexes = false,
): Promise<void> {
  try {
    const index = await sql<{ ok: boolean }>`
      SELECT i.indisvalid AND i.indisready AND i.indisunique AND i.indnkeyatts = 1
        AND a.attname = 'identifier'
        AND pg_get_expr(i.indpred, i.indrelid) = ${"(identifier ~~ 'auth-state:%'::text)"} AS ok
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = i.indkey[0]
      WHERE i.indexrelid = pg_catalog.to_regclass('public.auth_verification_oauth_state_identifier_unique')
        AND n.nspname = 'public' AND t.relname = 'auth_verification'
    `.execute(db);
    if (index.rows.length !== 1 || index.rows[0]?.ok !== true) {
      diag?.emit('OAUTH_CONFIG', 'rejected', {
        reason: 'oauth_state_index_invalid',
        rowsLength: index.rows.length,
        ok: index.rows[0]?.ok ?? null,
      });
      throw new Error('OAuth state storage unavailable');
    }
    const identityIndex = await sql<{ ok: boolean }>`
      SELECT i.indisvalid AND i.indisready AND i.indisunique AND i.indnkeyatts = 2
        AND provider.attname = 'providerId' AND subject.attname = 'accountId'
        AND pg_get_expr(i.indpred, i.indrelid) = ${'("providerId" <> \'credential\'::text)'} AS ok
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_catalog.pg_attribute provider ON provider.attrelid = t.oid AND provider.attnum = i.indkey[0]
      JOIN pg_catalog.pg_attribute subject ON subject.attrelid = t.oid AND subject.attnum = i.indkey[1]
      WHERE i.indexrelid = pg_catalog.to_regclass('public.auth_account_federated_identity_unique')
        AND n.nspname = 'public' AND t.relname = 'auth_account'
    `.execute(db);
    if (identityIndex.rows.length !== 1 || identityIndex.rows[0]?.ok !== true) {
      diag?.emit('OAUTH_CONFIG', 'rejected', {
        reason: 'federated_identity_index_invalid',
        rowsLength: identityIndex.rows.length,
        ok: identityIndex.rows[0]?.ok ?? null,
      });
      throw new Error('Federated identity storage unavailable');
    }
    if (requireActivationIndexes) {
      const activationIndexes = await sql<{ name: string; ok: boolean }>`
        SELECT c.relname AS name,
               i.indisvalid AND i.indisready AND i.indisunique AND i.indpred IS NOT NULL AS ok
        FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
        JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'auth_activation_authorizations'
          AND c.relname IN (
            'auth_activation_authorizations_pending_user_unique',
            'auth_activation_authorizations_pending_email_unique'
          )
      `.execute(db);
      if (
        activationIndexes.rows.length !== 2 ||
        activationIndexes.rows.some((r) => r.ok !== true)
      ) {
        diag?.emit('OAUTH_CONFIG', 'rejected', {
          reason: 'activation_indexes_invalid',
          rowsLength: activationIndexes.rows.length,
        });
        throw new Error('Activation authorization storage unavailable');
      }
    }
    diag?.emit('OAUTH_CONFIG', 'ok', { indexesVerified: true, requireActivationIndexes });
  } catch (error) {
    if (!(
      error instanceof Error &&
      (error.message === 'OAuth state storage unavailable' ||
        error.message === 'Federated identity storage unavailable' ||
        error.message === 'Activation authorization storage unavailable')
    )) {
      diag?.emit('OAUTH_CONFIG', 'error', {
        reason: 'index_probe_failed',
        ...safeErrorInfo(error),
      });
    }
    throw error;
  }
}

const INSTITUTIONAL_EMAIL_REGEX = /^[^@\s]+@unsch\.edu\.pe$/;

export async function activateInstitutionalGoogleIdentity(
  pool: Pool,
  input: { subject: string; email: string },
  diag?: OAuthDiagnostics,
): Promise<{ status: 'activated'; userId: string } | { status: 'rejected' }> {
  const subject = input.subject.trim();
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!subject || !INSTITUTIONAL_EMAIL_REGEX.test(normalizedEmail)) {
    diag?.emit('D09_ACTIVATION', 'rejected', { reason: 'invalid_activation_input' });
    return { status: 'rejected' };
  }
  const client = await pool.connect();
  let begun = false;
  try {
    await client.query('BEGIN');
    begun = true;
    const candidate = await client.query<{
      authorizationId: string;
      userId: string;
      emailVerified: boolean;
      instant: Date;
    }>(
      `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
       SELECT a.id AS "authorizationId",
              a.user_id AS "userId",
              u."emailVerified" AS "emailVerified",
              t.instant AS instant
       FROM public.auth_activation_authorizations a
       JOIN public.auth_user u ON u.id = a.user_id
       JOIN public.auth_role_grants g ON g.user_id = u.id
       CROSS JOIN current_time_value t
       WHERE a.purpose = 'google-first-activation'
         AND lower(a.expected_email) = $1
         AND lower(u.email) = $1
         AND a.revoked_at IS NULL
         AND a.consumed_at IS NULL
         AND a.expires_at > t.instant
         AND g.active = true
         AND g.role IN ('student', 'teacher', 'admin')
       FOR UPDATE OF a, u`,
      [normalizedEmail],
    );
    if (candidate.rows.length !== 1) {
      diag?.emit('D09_ACTIVATION', 'rejected', {
        reason: 'authorization_or_grant_unavailable',
        rowsLength: candidate.rows.length,
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const row = candidate.rows[0]!;
    if (row.emailVerified !== false) {
      diag?.emit('D09_ACTIVATION', 'rejected', { reason: 'user_already_internally_verified' });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const existingAccounts = await client.query<{ id: string; userId: string; providerId: string }>(
      `SELECT id, "userId", "providerId"
       FROM public.auth_account
       WHERE "userId" = $1::uuid
          OR ("providerId" = 'google' AND "accountId" = $2)
       LIMIT 2
       FOR UPDATE`,
      [row.userId, subject],
    );
    if (existingAccounts.rows.length > 0) {
      diag?.emit('D09_ACTIVATION', 'rejected', {
        reason: 'existing_account_or_subject_conflict',
        existingCount: existingAccounts.rows.length,
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const insertedAccount = await client.query<{ id: string }>(
      `INSERT INTO public.auth_account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES (pg_catalog.gen_random_uuid(), $1, 'google', $2::uuid, $3, $3)
       RETURNING id`,
      [subject, row.userId, row.instant],
    );
    const accountId = insertedAccount.rows[0]?.id;
    if (!accountId) {
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const consumedAuth = await client.query<{ id: string }>(
      `UPDATE public.auth_activation_authorizations
       SET consumed_at = clock_timestamp(),
           consumed_account_id = $2::uuid
       WHERE id = $1::uuid
         AND consumed_at IS NULL
         AND revoked_at IS NULL
         AND expires_at > clock_timestamp()
       RETURNING id`,
      [row.authorizationId, accountId],
    );
    if (consumedAuth.rows.length !== 1) {
      diag?.emit('D09_ACTIVATION', 'rejected', {
        reason: 'authorization_consume_failed',
        rowsLength: consumedAuth.rows.length,
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const verifiedUser = await client.query<{ id: string }>(
      `UPDATE public.auth_user
       SET "emailVerified" = true,
           "updatedAt" = $2
       WHERE id = $1::uuid
         AND "emailVerified" = false
       RETURNING id`,
      [row.userId, row.instant],
    );
    if (verifiedUser.rows.length !== 1) {
      diag?.emit('D09_ACTIVATION', 'rejected', {
        reason: 'user_email_verification_update_failed',
        rowsLength: verifiedUser.rows.length,
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    await client.query('COMMIT');
    diag?.emit('D09_ACTIVATION', 'ok', { activated: true });
    return { status: 'activated', userId: row.userId };
  } catch (error) {
    if (begun) await client.query('ROLLBACK').catch(() => {});
    const sqlState = (error as { code?: string } | null)?.code;
    diag?.emit(
      'D09_ACTIVATION',
      sqlState === '23505' || sqlState === '23503' || sqlState === '23514' ? 'rejected' : 'error',
      {
        reason: 'activation_tx_exception',
        ...safeErrorInfo(error),
      },
    );
    if (sqlState === '23505' || sqlState === '23503' || sqlState === '23514')
      return { status: 'rejected' };
    throw error;
  } finally {
    client.release();
  }
}

/** Uses the caller-owned request pool; activation and router registration remain disabled. */
export async function postgresOAuthCallbackOptions(input: {
  base: BetterAuthOptions;
  pool: Pool;
  state: string;
  origin: string;
  clientId: string;
  clientSecret: string;
  activationSchemaReady?: boolean;
  diag?: OAuthDiagnostics;
}): Promise<BetterAuthOptions> {
  if (
    input.base.verification?.storeIdentifier !== undefined &&
    input.base.verification.storeIdentifier !== 'plain'
  ) {
    input.diag?.emit('OAUTH_CONFIG', 'rejected', { reason: 'store_identifier_invalid' });
    throw new Error('OAuth state storage unavailable');
  }
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: input.pool }) });
  await verifyFederatedStorageIndexes(db, input.diag, input.activationSchemaReady === true);
  const base: BetterAuthOptions = {
    ...input.base,
    database: {
      dialect: new PostgresDialect({ pool: input.pool }),
      type: 'postgres',
      schemaName: 'public',
    },
    verification: { ...input.base.verification, storeIdentifier: 'plain' },
  };
  const adapter = await getAdapter(base);
  return oauthCallbackOptions({
    ...input,
    base,
    adapter,
    consumeExact: (snapshot) => consumeExactOAuthState(db, snapshot),
    authorizeIdentity: async (subject) => {
      try {
        const result = await input.pool.query<{
          userId: string | null;
          emailVerified: boolean | null;
          role: string | null;
          active: boolean | null;
        }>(
          `SELECT u.id AS "userId", u."emailVerified", g.role, g.active
           FROM public.auth_account a
           LEFT JOIN public.auth_user u ON u.id = a."userId"
           LEFT JOIN public.auth_role_grants g ON g.user_id = u.id
           WHERE a."providerId" = 'google' AND a."accountId" = $1
           LIMIT 2`,
          [subject],
        );
        const row = result.rows[0];
        const hasSingleRow = result.rows.length === 1;
        const hasUserId = typeof row?.userId === 'string';
        const emailVerified = row?.emailVerified === true;
        const grantActive = row?.active === true;
        const roleValid =
          typeof row?.role === 'string' && ['student', 'teacher', 'admin'].includes(row.role);
        const authorizedUserId =
          hasSingleRow && hasUserId && emailVerified && grantActive && roleValid
            ? row!.userId
            : null;
        input.diag?.emit('D07_AUTHORIZATION', authorizedUserId ? 'ok' : 'rejected', {
          flow: 'login',
          rowsLength: result.rows.length,
          hasUserId,
          emailVerified,
          grantActive,
          roleValid,
        });
        return authorizedUserId;
      } catch (error) {
        input.diag?.emit('D07_AUTHORIZATION', 'error', { flow: 'login', ...safeErrorInfo(error) });
        throw error;
      }
    },
    ...(input.activationSchemaReady
      ? {
          activateIdentity: async (profile) => {
            const outcome = await activateInstitutionalGoogleIdentity(
              input.pool,
              { subject: profile.sub, email: profile.email },
              input.diag,
            );
            return outcome.status === 'activated' ? outcome.userId : null;
          },
        }
      : {}),
  });
}

export interface ConsumedLinkIntent {
  intentId: string;
  sessionId: string;
  userId: string;
  stateDigest: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function consumeLinkOAuthState(
  pool: Pool,
  state: string,
  snapshot: OAuthStateSnapshot,
  diag?: OAuthDiagnostics,
): Promise<{ status: 'consumed'; intent: ConsumedLinkIntent } | { status: 'rejected' }> {
  let linkUserId: unknown;
  try {
    const parsed = JSON.parse(snapshot.value) as { link?: { userId?: unknown } };
    linkUserId = parsed?.link?.userId;
  } catch {
    diag?.emit('D08_AUTHORIZATION', 'rejected', { reason: 'link_state_json_invalid' });
    return { status: 'rejected' };
  }
  const hasValidLinkUserId = typeof linkUserId === 'string' && UUID_REGEX.test(linkUserId);
  const stateLengthValid = Boolean(state) && state.length <= 1024;
  if (!hasValidLinkUserId || !stateLengthValid) {
    diag?.emit('D08_AUTHORIZATION', 'rejected', {
      reason: 'link_state_payload_invalid',
      hasValidLinkUserId,
      stateLengthValid,
    });
    return { status: 'rejected' };
  }
  const stateDigest = createHash('sha256').update(state).digest('hex');
  const client = await pool.connect();
  let begun = false;
  try {
    await client.query('BEGIN');
    begun = true;
    const txDb = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: {
          connect: async () => ({
            query: client.query.bind(client),
            release: () => {},
          }),
        } as unknown as Pool,
      }),
    });
    const stateResult = await consumeExactOAuthState(txDb, snapshot);
    if (stateResult !== 'consumed') {
      diag?.emit('STATE_CONSUMPTION', 'rejected', {
        flow: 'link',
        reason: 'consume_exact_rejected',
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    const intentResult = await client.query<{ id: string; sessionId: string; userId: string }>(
      `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
       UPDATE public.auth_link_intents i
       SET state_consumed_at = t.instant
       FROM public.auth_session s
       JOIN public.auth_user u ON u.id = s."userId"
       JOIN public.auth_role_grants g ON g.user_id = u.id
       CROSS JOIN current_time_value t
       WHERE i.state_digest = $1
         AND i.user_id = $2::uuid
         AND i.session_id = s.id
         AND i.user_id = u.id
         AND s.auth_method = 'password'
         AND s."expiresAt" > t.instant
         AND u."emailVerified" = true
         AND g.active = true
         AND g.role IN ('student', 'teacher', 'admin')
         AND i.purpose = 'google-link'
         AND i.expires_at > t.instant
         AND i.reauthenticated_at <= t.instant
         AND i.state_bound_at IS NOT NULL
         AND i.state_bound_at <= t.instant
         AND i.state_consumed_at IS NULL
         AND i.linked_at IS NULL
       RETURNING i.id, i.session_id AS "sessionId", i.user_id AS "userId"`,
      [stateDigest, linkUserId],
    );
    if (intentResult.rows.length !== 1) {
      diag?.emit('D08_AUTHORIZATION', 'rejected', {
        reason: 'link_intent_consume_rejected',
        rowsLength: intentResult.rows.length,
      });
      await client.query('ROLLBACK');
      return { status: 'rejected' };
    }
    await client.query('COMMIT');
    diag?.emit('D08_AUTHORIZATION', 'ok', { reason: 'link_intent_consumed' });
    const row = intentResult.rows[0]!;
    return {
      status: 'consumed',
      intent: { intentId: row.id, sessionId: row.sessionId, userId: row.userId, stateDigest },
    };
  } catch (error) {
    diag?.emit('D08_AUTHORIZATION', 'error', {
      reason: 'link_state_tx_failed',
      ...safeErrorInfo(error),
    });
    if (begun) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function commitGoogleLinkIdentity(
  pool: Pool,
  input: ConsumedLinkIntent & { subject: string },
  diag?: OAuthDiagnostics,
): Promise<'linked' | 'rejected'> {
  if (
    !input.subject.trim() ||
    !UUID_REGEX.test(input.intentId) ||
    !UUID_REGEX.test(input.sessionId) ||
    !UUID_REGEX.test(input.userId)
  ) {
    diag?.emit('LINK_TRANSACTION', 'rejected', { reason: 'invalid_link_commit_input' });
    return 'rejected';
  }
  const client = await pool.connect();
  let begun = false;
  try {
    await client.query('BEGIN');
    begun = true;
    const verified = await client.query<{ id: string; userId: string; instant: Date }>(
      `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
       SELECT i.id, i.user_id AS "userId", t.instant
       FROM public.auth_link_intents i
       JOIN public.auth_session s ON s.id = i.session_id AND s."userId" = i.user_id
       JOIN public.auth_user u ON u.id = i.user_id
       JOIN public.auth_role_grants g ON g.user_id = u.id
       CROSS JOIN current_time_value t
       WHERE i.id = $1::uuid
         AND i.session_id = $2::uuid
         AND i.user_id = $3::uuid
         AND i.purpose = 'google-link'
         AND i.state_digest = $4
         AND i.state_bound_at IS NOT NULL
         AND i.state_consumed_at IS NOT NULL
         AND i.state_consumed_at <= t.instant
         AND i.linked_at IS NULL
         AND i.expires_at > t.instant
         AND s.auth_method = 'password'
         AND s."expiresAt" > t.instant
         AND u."emailVerified" = true
         AND g.active = true
         AND g.role IN ('student', 'teacher', 'admin')
       FOR UPDATE OF i, u`,
      [input.intentId, input.sessionId, input.userId, input.stateDigest],
    );
    if (verified.rows.length !== 1) {
      diag?.emit('D07_AUTHORIZATION', 'rejected', {
        flow: 'link',
        reason: 'link_commit_recheck_failed',
        rowsLength: verified.rows.length,
      });
      await client.query('ROLLBACK');
      return 'rejected';
    }
    diag?.emit('D07_AUTHORIZATION', 'ok', { flow: 'link' });
    const existing = await client.query<{ id: string; userId: string }>(
      `SELECT id, "userId"
       FROM public.auth_account
       WHERE "providerId" = 'google' AND "accountId" = $1
       LIMIT 2
       FOR UPDATE`,
      [input.subject],
    );
    if (existing.rows.length > 0) {
      diag?.emit('LINK_TRANSACTION', 'rejected', {
        reason: 'google_subject_already_linked',
        existingCount: existing.rows.length,
      });
      await client.query('ROLLBACK');
      return 'rejected';
    }
    const instant = verified.rows[0]!.instant;
    await client.query(
      `INSERT INTO public.auth_account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES (pg_catalog.gen_random_uuid(), $1, 'google', $2::uuid, $3, $3)`,
      [input.subject, input.userId, instant],
    );
    const completed = await client.query<{ id: string }>(
      `UPDATE public.auth_link_intents
       SET linked_at = clock_timestamp()
       WHERE id = $1::uuid
         AND linked_at IS NULL
         AND state_consumed_at IS NOT NULL
         AND expires_at > clock_timestamp()
       RETURNING id`,
      [input.intentId],
    );
    if (completed.rows.length !== 1) {
      diag?.emit('LINK_TRANSACTION', 'rejected', {
        reason: 'link_intent_finalize_rejected',
        completedRows: completed.rows.length,
      });
      await client.query('ROLLBACK');
      return 'rejected';
    }
    await client.query('COMMIT');
    diag?.emit('LINK_TRANSACTION', 'ok', { committed: true });
    return 'linked';
  } catch (error) {
    if (begun) await client.query('ROLLBACK').catch(() => {});
    const sqlState = (error as { code?: string } | null)?.code;
    diag?.emit(
      'LINK_TRANSACTION',
      sqlState === '23505' || sqlState === '23503' || sqlState === '23514' ? 'rejected' : 'error',
      {
        reason: 'link_commit_exception',
        ...safeErrorInfo(error),
      },
    );
    if (sqlState === '23505' || sqlState === '23503' || sqlState === '23514') return 'rejected';
    throw error;
  } finally {
    client.release();
  }
}

/** Uses the caller-owned request pool for linking callbacks; activation remains disabled by default. */
export async function postgresOAuthLinkCallbackOptions(input: {
  base: BetterAuthOptions;
  pool: Pool;
  state: string;
  origin: string;
  clientId: string;
  clientSecret: string;
  onOutcome?: (outcome: 'linked' | 'rejected') => void;
  diag?: OAuthDiagnostics;
}): Promise<BetterAuthOptions> {
  if (
    input.base.verification?.storeIdentifier !== undefined &&
    input.base.verification.storeIdentifier !== 'plain'
  ) {
    input.diag?.emit('OAUTH_CONFIG', 'rejected', {
      reason: 'store_identifier_invalid',
      flow: 'link',
    });
    throw new Error('OAuth state storage unavailable');
  }
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: input.pool }) });
  await verifyFederatedStorageIndexes(db, input.diag);
  const base: BetterAuthOptions = {
    ...input.base,
    database: {
      dialect: new PostgresDialect({ pool: input.pool }),
      type: 'postgres',
      schemaName: 'public',
    },
    verification: { ...input.base.verification, storeIdentifier: 'plain' },
  };
  const adapter = await getAdapter(base);
  let consumedIntent: ConsumedLinkIntent | undefined;
  return oauthCallbackOptions({
    ...input,
    base,
    adapter,
    consumeExact: async (snapshot) => {
      const result = await consumeLinkOAuthState(input.pool, input.state, snapshot, input.diag);
      if (result.status !== 'consumed') return 'rejected';
      consumedIntent = result.intent;
      return 'consumed';
    },
    authorizeIdentity: async () => null,
    linkIdentity: async (profile) => {
      if (!consumedIntent) {
        input.diag?.emit('LINK_TRANSACTION', 'rejected', { reason: 'consumed_intent_missing' });
        input.onOutcome?.('rejected');
        return 'rejected';
      }
      const outcome = await commitGoogleLinkIdentity(
        input.pool,
        {
          ...consumedIntent,
          subject: profile.sub,
        },
        input.diag,
      );
      input.onOutcome?.(outcome);
      return outcome;
    },
  });
}

import { randomUUID } from 'node:crypto';
import type { Client, Pool } from 'pg';

const INSTITUTIONAL_EMAIL_REGEX = /^[^@\s]+@unsch\.edu\.pe$/;
const VALID_ROLES = new Set(['student', 'teacher', 'admin']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_ACTIVATION_TTL_DAYS = 7;
export const MAX_ACTIVATION_TTL_DAYS = 30;

export type AdminQueryable = Pick<Client | Pool, 'query'>;

export function normalizeInstitutionalEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!INSTITUTIONAL_EMAIL_REGEX.test(normalized)) {
    throw new Error('Institutional @unsch.edu.pe email is required');
  }
  return normalized;
}

export function validateActivationTtlDays(ttlDays?: number): number {
  const resolved = ttlDays ?? DEFAULT_ACTIVATION_TTL_DAYS;
  if (!Number.isInteger(resolved) || resolved < 1 || resolved > MAX_ACTIVATION_TTL_DAYS) {
    throw new Error(
      `Activation TTL must be an integer between 1 and ${MAX_ACTIVATION_TTL_DAYS} days`,
    );
  }
  return resolved;
}

export async function provisionGoogleFirstActivationUser(
  db: AdminQueryable,
  input: {
    email: string;
    name: string;
    role: 'student' | 'teacher' | 'admin';
    issuedBy: string;
    ttlDays?: number;
  },
): Promise<{
  userId: string;
  authorizationId: string;
  role: 'student' | 'teacher' | 'admin';
  expiresAt: string;
}> {
  const email = normalizeInstitutionalEmail(input.email);
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error('User display name is required (1-120 chars)');
  if (!VALID_ROLES.has(input.role))
    throw new Error('Valid role (student, teacher, admin) is required');
  const issuedBy = input.issuedBy.trim();
  if (!issuedBy || issuedBy.length > 120)
    throw new Error('issuedBy operator identifier is required');
  const ttlDays = validateActivationTtlDays(input.ttlDays);

  const userId = randomUUID();
  let begun = false;
  try {
    await db.query('BEGIN');
    begun = true;
    await db.query(
      `INSERT INTO public.auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ($1::uuid, $2, $3, false, clock_timestamp(), clock_timestamp())`,
      [userId, name, email],
    );
    await db.query(
      `INSERT INTO public.auth_role_grants (user_id, role, active, granted_by)
       VALUES ($1::uuid, $2, true, $3)`,
      [userId, input.role, issuedBy],
    );
    const authResult = await db.query<{ id: string; expiresAt: Date }>(
      `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
       INSERT INTO public.auth_activation_authorizations (
         user_id, purpose, expected_email, issued_by, issued_at, expires_at
       )
       SELECT $1::uuid, 'google-first-activation', $2, $3, t.instant,
              t.instant + make_interval(days => $4::int)
       FROM current_time_value t
       RETURNING id, expires_at AS "expiresAt"`,
      [userId, email, issuedBy, ttlDays],
    );
    const row = authResult.rows[0] as { id: string; expiresAt: Date } | undefined;
    if (!row) throw new Error('Failed to create D09 activation authorization');
    await db.query('COMMIT');
    return {
      userId,
      authorizationId: row.id,
      role: input.role,
      expiresAt: row.expiresAt.toISOString(),
    };
  } catch (error) {
    if (begun) await db.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

export async function issueGoogleFirstActivationAuthorization(
  db: AdminQueryable,
  input: {
    email: string;
    issuedBy: string;
    ttlDays?: number;
  },
): Promise<{
  userId: string;
  authorizationId: string;
  expiresAt: string;
}> {
  const email = normalizeInstitutionalEmail(input.email);
  const issuedBy = input.issuedBy.trim();
  if (!issuedBy || issuedBy.length > 120)
    throw new Error('issuedBy operator identifier is required');
  const ttlDays = validateActivationTtlDays(input.ttlDays);

  let begun = false;
  try {
    await db.query('BEGIN');
    begun = true;
    const candidate = await db.query<{ userId: string; emailVerified: boolean }>(
      `SELECT u.id AS "userId", u."emailVerified" AS "emailVerified"
       FROM public.auth_user u
       JOIN public.auth_role_grants g ON g.user_id = u.id
       WHERE lower(u.email) = $1
         AND g.active = true
         AND g.role IN ('student', 'teacher', 'admin')
       FOR UPDATE OF u`,
      [email],
    );
    if (candidate.rows.length !== 1) {
      throw new Error('Eligible preauthorized active user not found');
    }
    const row = candidate.rows[0] as { userId: string; emailVerified: boolean };
    if (row.emailVerified !== false) {
      throw new Error(
        'User is already internally verified and ineligible for first-activation D09',
      );
    }
    const accounts = await db.query(
      `SELECT id FROM public.auth_account WHERE "userId" = $1::uuid LIMIT 1 FOR UPDATE`,
      [row.userId],
    );
    if (accounts.rows.length > 0) {
      throw new Error(
        'User already has established credentials or external identity; use D08 instead',
      );
    }
    const authResult = await db.query<{ id: string; expiresAt: Date }>(
      `WITH current_time_value AS (SELECT clock_timestamp() AS instant)
       INSERT INTO public.auth_activation_authorizations (
         user_id, purpose, expected_email, issued_by, issued_at, expires_at
       )
       SELECT $1::uuid, 'google-first-activation', $2, $3, t.instant,
              t.instant + make_interval(days => $4::int)
       FROM current_time_value t
       RETURNING id, expires_at AS "expiresAt"`,
      [row.userId, email, issuedBy, ttlDays],
    );
    const created = authResult.rows[0] as { id: string; expiresAt: Date } | undefined;
    if (!created) throw new Error('Failed to issue D09 authorization');
    await db.query('COMMIT');
    return {
      userId: row.userId,
      authorizationId: created.id,
      expiresAt: created.expiresAt.toISOString(),
    };
  } catch (error) {
    if (begun) await db.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

export async function revokeGoogleFirstActivationAuthorization(
  db: AdminQueryable,
  input: {
    authorizationId?: string;
    email?: string;
    revokedBy: string;
  },
): Promise<{ revokedCount: number; authorizationIds: string[] }> {
  const revokedBy = input.revokedBy.trim();
  if (!revokedBy || revokedBy.length > 120)
    throw new Error('revokedBy operator identifier is required');
  if (!input.authorizationId && !input.email) {
    throw new Error('Either authorizationId or email is required');
  }
  if (input.authorizationId && !UUID_REGEX.test(input.authorizationId)) {
    throw new Error('Invalid authorizationId UUID');
  }
  const email = input.email ? normalizeInstitutionalEmail(input.email) : undefined;

  let begun = false;
  try {
    await db.query('BEGIN');
    begun = true;
    const result = input.authorizationId
      ? await db.query<{ id: string }>(
          `UPDATE public.auth_activation_authorizations
           SET revoked_at = clock_timestamp(),
               revoked_by = $2
           WHERE id = $1::uuid
             AND consumed_at IS NULL
             AND revoked_at IS NULL
           RETURNING id`,
          [input.authorizationId, revokedBy],
        )
      : await db.query<{ id: string }>(
          `UPDATE public.auth_activation_authorizations
           SET revoked_at = clock_timestamp(),
               revoked_by = $2
           WHERE lower(expected_email) = $1
             AND consumed_at IS NULL
             AND revoked_at IS NULL
           RETURNING id`,
          [email, revokedBy],
        );
    await db.query('COMMIT');
    const ids = (result.rows as Array<{ id: string }>).map((r) => r.id);
    return { revokedCount: ids.length, authorizationIds: ids };
  } catch (error) {
    if (begun) await db.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

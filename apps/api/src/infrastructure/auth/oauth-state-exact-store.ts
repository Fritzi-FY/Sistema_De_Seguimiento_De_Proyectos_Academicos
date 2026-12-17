import { sql, type Kysely } from 'kysely';

export interface OAuthStateSnapshot {
  id: string;
  identifier: string;
  value: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Requires the verified partial unique index from migration 0010 and plaintext
 * auth-state identifiers. The caller must provide the exact validated snapshot.
 * A thrown error leaves the outcome unknown and must not authorize an exchange.
 */
export async function consumeExactOAuthState(
  db: Kysely<unknown>,
  expected: OAuthStateSnapshot,
): Promise<'consumed' | 'rejected'> {
  if (!expected.identifier.startsWith('auth-state:') || expected.identifier.length === 11)
    return 'rejected';
  if (
    [expected.expiresAt, expected.createdAt, expected.updatedAt].some(
      (date) => !(date instanceof Date) || !Number.isFinite(date.getTime()),
    )
  )
    return 'rejected';

  const result = await sql<{ id: string }>`
    DELETE FROM public.auth_verification AS state
    WHERE state.id = ${expected.id}::uuid
      AND state.identifier = ${expected.identifier}
      AND state.value = ${expected.value}
      AND state."expiresAt" = ${expected.expiresAt}
      AND state."createdAt" = ${expected.createdAt}
      AND state."updatedAt" = ${expected.updatedAt}
      AND state."expiresAt" > clock_timestamp()
      AND NOT EXISTS (
        SELECT 1 FROM public.auth_verification AS other
        WHERE other.identifier = ${expected.identifier} AND other.id <> state.id
      )
    RETURNING state.id
  `.execute(db);
  return result.rows.length === 1 && result.rows[0]?.id === expected.id ? 'consumed' : 'rejected';
}

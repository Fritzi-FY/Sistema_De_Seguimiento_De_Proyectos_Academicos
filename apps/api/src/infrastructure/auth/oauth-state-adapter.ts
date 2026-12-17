import type { DBAdapter } from 'better-auth';
import { safeErrorInfo, type OAuthDiagnostics } from './oauth-diagnostics.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';
import type { createOAuthExchangeBarrier } from './oauth-exchange-barrier.js';

type Barrier = ReturnType<typeof createOAuthExchangeBarrier>;
type Consume = (snapshot: OAuthStateSnapshot) => Promise<'consumed' | 'rejected'>;

/** Construct once per callback request; do not reuse this wrapper across requests. */
export function wrapOAuthStateAdapter(
  base: DBAdapter,
  state: string,
  barrier: Barrier,
  consumeExact: Consume,
  diag?: OAuthDiagnostics,
): DBAdapter {
  const identifier = `auth-state:${state}`;
  let snapshot: OAuthStateSnapshot | undefined;
  const matching = (data: { model: string; where?: { field: string; value: unknown }[] }) =>
    data.model === 'verification' &&
    data.where?.length === 1 &&
    data.where[0]?.field === 'identifier' &&
    data.where[0]?.value === identifier;

  return {
    ...base,
    async findMany<T>(data: Parameters<DBAdapter['findMany']>[0]): Promise<T[]> {
      if (!snapshot && matching(data) && data.sortBy?.field === 'createdAt' && data.limit === 1) {
        let rows: OAuthStateSnapshot[];
        try {
          rows = await base.findMany<OAuthStateSnapshot>({ ...data, limit: 2 });
        } catch (error) {
          diag?.emit('STATE_VALIDATION', 'error', {
            reason: 'find_many_failed',
            ...safeErrorInfo(error),
          });
          throw error;
        }
        if (rows.length > 1) {
          diag?.emit('STATE_VALIDATION', 'rejected', {
            reason: 'ambiguous_oauth_state',
            rowsLength: rows.length,
          });
          throw new Error('Ambiguous OAuth state');
        }
        const row = rows[0];
        if (row) {
          const idValid = typeof row.id === 'string';
          const identifierValid = row.identifier === identifier;
          const valueValid = typeof row.value === 'string';
          const datesValid =
            row.expiresAt instanceof Date &&
            row.createdAt instanceof Date &&
            row.updatedAt instanceof Date;
          if (!idValid || !identifierValid || !valueValid || !datesValid) {
            diag?.emit('STATE_VALIDATION', 'rejected', {
              reason: 'invalid_state_record',
              idValid,
              identifierValid,
              valueValid,
              datesValid,
            });
            throw new Error('Invalid OAuth state record');
          }
          snapshot = {
            id: row.id,
            identifier: row.identifier,
            value: row.value,
            expiresAt: new Date(row.expiresAt.getTime()),
            createdAt: new Date(row.createdAt.getTime()),
            updatedAt: new Date(row.updatedAt.getTime()),
          };
          diag?.emit('STATE_VALIDATION', 'ok', { rowsLength: rows.length, snapshotCaptured: true });
        } else {
          diag?.emit('STATE_VALIDATION', 'rejected', {
            reason: 'state_row_not_found',
            rowsLength: 0,
          });
          diag?.setOutcomeCode('oauth_state_invalid');
        }
        return rows.slice(0, 1) as T[];
      }
      return base.findMany<T>(data);
    },
    async delete(data: Parameters<DBAdapter['delete']>[0]): Promise<void> {
      if (!matching(data)) return base.delete(data);
      if (!snapshot) {
        diag?.emit('STATE_CONSUMPTION', 'rejected', { reason: 'snapshot_unavailable' });
        diag?.setOutcomeCode('oauth_state_invalid');
        throw new Error('OAuth state snapshot unavailable');
      }
      await barrier.consume(snapshot, consumeExact);
    },
  };
}

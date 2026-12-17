import { safeErrorInfo, type OAuthDiagnostics } from './oauth-diagnostics.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';

type ExchangeInput = { code: string; codeVerifier?: string; redirectURI: string };
type ConsumeExact = (expected: OAuthStateSnapshot) => Promise<'consumed' | 'rejected'>;

/** One instance belongs to one callback request; it is not a distributed lock. */
export function createOAuthExchangeBarrier(settings: {
  state: string;
  provider: 'google';
  redirectURI: string;
  now: () => number;
  diag?: OAuthDiagnostics;
}) {
  let phase: 'empty' | 'pending' | 'confirmed' | 'spent' = 'empty';
  let expectedVerifier = '';
  let expiresAt = 0;

  return {
    async consume(snapshot: OAuthStateSnapshot, consumeExact: ConsumeExact): Promise<void> {
      if (phase !== 'empty') {
        settings.diag?.emit('STATE_CONSUMPTION', 'rejected', {
          reason: 'barrier_not_empty',
          phase,
        });
        throw new Error('OAuth state already processed');
      }
      phase = 'pending';
      const row = {
        ...snapshot,
        expiresAt: new Date(snapshot.expiresAt.getTime()),
        createdAt: new Date(snapshot.createdAt.getTime()),
        updatedAt: new Date(snapshot.updatedAt.getTime()),
      };
      let data: unknown;
      try {
        data = JSON.parse(row.value);
      } catch {
        settings.diag?.emit('STATE_VALIDATION', 'rejected', { reason: 'state_json_invalid' });
        throw new Error('OAuth state invalid');
      }
      if (!data || typeof data !== 'object') {
        settings.diag?.emit('STATE_VALIDATION', 'rejected', { reason: 'state_payload_not_object' });
        throw new Error('OAuth state invalid');
      }
      const parsed = data as { oauthState?: unknown; codeVerifier?: unknown; expiresAt?: unknown };
      const now = settings.now();
      const identifierMatch = row.identifier === `auth-state:${settings.state}`;
      const oauthStateMatch = parsed.oauthState === settings.state;
      const hasCodeVerifier =
        typeof parsed.codeVerifier === 'string' && Boolean(parsed.codeVerifier);
      const parsedExpiresValid =
        typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt);
      const rowExpiresValid = Number.isFinite(row.expiresAt.getTime());
      const parsedNotExpired = typeof parsed.expiresAt === 'number' && parsed.expiresAt > now;
      const rowNotExpired = row.expiresAt.getTime() > now;
      if (
        settings.provider !== 'google' ||
        !settings.state ||
        !identifierMatch ||
        !oauthStateMatch ||
        !hasCodeVerifier ||
        !parsedExpiresValid ||
        !rowExpiresValid ||
        !parsedNotExpired ||
        !rowNotExpired
      ) {
        settings.diag?.emit('STATE_VALIDATION', 'rejected', {
          reason: 'barrier_precheck_failed',
          identifierMatch,
          oauthStateMatch,
          hasCodeVerifier,
          parsedExpiresValid,
          rowExpiresValid,
          parsedNotExpired,
          rowNotExpired,
        });
        settings.diag?.setOutcomeCode('oauth_state_invalid');
        throw new Error('OAuth state invalid');
      }
      const consumed = await consumeExact(row);
      const afterNow = settings.now();
      const stillValidAfterConsume =
        (parsed.expiresAt as number) > afterNow && row.expiresAt.getTime() > afterNow;
      if (consumed !== 'consumed' || !stillValidAfterConsume) {
        settings.diag?.emit('STATE_CONSUMPTION', 'rejected', {
          reason: 'consume_exact_rejected',
          consumed,
          stillValidAfterConsume,
        });
        settings.diag?.setOutcomeCode('oauth_state_invalid');
        throw new Error('OAuth state not confirmed');
      }
      expectedVerifier = parsed.codeVerifier as string;
      expiresAt = Math.min(parsed.expiresAt as number, row.expiresAt.getTime());
      phase = 'confirmed';
      settings.diag?.emit('STATE_CONSUMPTION', 'ok', { barrierPhase: phase });
    },
    async exchange<T>(
      input: ExchangeInput,
      delegate: (input: ExchangeInput) => Promise<T>,
    ): Promise<T> {
      if (phase !== 'confirmed') {
        settings.diag?.emit('TOKEN_EXCHANGE', 'rejected', {
          reason: 'barrier_not_confirmed',
          phase,
        });
        settings.diag?.setOutcomeCode('oauth_state_invalid');
        throw new Error('OAuth state not confirmed');
      }
      phase = 'spent';
      const notExpired = settings.now() < expiresAt;
      const redirectUriMatch = input.redirectURI === settings.redirectURI;
      const hasCode = Boolean(input.code);
      const codeVerifierMatch = input.codeVerifier === expectedVerifier;
      if (
        settings.provider !== 'google' ||
        !notExpired ||
        !redirectUriMatch ||
        !hasCode ||
        !codeVerifierMatch
      ) {
        settings.diag?.emit('TOKEN_EXCHANGE', 'rejected', {
          reason: 'exchange_precheck_failed',
          notExpired,
          redirectUriMatch,
          hasCode,
          codeVerifierMatch,
        });
        throw new Error('OAuth exchange rejected');
      }
      try {
        const tokens = await delegate(input);
        settings.diag?.emit('TOKEN_EXCHANGE', 'ok');
        return tokens;
      } catch (error) {
        settings.diag?.emit('TOKEN_EXCHANGE', 'error', safeErrorInfo(error));
        settings.diag?.setOutcomeCode('auth_unavailable');
        throw error;
      }
    },
  };
}

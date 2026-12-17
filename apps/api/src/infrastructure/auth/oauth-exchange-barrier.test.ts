import { describe, expect, it, vi } from 'vitest';
import { createOAuthExchangeBarrier } from './oauth-exchange-barrier.js';
import type { OAuthStateSnapshot } from './oauth-state-exact-store.js';

const now = 1_800_000_000_000;
const redirectURI = 'https://app.example.test/api/auth/callback/google';
const input = { code: 'synthetic-code', codeVerifier: 'synthetic-verifier', redirectURI };
const snapshot = (): OAuthStateSnapshot => ({
  id: '11111111-1111-4111-8111-111111111111',
  identifier: 'auth-state:state-a',
  value: JSON.stringify({
    oauthState: 'state-a',
    codeVerifier: input.codeVerifier,
    expiresAt: now + 60_000,
  }),
  expiresAt: new Date(now + 60_000),
  createdAt: new Date(now - 1000),
  updatedAt: new Date(now - 1000),
});
const barrier = (clock = () => now) =>
  createOAuthExchangeBarrier({ state: 'state-a', provider: 'google', redirectURI, now: clock });

describe('request-local OAuth exchange barrier', () => {
  it('allows a confirmed exact consumption once and delegates the unchanged exchange input', async () => {
    const gate = barrier();
    const delegate = vi.fn(async () => 'synthetic-result');
    await gate.consume(snapshot(), async () => 'consumed');
    await expect(gate.exchange(input, delegate)).resolves.toBe('synthetic-result');
    await expect(gate.exchange(input, delegate)).rejects.toThrow();
    expect(delegate).toHaveBeenCalledTimes(1);
    expect(delegate).toHaveBeenCalledWith(input);
  });

  it('rejects an absent or rejected confirmation without delegating', async () => {
    const gate = barrier();
    const delegate = vi.fn();
    await expect(gate.exchange(input, delegate)).rejects.toThrow();
    await expect(gate.consume(snapshot(), async () => 'rejected')).rejects.toThrow();
    await expect(gate.exchange(input, delegate)).rejects.toThrow();
    expect(delegate).not.toHaveBeenCalled();
  });

  it('does not confirm when storage fails or its result is uncertain', async () => {
    const gate = barrier();
    const delegate = vi.fn();
    await expect(
      gate.consume(snapshot(), async () => {
        throw new Error('unknown outcome');
      }),
    ).rejects.toThrow();
    await expect(gate.exchange(input, delegate)).rejects.toThrow();
    expect(delegate).not.toHaveBeenCalled();
  });

  it('passes an independent snapshot to the exact storage boundary', async () => {
    const gate = barrier();
    const original = snapshot();
    const expectedDate = original.expiresAt.getTime();
    let unblock: () => void = () => {};
    const wait = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const consume = vi.fn(async (captured: OAuthStateSnapshot) => {
      await wait;
      expect(captured.expiresAt.getTime()).toBe(expectedDate);
      return 'rejected' as const;
    });
    const operation = gate.consume(original, consume);
    original.expiresAt.setTime(0);
    unblock();
    await expect(operation).rejects.toThrow();
  });

  it('does not mix confirmations across requests or states', async () => {
    const first = barrier();
    const second = createOAuthExchangeBarrier({
      state: 'state-b',
      provider: 'google',
      redirectURI,
      now: () => now,
    });
    const delegate = vi.fn(async () => 'ok');
    await first.consume(snapshot(), async () => 'consumed');
    await expect(second.exchange(input, delegate)).rejects.toThrow();
    await expect(second.consume(snapshot(), async () => 'consumed')).rejects.toThrow();
    expect(delegate).not.toHaveBeenCalled();
    await expect(first.exchange(input, delegate)).resolves.toBe('ok');
  });

  it('rejects expiry before or during consumption', async () => {
    let clock = now;
    const expired = snapshot();
    expired.expiresAt = new Date(now - 1);
    await expect(barrier().consume(expired, async () => 'consumed')).rejects.toThrow();
    const gate = barrier(() => clock);
    await expect(
      gate.consume(snapshot(), async () => {
        clock += 60_000;
        return 'consumed';
      }),
    ).rejects.toThrow();
    const delegate = vi.fn();
    await expect(gate.exchange(input, delegate)).rejects.toThrow();
    expect(delegate).not.toHaveBeenCalled();
  });

  it('rejects a different verifier or callback and consumes the confirmation', async () => {
    for (const changed of [
      { ...input, codeVerifier: 'wrong' },
      { ...input, redirectURI: 'https://outside.example.test' },
    ]) {
      const gate = barrier();
      const delegate = vi.fn();
      await gate.consume(snapshot(), async () => 'consumed');
      await expect(gate.exchange(changed, delegate)).rejects.toThrow();
      await expect(gate.exchange(input, delegate)).rejects.toThrow();
      expect(delegate).not.toHaveBeenCalled();
    }
  });
});

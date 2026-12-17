import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';

const stub = vi.hoisted(() => ({
  session: vi.fn(),
}));
vi.mock('better-auth', () => ({ betterAuth: () => ({ api: { getSession: stub.session } }) }));
import { BetterAuthSessionAdapter } from './better-auth.adapter.js';

describe('current identity link status', () => {
  it.each([true, false])('returns the authenticated account Google status: %s', async (linked) => {
    const id = '11111111-1111-4111-8111-111111111111';
    stub.session.mockResolvedValue({
      user: { id, emailVerified: true, email: 'student@unsch.edu.pe', name: 'Estudiante' },
      session: { expiresAt: new Date('2099-01-01T00:00:00.000Z') },
    });
    const query = vi.fn().mockResolvedValue({ rows: [{ role: 'student', googleLinked: linked }] });
    const adapter = new BetterAuthSessionAdapter({ query } as unknown as Pool, {
      origin: 'https://example.test',
      secret: 'x'.repeat(48),
      mail: { sendVerification: async () => {} },
    });
    expect(await adapter.current(new Headers())).toMatchObject({
      userId: id,
      googleLinked: linked,
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('a."providerId" = \'google\''), [
      id,
    ]);
  });
});

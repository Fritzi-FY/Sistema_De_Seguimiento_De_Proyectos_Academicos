import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createApp: vi.fn() }));

vi.mock('pg', () => ({
  Pool: class {
    async end() {}
  },
}));
vi.mock('./better-auth.adapter.js', () => ({
  BetterAuthSessionAdapter: class {
    async ready() {}
    async current() {
      return { userId: 'synthetic-user', role: 'student' };
    }
  },
}));
vi.mock('../http/app.js', () => ({ createApp: mocks.createApp }));

import { sessionFetch } from './session-worker.js';

describe('Worker AI bindings', () => {
  it('passes explicitly configured bindings into authenticated application composition', async () => {
    mocks.createApp.mockReturnValue({ fetch: async () => new Response('ok') });
    const response = await sessionFetch(new Request('https://qa.example.test/api/projects'), {
      AUTH_MODE: 'session',
      AUTH_ORIGIN: 'https://qa.example.test',
      AUTH_SECRET: 'x'.repeat(48),
      HYPERDRIVE: { connectionString: 'postgres://synthetic' },
      OPENROUTER_API_KEY: 'synthetic-key',
      OPENROUTER_MODEL: 'synthetic/model:free',
    });
    expect(response.status).toBe(200);
    expect(mocks.createApp).toHaveBeenCalledWith(
      expect.objectContaining({
        openRouterApiKey: 'synthetic-key',
        openRouterModel: 'synthetic/model:free',
      }),
    );
  });
});

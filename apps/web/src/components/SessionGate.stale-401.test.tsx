import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CurrentUser } from '@is488/shared';
import { SessionGate } from './SessionGate.js';
import { apiFetch } from '../services/api-client.js';
import * as identity from '../services/identity.service.js';

vi.mock('../services/identity.service.js', () => ({
  currentUser: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  requestVerification: vi.fn(),
  confirmVerification: vi.fn(),
  startGoogleLogin: vi.fn(),
  reauthenticateForGoogleLink: vi.fn(),
  startGoogleLink: vi.fn(),
}));
vi.mock('../services/health.service.js', () => ({
  fetchSystemHealth: async () => ({
    status: 'ok',
    version: '1',
    timestamp: '2026-11-01T00:00:00Z',
  }),
}));
vi.mock('../services/project.service.js', () => ({
  fetchProjects: async () => [],
  createProject: vi.fn(),
}));

const sessionA: CurrentUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: 'student',
  name: 'Estudiante A',
  email: 'a@synthetic.example.test',
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
};
const sessionB: CurrentUser = {
  ...sessionA,
  userId: '22222222-2222-4222-8222-222222222222',
  name: 'Estudiante B',
};
const item = {
  id: '33333333-3333-4333-8333-333333333333',
  projectId: '44444444-4444-4444-8444-444444444444',
  reviewId: '55555555-5555-4555-8555-555555555555',
  responseActionId: '66666666-6666-4666-8666-666666666666',
  status: 'APPROVED',
  createdAt: '2026-11-20T12:00:00.000000Z',
};
const okResponse = () =>
  new Response(JSON.stringify({ items: [item], nextCursor: null }), { status: 200 });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('ignores an old 401 after session B replaces session A, including a request without a signal', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockResolvedValueOnce(sessionB)
    .mockResolvedValue(sessionB);
  const oldSummary = deferred<Response>();
  const oldUnsignalled = deferred<Response>();
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(oldSummary.promise)
    .mockReturnValueOnce(oldUnsignalled.promise)
    .mockImplementation(() => Promise.resolve(okResponse()));
  vi.stubGlobal('fetch', fetcher);
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const firstSignal = fetcher.mock.calls[0]![1].signal as AbortSignal;
    const noSignalRequest = apiFetch('/old-request');
    fireEvent(window, new Event('focus'));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante B' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Revisión aprobada')).toBeInTheDocument();
    expect(firstSignal.aborted).toBe(true);
    await act(async () => {
      oldSummary.resolve(new Response(null, { status: 401 }));
      oldUnsignalled.resolve(new Response(null, { status: 401 }));
      await noSignalRequest;
    });
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(3));
    expect(unauthorized).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante B' })).toBeInTheDocument();
    expect(screen.getByText('Revisión aprobada')).toBeInTheDocument();
    expect(fetcher.mock.calls.filter(([url]) => String(url) === '/old-request')).toHaveLength(1);
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('still invalidates the current session on a current 401', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionB)
    .mockResolvedValue(null);
  const pending = deferred<Response>();
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending.promise));
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante B' }),
    ).toBeInTheDocument();
    await act(async () => pending.resolve(new Response(null, { status: 401 })));
    await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(screen.queryByText(/Estudiante B/)).not.toBeInTheDocument();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('handles a current 401 received while revalidating the same session', async () => {
  vi.stubEnv('MODE', 'production');
  const revalidation = deferred<CurrentUser>();
  const verification = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(revalidation.promise)
    .mockReturnValueOnce(verification.promise);
  const protectedResponse = deferred<Response>();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(okResponse())
    .mockReturnValueOnce(protectedResponse.promise);
  vi.stubGlobal('fetch', fetcher);
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Revisión aprobada')).toBeInTheDocument();
    const protectedRequest = apiFetch('/protected-request');
    expect(fetcher).toHaveBeenCalledTimes(2);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante A' })).toBeVisible();
    expect(screen.queryByText(/Comprobando sesión/)).not.toBeInTheDocument();
    await act(async () => {
      protectedResponse.resolve(new Response(null, { status: 401 }));
      await protectedRequest;
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(2);
    await act(async () => revalidation.resolve(sessionA));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(3));
    expect(unauthorized).not.toHaveBeenCalled();
    await act(async () => verification.resolve(null));
    await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).not.toBeInTheDocument();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('keeps the same session when the check started after a 401 confirms it', async () => {
  vi.stubEnv('MODE', 'production');
  const focusCheck = deferred<CurrentUser>();
  const post401Check = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(focusCheck.promise)
    .mockReturnValueOnce(post401Check.promise);
  const request = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(okResponse()).mockReturnValueOnce(request.promise),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const protectedRequest = apiFetch('/protected-request');
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    await act(async () => {
      request.resolve(new Response(null, { status: 401 }));
      expect((await protectedRequest).status).toBe(401);
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(2);
    await act(async () => focusCheck.resolve(sessionA));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(3));
    expect(unauthorized).not.toHaveBeenCalled();
    await act(async () => post401Check.resolve(sessionA));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeVisible();
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('coalesces concurrent 401s and verifies again when another arrives during the check', async () => {
  vi.stubEnv('MODE', 'production');
  const check1 = deferred<CurrentUser | null>();
  const check2 = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(check1.promise)
    .mockReturnValueOnce(check2.promise);
  const first = deferred<Response>();
  const second = deferred<Response>();
  const third = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(okResponse())
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const requests = [apiFetch('/first'), apiFetch('/second'), apiFetch('/third')];
    await act(async () => {
      first.resolve(new Response(null, { status: 401 }));
      second.resolve(new Response(null, { status: 401 }));
      await Promise.all(requests.slice(0, 2));
    });
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    await act(async () => {
      third.resolve(new Response(null, { status: 401 }));
      await requests[2];
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(2);
    await act(async () => check1.resolve(null));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(3));
    expect(unauthorized).not.toHaveBeenCalled();
    await act(async () => check2.resolve(null));
    await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not check or emit an event for an aborted protected request', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser).mockReset().mockResolvedValue(sessionA);
  const response = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(okResponse()).mockReturnValueOnce(response.promise),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const controller = new AbortController();
    const request = apiFetch('/aborted', { signal: controller.signal });
    controller.abort();
    await act(async () => {
      response.resolve(new Response(null, { status: 401 }));
      expect((await request).status).toBe(401);
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(1);
    expect(unauthorized).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante A' })).toBeVisible();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not let a 401 from a previous session close a new session of the same user', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser).mockReset().mockResolvedValue(sessionA);
  vi.mocked(identity.logout).mockReset().mockResolvedValue();
  vi.mocked(identity.login).mockReset().mockResolvedValue();
  const oldResponse = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/old-session' ? oldResponse.promise : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const oldRequest = apiFetch('/old-session');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    fireEvent.change(await screen.findByLabelText('Correo'), { target: { value: sessionA.email } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
    await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' });
    await act(async () => {
      oldResponse.resolve(new Response(null, { status: 401 }));
      expect((await oldRequest).status).toBe(401);
    });
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(3));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeVisible();
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it.each(['network', 'server', 'invalid data'] as const)(
  'makes a %s error during the posterior identity check recoverable',
  async (failure) => {
    vi.stubEnv('MODE', 'production');
    const realIdentity = await vi.importActual<typeof identity>('../services/identity.service.js');
    vi.mocked(identity.currentUser).mockReset().mockImplementation(realIdentity.currentUser);
    let checks = 0;
    const fetcher = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') {
        checks++;
        if (checks === 2) {
          if (failure === 'network') return Promise.reject(new TypeError('network'));
          if (failure === 'server') return Promise.resolve(new Response(null, { status: 503 }));
          return Promise.resolve(
            new Response(JSON.stringify({ userId: 'invalid' }), { status: 200 }),
          );
        }
        return Promise.resolve(new Response(JSON.stringify(sessionA), { status: 200 }));
      }
      if (String(input) === '/protected-request') {
        return Promise.resolve(new Response(null, { status: 401 }));
      }
      return Promise.resolve(okResponse());
    });
    vi.stubGlobal('fetch', fetcher);
    const unauthorized = vi.fn();
    window.addEventListener('identity:unauthorized', unauthorized);
    try {
      render(<SessionGate />);
      await screen.findByText('Revisión aprobada');
      await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
      expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar');
      expect(
        screen.queryByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
      ).not.toBeInTheDocument();
      expect(unauthorized).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(
        await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
      ).toBeVisible();
      expect(checks).toBe(3);
      expect(unauthorized).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('identity:unauthorized', unauthorized);
    }
  },
);

it('makes a timed out check recoverable and ignores its late result', async () => {
  vi.stubEnv('MODE', 'production');
  const expiredCheck = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(expiredCheck.promise)
    .mockResolvedValue(sessionA);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
    expect(identity.currentUser).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTime(10_000));
    vi.useRealTimers();
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar');
    expect(unauthorized).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeVisible();
    await act(async () => expiredCheck.resolve(null));
    expect(unauthorized).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante A' })).toBeVisible();
  } finally {
    vi.useRealTimers();
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not retry the dashboard summary after its 401 and a successful identity check', async () => {
  vi.stubEnv('MODE', 'production');
  const check = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(check.promise);
  const summary = deferred<Response>();
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(summary.promise)
    .mockImplementation(() => Promise.resolve(okResponse()));
  vi.stubGlobal('fetch', fetcher);
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(String(fetcher.mock.calls[0]![0])).toContain('/api/review-notifications?');
    await act(async () => summary.resolve(new Response(null, { status: 401 })));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    await act(async () => check.resolve(sessionA));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeVisible();
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).includes('/api/review-notifications?')),
    ).toHaveLength(1);
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('emits unauthorized when a retry after an uncertain check confirms a 401', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(null);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar');
    expect(unauthorized).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not apply an earlier pending identity check after a new login', async () => {
  vi.stubEnv('MODE', 'production');
  const oldCheck = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(oldCheck.promise)
    .mockResolvedValue(sessionB);
  vi.mocked(identity.login).mockReset().mockResolvedValue();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(okResponse()),
    ),
  );
  render(<SessionGate />);
  await screen.findByText('Revisión aprobada');
  await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
  await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
  act(() => window.dispatchEvent(new Event('identity:unauthorized')));
  fireEvent.change(await screen.findByLabelText('Correo'), { target: { value: sessionB.email } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
  expect(await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante B' })).toBeVisible();
  await act(async () => oldCheck.resolve(null));
  expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante B' })).toBeVisible();
});

it('does not apply a check after the session gate unmounts', async () => {
  vi.stubEnv('MODE', 'production');
  const check = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(check.promise);
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    const { unmount } = render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    unmount();
    await act(async () => check.resolve(null));
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not emit unauthorized twice when another old 401 arrives after closure', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockResolvedValue(null);
  const first = deferred<Response>();
  const late = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(okResponse())
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(late.promise),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const firstRequest = apiFetch('/first');
    const lateRequest = apiFetch('/late');
    await act(async () => {
      first.resolve(new Response(null, { status: 401 }));
      await firstRequest;
    });
    await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    await act(async () => {
      late.resolve(new Response(null, { status: 401 }));
      await lateRequest;
    });
    expect(unauthorized).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('does not restore a session from a check completed after logout', async () => {
  vi.stubEnv('MODE', 'production');
  const check = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(check.promise);
  vi.mocked(identity.logout).mockReset().mockResolvedValue();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? Promise.resolve(new Response(null, { status: 401 }))
        : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const logoutButton = screen.getByRole('button', { name: 'Cerrar sesión' });
    await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
    await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
    fireEvent.click(logoutButton);
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    await act(async () => check.resolve(sessionA));
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('aborts a timed-out identity fetch and ignores a late response after retry', async () => {
  vi.stubEnv('MODE', 'production');
  const realIdentity = await vi.importActual<typeof identity>('../services/identity.service.js');
  vi.mocked(identity.currentUser).mockReset().mockImplementation(realIdentity.currentUser);
  const oldCheck = deferred<Response>();
  let checks = 0;
  const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    void init;
    if (String(input) === '/api/auth/me') {
      checks++;
      if (checks === 2) return oldCheck.promise;
      return Promise.resolve(new Response(JSON.stringify(sessionA), { status: 200 }));
    }
    if (String(input) === '/protected-request')
      return Promise.resolve(new Response(null, { status: 401 }));
    return Promise.resolve(okResponse());
  });
  vi.stubGlobal('fetch', fetcher);
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    await act(async () => expect((await apiFetch('/protected-request')).status).toBe(401));
    expect(checks).toBe(2);
    const checkCalls = fetcher.mock.calls.filter(([url]) => String(url) === '/api/auth/me');
    const oldSignal = checkCalls[1]![1]?.signal as AbortSignal;
    expect(oldSignal).toBeInstanceOf(AbortSignal);
    expect(oldSignal.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(oldSignal.aborted).toBe(true);
    vi.useRealTimers();
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(
      await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
    ).toBeVisible();
    const retryCalls = fetcher.mock.calls.filter(([url]) => String(url) === '/api/auth/me');
    expect(retryCalls).toHaveLength(3);
    expect(retryCalls[2]![1]?.signal).not.toBe(oldSignal);
    await act(async () => oldCheck.resolve(new Response(null, { status: 401 })));
    expect(unauthorized).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Bienvenido/a, Estudiante A' })).toBeVisible();
  } finally {
    vi.useRealTimers();
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it.each(['logout', 'unmount'] as const)(
  'aborts the in-flight identity fetch on %s and ignores its late response',
  async (action) => {
    vi.stubEnv('MODE', 'production');
    const realIdentity = await vi.importActual<typeof identity>('../services/identity.service.js');
    vi.mocked(identity.currentUser).mockReset().mockImplementation(realIdentity.currentUser);
    vi.mocked(identity.logout).mockReset().mockResolvedValue();
    const oldCheck = deferred<Response>();
    let checks = 0;
    const fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      void init;
      if (String(input) === '/api/auth/me') {
        checks++;
        return checks === 1
          ? Promise.resolve(new Response(JSON.stringify(sessionA), { status: 200 }))
          : oldCheck.promise;
      }
      return Promise.resolve(okResponse());
    });
    vi.stubGlobal('fetch', fetcher);
    const unauthorized = vi.fn();
    window.addEventListener('identity:unauthorized', unauthorized);
    try {
      const { unmount } = render(<SessionGate />);
      await screen.findByText('Revisión aprobada');
      const logoutButton = screen.getByRole('button', { name: 'Cerrar sesión' });
      fireEvent(window, new Event('focus'));
      await waitFor(() => expect(checks).toBe(2));
      const checkCalls = fetcher.mock.calls.filter(([url]) => String(url) === '/api/auth/me');
      const signal = checkCalls[1]![1]?.signal as AbortSignal;
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal.aborted).toBe(false);
      if (action === 'logout') fireEvent.click(logoutButton);
      else unmount();
      expect(signal.aborted).toBe(true);
      if (action === 'logout') {
        expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
      }
      await act(async () =>
        oldCheck.resolve(new Response(JSON.stringify(sessionA), { status: 200 })),
      );
      expect(unauthorized).not.toHaveBeenCalled();
      if (action === 'logout') {
        expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
        expect(
          screen.queryByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
        ).not.toBeInTheDocument();
      }
    } finally {
      window.removeEventListener('identity:unauthorized', unauthorized);
    }
  },
);

it('ignores focus and a late protected 401 while a visible logout is in progress', async () => {
  vi.stubEnv('MODE', 'production');
  vi.mocked(identity.currentUser).mockReset().mockResolvedValue(sessionA);
  const logoutResponse = deferred<void>();
  vi.mocked(identity.logout).mockReset().mockReturnValue(logoutResponse.promise);
  const oldRequestResponse = deferred<Response>();
  const laterResponse = deferred<Response>();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input) === '/protected-request'
        ? oldRequestResponse.promise
        : String(input) === '/later-request'
          ? laterResponse.promise
          : Promise.resolve(okResponse()),
    ),
  );
  const unauthorized = vi.fn();
  window.addEventListener('identity:unauthorized', unauthorized);
  try {
    render(<SessionGate />);
    await screen.findByText('Revisión aprobada');
    const oldRequest = apiFetch('/protected-request');
    const laterRequest = apiFetch('/later-request');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(identity.logout).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event('focus'));
    await act(async () => {
      oldRequestResponse.resolve(new Response(null, { status: 401 }));
      expect((await oldRequest).status).toBe(401);
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(1);
    await act(async () => logoutResponse.resolve());
    expect(await screen.findByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
    await act(async () => {
      laterResponse.resolve(new Response(null, { status: 401 }));
      expect((await laterRequest).status).toBe(401);
    });
    expect(screen.queryByText(/Comprobando sesión/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    expect(identity.currentUser).toHaveBeenCalledTimes(1);
    expect(unauthorized).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('identity:unauthorized', unauthorized);
  }
});

it('offers a recovery path after logout fails with an invalidated check pending', async () => {
  vi.stubEnv('MODE', 'production');
  const oldCheck = deferred<CurrentUser | null>();
  vi.mocked(identity.currentUser)
    .mockReset()
    .mockResolvedValueOnce(sessionA)
    .mockReturnValueOnce(oldCheck.promise)
    .mockResolvedValue(sessionA);
  vi.mocked(identity.logout).mockReset().mockRejectedValue(new Error('Cierre no confirmado.'));
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() => Promise.resolve(okResponse())),
  );
  render(<SessionGate />);
  await screen.findByText('Revisión aprobada');
  const logoutButton = screen.getByRole('button', { name: 'Cerrar sesión' });
  fireEvent(window, new Event('focus'));
  await waitFor(() => expect(identity.currentUser).toHaveBeenCalledTimes(2));
  fireEvent.click(logoutButton);
  expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeVisible();
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Cierre no confirmado.');
  expect(
    screen.queryByRole('heading', { name: 'Bienvenido/a, Estudiante A' }),
  ).not.toBeInTheDocument();
  await act(async () => oldCheck.resolve(null));
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('heading', { name: 'Bienvenido/a, Estudiante A' })).toBeVisible();
});

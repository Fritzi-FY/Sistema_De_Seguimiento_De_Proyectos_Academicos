import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SessionGate } from './SessionGate.js';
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
vi.mock('./AppShell.js', () => ({
  AppShell: ({
    user,
    onSignOut,
    onOpenGoogleLink,
    signingOut,
    signOutError,
  }: {
    user: { userId: string };
    onSignOut?: () => void;
    onOpenGoogleLink?: () => void;
    signingOut?: boolean;
    signOutError?: string;
  }) => (
    <main>
      Private {user.userId}
      {onOpenGoogleLink && (
        <button type="button" data-testid="open-google-link" onClick={onOpenGoogleLink}>
          Vincular Google institucional
        </button>
      )}
      {onSignOut && (
        <button type="button" disabled={signingOut} onClick={onSignOut}>
          Cerrar sesión
        </button>
      )}
      {signOutError && <p role="alert">{signOutError}</p>}
    </main>
  ),
}));
const user = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: 'student' as const,
  email: 's@synthetic.example.test',
  name: 'Synthetic',
  expiresAt: new Date(Date.now() + 28800000).toISOString(),
};
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  vi.useRealTimers();
});
describe('session gate', () => {
  it('withholds private content until server identity is confirmed and rehydrates on reload', async () => {
    let resolve!: (value: typeof user) => void;
    vi.mocked(identity.currentUser).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<SessionGate />);
    expect(screen.queryByText(/Private/)).not.toBeInTheDocument();
    await act(async () => {
      resolve(user);
    });
    expect(screen.getByText(/Private/)).toBeInTheDocument();
  });
  it('keeps the authenticated UI and reports uncertain logout on transport failure', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(user);
    vi.mocked(identity.logout).mockRejectedValue(new Error('Cierre no confirmado.'));
    render(<SessionGate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cierre no confirmado');
    expect(screen.getByText(/Private/)).toBeInTheDocument();
    expect(identity.logout).toHaveBeenCalledTimes(1);
  });
  it('clears private state after confirmed logout or API rejection', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(user);
    vi.mocked(identity.logout).mockResolvedValue();
    render(<SessionGate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(screen.queryByText(/Private/)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeInTheDocument();
  });
  it('expires locally at the server absolute deadline', async () => {
    vi.useFakeTimers();
    vi.mocked(identity.currentUser).mockResolvedValue({
      ...user,
      expiresAt: new Date(Date.now() + 1000).toISOString(),
    });
    await act(async () => {
      render(<SessionGate />);
    });
    expect(screen.getByText(/Private/)).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(1001);
    });
    expect(screen.queryByText(/Private/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('expiró');
  });
  it('treats network failure as unconfirmed identity and never renders private content', async () => {
    vi.mocked(identity.currentUser).mockRejectedValue(new Error('network'));
    render(<SessionGate />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar');
    expect(screen.queryByText(/Private/)).not.toBeInTheDocument();
  });
  it('diferencia visual y semánticamente mensajes informativos y de éxito frente a errores', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(null);
    vi.mocked(identity.requestVerification).mockResolvedValue();
    vi.mocked(identity.confirmVerification).mockResolvedValue();

    const { unmount } = render(<SessionGate />);
    const emailInput = await screen.findByLabelText('Correo');
    fireEvent.change(emailInput, { target: { value: 'student@unsch.edu.pe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Solicitar verificación de correo' }));

    const infoNotice = await screen.findByTestId('session-notice-info');
    expect(infoNotice).toHaveAttribute('role', 'status');
    expect(infoNotice).toHaveTextContent('recibirás instrucciones de verificación');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();

    window.history.replaceState(null, '', '/verify-email?token=valid-token');
    render(<SessionGate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar correo' }));

    const successNotice = await screen.findByTestId('session-notice-success');
    expect(successNotice).toHaveAttribute('role', 'status');
    expect(successNotice).toHaveTextContent('Correo verificado');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('shows institutional Google login button and handles unavailable provider cleanly', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(null);
    vi.mocked(identity.startGoogleLogin).mockRejectedValue(
      new Error('El acceso con Google institucional no está disponible en este momento.'),
    );
    render(<SessionGate />);
    const googleBtn = await screen.findByTestId('google-login');
    expect(googleBtn).toHaveTextContent('Continuar con Google institucional');
    fireEvent.click(googleBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('no está disponible');
  });
  it('supports profile Google linking via password reauthentication without altering session', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(user);
    vi.mocked(identity.reauthenticateForGoogleLink).mockRejectedValue(
      new Error('No se pudo verificar la contraseña actual.'),
    );
    render(<SessionGate />);
    fireEvent.click(await screen.findByTestId('open-google-link'));
    const input = screen.getByLabelText(/Confirma tu contraseña actual/i);
    fireEvent.change(input, { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: /Verificar y continuar con Google/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo verificar la contraseña actual.',
    );
    expect(identity.reauthenticateForGoogleLink).toHaveBeenCalledWith('wrong-password');
    expect(identity.startGoogleLink).not.toHaveBeenCalled();
  });
  it('preserves login credentials across focus, blur, visibilitychange and background session checks', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(null);
    render(<SessionGate />);
    const emailInput = (await screen.findByLabelText(/Correo/i)) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/Contraseña/i) as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'student@unsch.edu.pe' } });
    fireEvent.change(passwordInput, { target: { value: 'SecretPass123!' } });

    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });

    expect((screen.getByLabelText(/Correo/i) as HTMLInputElement).value).toBe(
      'student@unsch.edu.pe',
    );
    expect((screen.getByLabelText(/Contraseña/i) as HTMLInputElement).value).toBe('SecretPass123!');
    expect(screen.queryByText(/Comprobando sesión/)).not.toBeInTheDocument();
  });
  it('preserves D08 reauthentication password across window focus checks while keeping session intact', async () => {
    vi.mocked(identity.currentUser).mockResolvedValue(user);
    render(<SessionGate />);
    fireEvent.click(await screen.findByTestId('open-google-link'));
    const reauthInput = screen.getByLabelText(/Confirma tu contraseña actual/i) as HTMLInputElement;
    fireEvent.change(reauthInput, { target: { value: 'MyCurrentPass123!' } });

    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });

    expect(
      (screen.getByLabelText(/Confirma tu contraseña actual/i) as HTMLInputElement).value,
    ).toBe('MyCurrentPass123!');
    expect(screen.getByText(/Private/)).toBeVisible();
  });
  it('keeps an authenticated form visible during coalesced focus and visibility checks and removes it on revocation', async () => {
    let resolve!: (value: typeof user | null) => void;
    vi.mocked(identity.currentUser)
      .mockResolvedValueOnce(user)
      .mockReturnValueOnce(new Promise((done) => (resolve = done)));
    render(<SessionGate />);
    fireEvent.click(await screen.findByTestId('open-google-link'));
    const password = screen.getByLabelText(/Confirma tu contraseña actual/i);
    fireEvent.change(password, { target: { value: 'retained-value' } });

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(identity.currentUser).toHaveBeenCalledTimes(2);
    expect(password).toBeVisible();
    expect(password).toHaveValue('retained-value');
    expect(screen.getByText(/Private/)).toBeVisible();
    expect(screen.queryByText(/Comprobando sesión/)).not.toBeInTheDocument();

    await act(async () => resolve(null));
    expect(screen.queryByText(/Private/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  });
  it.each([
    ['institutional_access_denied', 'No fue posible iniciar sesión con esa cuenta institucional'],
    ['oauth_state_invalid', 'expiró o ya fue utilizada'],
    ['auth_unavailable', 'no está disponible en este momento'],
    ['oauth_cancelled', 'Se canceló el inicio de sesión con Google'],
    ['unexpected_code', 'No se pudo completar el acceso institucional'],
  ])(
    'renders safe Spanish message for closed auth_error=%s and clears URL without JSON (G14)',
    async (code, expectedText) => {
      window.history.replaceState(null, '', `/?auth_error=${code}`);
      vi.mocked(identity.currentUser).mockResolvedValue(null);
      render(<SessionGate />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(expectedText);
      expect(alert.textContent).not.toMatch(/trace|correlationId|errorName|sqlState|\{/i);
      expect(window.location.search).toBe('');
      expect(screen.getByTestId('google-login')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    },
  );
});

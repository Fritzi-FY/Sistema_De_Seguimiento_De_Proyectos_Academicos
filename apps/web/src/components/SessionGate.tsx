import React, { useEffect, useState, useRef } from 'react';
import type { CurrentUser } from '@is488/shared';
import {
  currentUser,
  login,
  logout,
  requestVerification,
  confirmVerification,
  startGoogleLogin,
  reauthenticateForGoogleLink,
  startGoogleLink,
} from '../services/identity.service.js';
import { CheckCircle2, GraduationCap, Info } from 'lucide-react';
import { AppShell } from './AppShell.js';
import { ThemeToggle } from './ThemeToggle.js';
import { Button, Card, CardContent, ErrorBanner, Input } from './ui/index.js';

const SESSION_CHECK_TIMEOUT_MS = 10_000;

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  institutional_access_denied:
    'No fue posible iniciar sesión con esa cuenta institucional. Verifica que uses tu correo autorizado @unsch.edu.pe o consulta con el administrador.',
  oauth_state_invalid:
    'La solicitud de acceso con Google expiró o ya fue utilizada. Intenta nuevamente.',
  auth_unavailable:
    'El acceso con Google institucional no está disponible en este momento. Intenta nuevamente más tarde.',
  oauth_cancelled: 'Se canceló el inicio de sesión con Google.',
};

function consumeAuthErrorFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('auth_error');
  if (!code) return '';
  params.delete('auth_error');
  const rest = params.toString();
  const nextUrl = `${window.location.pathname}${rest ? `?${rest}` : ''}`;
  window.history.replaceState(null, '', nextUrl);
  return AUTH_ERROR_MESSAGES[code] ?? 'No se pudo completar el acceso institucional.';
}

type SessionNotice = {
  tone: 'error' | 'success' | 'info';
  text: string;
};

type SessionCheckResult =
  | { type: 'success'; user: Awaited<ReturnType<typeof currentUser>> }
  | { type: 'error' }
  | { type: 'cancelled' };

function readSession(job: { cancel: () => void }): Promise<SessionCheckResult> {
  const controller = new AbortController();
  return new Promise((resolve) => {
    let finished = false;
    const finish = (result: SessionCheckResult) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => {
      finish({ type: 'error' });
      controller.abort();
    }, SESSION_CHECK_TIMEOUT_MS);
    job.cancel = () => {
      finish({ type: 'cancelled' });
      controller.abort();
    };
    void currentUser(controller.signal).then(
      (next) => finish({ type: 'success', user: next }),
      () => finish({ type: 'error' }),
    );
  });
}

export function SessionGate() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  const [verificationError, setVerificationError] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const userRef = useRef<CurrentUser | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const transitioning = useRef(false);
  const activeCheck = useRef<{ cancel: () => void } | null>(null);
  const pendingCheck = useRef(false);
  const pendingUnauthorized = useRef(false);
  const pendingBackground = useRef(true);
  const preserveMessageRef = useRef('');
  const unresolvedUnauthorized = useRef(false);
  const checkScheduled = useRef(false);

  function invalidateChecks() {
    generation.current++;
    activeCheck.current?.cancel();
    activeCheck.current = null;
    pendingCheck.current = false;
    pendingUnauthorized.current = false;
    pendingBackground.current = true;
    unresolvedUnauthorized.current = false;
  }

  function requestCheck(
    unauthorized = false,
    options?: { background?: boolean; preserveMessage?: string },
  ) {
    if (options?.preserveMessage !== undefined) {
      preserveMessageRef.current = options.preserveMessage;
    }
    unresolvedUnauthorized.current ||= unauthorized;
    if (!pendingCheck.current) {
      pendingBackground.current = options?.background === true;
    } else if (!options?.background) {
      pendingBackground.current = false;
    }
    pendingCheck.current = true;
    pendingUnauthorized.current ||= unresolvedUnauthorized.current;
    if (activeCheck.current || transitioning.current || checkScheduled.current) return;
    checkScheduled.current = true;
    queueMicrotask(() => {
      checkScheduled.current = false;
      if (!mounted.current || transitioning.current || activeCheck.current || !pendingCheck.current)
        return;
      void check();
    });
  }

  async function check() {
    const version = generation.current;
    const job = { cancel: () => {} };
    activeCheck.current = job;
    const initialBackground = pendingBackground.current;
    if (!initialBackground) {
      setLoading(true);
      setVerificationError(false);
    }
    while (mounted.current && version === generation.current && pendingCheck.current) {
      const unauthorized = pendingUnauthorized.current;
      const background = pendingBackground.current;
      pendingCheck.current = false;
      pendingUnauthorized.current = false;
      pendingBackground.current = true;
      const result = await readSession(job);
      if (!mounted.current || version !== generation.current || result.type === 'cancelled') return;
      if (pendingCheck.current) {
        pendingUnauthorized.current ||= unauthorized;
        if (!pendingBackground.current) {
          setLoading(true);
          setVerificationError(false);
        }
        continue;
      }
      activeCheck.current = null;
      if (!background) setLoading(false);
      if (result.type === 'error') {
        if (!background) {
          setVerificationError(true);
          setNotice({ tone: 'error', text: 'No se pudo comprobar la sesión.' });
        }
      } else if (!result.user && unauthorized) {
        unresolvedUnauthorized.current = false;
        if (userRef.current) window.dispatchEvent(new Event('identity:unauthorized'));
      } else {
        unresolvedUnauthorized.current = false;
        userRef.current = result.user;
        setUser(result.user);
        if (!result.user) {
          setLinkOpen(false);
          setLinkPassword('');
        }
        const preserved = preserveMessageRef.current;
        preserveMessageRef.current = '';
        if (result.user || !background) {
          setNotice(preserved && !result.user ? { tone: 'error', text: preserved } : null);
        }
      }
      return;
    }
    if (activeCheck.current === job) activeCheck.current = null;
  }

  useEffect(() => {
    mounted.current = true;
    const initialAuthError = consumeAuthErrorFromUrl();
    if (initialAuthError) setNotice({ tone: 'error', text: initialAuthError });
    requestCheck(false, { preserveMessage: initialAuthError });
    const denied = () => {
      invalidateChecks();
      transitioning.current = false;
      setBusy(false);
      setLoading(false);
      setVerificationError(false);
      userRef.current = null;
      setUser(null);
      setPassword('');
      setLinkOpen(false);
      setLinkPassword('');
      setNotice({ tone: 'error', text: 'La sesión terminó. Vuelve a iniciar sesión.' });
    };
    const verifyUnauthorized = () => {
      if (!transitioning.current && userRef.current) requestCheck(true);
    };
    window.addEventListener('identity:unauthorized', denied);
    window.addEventListener('identity:verify-unauthorized', verifyUnauthorized);
    const revalidateInBackground = () => {
      if (!transitioning.current && !activeCheck.current && !pendingCheck.current) {
        requestCheck(false, { background: true });
      }
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') revalidateInBackground();
    };
    window.addEventListener('focus', revalidateInBackground);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      invalidateChecks();
      window.removeEventListener('identity:unauthorized', denied);
      window.removeEventListener('identity:verify-unauthorized', verifyUnauthorized);
      window.removeEventListener('focus', revalidateInBackground);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(
      () => {
        invalidateChecks();
        transitioning.current = false;
        setBusy(false);
        setLoading(false);
        setVerificationError(false);
        userRef.current = null;
        setUser(null);
        setPassword('');
        setLinkOpen(false);
        setLinkPassword('');
        setNotice({ tone: 'error', text: 'La sesión expiró. Vuelve a iniciar sesión.' });
      },
      Math.max(0, Date.parse(user.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [user]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedEmail = email;
    const submittedPassword = password;
    invalidateChecks();
    const version = generation.current;
    transitioning.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await login({ email: submittedEmail, password: submittedPassword });
      if (!mounted.current || version !== generation.current) return;
      const job = { cancel: () => {} };
      activeCheck.current = job;
      const result = await readSession(job);
      if (!mounted.current || version !== generation.current) return;
      if (activeCheck.current === job) activeCheck.current = null;
      if (result.type !== 'success') throw new Error('No se pudo confirmar la sesión.');
      const next = result.user;
      if (!next) throw new Error('No se pudo confirmar la sesión.');
      setPassword('');
      setLinkOpen(false);
      setLinkPassword('');
      userRef.current = next;
      setUser(next);
      window.history.replaceState(null, '', '/app');
    } catch (error) {
      if (!mounted.current || version !== generation.current) return;
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'No se pudo iniciar sesión.',
      });
    } finally {
      if (mounted.current && version === generation.current) {
        transitioning.current = false;
        setBusy(false);
        if (pendingCheck.current) requestCheck();
      }
    }
  }

  async function signOut() {
    const needsRevalidation = Boolean(activeCheck.current || loading || verificationError);
    const hadUnauthorized = unresolvedUnauthorized.current;
    invalidateChecks();
    const version = generation.current;
    transitioning.current = true;
    setBusy(true);
    setLoading(false);
    try {
      await logout();
      if (!mounted.current || version !== generation.current) return;
      userRef.current = null;
      setUser(null);
      setPassword('');
      setLinkOpen(false);
      setLinkPassword('');
      setVerificationError(false);
      setNotice({ tone: 'info', text: 'Sesión cerrada.' });
      window.history.replaceState(null, '', '/');
    } catch (error) {
      if (!mounted.current || version !== generation.current) return;
      if (needsRevalidation) {
        unresolvedUnauthorized.current = hadUnauthorized;
        setVerificationError(true);
      }
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Cierre no confirmado.',
      });
    } finally {
      if (mounted.current && version === generation.current) {
        transitioning.current = false;
        setBusy(false);
        pendingCheck.current = false;
        pendingUnauthorized.current = false;
      }
    }
  }

  async function handleGoogleLogin() {
    setBusy(true);
    setNotice(null);
    try {
      const url = await startGoogleLogin();
      window.location.assign(url);
    } catch (error) {
      setNotice({
        tone: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'El acceso con Google institucional no está disponible.',
      });
      setBusy(false);
    }
  }

  async function handleGoogleLinkSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentPassword = linkPassword;
    setLinkPassword('');
    setBusy(true);
    setNotice(null);
    try {
      const intentId = await reauthenticateForGoogleLink(currentPassword);
      const url = await startGoogleLink(intentId);
      window.location.assign(url);
    } catch (error) {
      setNotice({
        tone: 'error',
        text:
          error instanceof Error ? error.message : 'No se pudo iniciar la vinculación con Google.',
      });
      setBusy(false);
    }
  }

  if (loading && !user)
    return (
      <main
        className="flex min-h-screen items-center justify-center bg-canvas p-8 text-sm text-foreground-secondary"
        role="status"
      >
        Comprobando sesión…
      </main>
    );

  if (user)
    return (
      <>
        {loading && (
          <p role="status" className="bg-surface px-4 py-2 text-xs text-foreground-secondary">
            Comprobando sesión...
          </p>
        )}
        {verificationError && (
          <div className="bg-surface p-4">
            <ErrorBanner
              title="Acceso"
              message={notice?.text ?? 'No se pudo comprobar la sesión.'}
            />
            <Button variant="outline" onClick={() => requestCheck()}>
              Reintentar
            </Button>
          </div>
        )}
        <div hidden={loading || verificationError}>
          {linkOpen && (
            <div className="border-b border-border bg-surface/95 px-4 py-3 sm:px-6 lg:px-8">
              <form
                aria-label="Reautenticación para vincular Google institucional"
                onSubmit={(event) => void handleGoogleLinkSubmit(event)}
                className="mx-auto flex max-w-4xl flex-wrap items-end gap-3 rounded-xl border border-border bg-surface-elevated p-4 shadow-sm"
              >
                <label className="min-w-[240px] flex-1 space-y-1 text-sm font-medium text-foreground">
                  <span>Confirma tu contraseña actual para vincular tu cuenta @unsch.edu.pe</span>
                  <Input
                    name="reauthPassword"
                    type="password"
                    autoComplete="current-password"
                    value={linkPassword}
                    onChange={(e) => setLinkPassword(e.target.value)}
                    maxLength={256}
                    required
                  />
                </label>
                <Button disabled={busy || !linkPassword} type="submit">
                  {busy ? 'Verificando…' : 'Verificar y continuar con Google'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setLinkOpen(false);
                    setLinkPassword('');
                  }}
                >
                  Cancelar
                </Button>
                {notice?.tone === 'error' && (
                  <div className="w-full">
                    <ErrorBanner title="Vinculación" message={notice.text} />
                  </div>
                )}
              </form>
            </div>
          )}
          <AppShell
            key={`${user.userId}/${user.role}`}
            user={user}
            sessionSuspended={loading || busy || verificationError}
            onOpenGoogleLink={() => {
              setLinkOpen((prev) => !prev);
              setLinkPassword('');
              setNotice(null);
            }}
            onSignOut={() => void signOut()}
            signingOut={busy}
            signOutError={!linkOpen && notice?.tone === 'error' ? notice.text : undefined}
          />
        </div>
      </>
    );

  const token =
    window.location.pathname === '/verify-email'
      ? new URLSearchParams(window.location.search).get('token')
      : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-foreground">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-5 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-unsch-garnet text-white shadow-sm">
                <GraduationCap className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-foreground">Acceso a proyectos académicos</h1>
                <p className="text-xs text-foreground-muted">UNSCH · IS488</p>
              </div>
            </div>
            <ThemeToggle />
          </div>
          <p className="text-xs text-foreground-secondary">
            Solo cuentas autorizadas. La sesión dura como máximo 8 horas.
          </p>
          {token ? (
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void confirmVerification(token)
                  .then(() => {
                    window.history.replaceState(null, '', '/');
                    setNotice({
                      tone: 'success',
                      text: 'Correo verificado. Ya puedes iniciar sesión.',
                    });
                  })
                  .catch(() =>
                    setNotice({ tone: 'error', text: 'Verificación no válida o expirada.' }),
                  )
                  .finally(() => setBusy(false));
              }}
            >
              Confirmar correo
            </Button>
          ) : (
            <div className="space-y-5">
              <section className="space-y-2 rounded-xl border border-border bg-surface-elevated p-4">
                <Button
                  type="button"
                  disabled={busy}
                  data-testid="google-login"
                  onClick={() => void handleGoogleLogin()}
                  className="w-full font-medium"
                >
                  Continuar con Google institucional
                </Button>
                <p className="text-xs text-foreground-secondary">
                  Opción principal para cuentas institucionales @unsch.edu.pe autorizadas, sin
                  necesidad de contraseña previa.
                </p>
              </section>
              <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-foreground-muted">
                <span className="h-px flex-1 bg-border" />
                <span>O ingresa con correo y contraseña</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <form onSubmit={(event) => void submit(event)} className="space-y-4">
                <label className="block space-y-1 text-sm font-medium text-foreground">
                  <span>Correo</span>
                  <Input
                    name="email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1 text-sm font-medium text-foreground">
                  <span>Contraseña</span>
                  <Input
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    maxLength={256}
                    required
                  />
                </label>
                <Button variant="outline" disabled={busy} type="submit" className="w-full">
                  {busy ? 'Comprobando…' : 'Iniciar sesión'}
                </Button>
                <button
                  className="block text-xs font-medium text-primary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  type="button"
                  disabled={busy}
                  onClick={(event) => {
                    const form = event.currentTarget.form;
                    const emailInput = form?.querySelector<HTMLInputElement>('[name=email]');
                    if (!emailInput?.reportValidity()) return;
                    setBusy(true);
                    void requestVerification(emailInput.value)
                      .then(() =>
                        setNotice({
                          tone: 'info',
                          text: 'Si tu cuenta está habilitada, recibirás instrucciones de verificación.',
                        }),
                      )
                      .catch(() =>
                        setNotice({
                          tone: 'error',
                          text: 'No se pudo solicitar la verificación.',
                        }),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  Solicitar verificación de correo
                </button>
              </form>
            </div>
          )}
          {notice?.tone === 'error' && <ErrorBanner title="Acceso" message={notice.text} />}
          {notice?.tone === 'success' && (
            <div
              role="status"
              aria-live="polite"
              data-testid="session-notice-success"
              className="flex items-start gap-2.5 rounded-xl border border-status-success/30 bg-status-success-bg p-3 text-xs text-foreground"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-status-success"
                aria-hidden="true"
              />
              <span className="font-medium text-status-success">{notice.text}</span>
            </div>
          )}
          {notice?.tone === 'info' && (
            <div
              role="status"
              aria-live="polite"
              data-testid="session-notice-info"
              className="flex items-start gap-2.5 rounded-xl border border-status-info/30 bg-status-info-bg p-3 text-xs text-foreground"
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-status-info" aria-hidden="true" />
              <span className="font-medium text-status-info">{notice.text}</span>
            </div>
          )}
          {notice?.tone === 'error' && notice.text === 'No se pudo comprobar la sesión.' && (
            <Button variant="outline" onClick={() => requestCheck()}>
              Reintentar
            </Button>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

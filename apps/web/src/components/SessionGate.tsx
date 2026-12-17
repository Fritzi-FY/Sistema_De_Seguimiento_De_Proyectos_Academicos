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
import { AppShell } from './AppShell.js';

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

export function SessionGate() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkPassword, setLinkPassword] = useState('');
  const generation = useRef(0);
  async function check(options?: { background?: boolean; preserveMessage?: string }) {
    const version = ++generation.current;
    if (!options?.background) setLoading(true);
    try {
      const next = await currentUser();
      if (version !== generation.current) return;
      setUser(next);
      if (!next) {
        setLinkOpen(false);
        setLinkPassword('');
      }
      if (!options?.background) setMessage(options?.preserveMessage ?? '');
    } catch {
      if (version !== generation.current) return;
      if (!options?.background) {
        setUser(null);
        setMessage('No se pudo comprobar la sesión.');
      }
    } finally {
      if (version === generation.current && !options?.background) setLoading(false);
    }
  }
  useEffect(() => {
    const initialAuthError = consumeAuthErrorFromUrl();
    if (initialAuthError) setMessage(initialAuthError);
    void check({ preserveMessage: initialAuthError });
    const denied = () => {
      generation.current++;
      setLoading(false);
      setUser(null);
      setPassword('');
      setLinkOpen(false);
      setLinkPassword('');
      setMessage('La sesión terminó. Vuelve a iniciar sesión.');
    };
    window.addEventListener('identity:unauthorized', denied);
    const focus = () => {
      void check({ background: true });
    };
    window.addEventListener('focus', focus);
    return () => {
      generation.current++;
      window.removeEventListener('identity:unauthorized', denied);
      window.removeEventListener('focus', focus);
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(
      () => {
        generation.current++;
        setUser(null);
        setPassword('');
        setLinkOpen(false);
        setLinkPassword('');
        setMessage('La sesión expiró. Vuelve a iniciar sesión.');
      },
      Math.max(0, Date.parse(user.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [user]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedEmail = email;
    const submittedPassword = password;
    setBusy(true);
    setMessage('');
    try {
      await login({ email: submittedEmail, password: submittedPassword });
      const next = await currentUser();
      if (!next) throw new Error('No se pudo confirmar la sesión.');
      setPassword('');
      setUser(next);
      window.history.replaceState(null, '', '/app');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    setBusy(true);
    try {
      await logout();
      generation.current++;
      setUser(null);
      setPassword('');
      setLinkOpen(false);
      setLinkPassword('');
      setMessage('Sesión cerrada.');
      window.history.replaceState(null, '', '/');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Cierre no confirmado.');
    } finally {
      setBusy(false);
    }
  }
  async function handleGoogleLogin() {
    setBusy(true);
    setMessage('');
    try {
      const url = await startGoogleLogin();
      window.location.assign(url);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'El acceso con Google institucional no está disponible.',
      );
      setBusy(false);
    }
  }
  async function handleGoogleLinkSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = linkPassword;
    setLinkPassword('');
    setBusy(true);
    setMessage('');
    try {
      const intentId = await reauthenticateForGoogleLink(password);
      const url = await startGoogleLink(intentId);
      window.location.assign(url);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'No se pudo iniciar la vinculación con Google.',
      );
      setBusy(false);
    }
  }
  const button =
    'rounded-md bg-unsch-garnet px-4 py-2 text-white focus:outline-none focus:ring-2 focus:ring-unsch-garnet focus:ring-offset-2 disabled:opacity-50';
  if (loading && !user)
    return (
      <main className="p-8" role="status">
        Comprobando sesión…
      </main>
    );
  if (user)
    return (
      <>
        {loading && <p role="status">Comprobando sesión...</p>}
        <div hidden={loading}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-white p-3">
            <span data-testid="session-user" data-user-id={user.userId} data-role={user.role}>
              {user.name} · {user.email} · {user.role}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded-md border border-slate-400 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-unsch-garnet focus:ring-offset-2 disabled:opacity-50"
                disabled={busy}
                data-testid="open-google-link"
                onClick={() => {
                  setLinkOpen((prev) => !prev);
                  setLinkPassword('');
                  setMessage('');
                }}
              >
                Vincular Google institucional
              </button>
              <button
                className={button}
                disabled={busy}
                data-testid="logout"
                onClick={() => void signOut()}
              >
                Cerrar sesión
              </button>
            </div>
            {message && <p role="alert">{message}</p>}
          </div>
          {linkOpen && (
            <form
              aria-label="Reautenticación para vincular Google institucional"
              onSubmit={(event) => void handleGoogleLinkSubmit(event)}
              className="mx-auto my-3 flex max-w-2xl flex-wrap items-end gap-3 rounded-lg border border-slate-300 bg-slate-50 p-4"
            >
              <label className="flex-1 text-sm font-medium text-slate-800">
                Confirma tu contraseña actual para vincular tu cuenta @unsch.edu.pe
                <input
                  className="mt-1 block w-full rounded border border-slate-400 bg-white p-2 focus:ring-2 focus:ring-unsch-garnet"
                  name="reauthPassword"
                  type="password"
                  autoComplete="current-password"
                  value={linkPassword}
                  onChange={(e) => setLinkPassword(e.target.value)}
                  maxLength={256}
                  required
                />
              </label>
              <button className={button} disabled={busy || !linkPassword} type="submit">
                {busy ? 'Verificando…' : 'Verificar y continuar con Google'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setLinkOpen(false);
                  setLinkPassword('');
                }}
                className="rounded-md border border-slate-400 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
              >
                Cancelar
              </button>
            </form>
          )}
          <AppShell
            key={`${user.userId}/${user.role}`}
            user={user}
            sessionSuspended={loading || busy}
          />
        </div>
      </>
    );
  const token =
    window.location.pathname === '/verify-email'
      ? new URLSearchParams(window.location.search).get('token')
      : null;
  return (
    <main className="mx-auto max-w-md space-y-5 px-6 py-12">
      <h1 className="text-2xl font-bold text-slate-900">Acceso a proyectos académicos</h1>
      <p>Solo cuentas autorizadas. La sesión dura como máximo 8 horas.</p>
      {token ? (
        <button
          className={button}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void confirmVerification(token)
              .then(() => {
                window.history.replaceState(null, '', '/');
                setMessage('Correo verificado. Ya puedes iniciar sesión.');
              })
              .catch(() => setMessage('Verificación no válida o expirada.'))
              .finally(() => setBusy(false));
          }}
        >
          Confirmar correo
        </button>
      ) : (
        <div className="space-y-5">
          <section className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <button
              type="button"
              disabled={busy}
              data-testid="google-login"
              onClick={() => void handleGoogleLogin()}
              className={`${button} w-full font-medium`}
            >
              Continuar con Google institucional
            </button>
            <p className="text-xs text-slate-600">
              Opción principal para cuentas institucionales @unsch.edu.pe autorizadas, sin necesidad
              de contraseña previa.
            </p>
          </section>
          <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-slate-500">
            <span className="h-px flex-1 bg-slate-300" />
            <span>O ingresa con correo y contraseña</span>
            <span className="h-px flex-1 bg-slate-300" />
          </div>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <label className="block">
              Correo
              <input
                className="mt-1 block w-full rounded border border-slate-400 p-2 focus:ring-2 focus:ring-unsch-garnet"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="block">
              Contraseña
              <input
                className="mt-1 block w-full rounded border border-slate-400 p-2 focus:ring-2 focus:ring-unsch-garnet"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                maxLength={256}
                required
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="rounded-md border border-slate-400 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-unsch-garnet focus:ring-offset-2 disabled:opacity-50"
                disabled={busy}
                type="submit"
              >
                {busy ? 'Comprobando…' : 'Iniciar sesión'}
              </button>
            </div>
            <button
              className="block underline focus:ring-2 focus:ring-unsch-garnet"
              type="button"
              disabled={busy}
              onClick={(event) => {
                const form = event.currentTarget.form;
                const email = form?.querySelector<HTMLInputElement>('[name=email]');
                if (!email?.reportValidity()) return;
                setBusy(true);
                void requestVerification(email.value)
                  .then(() =>
                    setMessage(
                      'Si tu cuenta está habilitada, recibirás instrucciones de verificación.',
                    ),
                  )
                  .catch(() => setMessage('No se pudo solicitar la verificación.'))
                  .finally(() => setBusy(false));
              }}
            >
              Solicitar verificación de correo
            </button>
          </form>
        </div>
      )}
      {message && <p role="alert">{message}</p>}
      {message === 'No se pudo comprobar la sesión.' && (
        <button className={button} onClick={() => void check()}>
          Reintentar
        </button>
      )}
    </main>
  );
}

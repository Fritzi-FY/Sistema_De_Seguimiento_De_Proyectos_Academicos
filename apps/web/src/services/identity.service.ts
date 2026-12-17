import { CurrentUserSchema, LoginRequestSchema, type LoginRequest } from '@is488/shared';
export async function currentUser(signal?: AbortSignal) {
  const response = await fetch('/api/auth/me', {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('No se pudo comprobar la sesión.');
  return CurrentUserSchema.parse(await response.json());
}
async function post(path: string, body: unknown) {
  const response = await fetch('/api/auth/' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      path === 'sign-out'
        ? 'Cierre no confirmado. Comprueba la conexión antes de volver a intentarlo.'
        : 'No se pudo completar la solicitud. Comprueba tus datos o la verificación de correo.',
    );
}
export const login = (input: LoginRequest) =>
  post('sign-in/email', LoginRequestSchema.parse(input));
export const logout = () => post('sign-out', {});
export const requestVerification = (email: string) => post('verification/request', { email });
export const confirmVerification = (token: string) => post('verification/confirm', { token });

async function postJson<T>(path: string, body: unknown, fallbackError: string): Promise<T> {
  const response = await fetch('/api/auth/' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(fallbackError);
  return (await response.json()) as T;
}

function validateOAuthRedirectUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') throw new Error('No se recibió una URL de acceso válida.');
  const parsed = new URL(rawUrl);
  if (parsed.origin !== 'https://accounts.google.com') {
    throw new Error('Destino de autenticación externo no autorizado.');
  }
  return parsed.href;
}

export async function startGoogleLogin(): Promise<string> {
  const data = await postJson<{ url?: unknown }>(
    'sign-in/social',
    { provider: 'google', callbackURL: window.location.origin, disableRedirect: true },
    'El acceso con Google institucional no está disponible en este momento.',
  );
  return validateOAuthRedirectUrl(data.url);
}

export async function reauthenticateForGoogleLink(password: string): Promise<string> {
  const data = await postJson<{ intentId?: unknown }>(
    'identities/reauthenticate',
    { password },
    'No se pudo verificar la contraseña actual.',
  );
  if (typeof data.intentId !== 'string' || !data.intentId) {
    throw new Error('No se pudo autorizar la vinculación.');
  }
  return data.intentId;
}

export async function startGoogleLink(intentId: string): Promise<string> {
  const data = await postJson<{ url?: unknown }>(
    'identities/google/start',
    { intentId },
    'No se pudo iniciar la vinculación con Google institucional.',
  );
  return validateOAuthRedirectUrl(data.url);
}

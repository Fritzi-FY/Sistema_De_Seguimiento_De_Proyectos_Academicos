export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'is488.theme';
export const THEME_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/** Valida si un valor desconocido corresponde a un modo de tema soportado. */
export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Lee la preferencia de tema almacenada de forma segura; retorna 'system' si no existe o es inválida. */
export function readStoredTheme(storage?: Pick<Storage, 'getItem'> | null): ThemeMode {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!target) return 'system';
    const raw = target.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

/** Persiste la preferencia de tema de forma segura sin fallar si el almacenamiento está bloqueado. */
export function persistTheme(mode: ThemeMode, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    target?.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignorar errores de almacenamiento (modo privado o cuota excedida)
  }
}

/** Consulta la preferencia actual de esquema oscuro del sistema operativo. */
export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(THEME_MEDIA_QUERY).matches;
}

/** Resuelve el tema efectivo ('light' | 'dark') a partir del modo elegido y la preferencia del sistema. */
export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return mode;
}

/** Aplica la clase `.dark`, `colorScheme` y atributos `data-theme*` sobre el elemento raíz del documento. */
export function applyThemeToDocument(
  mode: ThemeMode,
  resolved: ResolvedTheme,
  root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null,
): void {
  if (!root) return;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
}

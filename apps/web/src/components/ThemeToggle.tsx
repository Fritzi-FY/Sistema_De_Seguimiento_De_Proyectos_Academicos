import React, { useEffect, useState } from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useThemeOptional, type ThemeContextValue } from '../theme/ThemeProvider.js';
import {
  applyThemeToDocument,
  getSystemPrefersDark,
  persistTheme,
  readStoredTheme,
  resolveTheme,
  type ThemeMode,
} from '../theme/theme.js';

interface ThemeOption {
  value: ThemeMode;
  label: string;
  ariaLabel: string;
  Icon: LucideIcon;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    value: 'system',
    label: 'Auto',
    ariaLabel: 'Usar tema automático del sistema',
    Icon: Monitor,
  },
  {
    value: 'light',
    label: 'Claro',
    ariaLabel: 'Activar modo claro',
    Icon: Sun,
  },
  {
    value: 'dark',
    label: 'Oscuro',
    ariaLabel: 'Activar modo oscuro',
    Icon: Moon,
  },
];

function useFallbackTheme(enabled: boolean): ThemeContextValue {
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    enabled ? readStoredTheme() : 'system',
  );
  const resolvedTheme = resolveTheme(theme, getSystemPrefersDark());

  useEffect(() => {
    if (!enabled) return;
    applyThemeToDocument(theme, resolvedTheme);
  }, [enabled, theme, resolvedTheme]);

  return {
    theme,
    resolvedTheme,
    setTheme: (next: ThemeMode) => {
      setThemeState(next);
      persistTheme(next);
    },
  };
}

export interface ThemeToggleProps {
  className?: string;
}

/**
 * Selector accesible de tres estados ('system' | 'light' | 'dark').
 */
export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '' }) => {
  const contextTheme = useThemeOptional();
  const fallbackTheme = useFallbackTheme(contextTheme === null);
  const { theme, setTheme } = contextTheme ?? fallbackTheme;

  return (
    <div
      role="group"
      aria-label="Selector de tema"
      className={`inline-flex items-center rounded-lg border border-border bg-surface-elevated p-0.5 transition-colors ${className}`}
    >
      {THEME_OPTIONS.map(({ value, label, ariaLabel, Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={ariaLabel}
            aria-pressed={active}
            data-testid={`theme-option-${value}`}
            onClick={() => setTheme(value)}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:min-h-8 lg:min-w-0 ${
              active
                ? 'bg-surface text-foreground shadow-sm'
                : 'text-foreground-secondary hover:text-foreground'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
};

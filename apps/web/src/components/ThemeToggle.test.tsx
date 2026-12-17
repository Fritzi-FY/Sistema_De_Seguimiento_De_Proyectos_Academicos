import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from './ThemeToggle.js';
import { ThemeProvider } from '../theme/ThemeProvider.js';
import { THEME_STORAGE_KEY } from '../theme/theme.js';

describe('ThemeToggle', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  it('muestra las tres opciones accesibles y permite alternar entre Auto, Claro y Oscuro', () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const group = screen.getByRole('group', { name: 'Selector de tema' });
    expect(group).toBeInTheDocument();

    const autoBtn = screen.getByTestId('theme-option-system');
    const lightBtn = screen.getByTestId('theme-option-light');
    const darkBtn = screen.getByTestId('theme-option-dark');

    expect(autoBtn).toHaveAttribute('aria-pressed', 'true');
    expect(lightBtn).toHaveAttribute('aria-pressed', 'false');
    expect(darkBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(darkBtn);
    expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
    expect(autoBtn).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    fireEvent.click(lightBtn);
    expect(lightBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    fireEvent.click(autoBtn);
    expect(autoBtn).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
  });

  it('funciona de forma segura incluso cuando se renderiza aislado sin ThemeProvider', () => {
    render(<ThemeToggle />);

    const darkBtn = screen.getByTestId('theme-option-dark');
    fireEvent.click(darkBtn);
    expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('no sobrescribe el tema del ThemeProvider al montarse con localStorage vacío o bloqueado', () => {
    render(
      <ThemeProvider defaultTheme="dark">
        <ThemeToggle />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-option-dark')).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeMode).toBe('dark');
  });

  it('mantiene botones enfocables por teclado con objetivos táctiles de 44px en móvil', () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const buttons = [
      screen.getByTestId('theme-option-system'),
      screen.getByTestId('theme-option-light'),
      screen.getByTestId('theme-option-dark'),
    ];

    for (const button of buttons) {
      expect(button.tagName).toBe('BUTTON');
      expect(button).toHaveAttribute('type', 'button');
      expect(button.className).toContain('min-h-11');
      expect(button.className).toContain('min-w-11');
      button.focus();
      expect(button).toHaveFocus();
    }
  });
});

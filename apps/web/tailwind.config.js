/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        unsch: {
          garnet: '#800020',
          'garnet-dark': '#600018',
          navy: '#0A2540',
          'navy-dark': '#071A2D',
          gold: '#D4AF37',
        },
        canvas: 'hsl(var(--bg-canvas))',
        surface: {
          DEFAULT: 'hsl(var(--bg-surface))',
          elevated: 'hsl(var(--bg-surface-elevated))',
          subtle: 'hsl(var(--bg-surface-subtle))',
        },
        border: {
          DEFAULT: 'hsl(var(--border-subtle))',
          strong: 'hsl(var(--border-strong))',
        },
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: {
          DEFAULT: 'hsl(var(--text-primary))',
          secondary: 'hsl(var(--text-secondary))',
          muted: 'hsl(var(--text-muted))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
          violet: {
            DEFAULT: 'hsl(var(--accent-violet))',
            foreground: 'hsl(var(--accent-violet-foreground))',
          },
          teal: {
            DEFAULT: 'hsl(var(--accent-teal))',
            foreground: 'hsl(var(--accent-teal-foreground))',
          },
        },
        status: {
          success: {
            DEFAULT: 'hsl(var(--status-success))',
            bg: 'hsl(var(--status-success-bg))',
          },
          warning: {
            DEFAULT: 'hsl(var(--status-warning))',
            bg: 'hsl(var(--status-warning-bg))',
          },
          danger: {
            DEFAULT: 'hsl(var(--status-danger))',
            bg: 'hsl(var(--status-danger-bg))',
            foreground: 'hsl(var(--status-danger-foreground))',
          },
          info: {
            DEFAULT: 'hsl(var(--status-info))',
            bg: 'hsl(var(--status-info-bg))',
          },
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
      },
    },
  },
  plugins: [],
};

import React from 'react';

export type BadgeVariant =
  'neutral' | 'primary' | 'violet' | 'teal' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-surface-elevated text-foreground-secondary border-border',
  primary: 'bg-primary/10 text-primary border-primary/25',
  violet: 'bg-accent-violet/10 text-accent-violet border-accent-violet/25',
  teal: 'bg-accent-teal/10 text-accent-teal border-accent-teal/25',
  success: 'bg-status-success-bg text-status-success border-status-success/25',
  warning: 'bg-status-warning-bg text-status-warning border-status-warning/25',
  danger: 'bg-status-danger-bg text-status-danger border-status-danger/25',
  info: 'bg-status-info-bg text-status-info border-status-info/25',
};

/** Etiqueta de estado o categoría con soporte semántico claro/oscuro. */
export const Badge: React.FC<BadgeProps> = ({ variant = 'neutral', className = '', ...rest }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE_CLASSES[variant]} ${className}`}
    {...rest}
  />
);

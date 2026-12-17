import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type StatCardTone = 'default' | 'success' | 'warning' | 'danger' | 'info';

export interface StatCardProps {
  icon: LucideIcon;
  value: string | number;
  label: string;
  sublabel?: string;
  tone?: StatCardTone;
  'aria-label'?: string;
}

const TONE_ICON: Record<StatCardTone, string> = {
  default: 'text-primary bg-primary/10',
  success: 'text-status-success bg-status-success/10',
  warning: 'text-status-warning bg-status-warning/10',
  danger: 'text-status-danger bg-status-danger/10',
  info: 'text-status-info bg-status-info/10',
};

const TONE_VALUE: Record<StatCardTone, string> = {
  default: 'text-foreground',
  success: 'text-status-success',
  warning: 'text-foreground',
  danger: 'text-status-danger',
  info: 'text-foreground',
};

/**
 * Tarjeta de indicador numérico con icono, valor principal y subtítulo opcional.
 * Soporta modo claro/oscuro mediante tokens semánticos de Bloque 1.
 */
export const StatCard: React.FC<StatCardProps> = ({
  icon: Icon,
  value,
  label,
  sublabel,
  tone = 'default',
  'aria-label': ariaLabel,
}) => (
  <article
    className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm transition-colors"
    aria-label={ariaLabel ?? `${label}: ${value}`}
  >
    <div className="flex items-center gap-3">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TONE_ICON[tone]}`}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">
        {label}
      </span>
    </div>
    <div>
      <p className={`text-3xl font-bold tabular-nums leading-none ${TONE_VALUE[tone]}`}>{value}</p>
      {sublabel && <p className="mt-1.5 text-xs text-foreground-muted">{sublabel}</p>}
    </div>
  </article>
);

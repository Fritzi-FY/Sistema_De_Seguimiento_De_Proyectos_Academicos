import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './Button.js';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
}

/** Marcador de carga geométrico con animación respetuosa de reduced-motion. */
export const Skeleton: React.FC<SkeletonProps> = ({ className = '', label, ...rest }) => (
  <div
    aria-hidden={label ? undefined : true}
    role={label ? 'status' : undefined}
    aria-label={label}
    className={`animate-pulse rounded-lg bg-surface-subtle motion-reduce:animate-none ${className}`}
    {...rest}
  />
);

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

/** Estado vacío estandarizado para listas, tableros y bandejas. */
export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div
    className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border-strong bg-surface p-10 text-center ${className}`}
  >
    {icon && (
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-elevated text-foreground-secondary">
        {icon}
      </div>
    )}
    <h4 className="text-base font-semibold text-foreground">{title}</h4>
    {description && (
      <p className="mt-1 max-w-sm text-xs text-foreground-secondary">{description}</p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export interface ErrorBannerProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/** Banner accesible de error con acción de reintento opcional. */
export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  title = 'Ocurrió un problema',
  message,
  onRetry,
  retryLabel = 'Reintentar',
  className = '',
}) => (
  <div
    role="alert"
    aria-live="assertive"
    className={`rounded-xl border border-status-danger/30 bg-status-danger-bg p-4 text-foreground ${className}`}
  >
    <div className="flex items-start gap-3">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-danger" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold text-status-danger">{title}</p>
        <p className="text-xs text-foreground-secondary">{message}</p>
        {onRetry && (
          <div className="pt-2">
            <Button variant="danger" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {retryLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  </div>
);

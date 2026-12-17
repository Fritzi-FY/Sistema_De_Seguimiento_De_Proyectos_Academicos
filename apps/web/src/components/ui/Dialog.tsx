import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useOverlayA11y } from './modal-a11y.js';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  titleId?: string;
  descriptionId?: string;
  maxWidthClass?: string;
  closeLabel?: string;
  closeDisabled?: boolean;
  closeButtonTestId?: string;
  headerIcon?: React.ReactNode;
  footer?: React.ReactNode;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * Diálogo modal accesible con gestión de foco, focus trap,
 * bloqueo de scroll del fondo, cierre por Escape y aria-describedby.
 */
export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  titleId,
  descriptionId,
  maxWidthClass = 'max-w-lg',
  closeLabel = 'Cerrar diálogo',
  closeDisabled = false,
  closeButtonTestId,
  headerIcon,
  footer,
  bodyClassName = '',
  children,
}) => {
  const generatedId = useId();
  const resolvedTitleId = titleId ?? `${generatedId}-title`;
  const resolvedDescriptionId = description
    ? (descriptionId ?? `${generatedId}-description`)
    : undefined;
  const panelRef = useRef<HTMLDivElement>(null);

  useOverlayA11y({
    active: isOpen,
    containerRef: panelRef,
    onEscape: closeDisabled ? undefined : onClose,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (!closeDisabled && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={resolvedTitleId}
        aria-describedby={resolvedDescriptionId}
        className={`flex max-h-[90vh] w-full flex-col ${maxWidthClass} rounded-xl border border-border bg-surface text-foreground shadow-xl focus:outline-none`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            {headerIcon && (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                {headerIcon}
              </div>
            )}
            <div className="min-w-0">
              <h2 id={resolvedTitleId} className="text-base font-semibold text-foreground">
                {title}
              </h2>
              {description && (
                <p
                  id={resolvedDescriptionId}
                  className="mt-1 truncate text-xs text-foreground-secondary"
                >
                  {description}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            data-testid={closeButtonTestId}
            aria-label={closeLabel}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-foreground-secondary transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 lg:min-w-9"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className={`flex-1 overflow-y-auto p-5 ${bodyClassName}`}>{children}</div>
        {footer && (
          <div className="border-t border-border bg-surface-elevated/60 px-5 py-3.5">{footer}</div>
        )}
      </div>
    </div>
  );
};

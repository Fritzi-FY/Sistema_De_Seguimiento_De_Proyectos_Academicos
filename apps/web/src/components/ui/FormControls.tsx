import React, { useId } from 'react';

const CONTROL_BASE =
  'block w-full rounded-lg border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-muted transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ hasError = false, className = '', ...rest }, ref) => (
    <input
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`${CONTROL_BASE} min-h-11 ${
        hasError ? 'border-status-danger' : 'border-border-strong'
      } ${className}`}
      {...rest}
    />
  ),
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ hasError = false, className = '', ...rest }, ref) => (
    <textarea
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`${CONTROL_BASE} min-h-[88px] ${
        hasError ? 'border-status-danger' : 'border-border-strong'
      } ${className}`}
      {...rest}
    />
  ),
);
Textarea.displayName = 'Textarea';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ hasError = false, className = '', ...rest }, ref) => (
    <select
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`${CONTROL_BASE} min-h-11 ${
        hasError ? 'border-status-danger' : 'border-border-strong'
      } ${className}`}
      {...rest}
    />
  ),
);
Select.displayName = 'Select';

export interface FormFieldProps {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Contenedor accesible de campo de formulario.
 * Genera IDs únicos cuando se omiten y asocia automáticamente `label`, `hint` y `error`
 * al control hijo respetando atributos `id`, `aria-invalid` y `aria-describedby` explícitos.
 */
export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  hint,
  error,
  required = false,
  children,
  className = '',
}) => {
  const generatedId = useId();
  const childElement = React.isValidElement<Record<string, unknown>>(children) ? children : null;
  const childId = typeof childElement?.props.id === 'string' ? childElement.props.id : undefined;
  const fieldId = childId ?? id ?? generatedId;

  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const autoDescribedBy = errorId ?? hintId;

  const explicitDescribedBy =
    typeof childElement?.props['aria-describedby'] === 'string'
      ? childElement.props['aria-describedby']
      : undefined;

  const describedByTokens = [explicitDescribedBy, autoDescribedBy]
    .filter((token): token is string => Boolean(token && token.trim()))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);
  const mergedDescribedBy =
    describedByTokens.length > 0 ? Array.from(new Set(describedByTokens)).join(' ') : undefined;

  const enhancedChild = childElement
    ? React.cloneElement(childElement, {
        id: childId ?? fieldId,
        'aria-invalid':
          childElement.props['aria-invalid'] !== undefined
            ? childElement.props['aria-invalid']
            : error
              ? true
              : undefined,
        'aria-describedby': mergedDescribedBy,
      })
    : children;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={fieldId} className="block text-sm font-medium text-foreground">
        {label}
        {required && (
          <span className="ml-1 text-status-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {enhancedChild}
      {hint && !error && (
        <p id={hintId} className="text-xs text-foreground-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
};

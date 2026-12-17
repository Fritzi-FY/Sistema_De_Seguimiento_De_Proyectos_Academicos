import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
}

export const Card: React.FC<CardProps> = ({ elevated = false, className = '', ...rest }) => (
  <div
    className={`rounded-xl border border-border ${
      elevated ? 'bg-surface-elevated' : 'bg-surface'
    } text-card-foreground shadow-sm transition-colors ${className}`}
    {...rest}
  />
);

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  ...rest
}) => (
  <div className={`flex flex-col gap-1 border-b border-border px-5 py-4 ${className}`} {...rest} />
);

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className = '',
  ...rest
}) => <h3 className={`text-base font-semibold text-foreground ${className}`} {...rest} />;

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className = '',
  ...rest
}) => <p className={`text-xs text-foreground-secondary ${className}`} {...rest} />;

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  ...rest
}) => <div className={`p-5 ${className}`} {...rest} />;

export const CardFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  ...rest
}) => (
  <div
    className={`flex items-center justify-end gap-2 border-t border-border px-5 py-3 ${className}`}
    {...rest}
  />
);

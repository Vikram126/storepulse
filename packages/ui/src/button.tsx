import type { ComponentPropsWithRef, MouseEvent } from 'react';
import { focusOutline } from './classes.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  /** Shows a spinner and ignores clicks. The button keeps keyboard focus. */
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-primary text-primary-foreground',
  secondary: 'border-muted-foreground bg-background text-foreground',
  danger: 'border-destructive bg-background text-destructive',
};

export function Button({
  variant = 'primary',
  loading = false,
  type = 'button',
  className = '',
  onClick,
  children,
  ...props
}: ButtonProps) {
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (loading) {
      // Also stops a submit button from sending its form twice.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  return (
    <button
      {...props}
      type={type}
      // A disabled button loses focus, so a loading button is only marked as disabled.
      aria-disabled={loading || undefined}
      onClick={handleClick}
      className={`inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:underline disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-wait ${variantClasses[variant]} ${focusOutline} ${className}`}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
      )}
      {children}
      {loading && ' '}
      {loading && <span className="sr-only">(loading)</span>}
    </button>
  );
}

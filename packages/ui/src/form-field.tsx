import { useId, type ReactNode } from 'react';
import { focusOutline } from './classes.ts';

/** Spread these onto the input, select or textarea. */
export interface FieldControlProps {
  id: string;
  required?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  className: string;
}

export interface FormFieldProps {
  label: string;
  hint?: string;
  /** Marks the control as invalid and shows this message. */
  error?: string;
  required?: boolean;
  /** Renders the control: `{(control) => <input {...control} />}` */
  children: (control: FieldControlProps) => ReactNode;
}

const controlClasses = `rounded-md border border-muted-foreground bg-background px-3 py-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive ${focusOutline}`;

/** Links a label, hint and error message to one form control. */
export function FormField({ label, hint, error, required, children }: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ');

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {required && ' (required)'}
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {children({
        id,
        required,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
        className: controlClasses,
      })}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          Error: {error}
        </p>
      )}
    </div>
  );
}

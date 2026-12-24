import { useId, type ReactNode } from 'react';

/** Spread these onto the input, select or textarea. */
export interface FieldControlProps {
  id: string;
}

export interface FormFieldProps {
  label: string;
  /** Renders the control: `{(control) => <input {...control} />}` */
  children: (control: FieldControlProps) => ReactNode;
}

/** Links a label to its form control. */
export function FormField({ label, children }: FormFieldProps) {
  const id = useId();

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({ id })}
    </div>
  );
}

import * as RadixDialog from '@radix-ui/react-dialog';
import type { ReactElement, ReactNode } from 'react';
import { focusOutline } from './classes.ts';

export interface DialogProps {
  /** The button that opens the dialog. Focus returns to it when the dialog closes. */
  trigger: ReactElement;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Set both of these only when the page needs to control the dialog. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** Wrap a button inside the dialog with this to make it close the dialog. */
export function DialogClose({ children }: { children: ReactElement }) {
  return <RadixDialog.Close asChild>{children}</RadixDialog.Close>;
}

/** Radix handles focus, Tab, Escape and hiding the page behind the dialog. */
export function Dialog({ trigger, title, description, children, open, onOpenChange }: DialogProps) {
  // Radix expects a description. Setting this to undefined says there isn't one.
  const noDescription = description ? {} : { 'aria-describedby': undefined };

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <RadixDialog.Content
          {...noDescription}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border bg-background p-6 text-foreground"
        >
          <div className="flex items-start justify-between gap-4">
            <RadixDialog.Title className="text-lg font-semibold">{title}</RadixDialog.Title>
            <RadixDialog.Close aria-label="Close" className={`rounded-md px-2 ${focusOutline}`}>
              <span aria-hidden="true">✕</span>
            </RadixDialog.Close>
          </div>
          {description && (
            <RadixDialog.Description className="text-sm text-muted-foreground">{description}</RadixDialog.Description>
          )}
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

import { Button, FormField } from '@storepulse/ui';
import { useState, type FormEvent } from 'react';
import { messageOf } from '../data/use-load.ts';

interface RequestFormProps {
  /** Rejects with a message to show if the request is refused. */
  onSubmit: (reason: string) => Promise<void>;
}

export function RequestForm({ onSubmit }: RequestFormProps) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    setChecked(true);
    setError('');
    if (!reason.trim()) return;
    setSending(true);
    try {
      await onSubmit(reason);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Request access" className="flex max-w-lg flex-col gap-3">
      <FormField
        label="Reason"
        hint="The dataset's owner reads this before deciding."
        required
        error={checked && !reason.trim() ? 'Give a reason.' : undefined}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Error: {error}
        </p>
      )}
      <div>
        <Button type="submit" loading={sending}>
          Request access
        </Button>
      </div>
    </form>
  );
}

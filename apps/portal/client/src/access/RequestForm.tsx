import { Button, FormField } from '@storepulse/ui';
import { useState, type FormEvent } from 'react';
import { requestAccess, type AccessData } from './api.ts';

interface RequestFormProps {
  datasets: AccessData['datasets']['items'];
  /** Called with a message once the request is saved. */
  onDone: (message: string) => void;
}

export function RequestForm({ datasets, onDone }: RequestFormProps) {
  const [datasetId, setDatasetId] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    setChecked(true);
    setError('');
    if (!datasetId || !reason.trim()) return;
    setSending(true);
    try {
      await requestAccess(datasetId, reason);
      setDatasetId('');
      setReason('');
      setChecked(false);
      onDone(`Asked for access to ${datasetId}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send the request.');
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
      <FormField label="Dataset" required error={checked && !datasetId ? 'Choose a dataset.' : undefined}>
        {(control) => (
          <select {...control} value={datasetId} onChange={(event) => setDatasetId(event.target.value)}>
            <option value="">Choose a dataset</option>
            {datasets.map(({ id }) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        )}
      </FormField>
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

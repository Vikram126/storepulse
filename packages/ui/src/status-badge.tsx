export type Status = 'pending' | 'approved' | 'rejected' | 'granted' | 'failed' | 'revoked';

export interface StatusBadgeProps {
  status: Status;
}

// The label comes from the status, so a badge can never show color without text.
const statuses: Record<Status, { label: string; badge: string; dot: string }> = {
  pending: { label: 'Pending', badge: 'border-warning', dot: 'bg-warning' },
  approved: { label: 'Approved', badge: 'border-success', dot: 'bg-success' },
  rejected: { label: 'Rejected', badge: 'border-destructive', dot: 'bg-destructive' },
  granted: { label: 'Granted', badge: 'border-success', dot: 'bg-success' },
  failed: { label: 'Failed', badge: 'border-destructive', dot: 'bg-destructive' },
  revoked: { label: 'Revoked', badge: 'border-muted-foreground', dot: 'bg-muted-foreground' },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const { label, badge, dot } = statuses[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs font-medium text-foreground ${badge}`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

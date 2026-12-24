import { Table, type TableColumn } from '@storepulse/ui';
import type { WeekCount } from '../api/queries.ts';
import type { Loaded } from '../api/use-load.ts';

// In the order they are stacked, from the bottom. The colors are set in index.css.
const STATUSES = [
  { key: 'pending', name: 'Pending', color: 'bg-(--requests-pending)' },
  { key: 'approved', name: 'Approved', color: 'bg-(--requests-approved)' },
  { key: 'rejected', name: 'Rejected', color: 'bg-(--requests-rejected)' },
] as const;

const totalOf = (week: WeekCount) => week.pending + week.approved + week.rejected;

/** For example "Dec 21". The date is a UTC day, so it must not move to the reader's time zone. */
const dayOf = ({ weekStart }: WeekCount) =>
  new Date(weekStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

const COLUMNS: TableColumn<WeekCount>[] = [
  { key: 'week', header: 'Week starting', render: dayOf },
  ...STATUSES.map(({ key, name }) => ({
    key,
    header: name,
    align: 'right' as const,
    render: (week: WeekCount) => week[key],
  })),
  { key: 'total', header: 'Total', align: 'right', render: totalOf },
];

export function RequestsChart({ data, error, reload }: Loaded<WeekCount[] | undefined>) {
  const weeks = data ?? [];
  const hasRequests = weeks.some((week) => totalOf(week) > 0);

  return (
    <section aria-labelledby="chart-title" className="space-y-4 border-t pt-6">
      <h2 id="chart-title" className="text-lg font-semibold">
        Requests by week
      </h2>
      <p className="text-sm">
        By the week they were made, and what was decided. “Approved” is the decision. It does not mean that access
        works.
      </p>
      {hasRequests && !error && <Columns weeks={weeks} />}
      <Table
        caption="Requests by week and decision"
        columns={COLUMNS}
        rows={hasRequests ? weeks : []}
        rowKey={(week) => week.weekStart}
        loading={!data && !error}
        error={error}
        onRetry={reload}
        emptyMessage={`No requests in the last ${weeks.length} weeks.`}
      />
    </section>
  );
}

/** Only a picture. Screen readers skip it, because the table below has the same numbers. */
function Columns({ weeks }: { weeks: WeekCount[] }) {
  // An even number, so that the line halfway up is a whole number too.
  const top = Math.max(2, Math.ceil(Math.max(...weeks.map(totalOf)) / 2) * 2);

  return (
    <div aria-hidden="true" data-testid="requests-chart" className="max-w-2xl space-y-3 text-xs">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {STATUSES.map(({ key, name, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={`size-3 rounded-sm ${color}`} />
            {name}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 pt-2">
        <div className="flex h-40 flex-col justify-between text-right leading-none tabular-nums">
          {[top, top / 2, 0].map((tick) => (
            <span key={tick} className="-my-1.5">
              {tick}
            </span>
          ))}
        </div>
        <div className="relative flex h-40 border-b border-muted-foreground">
          <span className="absolute inset-x-0 top-0 border-t" />
          <span className="absolute inset-x-0 top-1/2 border-t" />
          {weeks.map((week) => (
            <Column key={week.weekStart} week={week} top={top} />
          ))}
        </div>
        <div className="col-start-2 flex pt-2 text-center">
          {weeks.map((week) => (
            <span key={week.weekStart} className="flex-1 max-sm:text-[0.65rem]">
              {dayOf(week)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Column({ week, top }: { week: WeekCount; top: number }) {
  const parts = STATUSES.filter(({ key }) => week[key] > 0);
  return (
    <div className="group relative flex flex-1 flex-col-reverse items-center gap-0.5">
      {parts.map(({ key, color }) => (
        <span
          key={key}
          className={`w-6 max-w-3/4 last-of-type:rounded-t-sm group-hover:opacity-80 ${color}`}
          style={{ height: `${(week[key] / top) * 100}%` }}
        />
      ))}
      <div className="pointer-events-none absolute bottom-full z-10 hidden group-first:left-0 group-last:right-0 w-max rounded-md border bg-background p-2 shadow-md group-hover:block">
        <strong>Week of {dayOf(week)}</strong>
        {STATUSES.map(({ key, name }) => (
          <div key={key}>
            <strong>{week[key]}</strong> {name}
          </div>
        ))}
      </div>
    </div>
  );
}

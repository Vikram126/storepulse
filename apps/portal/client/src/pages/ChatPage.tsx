import { Button } from '@storepulse/ui';
import { Fragment, type ReactNode } from 'react';
import type { Agent } from '../api/queries.ts';
import type { Loaded } from '../api/use-load.ts';
import { DatasetLink, ErrorMessage, PageHeader } from './parts.tsx';

interface ChatPageProps extends Loaded<Agent[]> {
  selected?: Agent;
  onSelect: (agent: Agent) => void;
  /** The conversation with the selected agent. Shown only if the person can use it. */
  children: ReactNode;
}

export function ChatPage({ data: agents, selected, loading, error, reload, onSelect, children }: ChatPageProps) {
  return (
    <>
      <PageHeader title="Chat">
        {agents && (
          <Button variant="secondary" loading={loading} onClick={reload}>
            Check access again
          </Button>
        )}
      </PageHeader>
      {error && <ErrorMessage error={error} onRetry={reload} />}
      {!agents && !error && <p role="status">Checking which agents you can use...</p>}
      {agents?.length === 0 && <p>There are no agents yet.</p>}
      {agents && agents.length > 0 && (
        <section aria-labelledby="agents-title" className="space-y-3">
          <h2 id="agents-title" className="text-lg font-semibold">
            Agents
          </h2>
          <p>An agent answers questions about its datasets. You can use it once you can read all of them.</p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {agents.map((agent) => (
              <li key={agent.id} className="space-y-2 rounded-md border p-4">
                <h3 className="text-base font-semibold">{agent.name}</h3>
                <p className="text-sm leading-normal">{agent.description}</p>
                {agent.canUse ? (
                  <Button
                    variant={agent === selected ? 'primary' : 'secondary'}
                    aria-pressed={agent === selected}
                    onClick={() => onSelect(agent)}
                  >
                    {agent === selected ? 'Chatting with' : 'Chat with'} {agent.name}
                  </Button>
                ) : (
                  <Missing agent={agent} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {selected && (
        <section aria-labelledby="chat-title" className="space-y-3">
          <h2 id="chat-title" className="text-lg font-semibold">
            {selected.name}
          </h2>
          {selected.canUse ? (
            children
          ) : (
            <p role="alert">You can’t use {selected.name} now. Request the missing datasets listed above.</p>
          )}
        </section>
      )}
    </>
  );
}

/** Each name links to the dataset's page, which has the request form. */
function Missing({ agent }: { agent: Agent }) {
  return (
    <p className="text-sm leading-normal">
      You need access to these datasets first:{' '}
      {agent.missingDatasets.map(({ id }, index) => (
        <Fragment key={id}>
          {index > 0 && ', '}
          <DatasetLink id={id} />
        </Fragment>
      ))}
      . Open one to request it.
    </p>
  );
}

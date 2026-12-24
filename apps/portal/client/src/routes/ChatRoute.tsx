import { FormField } from '@storepulse/ui';
import { lazy, Suspense, useState } from 'react';
import { PageHeader } from '../pages/parts.tsx';

// The chat brings a large charting library, so only load it on this page.
const GenieChat = lazy(async () => ({ default: (await import('@databricks/appkit-ui/react')).GenieChat }));

// Each alias must match one in server/server.ts.
const AGENTS = [
  { alias: 'store-performance', name: 'Store Performance' },
  { alias: 'labor-and-staffing', name: 'Labor and Staffing' },
];

// The chat keeps its conversation ID in the URL, so keep the agent there too.
// That way a page reload opens the conversation with the right agent.
function agentFromUrl() {
  const alias = new URLSearchParams(window.location.search).get('agent');
  return AGENTS.find((agent) => agent.alias === alias)?.alias ?? AGENTS[0].alias;
}

/** The chat as it was before Stage 6. Part 2 turns it into a full page. */
export function ChatRoute() {
  const [agent, setAgent] = useState(agentFromUrl);

  function changeAgent(alias: string) {
    // Replacing the whole query also drops the other agent's conversation ID.
    window.history.replaceState(window.history.state, '', `?agent=${alias}`);
    setAgent(alias);
  }

  return (
    <>
      <PageHeader title="Chat" />
      <FormField label="Agent">
        {(control) => (
          <select {...control} value={agent} onChange={(event) => changeAgent(event.target.value)}>
            {AGENTS.map(({ alias, name }) => (
              <option key={alias} value={alias}>
                {name}
              </option>
            ))}
          </select>
        )}
      </FormField>
      {/* GenieChat needs a fixed height. The key starts a new chat when the agent changes. */}
      <div style={{ height: 600 }}>
        <Suspense fallback={<p role="status">Loading the chat...</p>}>
          <GenieChat key={agent} alias={agent} />
        </Suspense>
      </div>
    </>
  );
}

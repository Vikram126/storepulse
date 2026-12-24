import { GenieChat } from '@databricks/appkit-ui/react';
import { FormField } from '@storepulse/ui';
import { useEffect, useState } from 'react';
import { AccessPage } from './access/AccessPage.tsx';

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

async function fetchEmail() {
  const response = await fetch('/api/me');
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const user = (await response.json()) as { email: string };
  return user.email;
}

export default function App() {
  const [userText, setUserText] = useState('Loading your account...');
  const [agent, setAgent] = useState(agentFromUrl);

  useEffect(() => {
    fetchEmail()
      .then((email) => setUserText(`Signed in as ${email}`))
      .catch(() => setUserText('Could not load your account. Refresh the page to try again.'));
  }, []);

  function changeAgent(alias: string) {
    // Replacing the whole query also drops the other agent's conversation ID.
    window.history.replaceState({}, '', `?agent=${alias}`);
    setAgent(alias);
  }

  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <h1>StorePulse</h1>
      <p role="status">{userText}</p>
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
        <GenieChat key={agent} alias={agent} />
      </div>
      <AccessPage />
    </main>
  );
}

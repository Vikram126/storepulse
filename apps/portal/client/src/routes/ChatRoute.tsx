import { lazy, Suspense, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { loadAgents, type Agent } from '../api/queries.ts';
import { useLoad } from '../api/use-load.ts';
import { ChatPage } from '../pages/ChatPage.tsx';

// The chat brings a large charting library, so only load it when there is a chat to show.
const GenieConversation = lazy(() => import('./GenieConversation.tsx'));

export function ChatRoute() {
  const agents = useLoad(loadAgents);
  const { data, loading, reload } = agents;
  const [params, setParams] = useSearchParams();
  const chosen = params.get('agent');
  const selected = data?.find((agent) => agent.id === chosen);
  const fallback = data?.find((agent) => agent.canUse);

  // Keep the agent in the address, next to the conversation ID that AppKit adds. A refresh then opens
  // the conversation with the right agent. Replacing the whole query drops another agent's conversation.
  useEffect(() => {
    if (data && !selected && fallback) setParams({ agent: fallback.id }, { replace: true });
  }, [data, selected, fallback, setParams]);

  // Access can change while the person is away, for example when a request is approved.
  useEffect(() => {
    const checkAgain = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', checkAgain);
    return () => document.removeEventListener('visibilitychange', checkAgain);
  }, [reload]);

  function select(agent: Agent) {
    if (agent.id !== chosen) setParams({ agent: agent.id }, { replace: true });
  }

  return (
    <ChatPage {...agents} selected={selected} onSelect={select}>
      <Suspense fallback={<p role="status">Loading the chat...</p>}>
        {/* The key starts a new chat when the agent changes. */}
        {selected && <GenieConversation key={selected.id} agentId={selected.id} checking={loading} onFail={reload} />}
      </Suspense>
    </ChatPage>
  );
}

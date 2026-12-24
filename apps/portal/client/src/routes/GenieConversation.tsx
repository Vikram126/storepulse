import { useGenieChat } from '@databricks/appkit-ui/react';
import { useEffect } from 'react';
import { Conversation } from '../pages/Conversation.tsx';

interface GenieConversationProps {
  agentId: string;
  /** Whether access is being checked again. */
  checking: boolean;
  /** Called when a question or an old chat fails, in case the person has lost access. */
  onFail: () => void;
}

/** Talks to Genie through AppKit. ChatRoute shows this only to people who can use the agent. */
export default function GenieConversation({ agentId, checking, onFail }: GenieConversationProps) {
  const { error, ...chat } = useGenieChat({ alias: agentId });

  useEffect(() => {
    if (error) onFail();
  }, [error, onFail]);

  return <Conversation {...chat} problem={error ? messageFor(error, checking) : undefined} />;
}

/**
 * When the server refuses, AppKit keeps only a code such as "HTTP 403". The page checks access again
 * and, if that is the reason, names the missing datasets instead of showing this chat.
 */
function messageFor(error: string, checking: boolean) {
  if (!/^HTTP \d+$/.test(error)) return `Error: ${error}`;
  return checking
    ? 'That did not work. Checking your access...'
    : 'Error: The agent did not answer. Try again in a moment.';
}

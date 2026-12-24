import { GenieChatMessageList, type UseGenieChatReturn } from '@databricks/appkit-ui/react';
import { Button, FormField } from '@storepulse/ui';
import { useState, type FormEvent, type KeyboardEvent } from 'react';

type ConversationProps = Pick<
  UseGenieChatReturn,
  'messages' | 'status' | 'sendMessage' | 'reset' | 'hasPreviousPage' | 'fetchPreviousPage'
> & {
  /** What to say if the last question failed. */
  problem?: string;
};

export function Conversation({ problem, sendMessage, reset, ...chat }: ConversationProps) {
  const [question, setQuestion] = useState('');
  const busy = chat.status === 'streaming' || chat.status === 'loading-history';

  function send() {
    if (busy || !question.trim()) return;
    sendMessage(question);
    setQuestion('');
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  return (
    <div className="space-y-4 rounded-md border p-4">
      <div role="log" aria-label="Conversation" className="flex h-96 max-h-[60vh] flex-col">
        <GenieChatMessageList
          messages={chat.messages}
          status={chat.status}
          hasPreviousPage={chat.hasPreviousPage}
          onFetchPreviousPage={chat.fetchPreviousPage}
        />
      </div>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-3">
        <FormField label="Your question" hint="Press Enter to send, or Shift and Enter for a new line.">
          {(control) => (
            <textarea
              {...control}
              rows={2}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
            />
          )}
        </FormField>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={busy}>
            Send
          </Button>
          {chat.messages.length > 0 && (
            <Button variant="secondary" onClick={reset}>
              New conversation
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

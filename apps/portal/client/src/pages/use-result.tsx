import { focusOutline } from '@storepulse/ui';
import { useRef, useState } from 'react';

/** Says what an action did. The button that was used may be gone, so focus moves to the result. */
export function useResult() {
  const [message, setMessage] = useState('');
  const ref = useRef<HTMLParagraphElement>(null);

  function show(result: string) {
    setMessage(result);
    ref.current?.focus();
  }

  const result = (
    <p ref={ref} role="status" tabIndex={-1} className={message ? `rounded-md border p-3 ${focusOutline}` : 'sr-only'}>
      {message}
    </p>
  );
  return { result, show };
}

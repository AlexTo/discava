/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { cn } from 'cn';
import { useCallback, useEffect, useState } from 'react';

interface StatusMessageProps {
  /** The sentence to announce; null or '' shows nothing. */
  message: string | null;
  /**
   * Changes on every announcement, so the same message is shown and announced
   * again. Spread the state from useStatusMessage to set it.
   */
  messageKey?: number;
  /** Visible (default) or screen-reader only. */
  visuallyHidden?: boolean;
  /** Clear after this many ms (default 5000). */
  clearAfter?: number;
}

/**
 * A live region that is mounted from the first render, so the first message
 * is announced. The same message is announced again when `messageKey` changes
 * (see useStatusMessage) or after it has been null in between.
 */
function StatusMessage({
  message,
  messageKey,
  visuallyHidden = false,
  clearAfter = 5000,
}: StatusMessageProps) {
  const [text, setText] = useState('');

  useEffect(() => {
    if (!message) {
      setText('');
      return;
    }
    // Clear for one frame so a repeated message is announced again.
    setText('');
    const frame = setTimeout(() => setText(message), 0);
    const clear = setTimeout(() => setText(''), clearAfter);
    return () => {
      clearTimeout(frame);
      clearTimeout(clear);
    };
  }, [message, messageKey, clearAfter]);

  return (
    <div
      role="status"
      className={cn(
        visuallyHidden ? 'sr-only' : 'text-sm text-muted-foreground',
      )}
    >
      {text}
    </div>
  );
}

/**
 * State for a StatusMessage: `<StatusMessage {...status} />`, and call
 * `announce(text)` after each action. Announcing the same text twice in a row
 * shows and announces it twice.
 */
function useStatusMessage() {
  const [status, setStatus] = useState<{
    message: string | null;
    messageKey: number;
  }>({ message: null, messageKey: 0 });
  const announce = useCallback(
    (message: string | null) =>
      setStatus((prev) => ({ message, messageKey: prev.messageKey + 1 })),
    [],
  );
  return [status, announce] as const;
}

export type { StatusMessageProps };
export { StatusMessage, useStatusMessage };

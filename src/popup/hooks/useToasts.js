/**
 * useToasts — tiny toast queue for the popup.
 */
import { useState, useCallback } from 'react';

export function useToasts(timeoutMs = 2800) {
  const [toasts, setToasts] = useState([]);

  const push = useCallback(
    (toast) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((prev) => [...prev, { ...toast, id }]);
      setTimeout(
        () => setToasts((prev) => prev.filter((t) => t.id !== id)),
        timeoutMs
      );
    },
    [timeoutMs]
  );

  return { toasts, push };
}

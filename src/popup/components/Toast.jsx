/**
 * Toast — small queued status messages, rendered by Popup root.
 */
import React from 'react';

export default function Toast({ toasts }) {
  return (
    <div className="toast-wrap">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-tone={t.tone || 'info'}>
          <span className="led" />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Footer — environment + capture state pills.
 */
import React from 'react';

export default function Footer({ session, count, isCapturing, pageState }) {
  return (
    <div className="ftr">
      <div className="ftr-pills">
        <div className="ftr-pill" data-state={pageState === 'on' ? 'ok' : 'off'}>
          <span className="led" />
          <span>{pageState === 'on' ? 'linkedin.com/sales' : 'no host'}</span>
        </div>
        <div className="ftr-pill" data-state={isCapturing ? 'ok' : 'off'}>
          <span className="led" />
          <span>{isCapturing ? 'capture · live' : 'capture · idle'}</span>
        </div>
        <div className="ftr-pill" data-state="off">
          <span className="led" />
          <span>session: {session?.name || '—'} · {count}</span>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, color: 'var(--ink-3)' }}>
        <span>local-only</span>
        <span>·</span>
        <span>⌘K commands</span>
      </div>
    </div>
  );
}

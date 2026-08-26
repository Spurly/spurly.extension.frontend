/**
 * Footer — environment + capture state pills.
 */
import React from 'react';

export default function Footer({ count, pageState }) {
  return (
    <div className="ftr">
      <div className="ftr-pills">
        <div className="ftr-pill" data-state={pageState === 'off' ? 'off' : 'ok'}>
          <span className="led" />
          <span>{pageState === 'sales-navigator' ? 'linkedin.com/sales' : pageState === 'linkedin' ? 'linkedin.com' : 'no host'}</span>
        </div>
        <div className="ftr-pill" data-state="off">
          <span className="led" />
          <span>people: {count}</span>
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

import React, { useRef, useState, useLayoutEffect } from 'react';

/**
 * Panel tab bar.
 *
 * Uses the `.tabs` / `.tab` / `.tab-pill` classes already shipped in popup.css
 * (and re-themed in embed-theme.css) — no new styling. The sliding pill is
 * positioned by measuring the active button, which is why it needs refs rather
 * than a CSS-only :checked trick.
 */
export default function TabBar({ tabs, activeTab, onChange }) {
  const containerRef = useRef(null);
  const buttonRefs = useRef({});
  const [pill, setPill] = useState({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const container = containerRef.current;
    const button = buttonRefs.current[activeTab];
    if (!container || !button) return undefined;

    const measure = () => {
      const containerBox = container.getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      setPill({
        left: buttonBox.left - containerBox.left,
        width: buttonBox.width,
        ready: true,
      });
    };

    measure();

    // The side panel is resizable, so the pill has to follow.
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(container);
    return () => observer?.disconnect();
  }, [activeTab, tabs]);

  return (
    <div className="tabs" ref={containerRef}>
      {pill.ready && (
        <span className="tab-pill" style={{ left: pill.left, width: pill.width }} />
      )}
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="tab"
          data-active={activeTab === tab.id}
          ref={(el) => {
            buttonRefs.current[tab.id] = el;
          }}
          onClick={() => onChange(tab.id)}
          title={tab.title || tab.label}
        >
          {tab.icon}
          <span>{tab.label}</span>
          {typeof tab.badge === 'number' && tab.badge > 0 && (
            <span className="badge">{tab.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}

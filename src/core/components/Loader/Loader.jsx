import React, { useEffect, useRef, useState } from 'react';
import * as I from '../Icon/Icon.jsx';

/**
 * Loader — full-screen overlay or inline spinner.
 *
 * Props:
 *   show       — boolean, controls visibility
 *   overlay    — when true (default), renders as a full-viewport modal overlay
 *   label      — primary text (e.g., "Saving…")
 *   subLabel   — secondary text (e.g., "Hang tight, syncing with backend")
 *   minMs      — minimum ms the loader stays visible after `show` flips false.
 *                Useful so a fast network call doesn't produce a single-frame flash.
 */
export default function Loader({
  show,
  overlay = true,
  label = 'Loading…',
  subLabel,
  minMs = 0,
}) {
  const [visible, setVisible] = useState(show);
  const startRef = useRef(null);

  useEffect(() => {
    if (show) {
      setVisible(true);
      startRef.current = Date.now();
      return;
    }
    if (startRef.current === null) {
      setVisible(false);
      return;
    }
    const elapsed = Date.now() - startRef.current;
    const remaining = Math.max(0, minMs - elapsed);
    const t = setTimeout(() => {
      setVisible(false);
      startRef.current = null;
    }, remaining);
    return () => clearTimeout(t);
  }, [show, minMs]);

  if (!visible) return null;

  const content = (
    <div className="loader-content">
      <I.Spinner className="loader-spinner" />
      {label && <div className="loader-label">{label}</div>}
      {subLabel && <div className="loader-sublabel">{subLabel}</div>}
    </div>
  );

  if (!overlay) return content;
  return <div className="loader-overlay">{content}</div>;
}

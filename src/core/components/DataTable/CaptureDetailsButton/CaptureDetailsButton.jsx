import React from "react";
import * as I from "core/components/Icon/Icon.jsx";

export default function CaptureDetailsButton({
  count = 0,
  onClick,
  disabled = false,
  active = false,
  onStop,
  label = "Visit",
  stopLabel = "Stop Capture",
  showInfoIcon = false,
}) {
  if (active) {
    return (
      <button className="btn btn-danger" onClick={onStop}>
        <I.Stop /> {stopLabel}
      </button>
    );
  }
  // Soft-disable (aria-disabled + guarded click) rather than the native
  // `disabled` attribute so the button (and its wrapper's tooltip) stay
  // hoverable when the action is unavailable.
  return (
    <button
      className={`btn btn-info${disabled ? " is-soft-disabled" : ""}`}
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled}
    >
      <I.Bolt /> {label} · {count || "0"}
      {showInfoIcon && (
        <>
          <span className="cd-info-sep" aria-hidden="true" />
          <span className="cd-info" aria-hidden="true">
            <I.Info />
          </span>
        </>
      )}
    </button>
  );
}

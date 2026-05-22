import React from "react";
import * as I from "../../../common/components/Icon.jsx";

export default function CaptureDetailsButton({
  count = 0,
  onClick,
  disabled = false,
  active = false,
  onStop,
  label = "Capture Details",
  stopLabel = "Stop Capture",
  title,
}) {
  if (active) {
    return (
      <button className="btn btn-danger" onClick={onStop}>
        <I.Stop /> {stopLabel}
      </button>
    );
  }
  return (
    <button
      className="btn btn-info"
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      <I.Bolt /> {label} · {count || "0"}
    </button>
  );
}

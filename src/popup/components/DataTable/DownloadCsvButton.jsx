import React from "react";
import * as I from "../../../common/components/Icon.jsx";

export default function DownloadCsvButton({
  onClick,
  disabled = false,
  filename,
  title,
}) {
  const tooltip =
    title ?? (filename ? `Download CSV · ${filename}` : "Download CSV");
  return (
    <button
      className="btn btn-icon"
      onClick={onClick}
      disabled={disabled}
      title={tooltip}
      aria-label={tooltip}
    >
      <I.Download />
    </button>
  );
}

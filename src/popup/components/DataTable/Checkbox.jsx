import React from "react";
import * as I from "../../../common/components/Icon.jsx";

export default function Checkbox({ checked = false, onChange, title, style }) {
  const handleClick = (e) => {
    e.stopPropagation();
    onChange?.(!checked);
  };
  return (
    <div
      className="checkbox"
      data-on={checked}
      onClick={handleClick}
      title={title}
      style={{ cursor: "pointer", ...style }}
    >
      {checked && <I.Check />}
    </div>
  );
}

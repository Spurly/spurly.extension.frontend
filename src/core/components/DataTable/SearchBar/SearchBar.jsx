import React from "react";
import * as I from "core/components/Icon/Icon.jsx";

export default function SearchBar({
  value,
  onChange,
  placeholder = "Search…",
  style,
}) {
  return (
    <div className="search" style={style}>
      <I.Search />
      <input
        className="input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

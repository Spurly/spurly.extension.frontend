/**
 * SessionSelector — session dropdown with rename/delete/create.
 * Wires straight into useSessions().
 */
import React, { useState, useRef, useEffect } from "react";
import * as I from "../../common/components/Icon.jsx";

export default function SessionSelector({
  sessions,
  currentId,
  counts,
  onSwitch,
  onRename,
  onDelete,
  onCreate,
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target))
        setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const current = sessions.find((s) => s.id === currentId);
  const startEdit = (s) => {
    setEditingId(s.id);
    setEditValue(s.name);
  };
  const commitEdit = () => {
    if (editingId && editValue.trim()) onRename(editingId, editValue.trim());
    setEditingId(null);
  };

  return (
    <div className="session-wrap" ref={wrapRef}>
      <button
        className={`session-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen((o) => !o)}
      >
        <div className="session-icon">
          <I.Logo />
        </div>
        <div className="session-meta">
          <div className="session-name">{current?.name || "—"}</div>
          <div className="session-sub">
            {/* {(counts?.[currentId] || 0)} profiles */}
            {current?.lastUpdated
              ? `updated ${formatRelative(current.lastUpdated)}`
              : ""}
          </div>
        </div>
        <div className="session-caret">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            width="14"
            height="14"
          >
            <path d="M7 10l5 5 5-5" />
          </svg>
        </div>
      </button>

      {open && (
        <div className="session-menu">
          <div className="session-menu-head">
            <span>Sessions</span>
            <span className="session-menu-count">{sessions.length}</span>
          </div>
          <div className="session-menu-list">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="session-item"
                data-active={s.id === currentId}
              >
                <button
                  className="session-item-main"
                  onClick={() => {
                    if (editingId !== s.id) {
                      onSwitch(s.id);
                      setOpen(false);
                    }
                  }}
                >
                  <span className="session-item-dot" />
                  <div className="session-item-meta">
                    {editingId === s.id ? (
                      <input
                        className="session-rename-input"
                        autoFocus
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitEdit();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        onBlur={commitEdit}
                      />
                    ) : (
                      <div
                        className="session-item-name"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startEdit(s);
                        }}
                      >
                        {s.name}
                      </div>
                    )}
                    <div className="session-item-sub">
                      created {formatRelative(s.createdAt)}
                    </div>
                  </div>
                </button>
                <div className="session-item-actions">
                  <button
                    className="btn-icon btn-ghost"
                    title="Rename"
                    onClick={(e) => {
                      e.stopPropagation();
                      startEdit(s);
                    }}
                  >
                    <I.Edit />
                  </button>
                  {sessions.length > 1 && (
                    <button
                      className="btn-icon btn-ghost"
                      title="Delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDelete(s);
                      }}
                    >
                      <I.Trash />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            className="session-new"
            onClick={() => {
              onCreate();
              setOpen(false);
            }}
          >
            <I.Plus /> New session
          </button>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{ minWidth: 260 }}
          >
            <p style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>
              Delete {counts?.[confirmDelete.id] || 0} profile
              {(counts?.[confirmDelete.id] || 0) !== 1 ? "s" : ""}? This can't
              be undone.
            </p>
            <div className="modal-actions">
              <button
                className="btn btn-sm"
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onDelete(confirmDelete.id);
                  setConfirmDelete(null);
                  setOpen(false);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatRelative(iso) {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

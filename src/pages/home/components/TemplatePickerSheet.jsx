import React, { useState, useEffect } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import { getTemplatesByType } from 'shared/features/messageTemplates/gateways/messageTemplates.gateway';

/**
 * Compact template chooser shown before a send.
 *
 * Deliberately NOT MessageTemplatesModal: that one is `width: 90%; max-width:
 * 700px` with `position: fixed`, which overflows the ~500px side panel on every
 * edge. This renders inside the tab as a bottom sheet, so it always fits.
 *
 * Props:
 *   action    — 'connection' | 'message'
 *   onPick    — (template | null) => void; null means "send without a note"
 *   onCancel  — () => void
 */
const TYPE_FOR_ACTION = {
  connection: 'CONNECTION_REQUEST',
  message: 'DIRECT_MESSAGE',
};

export default function TemplatePickerSheet({ action, recipientCount, onPick, onCancel }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isConnection = action === 'connection';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    getTemplatesByType(TYPE_FOR_ACTION[action], { limit: 100 })
      .then((result) => {
        if (cancelled) return;
        setTemplates(result.templates || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message || 'Could not load templates');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [action]);

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'absolute',
        // `.capture-only` has 16px padding and an absolute child is positioned
        // against the padding box, so plain `inset: 0` would leave an
        // uncovered frame around the dim layer. `.body` clips the overhang.
        inset: '-16px',
        zIndex: 40,
        background: 'rgba(0,0,0,0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        // `.capture-only` fills the full panel height, which in the native
        // side panel (unlike the fixed-size embedded popup) can be much
        // taller than this sheet's content — flush-to-bottom left a huge dead
        // gap above it. Centering keeps it next to the action regardless of
        // panel height.
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 420,
          maxHeight: '100%',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          background: 'var(--bg-1)',
          borderRadius: 16,
          border: '1px solid var(--line)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.18)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '14px 16px',
            borderBottom: '1px solid var(--line)',
            flex: '0 0 auto',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>
              Choose a {isConnection ? 'connection note' : 'message'}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 2 }}>
              Sending to {recipientCount} {recipientCount === 1 ? 'person' : 'people'}
            </div>
          </div>
          <button className="btn-icon btn-ghost" onClick={onCancel} title="Cancel">
            <I.X />
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: 12 }}>
          {loading && (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13 }}>
              Loading templates…
            </div>
          )}

          {!loading && error && (
            <div className="error-message">
              <I.AlertCircle /> {error}
            </div>
          )}

          {!loading && !error && templates.length === 0 && (
            <div style={{ padding: '18px 8px', textAlign: 'center' }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                No {isConnection ? 'connection note' : 'message'} templates yet
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                Create one in the Spurly web app
                {isConnection ? ', or send without a note below.' : ' to send messages.'}
              </div>
            </div>
          )}

          {!loading &&
            !error &&
            templates.map((template) => (
              <button
                key={template._id}
                type="button"
                onClick={() => onPick(template)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: 12,
                  marginBottom: 8,
                  borderRadius: 10,
                  border: '1px solid var(--line)',
                  background: 'var(--bg-1)',
                  cursor: 'pointer',
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                    fontSize: 13,
                    marginBottom: 3,
                  }}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    {template.name}
                  </span>
                  {template.isFavorite && (
                    <span style={{ color: 'var(--accent)', flex: '0 0 auto', display: 'flex' }}>
                      <I.Heart />
                    </span>
                  )}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--ink-3)',
                    lineHeight: 1.45,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {template.content}
                </div>
              </button>
            ))}
        </div>

        {/* Footer */}
        <div
          style={{
            flex: '0 0 auto',
            padding: 12,
            borderTop: '1px solid var(--line)',
            display: 'flex',
            gap: 8,
          }}
        >
          <button
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
            style={{ flex: '0 0 auto' }}
          >
            Cancel
          </button>
          {/* A blank invite is a legitimate (often higher-accepting) choice, and
              some LinkedIn accounts can't attach a note at all. */}
          {isConnection && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => onPick(null)}
              style={{ flex: 1, minWidth: 0 }}
            >
              Send without a note
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

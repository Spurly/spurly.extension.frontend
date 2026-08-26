/**
 * TemplatesTab — manage reusable copy for both outreach actions.
 *
 *   [ Connection request | Direct message ]   ← template type
 *   [ list of templates: favorite / edit / delete ]
 *   [ New template ]
 *
 * These are the same templates the Outreach tab prompts for before a send, and
 * the same records the web app reads — everything goes through the existing
 * /api/message-templates endpoints via the shared gateway.
 *
 * Styling deliberately reuses the classes already shipped in
 * MessageTemplatesModal.css and popup.css; no new theme.
 */
import React, { useState, useEffect, useCallback } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import {
  getTemplatesByType,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  toggleFavorite,
} from 'shared/features/messageTemplates/gateways/messageTemplates.gateway';
import 'shared/features/messageTemplates/components/MessageTemplatesModal.css';

const TYPES = [
  { id: 'CONNECTION_REQUEST', label: 'Connection note' },
  { id: 'DIRECT_MESSAGE', label: 'Message' },
];

// LinkedIn truncates invitation notes at 200 characters.
const CONNECTION_NOTE_LIMIT = 200;

const EMPTY_FORM = { name: '', subject: '', content: '', description: '' };

const TOKENS = ['{{name}}', '{{company}}', '{{title}}', '{{sender}}'];

export default function TemplatesTab({ onToast }) {
  const [activeType, setActiveType] = useState('CONNECTION_REQUEST');
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const isConnection = activeType === 'CONNECTION_REQUEST';

  const load = useCallback(async (type) => {
    setLoading(true);
    setError(null);
    try {
      const result = await getTemplatesByType(type, { limit: 100 });
      setTemplates(result.templates || []);
    } catch (err) {
      setError(err.message || 'Could not load templates');
      setTemplates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(activeType);
  }, [activeType, load]);

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const startEdit = (template) => {
    setEditingId(template._id);
    setForm({
      name: template.name || '',
      subject: template.subject || '',
      content: template.content || '',
      description: template.description || '',
    });
    setShowForm(true);
  };

  const insertToken = (token) => {
    const area = document.getElementById('template-content-area');
    if (!area) {
      setForm((f) => ({ ...f, content: f.content + token }));
      return;
    }
    const start = area.selectionStart;
    const end = area.selectionEnd;
    const next = form.content.slice(0, start) + token + form.content.slice(end);
    setForm((f) => ({ ...f, content: next }));
    setTimeout(() => {
      area.focus();
      area.selectionStart = area.selectionEnd = start + token.length;
    }, 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.content.trim() || saving) return;

    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        content: form.content.trim(),
        subject: isConnection ? '' : form.subject.trim(),
        description: form.description.trim(),
        type: activeType,
      };

      if (editingId) {
        const updated = await updateTemplate(editingId, payload);
        setTemplates((list) => list.map((t) => (t._id === editingId ? updated : t)));
        onToast?.({ tone: 'ok', text: 'Template updated' });
      } else {
        const created = await createTemplate({ ...payload, category: 'other' });
        setTemplates((list) => [created, ...list]);
        onToast?.({ tone: 'ok', text: 'Template created' });
      }
      closeForm();
    } catch (err) {
      setError(err.message || 'Could not save template');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e, template) => {
    e.stopPropagation();
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Delete "${template.name}"?`)) return;
    try {
      await deleteTemplate(template._id);
      setTemplates((list) => list.filter((t) => t._id !== template._id));
      if (editingId === template._id) closeForm();
      onToast?.({ tone: 'ok', text: 'Template deleted' });
    } catch (err) {
      setError(err.message || 'Could not delete template');
    }
  };

  const handleFavorite = async (e, template) => {
    e.stopPropagation();
    // Optimistic — the star is cosmetic, so a failed toggle just rolls back.
    setTemplates((list) =>
      list.map((t) => (t._id === template._id ? { ...t, isFavorite: !t.isFavorite } : t)),
    );
    try {
      await toggleFavorite(template._id);
    } catch (err) {
      setTemplates((list) =>
        list.map((t) => (t._id === template._id ? { ...t, isFavorite: template.isFavorite } : t)),
      );
      setError(err.message || 'Could not update favorite');
    }
  };

  const overNoteLimit = isConnection && form.content.length > CONNECTION_NOTE_LIMIT;

  // `.capture-only` is the same flex-column layout CaptureTab uses. Deliberately
  // NOT `.tab-panel`, which embed-theme.css forces to `display:block`.
  return (
    <div className="capture-only" style={{ minWidth: 0 }}>
      {/* Template type */}
      <div
        className="template-tabs-container"
        style={{ borderRadius: 8, flex: '0 0 auto', border: '1px solid var(--line)' }}
      >
        {TYPES.map((type) => (
          <button
            key={type.id}
            className="template-tab"
            data-active={activeType === type.id}
            onClick={() => {
              if (activeType === type.id) return;
              closeForm();
              setActiveType(type.id);
            }}
          >
            {type.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="error-message">
          <I.AlertCircle /> {error}
        </div>
      )}

      {/* One scroll region for form + list. Nesting two scrollers in a ~500px
          panel makes it very easy to lose the create form off-screen. */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: '1 1 auto',
          minHeight: 0,
          minWidth: 0,
          overflowY: 'auto',
          gap: 12,
        }}
      >
        {/* Create / edit form */}
        {showForm && (
          <div className="create-template-form" style={{ borderRadius: 8, border: '1px solid var(--surface-2)' }}>
            <h4>{editingId ? 'Edit template' : 'New template'}</h4>
            <form onSubmit={handleSubmit}>
              <input
                type="text"
                placeholder="Template name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={100}
                disabled={saving}
                autoFocus
              />

              {!isConnection && (
                <input
                  type="text"
                  placeholder="Subject (Sales Navigator InMail only)"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  maxLength={200}
                  disabled={saving}
                />
              )}

              <div className="token-bar">
                <span className="lbl">Insert</span>
                {TOKENS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    className="token-chip"
                    disabled={saving}
                    onClick={() => insertToken(token)}
                  >
                    {token}
                  </button>
                ))}
              </div>

              <textarea
                id="template-content-area"
                placeholder="Write your template. Tokens are filled per recipient when sending."
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                maxLength={5000}
                disabled={saving}
                rows={isConnection ? 4 : 6}
              />

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 11,
                  color: overNoteLimit ? 'var(--warn)' : 'var(--ink-3)',
                }}
              >
                <span>
                  {isConnection
                    ? `${form.content.length} / ${CONNECTION_NOTE_LIMIT} — LinkedIn truncates longer invitation notes`
                    : `${form.content.length} characters`}
                </span>
              </div>

              <input
                type="text"
                placeholder="Description (optional)"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                maxLength={500}
                disabled={saving}
              />

              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={saving || !form.name.trim() || !form.content.trim()}
                >
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create template'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* List */}
        <div
          className="templates-list"
          style={{ flex: '0 0 auto', minWidth: 0, overflow: 'visible', padding: 0 }}
        >
          {loading ? (
            <div className="loading-state">
              <div className="spinner" />
              <p>Loading templates…</p>
            </div>
          ) : templates.length === 0 ? (
            <div className="empty-state">
              <I.FileText />
              <h4>No templates yet</h4>
              <p>
                Create a {isConnection ? 'connection note' : 'message'} template to reuse it
                across sends.
              </p>
            </div>
          ) : (
            templates.map((template) => (
              <div
                key={template._id}
                className="template-item"
                onClick={() => startEdit(template)}
                data-active={editingId === template._id}
              >
                <div className="template-info">
                  <h4
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {template.name}
                  </h4>
                  {template.description && <p className="desc">{template.description}</p>}
                  {/* Two clamped lines reads better in a narrow panel than one
                      truncated line. */}
                  <p
                    className="preview"
                    style={{
                      whiteSpace: 'normal',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      lineHeight: 1.45,
                    }}
                  >
                    {template.content}
                  </p>
                </div>
                <div className="template-actions">
                  <button
                    className="btn-icon btn-ghost"
                    onClick={(e) => handleFavorite(e, template)}
                    title={template.isFavorite ? 'Unfavorite' : 'Favorite'}
                  >
                    {template.isFavorite ? <I.Heart /> : <I.HeartOutline />}
                  </button>
                  <button
                    className="btn-icon btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      startEdit(template);
                    }}
                    title="Edit template"
                  >
                    <I.Edit />
                  </button>
                  <button
                    className="btn-icon btn-ghost"
                    onClick={(e) => handleDelete(e, template)}
                    title="Delete template"
                  >
                    <I.Trash2 />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {!showForm && (
        <div className="capture-footer">
          {/* Label kept short — the fully-spelled-out version overflowed the
              button at panel width. */}
          <button className="btn btn-primary push-btn" onClick={startCreate}>
            <I.Plus /> New template
          </button>
        </div>
      )}
    </div>
  );
}

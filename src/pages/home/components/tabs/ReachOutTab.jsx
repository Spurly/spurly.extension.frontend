import React, { useState, useEffect } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import { getTemplates } from 'reachOut/gateways/template.gateway';
import { useInmailSend } from 'reachOut/hooks/useInmailSend.js';
import { useAuth } from 'shared/auth/hooks/useAuth';
import MessageTemplatesModal from 'shared/features/messageTemplates/components/MessageTemplatesModal.jsx';

// A profile counts as Sales Navigator if captured from Sales Nav (source) or
// its URL lives under linkedin.com/sales/. Everything else is a regular
// LinkedIn profile — those are messaged through LinkedIn's bottom-right compose
// overlay, which LinkedIn only renders when its page viewport is wide enough.
// When the side panel is narrow the overlay never opens, so the send fails; we
// warn the user to widen the panel before sending to such profiles.
const isSalesNavProfile = (p) =>
  p?.source === 'sales-navigator' ||
  (typeof p?.profileUrl === 'string' && p.profileUrl.includes('/sales/'));

export default function ReachOutTab({ capture, onToast }) {
  const { profiles, selectedIds, toggle } = capture;
  const [templates, setTemplates] = useState([]);
  const [tplId, setTplId] = useState(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [previewIdx, setPreviewIdx] = useState(0);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showWidthWarning, setShowWidthWarning] = useState(false);

  const { isSending, progress, startSending, stopSending } = useInmailSend();
  const { user } = useAuth();
  const senderName = (user?.name || '').split(' ')[0] || 'me';

  useEffect(() => {
    getTemplates().then((list) => {
      setTemplates(list);
      if (list[0]) {
        setTplId(list[0].id);
        setSubject(list[0].subject);
        setBody(list[0].body);
      }
    });
  }, []);

  const switchTpl = (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setTplId(id);
    setSubject(t.subject);
    setBody(t.body);
  };

  const insertToken = (token) => {
    const ta = document.getElementById('msg-area');
    if (!ta) { setBody((b) => b + token); return; }
    const start = ta.selectionStart, end = ta.selectionEnd;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    setTimeout(() => {
      ta.focus();
      ta.selectionStart = ta.selectionEnd = start + token.length;
    }, 0);
  };

  const recipients = profiles.filter((p) => selectedIds.has(p.profileUrl));
  const previewProfile = recipients[previewIdx] || recipients[0];

  const fill = (str, p) => {
    if (!p) return str;
    return str
      .replace(/\{\{name\}\}/g, (p.name || '').split(' ')[0])
      .replace(/\{\{company\}\}/g, p.company || '')
      .replace(/\{\{title\}\}/g, p.title || '')
      .replace(/\{\{sender\}\}/g, senderName);
  };

  const toggleRec = (p) => toggle(p);

  const handleSelectTemplate = (template) => {
    if (template) {
      if (template.subject) setSubject(template.subject);
      if (template.content) setBody(template.content);
    }
  };

  const sendable = recipients.length > 0 && body.trim().length > 0;
  const charCount = body.length;

  // Regular LinkedIn recipients rely on the width-sensitive compose overlay.
  const linkedInRecipientCount = recipients.filter(
    (p) => !isSalesNavProfile(p),
  ).length;

  const doSend = () => {
    const filled = recipients.map((p) => ({
      ...p,
      _subject: fill(subject, p),
      _body: fill(body, p),
    }));
    startSending(filled, { subject, body }, onToast);
  };

  const handleSendClick = () => {
    // Sending to a regular LinkedIn profile needs LinkedIn's compose overlay,
    // which only opens when the panel is at (or near) full width. Warn first so
    // the user can widen the panel; Sales Nav InMail is unaffected.
    if (linkedInRecipientCount > 0) {
      setShowWidthWarning(true);
      return;
    }
    doSend();
  };
  const initials = (n = '') => n.split(' ').map((s) => s[0] || '').slice(0, 2).join('');
  const hashHue = (s = '') => {
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 360;
  };

  const sentCount = progress.results.filter((r) => r.success).length;
  const failCount = progress.results.filter((r) => !r.success).length;
  const showResults = !isSending && progress.results.length > 0;

  return (
    <div className="tab-panel" data-active={true}>
      <div className="reach-grid">
        <div className="recipients glass">
          <div className="rec-head">
            <div className="titles">
              <h4>Recipients</h4>
              <span className="rec-count">{recipients.length} / {profiles.length}</span>
            </div>
          </div>
          <div className="rec-list">
            {profiles.length === 0 ? (
              <div className="empty">
                <div className="icon"><I.Send /></div>
                <h4>No profiles in this session</h4>
                <p>Capture some leads on the Explore tab first.</p>
              </div>
            ) : profiles.map((p) => (
              <div
                key={p.profileUrl}
                className="rec-row"
                data-selected={selectedIds.has(p.profileUrl)}
                onClick={() => !isSending && toggleRec(p)}
                style={isSending ? { pointerEvents: 'none', opacity: 0.6 } : {}}
              >
                <div className="checkbox"><I.Check /></div>
                <div className="avatar" style={{ '--h': hashHue(p.name) }}>{initials(p.name)}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="name">{p.name}</div>
                  <div className="sub">{p.title} · {p.company}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="composer glass">
          <div className="composer-head">
            <h4>Compose message</h4>
            <div className="template-tabs">
              {templates.map((t) => (
                <button
                  key={t.id}
                  className="template-tab"
                  data-active={tplId === t.id}
                  onClick={() => !isSending && switchTpl(t.id)}
                  disabled={isSending}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          <div className="composer-body">
            <div className="token-bar">
              <span className="lbl">Insert</span>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{name}}')}>{'{{name}}'}</button>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{company}}')}>{'{{company}}'}</button>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{title}}')}>{'{{title}}'}</button>
            </div>
            <div className="composer-edit">
              <input
                className="input subject-input"
                placeholder="Subject line…"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={isSending}
              />
              <textarea
                id="msg-area"
                className="textarea message-area"
                placeholder="Write your message. Use tokens to personalize each send…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={isSending}
              />
            </div>
            <div className="composer-foot">
              <div className="char-count">
                <b>{charCount}</b> chars · roughly {Math.max(1, Math.ceil(charCount / 220))} min read
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {isSending && (
                  <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                    {progress.current} / {progress.total}
                  </span>
                )}
                {isSending ? (
                  <button className="btn btn-ghost btn-sm" onClick={stopSending}>
                    <I.Stop /> Stop
                  </button>
                ) : (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={!sendable}
                    onClick={handleSendClick}
                  >
                    <I.Send /> Send to {recipients.length || 0}
                  </button>

                )}
              </div>
            </div>

            {showResults && (
              <div className="send-stats">
                <div className="pill" data-tone="ok">
                  <div className="v">{sentCount}</div>
                  <div className="k">sent</div>
                </div>
                <div className="pill" data-tone={failCount > 0 ? 'err' : undefined}>
                  <div className="v">{failCount}</div>
                  <div className="k">failed</div>
                </div>
                <div className="pill">
                  <div className="v">{progress.results.length}</div>
                  <div className="k">total</div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="preview-pane glass">
          <div className="preview-head">
            <h4>Live preview</h4>
            <div className="preview-cycle">
              <button
                className="btn-icon btn-ghost"
                disabled={previewIdx === 0}
                onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
              >
                <I.ChevLeft />
              </button>
              <span>{recipients.length ? previewIdx + 1 : 0} / {recipients.length}</span>
              <button
                className="btn-icon btn-ghost"
                disabled={previewIdx >= recipients.length - 1}
                onClick={() => setPreviewIdx((i) => Math.min(recipients.length - 1, i + 1))}
              >
                <I.ChevRight />
              </button>
            </div>
          </div>
          <div className="preview-body">
            {previewProfile ? (
              <>
                <div className="preview-card">
                  <div className="preview-recipient">
                    <div className="avatar" style={{ '--h': hashHue(previewProfile.name) }}>
                      {initials(previewProfile.name)}
                    </div>
                    <div>
                      <div className="name">{previewProfile.name}</div>
                      <div className="sub">{previewProfile.title} · {previewProfile.company}</div>
                    </div>
                  </div>
                  {subject && (
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      {fill(subject, previewProfile)}
                    </div>
                  )}
                  <div className="preview-msg">
                    {fill(body, previewProfile) || <span style={{ color: 'var(--ink-3)' }}>Empty message…</span>}
                  </div>
                </div>

              </>
            ) : (
              <div className="empty">
                <div className="icon"><I.Send /></div>
                <h4>No recipients selected</h4>
                <p>Select profiles from the recipients column to preview your personalized message.</p>
              </div>
            )}
          </div>
          <div style={{ padding: '12px', borderTop: '1px solid var(--surface-2)' }}>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setShowTemplatesModal(true)}
              style={{ width: '100%' }}
            >
              <I.FileText /> Message templates
            </button>
          </div>
        </div>

        {showTemplatesModal && (
          <MessageTemplatesModal
            type="DIRECT_MESSAGE"
            onSelect={handleSelectTemplate}
            onClose={() => setShowTemplatesModal(false)}
          />
        )}

        {/* LinkedIn compose-overlay width warning ------------------------ */}
        {showWidthWarning && (
          <div
            className="modal-overlay"
            onClick={() => setShowWidthWarning(false)}
          >
            <div
              className="modal warn-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="warn-modal-icon">
                <I.Warn />
              </div>
              <h3>Widen the panel before sending</h3>
              <p>
                {linkedInRecipientCount} selected profile
                {linkedInRecipientCount === 1 ? ' is' : 's are'} on LinkedIn.
                LinkedIn only opens its message box when the panel is at full
                width — if it’s narrowed, the message won’t send. Drag the
                panel’s left edge out to full width, then continue.
              </p>
              <div className="modal-actions">
                <button
                  className="btn"
                  onClick={() => setShowWidthWarning(false)}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setShowWidthWarning(false);
                    doSend();
                  }}
                >
                  <I.Send /> Send to {recipients.length || 0}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

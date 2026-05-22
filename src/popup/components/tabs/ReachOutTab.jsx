/**
 * ReachOutTab — recipients, composer, live preview.
 * Templates persist via templateStore.
 */
import React, { useState, useEffect } from 'react';
import * as I from '../../../common/components/Icon.jsx';
import { getTemplates } from 'templates/gateways/template-store';

export default function ReachOutTab({ capture, onToast }) {
  const { profiles, selectedIds, toggle } = capture;
  const [templates, setTemplates] = useState([]);
  const [tplId, setTplId] = useState(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [previewIdx, setPreviewIdx] = useState(0);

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
      .replace(/\{\{title\}\}/g, p.title || '');
  };

  const toggleRec = (p) => toggle(p);

  const sendable = recipients.length > 0 && body.trim().length > 0;
  const charCount = body.length;
  const initials = (n = '') => n.split(' ').map((s) => s[0] || '').slice(0, 2).join('');
  const hashHue = (s = '') => {
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 360;
  };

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
                onClick={() => toggleRec(p)}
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
                  onClick={() => switchTpl(t.id)}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
          <div className="composer-body">
            <div className="token-bar">
              <span className="lbl">Insert</span>
              <button className="token-chip" onClick={() => insertToken('{{name}}')}>{'{{name}}'}</button>
              <button className="token-chip" onClick={() => insertToken('{{company}}')}>{'{{company}}'}</button>
              <button className="token-chip" onClick={() => insertToken('{{title}}')}>{'{{title}}'}</button>
            </div>
            <div className="composer-edit">
              <input
                className="input subject-input"
                placeholder="Subject line…"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
              <textarea
                id="msg-area"
                className="textarea message-area"
                placeholder="Write your message. Use tokens to personalize each send…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
            <div className="composer-foot">
              <div className="char-count">
                <b>{charCount}</b> chars · roughly {Math.max(1, Math.ceil(charCount / 220))} min read
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!sendable}
                  onClick={() => onToast({ tone: 'ok', text: `Queued ${recipients.length} messages` })}
                >
                  <I.Send /> Send to {recipients.length || 0}
                </button>
              </div>
            </div>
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

                <div className="warn-banner">
                  <I.Warn />
                  <div>
                    <b>Sending limits.</b> ~100 connection messages/week. Drip respects 60–90s gaps.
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
        </div>
      </div>
    </div>
  );
}

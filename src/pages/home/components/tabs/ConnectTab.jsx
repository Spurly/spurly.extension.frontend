import React, { useState } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import { useConnectSend } from 'connect/hooks/useConnectSend.js';
import { useAuth } from 'shared/auth/hooks/useAuth';
import MessageTemplatesModal from 'shared/features/messageTemplates/components/MessageTemplatesModal.jsx';

const NOTE_LIMIT = 300;

export default function ConnectTab({ capture, onToast }) {
  const { profiles, selectedIds, toggle } = capture;
  const [note, setNote] = useState('');
  const [previewIdx, setPreviewIdx] = useState(0);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);

  const { isSending, progress, startSending, stopSending } = useConnectSend();
  const { user } = useAuth();
  const senderName = (user?.name || '').split(' ')[0] || 'me';

  const fill = (str, p) => {
    if (!p) return str;
    return str
      .replace(/\{\{name\}\}/g, (p.name || '').split(' ')[0])
      .replace(/\{\{company\}\}/g, p.company || '')
      .replace(/\{\{title\}\}/g, p.title || '')
      .replace(/\{\{sender\}\}/g, senderName);
  };

  const insertToken = (token) => {
    const ta = document.getElementById('connect-note-area');
    if (!ta) { setNote((n) => n + token); return; }
    const start = ta.selectionStart, end = ta.selectionEnd;
    const next = note.slice(0, start) + token + note.slice(end);
    if (next.length > NOTE_LIMIT) return;
    setNote(next);
    setTimeout(() => {
      ta.focus();
      ta.selectionStart = ta.selectionEnd = start + token.length;
    }, 0);
  };

  const handleSelectTemplate = (template) => {
    if (template && template.content) {
      setNote(template.content);
    }
  };

  const eligibleProfiles = profiles.filter((p) => p.connectionDegree !== 1);
  const recipients = eligibleProfiles.filter((p) => selectedIds.has(p.profileUrl));
  const previewProfile = recipients[previewIdx] || recipients[0];

  const charCount = note.length;
  const nearLimit = charCount > NOTE_LIMIT - 40;
  const overLimit = charCount > NOTE_LIMIT;
  const sendable = recipients.length > 0 && !overLimit;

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

        {/* Recipients */}
        <div className="recipients glass">
          <div className="rec-head">
            <div className="titles">
              <h4>Recipients</h4>
              <span className="rec-count">{recipients.length} / {eligibleProfiles.length}</span>
            </div>
          </div>
          <div className="rec-list">
            {profiles.length === 0 ? (
              <div className="empty">
                <div className="icon"><I.Plus /></div>
                <h4>No profiles in this session</h4>
                <p>Capture some leads on the Explore tab first.</p>
              </div>
            ) : profiles.map((p) => {
              const isFirstDegree = p.connectionDegree === 1;
              return (
                <div
                  key={p.profileUrl}
                  className="rec-row"
                  data-selected={!isFirstDegree && selectedIds.has(p.profileUrl)}
                  onClick={() => !isSending && !isFirstDegree && toggle(p)}
                  style={isFirstDegree || isSending ? { pointerEvents: 'none', opacity: 0.45 } : {}}
                  title={isFirstDegree ? 'Already connected — cannot send a connection request' : undefined}
                >
                  <div className="checkbox">{isFirstDegree ? null : <I.Check />}</div>
                  <div className="avatar" style={{ '--h': hashHue(p.name) }}>{initials(p.name)}</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {p.name}
                      {isFirstDegree && (
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-3)', background: 'var(--surface-2)', borderRadius: 4, padding: '1px 5px', letterSpacing: '0.03em' }}>1st</span>
                      )}
                    </div>
                    <div className="sub">{p.title} · {p.company}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Note composer */}
        <div className="composer glass">
          <div className="composer-head">
            <h4>Connection note</h4>
            <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>optional · max 300 chars</span>
          </div>
          <div className="composer-body">
            <div className="token-bar">
              <span className="lbl">Insert</span>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{name}}')}>{'{{name}}'}</button>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{company}}')}>{'{{company}}'}</button>
              <button className="token-chip" disabled={isSending} onClick={() => insertToken('{{title}}')}>{'{{title}}'}</button>
            </div>
            <div className="composer-edit">
              <textarea
                id="connect-note-area"
                className="textarea message-area"
                placeholder="Write a short note to personalize the request… or leave blank to send without a note."
                value={note}
                maxLength={NOTE_LIMIT}
                onChange={(e) => setNote(e.target.value)}
                disabled={isSending}
                style={{ minHeight: 120 }}
              />
            </div>
            <div className="composer-foot">
              <div
                className="char-count"
                style={overLimit ? { color: 'oklch(0.78 0.18 25)' } : nearLimit ? { color: 'var(--warn)' } : {}}
              >
                <b>{charCount}</b> / {NOTE_LIMIT}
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
                    onClick={() => {
                      const filled = recipients.map((p) => ({
                        ...p,
                        _note: fill(note, p),
                      }));
                      startSending(filled, { note }, onToast);
                    }}
                  >
                    <I.Plus /> Connect {recipients.length > 0 ? `(${recipients.length})` : ''}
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

        {/* Live preview */}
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
                  <div className="preview-msg">
                    {fill(note, previewProfile) || <span style={{ color: 'var(--ink-3)' }}>No note — blank request will be sent.</span>}
                  </div>
                </div>

              </>
            ) : (
              <div className="empty">
                <div className="icon"><I.Plus /></div>
                <h4>No recipients selected</h4>
                <p>Select profiles from the recipients column to preview your personalized note.</p>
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
            type="CONNECTION_REQUEST"
            onSelect={handleSelectTemplate}
            onClose={() => setShowTemplatesModal(false)}
          />
        )}
      </div>
    </div>
  );
}

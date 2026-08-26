/**
 * ReferralWidget
 * A small sticky floating button pinned to the bottom-right of the popup.
 * Clicking it opens a compact popover to invite a friend by email. Sending
 * surfaces a toast based on the API response (success or error).
 *
 * Props:
 *   - onToast({ tone, text }): push a toast (provided by the popup shell)
 */

import React, { useEffect, useRef, useState } from 'react';
import { getReferralInfo, sendReferralInvite } from '../gateways/referrals-api.js';
import './ReferralWidget.css';

const EMAIL_RE = /^\S+@\S+\.\S+$/;

export default function ReferralWidget({ onToast }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [code, setCode] = useState(null);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  // Lazily fetch the user's referral code the first time the panel is opened.
  useEffect(() => {
    if (!open || code) return;
    let cancelled = false;
    getReferralInfo()
      .then((res) => {
        if (!cancelled && res?.data?.referralCode) setCode(res.data.referralCode);
      })
      .catch(() => {
        /* non-fatal — the invite still works without showing the code */
      });
    return () => {
      cancelled = true;
    };
  }, [open, code]);

  // Focus the email field when the panel opens.
  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus();
  }, [open]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const notify = (toast) => {
    if (typeof onToast === 'function') onToast(toast);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = email.trim();

    if (!trimmed || !EMAIL_RE.test(trimmed)) {
      notify({ tone: 'warn', text: 'Enter a valid email address' });
      return;
    }

    try {
      setSending(true);
      const res = await sendReferralInvite(trimmed);
      notify({ tone: 'ok', text: res?.message || 'Referral invitation sent' });
      setEmail('');
      setOpen(false);
    } catch (err) {
      notify({ tone: 'warn', text: err?.message || 'Could not send invitation' });
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be unavailable — ignore */
    }
  };

  return (
    <div className="referral-widget" ref={rootRef}>
      {open && (
        <div className="referral-panel" role="dialog" aria-label="Refer a friend">
          <div className="referral-panel__head">
            <span className="referral-panel__title">Refer a friend</span>
            <button
              type="button"
              className="referral-panel__close"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          <p className="referral-panel__sub">
            Earn <strong>100 credits</strong> for every friend who signs up with your code.
          </p>

          <form className="referral-panel__form" onSubmit={handleSend}>
            <input
              ref={inputRef}
              type="email"
              className="referral-panel__input"
              placeholder="friend@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={sending}
            />
            <button type="submit" className="referral-panel__send" disabled={sending}>
              {sending ? 'Sending…' : 'Send invite'}
            </button>
          </form>

          {code && (
            <button
              type="button"
              className="referral-panel__code"
              onClick={handleCopy}
              title="Copy your referral code"
            >
              <span className="referral-panel__code-label">Your code</span>
              <span className="referral-panel__code-value">{code}</span>
              <span className="referral-panel__code-copy">{copied ? 'Copied!' : 'Copy'}</span>
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        className={`referral-fab${open ? ' is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label="Refer a friend"
        title="Refer a friend"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M20 12v9H4v-9M2 7h20v5H2V7zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="referral-fab__label">Refer</span>
      </button>
    </div>
  );
}

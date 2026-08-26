/**
 * Subscribe Screen
 * The extension's paywall. Shown by ProtectedRoute whenever the signed-in
 * account has no active subscription.
 *
 * Deliberately does NOT attempt checkout inside the side panel. Cashfree's
 * hosted checkout expects a full-width browser context and involves UPI app
 * handoffs and bank redirects — cramming that into a ~400px panel would be
 * miserable and fragile. The panel's job is to explain the block and hand
 * off to the web app, which already owns the whole payment flow.
 */

import React, { useState } from 'react';
import { useSubscription } from 'shared/features/subscription/context/SubscriptionContext.jsx';
import { WEB_APP_URL } from 'shared/constants/api.js';
import './SubscribeScreen.css';

function openSubscribePage() {
  const url = `${WEB_APP_URL}/subscribe`;
  // chrome.tabs is available in the side panel; window.open is the fallback
  // for any context where it isn't (and for plain-browser dev rendering).
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    chrome.tabs.create({ url });
  } else {
    window.open(url, '_blank', 'noopener');
  }
}

export default function SubscribeScreen() {
  const { status, refresh, isLoading } = useSubscription();
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState(null);

  const state = status?.status;
  const isPending = state === 'pending_authorization';

  async function onRefresh() {
    setChecking(true);
    setNotice(null);
    const summary = await refresh();
    setChecking(false);
    if (summary?.status !== 'active') {
      setNotice("Still not active — if you just paid, give it a few seconds and try again.");
    }
    // When it IS active, ProtectedRoute re-renders into the app on its own;
    // no navigation needed here.
  }

  let title = 'Subscribe to use Spurly';
  let body =
    'Your account needs an active subscription before you can capture leads or run outreach.';

  if (state === 'past_due') {
    title = 'Your access has ended';
    body =
      "Your last payment either didn't go through or your 30-day access window has ended. Pay again to pick up where you left off.";
  } else if (isPending) {
    title = 'Finishing your payment';
    body =
      "We haven't had confirmation of your payment yet. If you just paid, give it a few seconds and refresh.";
  }

  return (
    <div className="sp-sub">
      <div className="sp-sub__card">
        <h2 className="sp-sub__title">{title}</h2>
        <p className="sp-sub__body">{body}</p>

        {notice && <p className="sp-sub__notice">{notice}</p>}

        {!isPending && (
          <button type="button" className="sp-sub__btn" onClick={openSubscribePage}>
            Open Spurly to subscribe
          </button>
        )}

        <button
          type="button"
          className="sp-sub__btn sp-sub__btn--ghost"
          onClick={onRefresh}
          disabled={checking || isLoading}
        >
          {checking ? 'Checking…' : 'Already paid? Refresh'}
        </button>

        <p className="sp-sub__foot">
          Payment opens in a new tab. Come back here and hit refresh once it's done.
        </p>
      </div>
    </div>
  );
}

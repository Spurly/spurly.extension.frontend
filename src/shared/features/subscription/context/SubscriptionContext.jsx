/**
 * Subscription Context
 * App-wide paywall state for the extension, mirroring the web app's
 * SubscriptionContext so both surfaces gate on the same rule.
 *
 * Two independent inputs, because the extension has two processes:
 *   1. GET /subscriptions/me — the authoritative check, run here in the panel.
 *   2. A chrome.storage flag set by the background worker when it gets a 402.
 *      The worker has no `window` and no UI, so storage is the only channel
 *      it has to say "the backend just refused this account for billing".
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from 'shared/auth/hooks/useAuth';
import { fetchSubscriptionStatus } from '../gateways/subscription-api.js';
import {
  getSubscriptionBlocked,
  clearSubscriptionBlocked,
} from '../subscriptionBlock.js';
import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';

const SubscriptionContext = createContext(null);

export function SubscriptionProvider({ children }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [status, setStatus] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!isAuthenticated) {
      setStatus(null);
      setIsLoading(false);
      return null;
    }
    setIsLoading(true);
    setError(null);
    try {
      const summary = await fetchSubscriptionStatus();
      setStatus(summary);
      // A confirmed-active account clears any stale block the worker set —
      // otherwise a single 402 from before the user paid would keep the
      // paywall up forever, even once their payment landed.
      if (summary?.status === 'active') {
        await clearSubscriptionBlocked();
      }
      return summary;
    } catch (err) {
      setError(err.message || 'Could not check subscription status');
      // Deliberately do NOT clear a previously-good status on a transient
      // fetch failure. Showing a stale "active" to someone who has paid is a
      // far better failure mode than throwing up a paywall because one
      // request timed out. The gate still fails closed the first time
      // (status starts null), i.e. before we've ever heard back successfully.
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  // Check on mount and whenever auth flips. Also pick up a block the worker
  // recorded while the panel was closed.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    (async () => {
      const summary = await refresh();
      if (cancelled) return;
      if (summary?.status !== 'active') {
        const blocked = await getSubscriptionBlocked();
        if (!cancelled && blocked) {
          setStatus((prev) => ({ ...(prev || {}), status: prev?.status || 'past_due' }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, refresh]);

  /**
   * React live to a 402 the background worker hits while the panel is open —
   * a campaign draining its queue, or a capture fired from a LinkedIn page.
   * Without this, a user whose window lapsed mid-session would keep seeing
   * the full UI while every background action silently failed.
   */
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return undefined;

    const onChanged = (changes, areaName) => {
      if (areaName !== 'local') return;
      const change = changes[STORAGE_KEYS.SUBSCRIPTION_BLOCKED];
      if (change && change.newValue) {
        setStatus((prev) => ({ ...(prev || {}), status: 'past_due' }));
      }
    };

    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  // Same-document signal, for anything in the panel that calls apiCall
  // directly (api-client dispatches this on 402).
  useEffect(() => {
    const handleSubscriptionRequired = () => {
      setStatus((prev) => ({ ...(prev || {}), status: 'past_due' }));
    };
    window.addEventListener('subscription-required', handleSubscriptionRequired);
    return () => window.removeEventListener('subscription-required', handleSubscriptionRequired);
  }, []);

  const isActive = status?.status === 'active';

  return (
    <SubscriptionContext.Provider value={{ status, isActive, isLoading, error, refresh }}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const context = useContext(SubscriptionContext);
  if (!context) {
    throw new Error('useSubscription must be used within SubscriptionProvider');
  }
  return context;
}

export default SubscriptionContext;

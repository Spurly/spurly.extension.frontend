/**
 * Credits Context
 * Manages credit balance state globally so all components share the same state
 * Prevents multiple instances of useCredits hook from having stale data
 */

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getCreditBalance, fetchActionCosts, getActionCosts, isActionBillingEnabled } from '../gateways/credits-api.js';
import { useAuth } from 'shared/auth/hooks/useAuth.js';

const CreditsContext = createContext(null);
const CACHE_DURATION = 30000; // Cache balance for 30 seconds

/**
 * CreditsProvider - Wrap your app with this to provide credits context
 */
export function CreditsProvider({ children }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [balance, setBalance] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastFetch, setLastFetch] = useState(null);
  // Live per-action credit costs (DB-backed, fetched once after auth). Starts
  // at the fallback defaults so the UI always has usable values.
  const [costs, setCosts] = useState(() => getActionCosts());
  // Live per-action billing flags (true = charges credits, false = free).
  // Mirrors the gateway's module map into React state for display/reactivity.
  const [billing, setBilling] = useState(() => ({
    PROFILE_CARD: isActionBillingEnabled('PROFILE_CARD'),
    PROFILE_DETAILS: isActionBillingEnabled('PROFILE_DETAILS'),
    SEND_CONNECTION: isActionBillingEnabled('SEND_CONNECTION'),
    SEND_MESSAGE: isActionBillingEnabled('SEND_MESSAGE'),
  }));

  // Pull the latest costs + billing flags from the backend and reflect them in
  // state. Used after auth and whenever the panel becomes visible/focused, so
  // an admin toggle propagates without any polling.
  const refreshCosts = useCallback(async () => {
    const result = await fetchActionCosts();
    if (result.success) {
      if (result.costs) setCosts(result.costs);
      if (result.billing) setBilling(result.billing);
    }
    return result;
  }, []);

  /**
   * Fetch user's credit balance from backend
   */
  const fetch = useCallback(async (forceRefresh = false) => {
    // Return cached balance if recent and not forcing refresh
    if (!forceRefresh && lastFetch && Date.now() - lastFetch < CACHE_DURATION) {
      return { success: true, balance };
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await getCreditBalance();

      if (result.success) {
        setBalance(result.balance);
        setLastFetch(Date.now());
        return { success: true, balance: result.balance };
      } else {
        setError(result.message);
        return { success: false, message: result.message };
      }
    } catch (err) {
      console.error('[Credits] fetch error:', err);
      const errorMsg = err?.message || 'Failed to fetch credits';
      setError(errorMsg);
      return { success: false, message: errorMsg };
    } finally {
      setIsLoading(false);
    }
  }, [balance, lastFetch]);

  /**
   * Force refresh balance from backend
   */
  const refresh = useCallback(async () => {
    const result = await fetch(true);
    return result;
  }, [fetch]);

  /**
   * Optimistically update balance (before API response)
   * Useful for immediate UI feedback
   */
  const optimisticDeduct = useCallback((amount) => {
    if (balance !== null) {
      const newBalance = Math.max(0, balance - amount);
      setBalance(newBalance);
    }
  }, [balance]);

  /**
   * Revert optimistic update if API fails
   */
  const revertOptimisticDeduct = useCallback((amount) => {
    if (balance !== null) {
      const newBalance = balance + amount;
      setBalance(newBalance);
    }
  }, [balance]);

  // Fetch balance only after authentication is confirmed
  useEffect(() => {
    if (authLoading) {
      return;
    }
    if (!isAuthenticated) {
      setBalance(null);
      setLastFetch(null);
      setIsLoading(false);
      return;
    }
    fetch();
    // Load live action costs + billing flags once after auth. On failure the
    // fallback defaults remain in place, so the UI keeps working. Freshness
    // afterward is handled just-in-time before each action (in the action
    // hooks) and by self-healing from the deduct response — no focus/visibility
    // refresh, which fired excessively during live capture.
    refreshCosts();
  }, [isAuthenticated, authLoading, fetch, refreshCosts]);

  const value = {
    balance,
    isLoading,
    error,
    costs,
    billing,
    refresh,
    refreshCosts,
    optimisticDeduct,
    revertOptimisticDeduct,
  };

  return (
    <CreditsContext.Provider value={value}>
      {children}
    </CreditsContext.Provider>
  );
}

/**
 * useCredits hook - Use this in any component to access credits state and actions
 * All components using this hook will share the same balance state
 * @example
 * const { balance, refresh, optimisticDeduct } = useCredits();
 */
export function useCredits() {
  const context = useContext(CreditsContext);

  if (!context) {
    throw new Error('useCredits must be used within CreditsProvider');
  }

  return context;
}

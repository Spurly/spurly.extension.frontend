/**
 * useCredits Hook
 * Manages user credit balance, fetching, and caching
 *
 * Usage:
 *   const { balance, isLoading, error, refresh } = useCredits();
 */

import { useState, useEffect, useCallback } from 'react';
import { getUserCredits, getCreditBalance } from '../gateways/credits-api.js';

const CACHE_DURATION = 30000; // Cache balance for 30 seconds

export function useCredits() {
  const [balance, setBalance] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastFetch, setLastFetch] = useState(null);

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
  const refresh = useCallback(() => {
    return fetch(true);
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
      setBalance(balance + amount);
    }
  }, [balance]);

  // Fetch balance on component mount
  useEffect(() => {
    fetch();
  }, []);

  return {
    balance,
    isLoading,
    error,
    refresh,
    optimisticDeduct,
    revertOptimisticDeduct,
  };
}

/**
 * Credits API Gateway
 * Handles all credit-related API calls to the backend
 */

import { getToken } from 'shared/utils/tokenManager.js';
import { API_BASE_URL } from 'shared/constants/api.js';

/**
 * Default / fallback credit cost per action.
 *
 * The backend DB is the source of truth and recomputes the cost on every
 * deduction. These values are used ONLY for the pre-flight balance check and
 * optimistic UI, and as a fallback before live costs have been fetched (or if
 * the fetch fails) — so the UI never breaks and billing is always correct.
 */
export const DEFAULT_ACTION_COSTS = {
  PROFILE_CARD: 0.5,
  PROFILE_DETAILS: 1,
  SEND_CONNECTION: 5,
  SEND_MESSAGE: 8,
};

// Mutable live cost map, populated by fetchActionCosts(). Starts at the
// defaults so callers always get a usable value. We mutate this same object
// (rather than reassigning) so ACTION_CREDIT_COSTS stays a live reference.
const _liveCosts = { ...DEFAULT_ACTION_COSTS };

// Per-action billing flags from the backend. true => charge credits (default),
// false => the action is FREE (admin disabled billing for it). Defaults to all
// true so behavior is unchanged until the live flags load.
const _billing = {
  PROFILE_CARD: true,
  PROFILE_DETAILS: true,
  SEND_CONNECTION: true,
  SEND_MESSAGE: true,
};

/**
 * Live cost map. Kept as a stable reference that fetchActionCosts() updates
 * in place. Prefer getActionCost(feature) for the freshest single value.
 */
export const ACTION_CREDIT_COSTS = _liveCosts;

/**
 * Get the current cost for a single feature (live value or fallback).
 * @param {string} feature - e.g. 'SEND_CONNECTION', 'PROFILE_CARD'
 * @returns {number}
 */
export function getActionCost(feature) {
  const value = _liveCosts[feature];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return DEFAULT_ACTION_COSTS[feature] ?? 0;
}

/**
 * Whether credits are charged for a feature. Defaults to true (charge) until
 * the live flags load, so nothing is accidentally free on a slow/failed fetch.
 * @param {string} feature
 * @returns {boolean}
 */
export function isActionBillingEnabled(feature) {
  return _billing[feature] !== false;
}

/**
 * Effective cost used for ALL gating and optimistic-UI math: the real cost
 * when billing is on for the action, or 0 when the admin has made it free.
 * Using this everywhere means a disabled action never blocks the user and
 * never optimistically subtracts from the displayed balance.
 * @param {string} feature
 * @returns {number}
 */
export function getEffectiveActionCost(feature) {
  return isActionBillingEnabled(feature) ? getActionCost(feature) : 0;
}

/**
 * Snapshot of the current live cost map.
 * @returns {Object}
 */
export function getActionCosts() {
  return { ..._liveCosts };
}

/**
 * Fetch the latest action costs from the backend (DB-backed) and merge them
 * into the live cost map. Safe to call repeatedly; on failure the existing
 * values are kept.
 * @returns {Promise<{success: boolean, costs?: Object, message?: string}>}
 */
export async function fetchActionCosts() {
  try {
    const token = await getToken();
    if (!token) {
      return { success: false, message: 'No authentication token found' };
    }

    const response = await fetch(`${API_BASE_URL}/credits/costs`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await response.json();

    if (response.ok && data.success && data.data?.costs) {
      // Merge in place so ACTION_CREDIT_COSTS keeps the same reference.
      Object.assign(_liveCosts, data.data.costs);
      // Merge per-action billing flags (may be absent on older backends, in
      // which case the defaults of "true" remain and billing stays on).
      if (data.data.billing && typeof data.data.billing === 'object') {
        Object.assign(_billing, data.data.billing);
      }
      return { success: true, costs: { ..._liveCosts }, billing: { ..._billing } };
    }

    return { success: false, message: data.message || 'Failed to fetch action costs' };
  } catch (error) {
    console.error('[Credits API] Fetch action costs error:', error);
    return { success: false, message: error.message || 'Failed to fetch action costs' };
  }
}

/**
 * Get current user's credit balance and transaction history
 * @returns {Promise<{success: boolean, data: Object, message: string}>}
 */
export async function getUserCredits(limit = 50, skip = 0) {
  try {
    const token = await getToken();
    if (!token) {
      throw new Error('No authentication token found');
    }

    const url = new URL(`${API_BASE_URL}/user/credits`);
    url.searchParams.append('limit', limit);
    url.searchParams.append('skip', skip);

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch credits');
    }

    return data;
  } catch (error) {
    console.error('[Credits API] Get credits error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch credits',
    };
  }
}

/**
 * Get user's current credit balance only (lightweight)
 * Useful for quick balance checks without full history
 * @returns {Promise<{success: boolean, balance: number, message: string}>}
 */
export async function getCreditBalance() {
  try {
    const result = await getUserCredits(1, 0);
    if (result.success && result.data?.user) {
      return {
        success: true,
        balance: result.data.user.creditBalance,
      };
    }
    return {
      success: false,
      message: result.message || 'Failed to fetch balance',
    };
  } catch (error) {
    console.error('[Credits API] Get balance error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch balance',
    };
  }
}

/**
 * Deduct credits for a successfully-completed action (connect / reachout).
 * Cost is computed server-side from the feature; we only send the feature and
 * how many actions succeeded. Call this once per successful action so credits
 * are only charged when the action actually went through.
 *
 * @param {'SEND_CONNECTION'|'SEND_MESSAGE'} feature - Action feature
 * @param {number} count - Number of successful actions (default 1)
 * @returns {Promise<{success: boolean, balance?: number, message?: string}>}
 */
export async function deductActionCredit(feature, count = 1) {
  try {
    const token = await getToken();
    if (!token) {
      throw new Error('No authentication token found');
    }

    const response = await fetch(`${API_BASE_URL}/user/credits/deduct`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ feature, count }),
    });

    const data = await response.json();

    // Self-heal: the deduct endpoint reports the action's current billing flag.
    // Reconcile our local map from it so an in-progress session reflects an
    // admin toggle after the very first action, without any polling.
    if (typeof data?.data?.billingEnabled === 'boolean') {
      _billing[feature] = data.data.billingEnabled;
    }

    if (!response.ok || !data.success) {
      // 429 = plan daily limit reached — surface this distinctly so callers
      // (background.js) can stop the session and show an appropriate toast.
      return {
        success: false,
        limitReached: response.status === 429,
        message: data.message || 'Failed to deduct credits',
      };
    }

    return {
      success: true,
      limitReached: false,
      balance: data.data?.creditBalance,
      creditsDeducted: data.data?.creditsDeducted,
    };
  } catch (error) {
    console.error('[Credits API] Deduct action credit error:', error);
    return {
      success: false,
      limitReached: false,
      message: error.message || 'Failed to deduct credits',
    };
  }
}

/**
 * Calculate credits needed for a capture operation
 * @param {number} profileCount - Number of profiles to capture
 * @param {string} type - 'PROFILE_CARD' or 'PROFILE_DETAILS'
 * @returns {number} Credits needed
 */
export function calculateCreditsNeeded(profileCount, type = 'PROFILE_CARD') {
  // Effective cost: 0 when billing is disabled for the action, so pre-flight
  // checks pass and the user is never blocked on a free action.
  return profileCount * getEffectiveActionCost(type);
}

/**
 * Check if user has enough credits for an operation
 * @param {number} currentBalance - User's current balance
 * @param {number} creditsNeeded - Credits required
 * @returns {boolean} True if user has enough credits
 */
export function hasEnoughCredits(currentBalance, creditsNeeded) {
  return currentBalance >= creditsNeeded;
}

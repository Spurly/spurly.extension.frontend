/**
 * Subscription Gateway
 * Reads the signed-in account's paywall status from the backend.
 *
 * Mirrors the web app's /subscriptions/me contract exactly — same endpoint,
 * same status enum ('none' | 'pending_authorization' | 'active' | 'past_due')
 * — so the extension and the web app can never disagree about whether an
 * account has access.
 */

import { apiCall } from 'shared/common/api-client.js';

/**
 * Fetch the current account's subscription status.
 *
 * Note this endpoint is deliberately NOT behind requireActiveSubscription on
 * the backend — an unpaid user must be able to read "you are unpaid", or the
 * paywall could never tell them why they're blocked.
 *
 * @returns {Promise<{status: string, currentCycleEnd: string|null, lastChargeStatus: string|null}>}
 */
export async function fetchSubscriptionStatus() {
  const response = await apiCall('/subscriptions/me', { method: 'GET' });
  // Standard { success, message, data, status } envelope.
  return response?.data || { status: 'none' };
}

export default { fetchSubscriptionStatus };

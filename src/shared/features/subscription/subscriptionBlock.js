/**
 * Subscription block flag — the bridge between the background service worker
 * and the side panel's paywall.
 *
 * The worker can't dispatch DOM events (no `window`) and can't render UI, so
 * when it gets a 402 it records the fact in chrome.storage.local. The side
 * panel's SubscriptionProvider watches that key and flips to the paywall.
 *
 * Worker-safe by design: chrome.storage is available in both contexts, and
 * every call is wrapped so a storage failure can never take down a capture
 * or campaign job.
 */

import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';

/**
 * Record that the backend refused a request for billing reasons.
 * @param {string} [message] - the server's explanation, shown in the panel.
 */
export async function flagSubscriptionBlocked(message) {
  try {
    await chrome.storage.local.set({
      [STORAGE_KEYS.SUBSCRIPTION_BLOCKED]: {
        blockedAt: Date.now(),
        message: message || 'An active subscription is required to use Spurly.',
      },
    });
  } catch (err) {
    console.error('[Subscription] Could not record the billing block:', err);
  }
}

/** Clear the flag — called once a status check confirms the account is active. */
export async function clearSubscriptionBlocked() {
  try {
    await chrome.storage.local.remove(STORAGE_KEYS.SUBSCRIPTION_BLOCKED);
  } catch (err) {
    console.error('[Subscription] Could not clear the billing block:', err);
  }
}

/** Read the current flag, or null when there isn't one. */
export async function getSubscriptionBlocked() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SUBSCRIPTION_BLOCKED);
    return result?.[STORAGE_KEYS.SUBSCRIPTION_BLOCKED] || null;
  } catch (err) {
    console.error('[Subscription] Could not read the billing block:', err);
    return null;
  }
}

export default {
  flagSubscriptionBlocked,
  clearSubscriptionBlocked,
  getSubscriptionBlocked,
};

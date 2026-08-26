/**
 * API Client
 * Shared HTTP client for the LinkedIn Capture backend.
 * Automatically includes the JWT token in headers and handles auth errors.
 * Feature gateways (auth/sessions/profiles) build on top of `apiCall`.
 */

import { getToken, clearToken, clearUser } from './storage.js';
import { API_BASE_URL } from 'shared/constants/api.js';

/**
 * Dispatch a DOM CustomEvent when running somewhere that has a `window`.
 *
 * apiCall runs in BOTH the side panel (a normal document) and the background
 * service worker (no `window` at all). An unguarded window.dispatchEvent in
 * the worker throws "window is not defined", which then masks the real HTTP
 * error it was trying to report — you'd see a ReferenceError instead of
 * "Authentication failed". Guarding keeps the worker reporting real causes.
 */
function notifyUi(eventName, detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(eventName, { detail }));
}

/**
 * Make API request with automatic token injection
 * @param {string} endpoint - API endpoint (e.g., '/auth/linkedin/callback', '/sessions')
 * @param {Object} options - Fetch options (method, body, headers, etc.)
 * @returns {Promise<Object>} Parsed JSON response
 * @throws {Error} API error or network error
 */
export async function apiCall(endpoint, options = {}) {
  const token = await getToken();

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  // Add token to Authorization header if available
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = `${API_BASE_URL}${endpoint}`;

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    });

    // Safely parse JSON — handle empty responses
    const text = await response.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (parseError) {
        throw new Error(`Server returned invalid JSON. Is the backend running at ${API_BASE_URL}?`);
      }
    } else {
      throw new Error(`Empty response from server. Is the backend running at ${API_BASE_URL}?`);
    }

    // Handle auth errors
    if (response.status === 401 || response.status === 403) {
      // Clear stored credentials on auth failure
      await clearToken();
      await clearUser();

      // Dispatch custom event so UI can react (e.g., redirect to login)
      notifyUi('auth-error', { status: response.status, message: data.message });

      throw new Error(data.message || 'Authentication failed');
    }

    /**
     * 402 Payment Required — the account is signed in and valid, but has no
     * active subscription (requireActiveSubscription on the backend).
     *
     * Deliberately NOT treated like 401: the session is fine, so clearing the
     * token and bouncing to the login screen would be both wrong and
     * confusing ("why am I logged out? I just logged in"). Instead we leave
     * auth alone and tell the UI to show the paywall, which is what
     * SubscriptionProvider listens for.
     *
     * The thrown error is tagged so any caller that catches it can tell a
     * billing block apart from a genuine failure instead of surfacing the
     * raw message in a toast.
     */
    if (response.status === 402) {
      notifyUi('subscription-required', { status: 402, message: data.message });

      const error = new Error(data.message || 'An active subscription is required to use Spurly.');
      error.code = 'SUBSCRIPTION_REQUIRED';
      error.status = 402;
      throw error;
    }

    if (!response.ok) {
      throw new Error(data.message || `API error: ${response.status}`);
    }

    return data;
  } catch (error) {
    console.error(`[API] Error calling ${endpoint}:`, error);
    throw error;
  }
}

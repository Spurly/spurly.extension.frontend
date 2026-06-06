/**
 * API Client
 * Shared HTTP client for the LinkedIn Capture backend.
 * Automatically includes the JWT token in headers and handles auth errors.
 * Feature gateways (auth/sessions/profiles) build on top of `apiCall`.
 */

import { getToken, clearToken, clearUser } from './storage.js';
import { API_BASE_URL } from 'shared/constants/api.js';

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
      window.dispatchEvent(new CustomEvent('auth-error', {
        detail: { status: response.status, message: data.message }
      }));

      throw new Error(data.message || 'Authentication failed');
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

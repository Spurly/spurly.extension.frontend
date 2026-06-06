/**
 * Auth gateway
 * LinkedIn OAuth + email/password authentication endpoints.
 */

import { apiCall } from 'shared/common/api-client';
import {
  getToken,
  setToken,
  clearToken,
  getUser,
  setUser,
  clearUser,
} from 'shared/common/storage';

// Re-export credential helpers so all auth concerns import from one gateway.
export { getToken, setToken, clearToken, getUser, setUser, clearUser };

/**
 * Get LinkedIn OAuth authorization URL
 * @returns {Promise<Object>} { redirectUrl }
 */
export async function getLinkedInAuthUrl() {
  return apiCall('/auth/linkedin/request', { method: 'GET' });
}

/**
 * Exchange LinkedIn authorization code for JWT token
 * @param {string} code - Authorization code from LinkedIn
 * @returns {Promise<Object>} { user, token }
 */
export async function exchangeLinkedInCode(code) {
  const result = await apiCall('/auth/linkedin/callback', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });

  // Store token and user
  if (result.data?.token) {
    await setToken(result.data.token);
    await setUser(result.data.user);
  }

  return result;
}

/**
 * Login with email/password
 * @param {Object} credentials - { email, password }
 * @returns {Promise<Object>} { user, token }
 */
export async function login(credentials) {
  const result = await apiCall('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  // Store token and user
  if (result.data?.token) {
    await setToken(result.data.token);
    await setUser(result.data.user);
  }

  return result;
}

/**
 * Logout - clears local credentials
 */
export async function logout() {
  await clearToken();
  await clearUser();
}

/**
 * Get current user profile
 * @returns {Promise<Object>} User data
 */
export async function getCurrentUser() {
  return apiCall('/auth/me', { method: 'GET' });
}

/**
 * Auth gateway
 * Email/password authentication endpoints.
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
 * Register a new account with email/password
 * @param {Object} credentials - { name, email, password, confirmPassword }
 * @returns {Promise<Object>} { user, token }
 */
export async function register(credentials) {
  const result = await apiCall('/auth/register', {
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
 * Step 1 of OTP signup: request an email verification code.
 * No account is created yet — the backend emails a 6-digit code.
 * @param {Object} credentials - { name, email, password, confirmPassword, referralCode? }
 * @returns {Promise<Object>} Response with { data: { email } }
 */
export async function requestSignupOtp(credentials) {
  return apiCall('/auth/signup/request-otp', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });
}

/**
 * Step 2 of OTP signup: verify the code and create the account.
 * On success the user is signed in (token + user persisted locally).
 * @param {Object} params - { email, code }
 * @returns {Promise<Object>} { user, token }
 */
export async function verifySignupOtp({ email, code }) {
  const result = await apiCall('/auth/signup/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  });

  // Store token and user so the user is signed in immediately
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
 * Request a password reset code (emailed to the user)
 * @param {Object} params - { email }
 * @returns {Promise<Object>} Generic success response
 */
export async function requestPasswordReset({ email }) {
  return apiCall('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

/**
 * Reset password using the emailed 6-digit code
 * @param {Object} params - { email, code, password, confirmPassword }
 * @returns {Promise<Object>} { user, token }
 */
export async function resetPassword({ email, code, password, confirmPassword }) {
  const result = await apiCall('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email, code, password, confirmPassword }),
  });

  // Store token and user so the user is signed in immediately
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

/**
 * Sessions gateway
 * Capture-session CRUD endpoints.
 */

import { apiCall } from 'common/api-client';

/**
 * Create a new session
 * @param {Object} sessionData - { name, description, status, metadata }
 * @returns {Promise<Object>} Created session
 */
export async function createSession(sessionData) {
  return apiCall('/sessions', {
    method: 'POST',
    body: JSON.stringify(sessionData),
  });
}

/**
 * Get all sessions for authenticated user
 * @param {Object} options - { status, limit, skip }
 * @returns {Promise<Object>} { sessions, pagination }
 */
export async function listSessions(options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.append('status', options.status);
  if (options.limit) params.append('limit', options.limit);
  if (options.skip) params.append('skip', options.skip);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiCall(`/sessions${query}`, { method: 'GET' });
}

/**
 * Get single session by ID
 * @param {string} sessionId - Session ID
 * @returns {Promise<Object>} Session data
 */
export async function getSession(sessionId) {
  return apiCall(`/sessions/${sessionId}`, { method: 'GET' });
}

/**
 * Delete a session
 * @param {string} sessionId - Session ID
 * @returns {Promise<Object>} Success response
 */
export async function deleteSession(sessionId) {
  return apiCall(`/sessions/${sessionId}`, { method: 'DELETE' });
}

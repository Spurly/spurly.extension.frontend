/**
 * Profiles gateway
 * Profile CRUD + batch save/update endpoints.
 */

import { apiCall } from 'shared/common/api-client';

/**
 * Create a new profile
 * @param {Object} profileData - Profile information
 * @returns {Promise<Object>} Created profile
 */
export async function createProfile(profileData) {
  return apiCall('/profiles', {
    method: 'POST',
    body: JSON.stringify(profileData),
  });
}

/**
 * Get profiles for a session.
 * Backend route: GET /api/sessions/:sessionId/profiles
 * @param {string} sessionId - Backend (Mongo) session ID
 * @param {Object} options - { limit, skip }
 * @returns {Promise<Object>} { success, data: { profiles, pagination }, ... }
 */
export async function getSessionProfiles(sessionId, options = {}) {
  const params = new URLSearchParams();
  if (options.limit) params.append('limit', options.limit);
  if (options.skip) params.append('skip', options.skip);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiCall(`/sessions/${sessionId}/profiles${query}`, { method: 'GET' });
}

/**
 * Update a profile
 * @param {string} profileId - Profile ID
 * @param {Object} updateData - Fields to update
 * @returns {Promise<Object>} Updated profile
 */
export async function updateProfile(profileId, updateData) {
  return apiCall(`/profiles/${profileId}`, {
    method: 'PUT',
    body: JSON.stringify(updateData),
  });
}

/**
 * Delete a profile
 * @param {string} profileId - Profile ID
 * @returns {Promise<Object>} Success response
 */
export async function deleteProfile(profileId) {
  return apiCall(`/profiles/${profileId}`, { method: 'DELETE' });
}

/**
 * Batch save profiles for a session (save many at once)
 * This is the main function to save all extracted profiles to the backend
 * @param {string} sessionId - Session ID
 * @param {Array} profiles - Array of profile objects to save
 *   Each profile should have: { name, title, company, location, profileUrl }
 * @returns {Promise<Object>} { success, message, data: { savedCount, failedCount, totalCount, successRate } }
 * @throws {Error} If sessionId or profiles are invalid
 */
export async function batchSaveProfiles(sessionId, profiles) {
  if (!sessionId) {
    throw new Error('Session ID is required');
  }

  if (!Array.isArray(profiles) || profiles.length === 0) {
    throw new Error('profiles must be a non-empty array');
  }

  return apiCall(`/sessions/${sessionId}/profiles/batch`, {
    method: 'POST',
    body: JSON.stringify({ profiles }),
  });
}

/**
 * Batch update profiles with detailed data (from detail capture/visiting)
 * @param {string} sessionId - Session ID
 * @param {Array} profiles - Array of profiles with detail fields to update
 * @returns {Promise<Object>} { success, message, data: { updatedCount, ... } }
 * @throws {Error} If sessionId or profiles are invalid
 */
export async function batchUpdateProfiles(sessionId, profiles) {
  if (!sessionId) {
    throw new Error('Session ID is required');
  }

  if (!Array.isArray(profiles) || profiles.length === 0) {
    throw new Error('profiles must be a non-empty array');
  }

  return apiCall(`/sessions/${sessionId}/profiles/batch`, {
    method: 'PUT',
    body: JSON.stringify({ profiles }),
  });
}

/**
 * Save detailed profile data scraped from individual profile visits
 * @param {string} sessionId - Session ID
 * @param {Object} profileDetails - Map of profileUrl -> scraped detail data
 * @returns {Promise<Object>} { success, message, data: { savedCount, ... } }
 * @throws {Error} If sessionId or profileDetails are invalid
 */
export async function saveProfileDetails(sessionId, profileDetails) {
  if (!sessionId) {
    throw new Error('Session ID is required');
  }

  if (!profileDetails || typeof profileDetails !== 'object') {
    throw new Error('profileDetails must be an object');
  }

  // Convert profileDetails object to array for backend
  const detailsArray = Object.entries(profileDetails).map(([profileUrl, data]) => ({
    profileUrl,
    ...data,
  }));

  return apiCall(`/sessions/${sessionId}/profile-details/batch`, {
    method: 'POST',
    body: JSON.stringify({ profileDetails: detailsArray }),
  });
}

/**
 * People gateway — flat, session-free lead list.
 * Backend routes: POST /api/people/batch, GET /api/people.
 */
import { apiCall } from 'shared/common/api-client';

/**
 * Push (upsert) a batch of people to the user's flat People list.
 * @param {Array} people - Array of { name, title, company, location, profileUrl, source, connectionDegree }
 * @returns {Promise<Object>} { success, message, data: { total, saved, inserted, updated, creditsDeducted }, status? }
 * @throws {Error} If people is invalid
 */
export async function pushPeopleBatch(people) {
  if (!Array.isArray(people) || people.length === 0) {
    throw new Error('people must be a non-empty array');
  }

  return apiCall('/people/batch', {
    method: 'POST',
    body: JSON.stringify({ people }),
  });
}

/**
 * Get the authenticated user's flat People list, paginated.
 * @param {Object} options - { limit, skip, search }
 * @returns {Promise<Object>} { success, data: { people, pagination } }
 */
export async function getPeople(options = {}) {
  const params = new URLSearchParams();
  if (options.limit) params.append('limit', options.limit);
  if (options.skip) params.append('skip', options.skip);
  if (options.search) params.append('search', options.search);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiCall(`/people${query}`, { method: 'GET' });
}

/**
 * Delete a single person.
 * @param {string} personId
 * @returns {Promise<Object>}
 */
export async function deletePerson(personId) {
  if (!personId) throw new Error('personId is required');
  return apiCall(`/people/${personId}`, { method: 'DELETE' });
}

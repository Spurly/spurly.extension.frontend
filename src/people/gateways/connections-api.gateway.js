/**
 * Connections gateway — the user's own LinkedIn network.
 * Backend route: POST /api/connections/batch.
 *
 * Separate from people-api.gateway because connections live in their own
 * collection (see spurly.backend/src/features/connections): they're a roster of
 * people you already know, not leads in an outreach pipeline.
 */
import { apiCall } from 'shared/common/api-client';

/**
 * Push (upsert) a batch of connections scraped from the connections page.
 * @param {Array} connections
 * @returns {Promise<Object>} { success, message, data: { total, saved, inserted, ... } }
 * @throws {Error} If connections is invalid
 */
export async function pushConnectionsBatch(connections) {
  if (!Array.isArray(connections) || connections.length === 0) {
    throw new Error('connections must be a non-empty array');
  }

  return apiCall('/connections/batch', {
    method: 'POST',
    body: JSON.stringify({ connections }),
  });
}

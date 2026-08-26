/**
 * Usage API Gateway
 * Fetches daily usage counts and plan limits from the backend.
 * Used for:
 *   1. Pre-flight checks before starting capture / connect / message sessions.
 *   2. Displaying remaining quota in the sidebar UI.
 */

import { getToken } from 'shared/utils/tokenManager.js';
import { API_BASE_URL } from 'shared/constants/api.js';

/**
 * Fetch today's usage, plan limits, and remaining quota for the current user.
 *
 * @returns {Promise<{
 *   success: boolean,
 *   data?: {
 *     today: { captureCards: number, sendConnections: number, sendMessages: number },
 *     limits: { captureCardsPerDay: number, sendConnectionsPerDay: number, sendMessagesPerDay: number },
 *     remaining: { captureCards: number, sendConnections: number, sendMessages: number },
 *     planName: string,
 *     planDisplayName: string,
 *     resetAt: string,
 *   },
 *   message?: string,
 * }>}
 */
export async function getDailyUsage() {
  try {
    const token = await getToken();
    if (!token) {
      return { success: false, message: 'Not authenticated' };
    }

    const response = await fetch(`${API_BASE_URL}/user/usage`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      return { success: false, message: data.message || 'Failed to fetch usage' };
    }

    return { success: true, data: data.data };
  } catch (error) {
    console.error('[Usage API] getDailyUsage error:', error);
    return { success: false, message: error.message || 'Failed to fetch usage' };
  }
}

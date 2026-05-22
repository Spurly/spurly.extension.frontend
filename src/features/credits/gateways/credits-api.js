/**
 * Credits API Gateway
 * Handles all credit-related API calls to the backend
 */

import { getToken } from '../../../utils/tokenManager.js';
import { API_BASE_URL } from '../../../constants/api.js';

/**
 * Get current user's credit balance and transaction history
 * @returns {Promise<{success: boolean, data: Object, message: string}>}
 */
export async function getUserCredits(limit = 50, skip = 0) {
  try {
    const token = await getToken();
    if (!token) {
      throw new Error('No authentication token found');
    }

    const url = new URL(`${API_BASE_URL}/user/credits`);
    url.searchParams.append('limit', limit);
    url.searchParams.append('skip', skip);

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || 'Failed to fetch credits');
    }

    return data;
  } catch (error) {
    console.error('[Credits API] Get credits error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch credits',
    };
  }
}

/**
 * Get user's current credit balance only (lightweight)
 * Useful for quick balance checks without full history
 * @returns {Promise<{success: boolean, balance: number, message: string}>}
 */
export async function getCreditBalance() {
  try {
    const result = await getUserCredits(1, 0);
    if (result.success && result.data?.user) {
      return {
        success: true,
        balance: result.data.user.creditBalance,
      };
    }
    return {
      success: false,
      message: result.message || 'Failed to fetch balance',
    };
  } catch (error) {
    console.error('[Credits API] Get balance error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch balance',
    };
  }
}

/**
 * Calculate credits needed for a capture operation
 * @param {number} profileCount - Number of profiles to capture
 * @param {string} type - 'PROFILE_CARD' or 'PROFILE_DETAILS'
 * @returns {number} Credits needed
 */
export function calculateCreditsNeeded(profileCount, type = 'PROFILE_CARD') {
  const CREDIT_COSTS = {
    PROFILE_CARD: 0.5,
    PROFILE_DETAILS: 1,
  };

  const costPerUnit = CREDIT_COSTS[type] || 0.5;
  return profileCount * costPerUnit;
}

/**
 * Check if user has enough credits for an operation
 * @param {number} currentBalance - User's current balance
 * @param {number} creditsNeeded - Credits required
 * @returns {boolean} True if user has enough credits
 */
export function hasEnoughCredits(currentBalance, creditsNeeded) {
  return currentBalance >= creditsNeeded;
}

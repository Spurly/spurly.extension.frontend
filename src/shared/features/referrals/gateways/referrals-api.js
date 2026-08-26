/**
 * Referrals gateway
 * Endpoints for inviting friends and reading the current user's referral info.
 */

import { apiCall } from 'shared/common/api-client';

/**
 * Get the current user's referral code and stats.
 * @returns {Promise<Object>} Response with { data: { referralCode, stats, referrals } }
 */
export async function getReferralInfo() {
  return apiCall('/referrals/me', { method: 'GET' });
}

/**
 * Invite a friend by email. The backend emails them the referral code.
 * @param {string} email - The invitee's email address
 * @returns {Promise<Object>} Response with { data: { email } }
 */
export async function sendReferralInvite(email) {
  return apiCall('/referrals/invite', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

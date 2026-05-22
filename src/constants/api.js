/**
 * API Configuration Constants
 * Central location for API endpoint configuration
 */

// Base API URL - points to backend
// Loaded from environment variables (.env file)
export const API_BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:3000/api';

// Credit costs
export const CREDIT_COSTS = {
  PROFILE_CARD: 0.5,
  PROFILE_DETAILS: 1,
};

// API endpoints
export const ENDPOINTS = {
  AUTH: {
    LOGIN: '/auth/login',
    LOGOUT: '/auth/logout',
    ME: '/auth/me',
  },
  CREDITS: {
    GET_USER_CREDITS: '/user/credits',
    GET_BALANCE: '/user/credits/balance',
  },
  PROFILES: {
    BATCH_SAVE: '/sessions/:sessionId/profiles/batch',
    BATCH_UPDATE: '/sessions/:sessionId/profiles/batch',
    GET_SESSION: '/sessions/:sessionId/profiles',
    GET_ONE: '/profiles/:profileId',
  },
};

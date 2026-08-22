/**
 * API Configuration Constants
 * Central location for API endpoint configuration
 */

// Base API URL - points to backend
// Loaded from environment variables (.env file)
export const API_BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:3000/api';

// Web app (spurly.web) base URL. Account creation now happens on the web, so the
// extension sends users to the hosted create-account flow. Defaults to the
// production app; override with REACT_APP_WEB_APP_URL for local development.
export const WEB_APP_URL = process.env.REACT_APP_WEB_APP_URL || 'https://app.getspurly.com';

// The hosted "Create your account" page the extension redirects sign-ups to.
export const WEB_SIGNUP_URL = 'https://www.getspurly.com/signup';

// Where the header's dashboard button lands. Hard-coded rather than derived
// from WEB_APP_URL because the two hosts differ today: WEB_APP_URL points at
// app.getspurly.com while the signup flow above uses www. If the dashboard
// moves behind app.getspurly.com, change this to
// `${WEB_APP_URL}/dashboard/people` and it follows the env override for free.
export const WEB_DASHBOARD_PEOPLE_URL = 'https://www.getspurly.com/dashboard/people';

// Credit costs — DEPRECATED as a source of truth.
// The backend DB is authoritative; the extension fetches live costs via
// fetchActionCosts() in shared/features/credits/gateways/credits-api.js.
// These are kept only as static fallbacks and are not imported anywhere.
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
  USAGE: {
    GET_DAILY: '/user/usage',
  },
};

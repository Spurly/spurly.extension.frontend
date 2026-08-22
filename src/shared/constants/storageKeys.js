/**
 * Centralized chrome.storage.local key names — single source of truth so we
 * never mistype a key in two places.
 */

export const STORAGE_KEYS = {
  SCHEMA_VERSION: 'schemaVersion',
  SESSIONS: 'sessions',
  ACTIVE_SESSION_ID: 'activeSessionId',
  PROFILES_BY_SESSION: 'profilesBySession',
  SELECTION_BY_SESSION: 'selectionBySession',
  TEMPLATES: 'templates',

  // People (flat, session-free checkbox capture)
  LINKEDIN_TOGGLE_ENABLED: 'linkedInToggleEnabled',
  STAGED_PEOPLE: 'stagedPeople',

  // Legacy (pre-v2). Read once during migration, then removed.
  LEGACY_PROFILES: 'profiles',
  LEGACY_LAST_UPDATED: 'lastUpdated',
  LEGACY_SAVED_SESSIONS: 'savedSessions',
};

export const CURRENT_SCHEMA_VERSION = 2;

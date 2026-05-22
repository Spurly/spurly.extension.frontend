/**
 * Session store
 * Manages capture sessions: a session is a named bucket of captured profiles.
 * Sessions are synced with backend to get real MongoDB ObjectIds for profile saves.
 *
 * Storage layout:
 *   sessions             : Array<{ id, name, createdAt, lastUpdated, backendSessionId? }>
 *   activeSessionId      : string
 *   profilesBySession    : Record<sessionId, Profile[]>
 *   selectionBySession   : Record<sessionId, string[]>
 */

import { STORAGE_KEYS, CURRENT_SCHEMA_VERSION } from 'constants/storageKeys';
import {
  createSession as createBackendSession,
  listSessions as listBackendSessions,
  deleteSession as deleteBackendSession,
} from 'sessions/gateways/session-api';

// ---------- low-level chrome.storage helpers ----------

function get(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function set(obj) {
  return new Promise((resolve, reject) =>
    chrome.storage.local.set(obj, () => {
      const err = chrome.runtime.lastError;
      err ? reject(err) : resolve();
    })
  );
}

function remove(keys) {
  return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
}

function newSessionId() {
  return 's_' + Math.random().toString(36).slice(2, 10);
}

function nowIso() {
  return new Date().toISOString();
}

function broadcast(action, payload = {}) {
  chrome.runtime.sendMessage({ action, ...payload }).catch(() => {});
}

// ---------- migration ----------

/**
 * If schemaVersion is missing, wrap any existing flat `profiles` array into
 * a "Default" session, then write the upgraded schema. Idempotent.
 */
export async function migrateLegacyData() {
  const all = await get(null);

  // One-shot cleanup of the obsolete savedSessions tracker, even for users
  // who are already on schema v2 (so the lock can't haunt the UI anymore).
  if (all[STORAGE_KEYS.LEGACY_SAVED_SESSIONS] !== undefined) {
    await remove([STORAGE_KEYS.LEGACY_SAVED_SESSIONS]);
  }

  if (all[STORAGE_KEYS.SCHEMA_VERSION] === CURRENT_SCHEMA_VERSION) return;

  const legacy = all[STORAGE_KEYS.LEGACY_PROFILES];
  const hasLegacyData = Array.isArray(legacy) && legacy.length > 0;

  // Wipe-state case: chrome.storage.local was cleared by logout, so neither
  // schemaVersion nor legacy profiles exist. Don't fabricate a "Default"
  // session here — it pre-empts the post-login hydrate from the backend, and
  // the getSessions() self-heal below already covers brand-new accounts.
  // Just stamp the schema version so this branch doesn't run again.
  if (!hasLegacyData) {
    await set({ [STORAGE_KEYS.SCHEMA_VERSION]: CURRENT_SCHEMA_VERSION });
    return;
  }

  // Real v1 → v2 migration: wrap the flat profiles array into a Default session.
  const defaultSession = {
    id: newSessionId(),
    name: 'Default',
    createdAt: all[STORAGE_KEYS.LEGACY_LAST_UPDATED] || nowIso(),
    lastUpdated: all[STORAGE_KEYS.LEGACY_LAST_UPDATED] || nowIso(),
  };

  await set({
    [STORAGE_KEYS.SCHEMA_VERSION]: CURRENT_SCHEMA_VERSION,
    [STORAGE_KEYS.SESSIONS]: [defaultSession],
    [STORAGE_KEYS.ACTIVE_SESSION_ID]: defaultSession.id,
    [STORAGE_KEYS.PROFILES_BY_SESSION]: { [defaultSession.id]: legacy },
    [STORAGE_KEYS.SELECTION_BY_SESSION]: { [defaultSession.id]: [] },
  });

  // Drop legacy keys + the obsolete savedSessions tracker so we don't carry it forward.
  await remove([
    STORAGE_KEYS.LEGACY_PROFILES,
    STORAGE_KEYS.LEGACY_LAST_UPDATED,
    STORAGE_KEYS.LEGACY_SAVED_SESSIONS,
  ]);
}

// ---------- session list ----------

/** @returns {Promise<{sessions, activeSessionId}>} */
export async function getSessions() {
  await migrateLegacyData();
  const r = await get([STORAGE_KEYS.SESSIONS, STORAGE_KEYS.ACTIVE_SESSION_ID]);
  let sessions = r[STORAGE_KEYS.SESSIONS] || [];
  let activeId = r[STORAGE_KEYS.ACTIVE_SESSION_ID];

  // Self-heal: ensure at least one session always exists
  if (sessions.length === 0) {
    const fresh = {
      id: newSessionId(),
      name: 'Session 1',
      createdAt: nowIso(),
      lastUpdated: nowIso(),
    };
    sessions = [fresh];
    activeId = fresh.id;
    await set({
      [STORAGE_KEYS.SESSIONS]: sessions,
      [STORAGE_KEYS.ACTIVE_SESSION_ID]: activeId,
    });
  }

  // Self-heal: active id must point to an existing session
  if (!sessions.find((s) => s.id === activeId)) {
    activeId = sessions[0].id;
    await set({ [STORAGE_KEYS.ACTIVE_SESSION_ID]: activeId });
  }

  return { sessions, activeSessionId: activeId };
}

export async function setActiveSession(sessionId) {
  await set({ [STORAGE_KEYS.ACTIVE_SESSION_ID]: sessionId });
  broadcast('ACTIVE_SESSION_CHANGED', { sessionId });
}

export async function createSession(name) {
  const { sessions } = await getSessions();
  const session = {
    id: newSessionId(),
    name: (name || `Session ${sessions.length + 1}`).trim(),
    createdAt: nowIso(),
    lastUpdated: nowIso(),
    backendSessionId: null,
  };
  const next = [...sessions, session];
  const profilesBySession = (await get(STORAGE_KEYS.PROFILES_BY_SESSION))[
    STORAGE_KEYS.PROFILES_BY_SESSION
  ] || {};
  const selectionBySession = (await get(STORAGE_KEYS.SELECTION_BY_SESSION))[
    STORAGE_KEYS.SELECTION_BY_SESSION
  ] || {};

  await set({
    [STORAGE_KEYS.SESSIONS]: next,
    [STORAGE_KEYS.ACTIVE_SESSION_ID]: session.id,
    [STORAGE_KEYS.PROFILES_BY_SESSION]: { ...profilesBySession, [session.id]: [] },
    [STORAGE_KEYS.SELECTION_BY_SESSION]: { ...selectionBySession, [session.id]: [] },
  });

  // Sync with backend in background (non-blocking). Save flow will retry if it failed.
  syncSessionWithBackend(session.id).catch(() => {});

  broadcast('SESSIONS_CHANGED');
  return session;
}

export async function renameSession(sessionId, name) {
  const trimmed = (name || '').trim();
  if (!trimmed) throw new Error('Session name cannot be empty');

  const { sessions } = await getSessions();
  const next = sessions.map((s) =>
    s.id === sessionId ? { ...s, name: trimmed, lastUpdated: nowIso() } : s
  );
  await set({ [STORAGE_KEYS.SESSIONS]: next });
  broadcast('SESSIONS_CHANGED');
}

export async function deleteSession(sessionId) {
  const { sessions, activeSessionId } = await getSessions();
  if (sessions.length <= 1) {
    throw new Error('Cannot delete the last session');
  }

  const sessionToDelete = sessions.find((s) => s.id === sessionId);

  // Delete from backend if it has a backendSessionId
  if (sessionToDelete?.backendSessionId) {
    try {
      await deleteBackendSession(sessionToDelete.backendSessionId);
      console.log('[SessionStore] Deleted session from backend:', sessionToDelete.backendSessionId);
    } catch (error) {
      console.error('[SessionStore] Error deleting session from backend:', error);
      throw new Error(`Failed to delete session from backend: ${error.message}`);
    }
  }

  // Delete from local storage
  const next = sessions.filter((s) => s.id !== sessionId);
  const profilesBySession = { ...((await get(STORAGE_KEYS.PROFILES_BY_SESSION))[
    STORAGE_KEYS.PROFILES_BY_SESSION
  ] || {}) };
  const selectionBySession = { ...((await get(STORAGE_KEYS.SELECTION_BY_SESSION))[
    STORAGE_KEYS.SELECTION_BY_SESSION
  ] || {}) };
  delete profilesBySession[sessionId];
  delete selectionBySession[sessionId];

  const writes = {
    [STORAGE_KEYS.SESSIONS]: next,
    [STORAGE_KEYS.PROFILES_BY_SESSION]: profilesBySession,
    [STORAGE_KEYS.SELECTION_BY_SESSION]: selectionBySession,
  };
  if (activeSessionId === sessionId) {
    writes[STORAGE_KEYS.ACTIVE_SESSION_ID] = next[0].id;
  }
  await set(writes);
  broadcast('SESSIONS_CHANGED');
}

export async function touchSession(sessionId) {
  const { sessions } = await getSessions();
  const next = sessions.map((s) =>
    s.id === sessionId ? { ...s, lastUpdated: nowIso() } : s
  );
  await set({ [STORAGE_KEYS.SESSIONS]: next });
}

// ---------- per-session profile + selection access ----------

export async function getProfilesForSession(sessionId) {
  const r = await get(STORAGE_KEYS.PROFILES_BY_SESSION);
  return (r[STORAGE_KEYS.PROFILES_BY_SESSION] || {})[sessionId] || [];
}

export async function setProfilesForSession(sessionId, profiles) {
  const r = await get(STORAGE_KEYS.PROFILES_BY_SESSION);
  const map = r[STORAGE_KEYS.PROFILES_BY_SESSION] || {};
  await set({
    [STORAGE_KEYS.PROFILES_BY_SESSION]: { ...map, [sessionId]: profiles },
  });
  await touchSession(sessionId);
}

export async function getSelectionForSession(sessionId) {
  const r = await get(STORAGE_KEYS.SELECTION_BY_SESSION);
  return (r[STORAGE_KEYS.SELECTION_BY_SESSION] || {})[sessionId] || [];
}

export async function setSelectionForSession(sessionId, urls) {
  const r = await get(STORAGE_KEYS.SELECTION_BY_SESSION);
  const map = r[STORAGE_KEYS.SELECTION_BY_SESSION] || {};
  await set({
    [STORAGE_KEYS.SELECTION_BY_SESSION]: { ...map, [sessionId]: urls },
  });
}

// ---------- clear / save-related ----------

/**
 * Clear all profiles + selection for a session (used after a successful save,
 * or when the user manually clears). Keeps session metadata + backendSessionId
 * so subsequent saves reuse the same backend session.
 */
export async function clearSessionProfiles(sessionId) {
  const profilesMap = { ...((await get(STORAGE_KEYS.PROFILES_BY_SESSION))[
    STORAGE_KEYS.PROFILES_BY_SESSION
  ] || {}) };
  const selectionMap = { ...((await get(STORAGE_KEYS.SELECTION_BY_SESSION))[
    STORAGE_KEYS.SELECTION_BY_SESSION
  ] || {}) };

  profilesMap[sessionId] = [];
  selectionMap[sessionId] = [];

  await set({
    [STORAGE_KEYS.PROFILES_BY_SESSION]: profilesMap,
    [STORAGE_KEYS.SELECTION_BY_SESSION]: selectionMap,
  });
  await touchSession(sessionId);

  // Sidebar counts + UI state need to refresh.
  broadcast('SESSIONS_CHANGED');
}

/**
 * Sync a session with the backend
 * Creates the session in backend if not already created.
 * This is called on-demand when user tries to save profiles.
 *
 * @param {string} sessionId - Local session ID to sync
 * @returns {Promise<{success: boolean, backendSessionId?: string, error?: string}>}
 */
export async function syncSessionWithBackend(sessionId) {
  const { sessions } = await getSessions();
  const session = sessions.find((s) => s.id === sessionId);

  if (!session) {
    return { success: false, error: 'Session not found' };
  }

  // Already synced
  if (session.backendSessionId) {
    return { success: true, backendSessionId: session.backendSessionId };
  }

  try {
    const result = await createBackendSession({
      name: session.name,
      description: `Captured on ${new Date().toLocaleDateString()}`,
      status: 'active',
    });

    const backendSessionId = result?.data?._id;
    if (!backendSessionId) {
      return { success: false, error: 'Backend returned no session ID' };
    }

    // Persist backend ID on the session so we never re-create it.
    const updatedSessions = sessions.map((s) =>
      s.id === sessionId ? { ...s, backendSessionId } : s
    );
    await set({ [STORAGE_KEYS.SESSIONS]: updatedSessions });
    broadcast('SESSIONS_CHANGED');

    return { success: true, backendSessionId };
  } catch (error) {
    return {
      success: false,
      error: error?.message || 'Failed to sync with backend',
    };
  }
}

/**
 * Rehydrate the local session list from the backend.
 *
 * Called after a successful login (and on auth-init when a token is already
 * present) so that users who just logged out — which wipes local storage to
 * prevent cross-account leakage — see their existing sessions and profiles
 * again on sign-in.
 *
 * Behavior:
 *   - Pulls every session for the authenticated user via GET /sessions.
 *   - Rebuilds `sessions` with `backendSessionId` set to the Mongo _id so the
 *     existing per-session profile loader (`getSessionProfiles`) can populate
 *     each session lazily when the user switches to it.
 *   - Picks the most-recently-updated session as active.
 *   - Initializes empty buffer + selection maps (saved profiles live on the
 *     backend; we don't need to mirror them into local storage).
 *   - If the backend returns zero sessions, we leave storage alone — the
 *     normal `getSessions()` self-heal will create a fresh "Session 1" the
 *     next time the popup reads sessions. This keeps brand-new accounts
 *     working without an extra round trip.
 *
 * Idempotent and safe to call multiple times. Failures are swallowed (return
 * `{ success: false }`) so a transient backend hiccup at login doesn't block
 * the user from using the extension offline.
 */
export async function hydrateSessionsFromBackend() {
  try {
    // Backend caps `limit` at 100. If a user ever has more sessions than
    // that, we'll need to paginate; for now 100 is plenty.
    const res = await listBackendSessions({ limit: 100 });
    const backendSessions = res?.data?.sessions || res?.data || [];

    console.log(
      '[sessionStore] hydrateSessionsFromBackend: backend returned',
      Array.isArray(backendSessions) ? backendSessions.length : 'non-array',
      'sessions',
      { rawResponse: res }
    );

    if (!Array.isArray(backendSessions) || backendSessions.length === 0) {
      // Nothing to restore — let the normal self-heal create a fresh session.
      return { success: true, count: 0 };
    }

    // Sort newest-first so the most recently used session becomes active.
    const sorted = [...backendSessions].sort((a, b) => {
      const ta = new Date(a.updatedAt || a.lastUpdated || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.lastUpdated || b.createdAt || 0).getTime();
      return tb - ta;
    });

    const localSessions = sorted.map((b) => ({
      id: newSessionId(),
      name: b.name || 'Untitled Session',
      createdAt: b.createdAt || nowIso(),
      lastUpdated: b.updatedAt || b.lastUpdated || b.createdAt || nowIso(),
      backendSessionId: b._id || b.id,
    }));

    const profilesBySession = {};
    const selectionBySession = {};
    for (const s of localSessions) {
      profilesBySession[s.id] = [];
      selectionBySession[s.id] = [];
    }

    await set({
      [STORAGE_KEYS.SCHEMA_VERSION]: CURRENT_SCHEMA_VERSION,
      [STORAGE_KEYS.SESSIONS]: localSessions,
      [STORAGE_KEYS.ACTIVE_SESSION_ID]: localSessions[0].id,
      [STORAGE_KEYS.PROFILES_BY_SESSION]: profilesBySession,
      [STORAGE_KEYS.SELECTION_BY_SESSION]: selectionBySession,
    });

    broadcast('SESSIONS_CHANGED');
    broadcast('ACTIVE_SESSION_CHANGED', { sessionId: localSessions[0].id });

    return { success: true, count: localSessions.length };
  } catch (error) {
    console.warn('[sessionStore] hydrateSessionsFromBackend failed', error);
    return {
      success: false,
      error: error?.message || 'Failed to hydrate sessions from backend',
    };
  }
}

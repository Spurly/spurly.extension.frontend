import { STORAGE_KEYS, CURRENT_SCHEMA_VERSION } from 'shared/constants/storageKeys';
import { newSessionId, nowIso, createSessionEntity } from 'sessions/entities/session.entity';
import {
  get,
  set,
  remove,
  broadcast,
  getProfilesForSession,
  setProfilesForSession,
  getSelectionForSession,
  setSelectionForSession,
} from 'sessions/gateways/session-store.gateway';
import {
  createSession as createBackendSession,
  listSessions as listBackendSessions,
  deleteSession as deleteBackendSession,
} from 'sessions/gateways/session-api.gateway';

// ---------- migration ----------

export async function migrateLegacyData() {
  const all = await get(null);

  if (all[STORAGE_KEYS.LEGACY_SAVED_SESSIONS] !== undefined) {
    await remove([STORAGE_KEYS.LEGACY_SAVED_SESSIONS]);
  }

  if (all[STORAGE_KEYS.SCHEMA_VERSION] === CURRENT_SCHEMA_VERSION) return;

  const legacy = all[STORAGE_KEYS.LEGACY_PROFILES];
  const hasLegacyData = Array.isArray(legacy) && legacy.length > 0;

  if (!hasLegacyData) {
    await set({ [STORAGE_KEYS.SCHEMA_VERSION]: CURRENT_SCHEMA_VERSION });
    return;
  }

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

  await remove([
    STORAGE_KEYS.LEGACY_PROFILES,
    STORAGE_KEYS.LEGACY_LAST_UPDATED,
    STORAGE_KEYS.LEGACY_SAVED_SESSIONS,
  ]);
}

// ---------- session list ----------

export async function getSessions() {
  await migrateLegacyData();
  const r = await get([STORAGE_KEYS.SESSIONS, STORAGE_KEYS.ACTIVE_SESSION_ID]);
  let sessions = r[STORAGE_KEYS.SESSIONS] || [];
  let activeId = r[STORAGE_KEYS.ACTIVE_SESSION_ID];

  if (sessions.length === 0) {
    const fresh = createSessionEntity('Session 1');
    sessions = [fresh];
    activeId = fresh.id;
    await set({
      [STORAGE_KEYS.SESSIONS]: sessions,
      [STORAGE_KEYS.ACTIVE_SESSION_ID]: activeId,
    });
  }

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
  const session = createSessionEntity(name, sessions.length + 1);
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
  if (sessions.length <= 1) throw new Error('Cannot delete the last session');

  const sessionToDelete = sessions.find((s) => s.id === sessionId);
  if (sessionToDelete?.backendSessionId) {
    try {
      await deleteBackendSession(sessionToDelete.backendSessionId);
    } catch (error) {
      throw new Error(`Failed to delete session from backend: ${error.message}`);
    }
  }

  const next = sessions.filter((s) => s.id !== sessionId);
  const profilesBySession = { ...((await get(STORAGE_KEYS.PROFILES_BY_SESSION))[STORAGE_KEYS.PROFILES_BY_SESSION] || {}) };
  const selectionBySession = { ...((await get(STORAGE_KEYS.SELECTION_BY_SESSION))[STORAGE_KEYS.SELECTION_BY_SESSION] || {}) };
  delete profilesBySession[sessionId];
  delete selectionBySession[sessionId];

  const writes = {
    [STORAGE_KEYS.SESSIONS]: next,
    [STORAGE_KEYS.PROFILES_BY_SESSION]: profilesBySession,
    [STORAGE_KEYS.SELECTION_BY_SESSION]: selectionBySession,
  };
  if (activeSessionId === sessionId) writes[STORAGE_KEYS.ACTIVE_SESSION_ID] = next[0].id;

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

// ---------- clear / save-related ----------

export async function clearSessionProfiles(sessionId) {
  const profilesMap = { ...((await get(STORAGE_KEYS.PROFILES_BY_SESSION))[STORAGE_KEYS.PROFILES_BY_SESSION] || {}) };
  const selectionMap = { ...((await get(STORAGE_KEYS.SELECTION_BY_SESSION))[STORAGE_KEYS.SELECTION_BY_SESSION] || {}) };

  profilesMap[sessionId] = [];
  selectionMap[sessionId] = [];

  await set({
    [STORAGE_KEYS.PROFILES_BY_SESSION]: profilesMap,
    [STORAGE_KEYS.SELECTION_BY_SESSION]: selectionMap,
  });
  await touchSession(sessionId);
  broadcast('SESSIONS_CHANGED');
}

// ---------- backend sync ----------

export async function syncSessionWithBackend(sessionId) {
  const { sessions } = await getSessions();
  const session = sessions.find((s) => s.id === sessionId);

  if (!session) return { success: false, error: 'Session not found' };
  if (session.backendSessionId) return { success: true, backendSessionId: session.backendSessionId };

  try {
    const result = await createBackendSession({
      name: session.name,
      description: `Captured on ${new Date().toLocaleDateString()}`,
      status: 'active',
    });

    const backendSessionId = result?.data?._id;
    if (!backendSessionId) return { success: false, error: 'Backend returned no session ID' };

    const updatedSessions = sessions.map((s) =>
      s.id === sessionId ? { ...s, backendSessionId } : s
    );
    await set({ [STORAGE_KEYS.SESSIONS]: updatedSessions });
    broadcast('SESSIONS_CHANGED');

    return { success: true, backendSessionId };
  } catch (error) {
    return { success: false, error: error?.message || 'Failed to sync with backend' };
  }
}

export async function hydrateSessionsFromBackend() {
  try {
    const res = await listBackendSessions({ limit: 100 });
    const backendSessions = res?.data?.sessions || res?.data || [];

    if (!Array.isArray(backendSessions) || backendSessions.length === 0) {
      return { success: true, count: 0 };
    }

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
    console.warn('[session.controller] hydrateSessionsFromBackend failed', error);
    return { success: false, error: error?.message || 'Failed to hydrate sessions from backend' };
  }
}

// re-export gateway reads so consumers can import from one place
export { getProfilesForSession, getSelectionForSession };

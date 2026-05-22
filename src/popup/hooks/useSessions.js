/**
 * useSessions
 * ------------
 * Single source of truth for session list + active session in the popup.
 *
 * - When the user becomes authenticated, hydrate local storage from the
 *   backend (idempotent) and then read the merged list out of local storage.
 * - When the user signs out, clear the in-memory list immediately so the UI
 *   doesn't briefly show the previous user's data.
 * - Subscribes to SESSIONS_CHANGED / ACTIVE_SESSION_CHANGED runtime messages
 *   so changes from the background script or other extension contexts stay
 *   in sync. (Same-context broadcasts aren't redelivered by Chrome, which is
 *   why hydrate is driven by an effect here rather than a broadcast.)
 */

import { useState, useEffect, useCallback } from 'react';
import {
  getSessions,
  setActiveSession,
  createSession,
  renameSession,
  deleteSession,
  getProfilesForSession,
  hydrateSessionsFromBackend,
} from 'sessions/gateways/session-store';
import { getSessionProfiles } from 'profiles/gateways/profile-api';
import { useAuth } from '../../context/AuthContext.jsx';

export function useSessions() {
  const { isAuthenticated } = useAuth();

  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [counts, setCounts] = useState({}); // { sessionId: profileCount }
  const [loading, setLoading] = useState(true);

  // Read the sessions list + active id from local storage. No network.
  // Use this for actions that can't change profile counts (switch, rename,
  // create, delete) so they don't trigger N profiles?limit=1 fetches.
  const refreshSessions = useCallback(async () => {
    const { sessions: list, activeSessionId } = await getSessions();
    setSessions(list);
    setActiveId(activeSessionId);
    setLoading(false);
    return list;
  }, []);

  // Fetch per-session profile counts from the backend. Fires one
  // profiles?limit=1 request per session — only call when counts can have
  // actually changed (save flow, cross-context broadcasts).
  const refreshCounts = useCallback(async (sessionList) => {
    const list = sessionList || (await getSessions()).sessions;
    const entries = await Promise.all(
      list.map(async (s) => {
        const [localProfiles, backendCount] = await Promise.all([
          getProfilesForSession(s.id),
          s.backendSessionId
            ? getSessionProfiles(s.backendSessionId, { limit: 1 })
                .then((res) => res?.data?.pagination?.total)
                .catch(() => null)
            : Promise.resolve(null),
        ]);
        const local = localProfiles.length;
        // Show whichever is larger so an unsynced local buffer still shows up,
        // and a hydrated-but-empty local cache still reflects the backend.
        const count = typeof backendCount === 'number'
          ? Math.max(backendCount, local)
          : local;
        return [s.id, count];
      })
    );
    setCounts(Object.fromEntries(entries));
  }, []);

  // Fetch profile count only for the active session. Used on initial login
  // to avoid N API calls for sessions you haven't opened yet.
  const refreshActiveSessionCount = useCallback(async (activeSession) => {
    if (!activeSession) return;
    const [localProfiles, backendCount] = await Promise.all([
      getProfilesForSession(activeSession.id),
      activeSession.backendSessionId
        ? getSessionProfiles(activeSession.backendSessionId, { limit: 1 })
            .then((res) => res?.data?.pagination?.total)
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    const local = localProfiles.length;
    const count = typeof backendCount === 'number'
      ? Math.max(backendCount, local)
      : local;
    setCounts((prev) => ({ ...prev, [activeSession.id]: count }));
  }, []);

  // Full refresh: list + counts. Used on initial hydration and when an
  // external context signals data may have changed.
  const refresh = useCallback(async () => {
    const list = await refreshSessions();
    await refreshCounts(list);
  }, [refreshSessions, refreshCounts]);

  // Hydrate + load whenever auth state changes.
  useEffect(() => {
    let cancelled = false;

    if (!isAuthenticated) {
      // Logged out: drop everything from React state. Local storage is wiped
      // by AuthContext.handleLogout, so there's nothing to read.
      setSessions([]);
      setActiveId(null);
      setCounts({});
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    (async () => {
      // Pull this user's sessions from the backend into local storage.
      // Idempotent and safe to call repeatedly; errors are logged inside.
      await hydrateSessionsFromBackend().catch(() => {});
      if (cancelled) return;
      // On initial login, only load the active session's count to avoid N API calls.
      const { sessions: list, activeSessionId } = await getSessions();
      setSessions(list);
      setActiveId(activeSessionId);
      const activeSession = list.find((s) => s.id === activeSessionId);
      await refreshActiveSessionCount(activeSession);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, refreshActiveSessionCount]);

  // Keep in sync with changes broadcast from other extension contexts.
  // SESSIONS_CHANGED can come from a save in another tab, so refresh counts
  // too. ACTIVE_SESSION_CHANGED only updates the active pointer.
  useEffect(() => {
    const listener = (msg) => {
      if (msg?.action === 'SESSIONS_CHANGED') {
        refresh();
      } else if (msg?.action === 'ACTIVE_SESSION_CHANGED') {
        refreshSessions();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [refresh, refreshSessions]);

  return {
    sessions,
    activeId,
    counts,
    loading,
    refresh,
    refreshSessions, // light: read sessions list from local storage; no network
    refreshCounts, // fetch counts for all sessions (save flow, broadcasts)
    refreshActiveSessionCount, // fetch count for active session only (initial load)
    activeSession: sessions.find((s) => s.id === activeId) || null,
    switchSession: async (id) => {
      await setActiveSession(id);
      await refreshSessions();
    },
    createSession: async (name) => {
      const s = await createSession(name);
      await refreshSessions();
      return s;
    },
    renameSession: async (id, name) => {
      await renameSession(id, name);
      await refreshSessions();
    },
    deleteSession: async (id) => {
      await deleteSession(id);
      await refreshSessions();
    },
  };
}

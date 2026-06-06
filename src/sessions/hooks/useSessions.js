import { useState, useEffect, useCallback } from 'react';
import {
  getSessions,
  setActiveSession,
  createSession,
  renameSession,
  deleteSession,
  hydrateSessionsFromBackend,
  getProfilesForSession,
} from 'sessions/controllers/session.controller';
import { getSessionProfiles } from 'explore/gateways/profile-api.gateway';
import { useAuth } from 'shared/auth/hooks/useAuth';

export function useSessions() {
  const { isAuthenticated } = useAuth();

  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);

  const refreshSessions = useCallback(async () => {
    const { sessions: list, activeSessionId } = await getSessions();
    setSessions(list);
    setActiveId(activeSessionId);
    setLoading(false);
    return list;
  }, []);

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
        const count = typeof backendCount === 'number'
          ? Math.max(backendCount, local)
          : local;
        return [s.id, count];
      })
    );
    setCounts(Object.fromEntries(entries));
  }, []);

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

  const refresh = useCallback(async () => {
    const list = await refreshSessions();
    await refreshCounts(list);
  }, [refreshSessions, refreshCounts]);

  useEffect(() => {
    let cancelled = false;

    if (!isAuthenticated) {
      setSessions([]);
      setActiveId(null);
      setCounts({});
      setLoading(false);
      return () => { cancelled = true; };
    }

    setLoading(true);
    (async () => {
      await hydrateSessionsFromBackend().catch(() => {});
      if (cancelled) return;
      const { sessions: list, activeSessionId } = await getSessions();
      setSessions(list);
      setActiveId(activeSessionId);
      const activeSession = list.find((s) => s.id === activeSessionId);
      await refreshActiveSessionCount(activeSession);
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [isAuthenticated, refreshActiveSessionCount]);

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
    refreshSessions,
    refreshCounts,
    refreshActiveSessionCount,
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

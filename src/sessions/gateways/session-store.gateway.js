import { STORAGE_KEYS } from 'shared/constants/storageKeys';
import { nowIso } from 'sessions/entities/session.entity';

// ---------- private chrome.storage helpers ----------

export function get(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

export function set(obj) {
  return new Promise((resolve, reject) =>
    chrome.storage.local.set(obj, () => {
      const err = chrome.runtime.lastError;
      err ? reject(err) : resolve();
    })
  );
}

export function remove(keys) {
  return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
}

export function broadcast(action, payload = {}) {
  chrome.runtime.sendMessage({ action, ...payload }).catch(() => {});
}

// ---------- per-session profile access ----------

export async function getProfilesForSession(sessionId) {
  const r = await get(STORAGE_KEYS.PROFILES_BY_SESSION);
  return (r[STORAGE_KEYS.PROFILES_BY_SESSION] || {})[sessionId] || [];
}

export async function setProfilesForSession(sessionId, profiles) {
  const r = await get(STORAGE_KEYS.PROFILES_BY_SESSION);
  const map = r[STORAGE_KEYS.PROFILES_BY_SESSION] || {};
  await set({ [STORAGE_KEYS.PROFILES_BY_SESSION]: { ...map, [sessionId]: profiles } });
  // touch lastUpdated on the session record
  const sr = await get([STORAGE_KEYS.SESSIONS]);
  const sessions = sr[STORAGE_KEYS.SESSIONS] || [];
  const next = sessions.map((s) =>
    s.id === sessionId ? { ...s, lastUpdated: nowIso() } : s
  );
  await set({ [STORAGE_KEYS.SESSIONS]: next });
}

export async function getSelectionForSession(sessionId) {
  const r = await get(STORAGE_KEYS.SELECTION_BY_SESSION);
  return (r[STORAGE_KEYS.SELECTION_BY_SESSION] || {})[sessionId] || [];
}

export async function setSelectionForSession(sessionId, urls) {
  const r = await get(STORAGE_KEYS.SELECTION_BY_SESSION);
  const map = r[STORAGE_KEYS.SELECTION_BY_SESSION] || {};
  await set({ [STORAGE_KEYS.SELECTION_BY_SESSION]: { ...map, [sessionId]: urls } });
}

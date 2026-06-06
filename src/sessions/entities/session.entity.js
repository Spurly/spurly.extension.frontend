export const SESSION_SCHEMA = {
  id: null,
  name: '',
  createdAt: null,
  lastUpdated: null,
  backendSessionId: null,
};

export function newSessionId() {
  return 's_' + Math.random().toString(36).slice(2, 10);
}

export function nowIso() {
  return new Date().toISOString();
}

export function createSessionEntity(name, fallbackIndex = 1) {
  return {
    id: newSessionId(),
    name: (name || `Session ${fallbackIndex}`).trim(),
    createdAt: nowIso(),
    lastUpdated: nowIso(),
    backendSessionId: null,
  };
}

import { apiCall } from 'shared/common/api-client';

export async function createSession(sessionData) {
  return apiCall('/sessions', {
    method: 'POST',
    body: JSON.stringify(sessionData),
  });
}

export async function listSessions(options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.append('status', options.status);
  if (options.limit) params.append('limit', options.limit);
  if (options.skip) params.append('skip', options.skip);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiCall(`/sessions${query}`, { method: 'GET' });
}

export async function getSession(sessionId) {
  return apiCall(`/sessions/${sessionId}`, { method: 'GET' });
}

export async function deleteSession(sessionId) {
  return apiCall(`/sessions/${sessionId}`, { method: 'DELETE' });
}

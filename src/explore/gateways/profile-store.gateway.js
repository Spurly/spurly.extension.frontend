/**
 * Chrome storage abstraction — session-aware
 *
 * Public API is intentionally compatible with the v1 storage.js:
 *   getCapturedProfiles() / saveCapturedProfiles() / appendProfiles() / clearProfiles()
 *
 * All four now operate on the **active session** by default. Pass `{ sessionId }`
 * to target a specific session. Existing call sites (content script, popup hook)
 * continue to work without changes.
 */

import { validateProfiles, deduplicateProfiles } from './transformers';
import { getSessions } from 'sessions/controllers/session.controller';
import {
  getProfilesForSession,
  setProfilesForSession,
} from 'sessions/gateways/session-store.gateway';

async function resolveSessionId(opts) {
  if (opts?.sessionId) return opts.sessionId;
  const { activeSessionId } = await getSessions();
  return activeSessionId;
}

export async function appendProfiles(newProfiles, opts) {
  const sessionId = await resolveSessionId(opts);
  const existing = await getProfilesForSession(sessionId);
  const validated = validateProfiles(existing);
  const combined = [...validated, ...newProfiles];
  const unique = deduplicateProfiles(combined);
  await setProfilesForSession(sessionId, unique);
}

export async function clearProfiles(opts) {
  const sessionId = await resolveSessionId(opts);
  await setProfilesForSession(sessionId, []);
}

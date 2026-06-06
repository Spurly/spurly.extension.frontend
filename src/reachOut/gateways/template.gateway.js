/**
 * Reach Out templates store. Templates are global (not per-session) so the
 * user can apply the same templates across any session's recipients.
 */

import { STORAGE_KEYS } from 'shared/constants/storageKeys';

const DEFAULTS = [
  {
    id: 'intro',
    name: 'Intro',
    subject: "Quick thought on {{company}}'s growth",
    body:
      "Hi {{name}},\n\nNoticed your work as {{title}} at {{company}}. We've been helping similar teams cut their pipeline-to-meeting time roughly in half. Worth a 15-min look next week?\n\n— {{sender}}",
  },
];

function get() {
  return new Promise((resolve) =>
    chrome.storage.local.get(STORAGE_KEYS.TEMPLATES, (r) => resolve(r))
  );
}
function set(value) {
  return new Promise((resolve) =>
    chrome.storage.local.set({ [STORAGE_KEYS.TEMPLATES]: value }, resolve)
  );
}

export async function getTemplates() {
  const r = await get();
  const list = r[STORAGE_KEYS.TEMPLATES];
  if (!Array.isArray(list) || list.length === 0) {
    await set(DEFAULTS);
    return DEFAULTS;
  }
  // Migrate: drop removed default templates and fix hardcoded sender names
  const REMOVED_IDS = new Set(['followup', 'blank']);
  let migrated = list
    .filter((t) => !REMOVED_IDS.has(t.id))
    .map((t) => ({
      ...t,
      body: t.body.replace(/— Sam\b/g, '— {{sender}}'),
      subject: t.subject.replace(/— Sam\b/g, '— {{sender}}'),
    }));
  if (migrated.length === 0) migrated = DEFAULTS;
  const changed = migrated.length !== list.length ||
    migrated.some((t, i) => t.body !== list[i]?.body || t.subject !== list[i]?.subject);
  if (changed) await set(migrated);
  return migrated;
}

export async function saveTemplate(t) {
  const list = await getTemplates();
  const next = list.find((x) => x.id === t.id)
    ? list.map((x) => (x.id === t.id ? t : x))
    : [...list, t];
  await set(next);
  return next;
}

export async function deleteTemplate(id) {
  const list = await getTemplates();
  await set(list.filter((x) => x.id !== id));
}

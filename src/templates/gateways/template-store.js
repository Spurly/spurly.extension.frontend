/**
 * Reach Out templates store. Templates are global (not per-session) so the
 * user can apply the same templates across any session's recipients.
 */

import { STORAGE_KEYS } from 'constants/storageKeys';

const DEFAULTS = [
  {
    id: 'intro',
    name: 'Intro',
    subject: "Quick thought on {{company}}'s growth",
    body:
      "Hi {{name}},\n\nNoticed your work as {{title}} at {{company}}. We've been helping similar teams cut their pipeline-to-meeting time roughly in half. Worth a 15-min look next week?\n\n— Sam",
  },
  {
    id: 'followup',
    name: 'Follow-up',
    subject: 'Circling back',
    body:
      "Hi {{name}},\n\nQuick follow-up on my last note. If calendars are easier, here's a link: cal.com/sam/15\n\n— Sam",
  },
  {
    id: 'blank',
    name: 'Blank',
    subject: '',
    body: '',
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
  return list;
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

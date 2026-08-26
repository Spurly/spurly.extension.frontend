/**
 * Staged-people + LinkedIn-toggle storage.
 *
 * "Staged" = checked-on-page-but-not-yet-pushed profiles. This is the single
 * source of truth shared between every open LinkedIn tab's content script
 * (which writes to it as checkboxes are toggled) and the side panel (which
 * reads it to render the pre-push preview list and clears it after a
 * successful push). Backed by chrome.storage.local so selection survives
 * SPA navigation, tab switches, and panel close/reopen.
 */
import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';

/** @returns {Promise<boolean>} */
export function getLinkedInToggleEnabled() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED], (r) => {
      resolve(!!r[STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED]);
    });
  });
}

/** @param {boolean} enabled */
export function setLinkedInToggleEnabled(enabled) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED]: !!enabled }, resolve);
  });
}

/** @returns {Promise<Array>} */
export function getStagedPeople() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.STAGED_PEOPLE], (r) => {
      resolve(Array.isArray(r[STORAGE_KEYS.STAGED_PEOPLE]) ? r[STORAGE_KEYS.STAGED_PEOPLE] : []);
    });
  });
}

/** @param {Array} people */
export function setStagedPeople(people) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.STAGED_PEOPLE]: people || [] }, resolve);
  });
}

/** Clears the staged list (called after a successful push). */
export function clearStagedPeople() {
  return setStagedPeople([]);
}

export { STORAGE_KEYS };

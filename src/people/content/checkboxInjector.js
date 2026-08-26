/**
 * Checkbox injector dispatch layer.
 *
 * The panel's "LinkedIn" toggle turns row checkboxes on across LinkedIn. How
 * those checkboxes have to be built and defended differs enough between the two
 * surfaces (Sales Navigator ships its own row checkbox, its own click handlers
 * that cancel ours, and CSS that blanks native checkboxes) that they live in
 * separate isolated modules — the same split the scrapers use:
 *
 *   detectPageType()  ──►  SALES_NAVIGATOR  ──►  ./injectors/salesNavigator.injector
 *                     └─►  LINKEDIN_SEARCH  ──►  ./injectors/linkedin.injector
 *
 * The two never import from each other and namespace their own CSS, so a change
 * to one cannot regress the other. This file owns only what they share: the
 * toggle, the storage subscription, and picking the right one.
 */
import { detectPageType, PAGE_TYPES } from 'explore/gateways/scrapers/pageDetection';
import { getLinkedInToggleEnabled } from 'people/gateways/staged-store.gateway';
import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';

import * as salesNavigatorInjector from './injectors/salesNavigator.injector';
import * as linkedinInjector from './injectors/linkedin.injector';

let active = null;

/**
 * The injector for the page as it is right now. Moving between Sales Navigator
 * and regular LinkedIn is a full page load in practice, but if that ever
 * changes we tear the previous one down rather than leave two sets of
 * checkboxes fighting over the same rows.
 */
function activeInjector() {
  const next =
    detectPageType() === PAGE_TYPES.SALES_NAVIGATOR ? salesNavigatorInjector : linkedinInjector;
  if (active && active !== next) active.disable();
  active = next;
  return next;
}

export async function initCheckboxInjector() {
  if (await getLinkedInToggleEnabled()) await activeInjector().enable();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const injector = activeInjector();

    if (changes[STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED]) {
      if (changes[STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED].newValue) injector.enable();
      else injector.disable();
    }

    if (changes[STORAGE_KEYS.STAGED_PEOPLE]) {
      const next = changes[STORAGE_KEYS.STAGED_PEOPLE].newValue;
      injector.onStagedChanged(Array.isArray(next) ? next : []);
    }
  });
}

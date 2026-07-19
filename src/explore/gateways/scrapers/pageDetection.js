/**
 * Page detection — the single entry point that decides which scraper to use.
 *
 * Every scraping flow (card capture AND detail visit) starts here. Based on the
 * current URL we route to either the Sales Navigator scraper or the regular
 * LinkedIn scraper. Keep this the ONLY place that decides page type.
 */

import { PAGE_TYPES } from 'shared/constants/config';

/**
 * URL classification states, shared by the content script (scraper routing)
 * and the side panel UI (connection banner). This is the ONLY place that
 * decides, from a URL, which LinkedIn surface we're on.
 */
export const URL_STATES = {
  SALES_NAVIGATOR: 'sales-navigator',
  LINKEDIN: 'linkedin',
  OFF: 'off',
};

/**
 * Classifies an arbitrary URL string into a LinkedIn surface.
 * Sales Navigator lives under linkedin.com/sales/...; any other linkedin.com
 * page is 'linkedin'; anything else (or an unparseable/empty URL) is 'off'.
 * @param {string} url
 * @returns {'sales-navigator' | 'linkedin' | 'off'}
 */
export function classifyLinkedInUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return URL_STATES.OFF;
  }

  const host = parsed.hostname;
  const isLinkedIn = host === 'linkedin.com' || host.endsWith('.linkedin.com');
  if (!isLinkedIn) return URL_STATES.OFF;

  if (parsed.pathname.startsWith('/sales/')) return URL_STATES.SALES_NAVIGATOR;
  return URL_STATES.LINKEDIN;
}

/**
 * Detects whether the current page is Sales Navigator or regular LinkedIn.
 * Sales Navigator lives under linkedin.com/sales/...
 * @returns {string} PAGE_TYPES.SALES_NAVIGATOR | PAGE_TYPES.LINKEDIN_SEARCH
 */
export function detectPageType() {
  if (classifyLinkedInUrl(window.location.href) === URL_STATES.SALES_NAVIGATOR) {
    return PAGE_TYPES.SALES_NAVIGATOR;
  }
  return PAGE_TYPES.LINKEDIN_SEARCH;
}

/**
 * Convenience boolean helpers.
 */
export function isSalesNavigator() {
  return detectPageType() === PAGE_TYPES.SALES_NAVIGATOR;
}

export function isLinkedInSearch() {
  return detectPageType() === PAGE_TYPES.LINKEDIN_SEARCH;
}

export { PAGE_TYPES };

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

/**
 * The user's own connections list. It's regular LinkedIn (so not a separate
 * PAGE_TYPE), but its rows are shaped differently enough from search results
 * that the card scraper routes to a dedicated module for it.
 * @param {string} [url]
 * @returns {boolean}
 */
export function isConnectionsPage(url = window.location.href) {
  try {
    return /^\/mynetwork\/invite-connect\/connections(\/|$)/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * Whether the current page actually renders a list of person cards the
 * checkbox/actions-bar injector can attach to: LinkedIn people search,
 * connections / "People you may know", a company's people tab, or Sales
 * Navigator search & saved lists.
 *
 * Everything else on linkedin.com (feed, messaging, notifications, a single
 * profile page, Sales Nav home) has no such list — the card selectors
 * (`[role="listitem"]` + an `/in/` link) are generic enough to also match
 * unrelated elements there (e.g. a feed post's author link), which mis-fires
 * the injector outside of list pages. Gate on the URL so it only ever runs
 * where a real result list exists.
 * @param {string} [url]
 * @returns {boolean}
 */
export function isPeopleListPage(url = window.location.href) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const host = parsed.hostname;
  const isLinkedIn = host === 'linkedin.com' || host.endsWith('.linkedin.com');
  if (!isLinkedIn) return false;

  const path = parsed.pathname;
  if (path.startsWith('/sales/')) {
    return /^\/sales\/(search|lists)(\/|$)/.test(path);
  }
  return (
    /^\/search\/results\/people(\/|$)/.test(path) ||
    /^\/mynetwork(\/|$)/.test(path) ||
    /^\/company\/[^/]+\/people(\/|$)/.test(path)
  );
}

export { PAGE_TYPES };

/**
 * Regular LinkedIn (linkedin.com/search/results/...) selectors — isolated,
 * used ONLY by the LinkedIn scraper.
 *
 * LinkedIn search cards do NOT use data-anonymize attributes (those are Sales
 * Navigator only). Instead each result is a `div[role="listitem"]` that wraps a
 * whole-card `<a href=".../in/...">` link, with the name/headline/location in a
 * predictable sequence of <p> elements.
 */

// Card selectors tried in order. We prefer role="listitem" containers that hold
// a profile link; the scraper filters these further in findCards().
export const CARD_SELECTORS = [
  'div[role="listitem"]',
  'li[role="listitem"]',
  '[role="listitem"]',
];

// Matches an in-network profile link on a search results card.
export const PROFILE_LINK = 'a[href*="/in/"]';

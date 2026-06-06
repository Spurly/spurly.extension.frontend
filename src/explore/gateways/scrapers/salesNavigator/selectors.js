/**
 * Sales Navigator selectors — isolated, used ONLY by the Sales Navigator scraper.
 *
 * These mirror the original shared selectors but are scoped here so changes to
 * the LinkedIn scraper can never affect Sales Navigator.
 */

export const SELECTORS = {
  // Profile data extractors (Sales Navigator uses data-anonymize attributes)
  NAME: 'span[data-anonymize="person-name"]',
  TITLE: 'span[data-anonymize="title"]',
  COMPANY: 'a[data-anonymize="company-name"]',
  LOCATION: 'span[data-anonymize="location"]',
  PROFILE_LINK: 'a[href*="/sales/lead/"], a[href*="/in/"]',
  // Connection degree badge (e.g. "· 3rd" / a11y "3rd degree connection")
  CONNECTION_DEGREE: '.artdeco-entity-lockup__degree',
  CONNECTION_BADGE: '.artdeco-entity-lockup__badge',
};

// Card selectors tried in order on a Sales Navigator search/list page.
export const CARD_SELECTORS = [
  '[data-x-search-result="LEAD"]',
  'li.artdeco-list__item',
  'li[class*="artdeco-list__item"]',
  '[data-testid*="sales-navigator-lead-item"]',
  '[data-testid*="lead-card"]',
  '[class*="lead-search-result"]',
  'li[role="listitem"]',
];

// Fallback name selectors within a card.
export const NAME_SELECTORS = [
  'span[data-anonymize="person-name"]',
  'span[data-testid*="name"]',
  '.artdeco-typography--title-3',
];

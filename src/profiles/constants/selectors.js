/**
 * DOM selectors for profile cards and elements
 */

export const SELECTORS = {
  // Card selectors (tried in order)
  CARD: '[data-x-search-result="LEAD"]',
  CARD_LI: 'li.artdeco-list__item',
  CARD_LI_CLASS: 'li[class*="artdeco-list__item"]',

  // Profile data extractors
  NAME: 'span[data-anonymize="person-name"]',
  TITLE: 'span[data-anonymize="title"]',
  COMPANY: 'a[data-anonymize="company-name"]',
  LOCATION: 'span[data-anonymize="location"]',
  PROFILE_LINK: 'a[href*="/sales/lead/"], a[href*="/in/"]',

  // Pagination
  NEXT_BUTTON: 'button[aria-label="Next"]',
  PAGINATION_CONTROLS: '[data-testid="pagination-controls-list"] button',

  // Container
  MAIN_ROLE: '[role="main"]',
  SCAFFOLD: '.scaffold-layout__main',

  // Styles
  STYLES_MARKER: '[data-linkedin-capture-styles]',
};

// Fallback selectors for regular LinkedIn search
export const SEARCH_CARD_SELECTORS = [
  'li.artdeco-list__item',
  'li[class*="artdeco-list__item"]',
  '[data-x-search-result]',
  '[role="listitem"]',
  'li[role="listitem"]',
  '[data-testid*="search-reusable-result"]',
  '[class*="search-result"]',
  '[class*="result-item"]',
  'li[data-test-id*="search"]',
];

// Fallback selectors for Sales Navigator
export const SALES_NAV_CARD_SELECTORS = [
  '[data-x-search-result="LEAD"]',
  'li.artdeco-list__item',
  'li[class*="artdeco-list__item"]',
  '[data-testid*="sales-navigator-lead-item"]',
  '[data-testid*="lead-card"]',
  '[class*="lead-search-result"]',
  'li[role="listitem"]',
];

// Fallback name selectors
export const NAME_SELECTORS = [
  'span[data-anonymize="person-name"]',
  'span[data-testid*="name"]',
  '.artdeco-typography--title-3',
];

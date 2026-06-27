/**
 * Sales Navigator (linkedin.com/sales/...) selectors — single source of truth
 * for ALL DOM queries used across both the card scraper (Flow 1) and detail
 * scraper (Flow 2).
 *
 * Sales Navigator uses data-anonymize attributes for profile fields (more stable
 * than obfuscated class names) and data-sn-view-name for page sections.
 *
 * How to update a broken selector: find the constant below, update its value.
 * Both scrapers will pick up the change automatically.
 */

// ─── Flow 1: Card scraping (Sales Navigator search/list page) ─────────────────

export const SELECTORS = {
  // Profile data — Sales Navigator uses data-anonymize for all extractable fields.
  NAME:     'span[data-anonymize="person-name"]',
  TITLE:    'span[data-anonymize="title"]',
  // Company is an anchor (carries the company profile URL as href).
  COMPANY:  'a[data-anonymize="company-name"]',
  LOCATION: 'span[data-anonymize="location"]',
  // Profile URL anchor — covers both /sales/lead/ and /in/ URL formats.
  PROFILE_LINK: 'a[href*="/sales/lead/"], a[href*="/in/"]',
  // Connection degree badge (e.g. "· 3rd" or a11y "3rd degree connection").
  CONNECTION_DEGREE: '.artdeco-entity-lockup__degree',
  CONNECTION_BADGE:  '.artdeco-entity-lockup__badge',
};

// Card containers tried in order on a Sales Navigator search/list page.
export const CARD_SELECTORS = [
  '[data-x-search-result="LEAD"]',
  'li.artdeco-list__item',
  'li[class*="artdeco-list__item"]',
  '[data-testid*="sales-navigator-lead-item"]',
  '[data-testid*="lead-card"]',
  '[class*="lead-search-result"]',
  'li[role="listitem"]',
];

// Fallback name selectors within a card (tried in order after data-anonymize fails).
export const NAME_SELECTORS = [
  'span[data-anonymize="person-name"]',
  'span[data-testid*="name"]',
  '.artdeco-typography--title-3',
];

// ─── Flow 1: Pagination ────────────────────────────────────────────────────────

export const PAGINATION = {
  // Primary: Sales Navigator's accessible aria-label on the "Next" button.
  NEXT_EXACT:        'button[aria-label="Next"]',
  // Looser match for any button whose label contains "Next".
  NEXT_CONTAINS:     'button[aria-label*="Next"]',
  // Sales Navigator-specific pagination testid (most reliable when present).
  NEXT_TESTID:       '[data-testid="pagination-button-next"]',
  // Fallback: last button inside the pagination controls list.
  NEXT_LAST_IN_LIST: '[data-testid="pagination-controls-list"] button:last-child',
};

// ─── Flow 2: Detail page (linkedin.com/sales/lead/<id>) ───────────────────────

export const DETAIL = {
  // ─── Top-level page sections (keyed by data-sn-view-name) ─────────────────
  // Profile topcard: name, headline, location, connection/follower stats.
  TOPCARD:            '[data-sn-view-name="feature-lead-top-card"]',
  // Contact info panel (email, phone, website). Requires clicking "Show all".
  CONTACT_SECTION:    '[data-sn-view-name="lead-contact-info"]',
  // About / bio section. Requires clicking "Show more" to see full text.
  ABOUT_SECTION:      '[data-sn-view-name="feature-about-lead"]',
  // Full work history (shown when the experience section is expanded).
  EXPERIENCE_SECTION: '[data-sn-view-name="feature-lead-experience"]',
  // Current role(s) only — visible when full experience is not loaded.
  CURRENT_ROLE:       '[data-sn-view-name="lead-current-role"]',

  // ─── Name (tried in order; first match that passes false-positive check wins) ─
  // Sales Navigator proprietary attribute — most reliable on SN pages.
  NAME_SN:         '[data-x--lead--name]',
  // Shared data-anonymize attribute — works on both SN and regular LinkedIn.
  NAME_ANONYMIZE:  '[data-anonymize="person-name"]',
  // data-anonymize scoped to h1 — more specific than the generic h1 below.
  NAME_H1:         'h1[data-anonymize="person-name"]',
  // Generic h1 — last resort; may catch page-title h1s, so filter for false positives.
  NAME_H1_GENERIC: 'h1',

  // ─── Topcard fields ───────────────────────────────────────────────────────
  // Professional headline (e.g. "VP of Engineering at Acme").
  HEADLINE:   '[data-anonymize="headline"]',
  // Bio / about blurb on the topcard (short version without "Show more").
  ABOUT_TEXT: '[data-anonymize="person-blurb"]',
  // Small-text divs inside the topcard — used to locate location and stats text.
  TOPCARD_SMALL_DIVS: 'div[class*="_sizeSmall"]',

  // ─── Contact fields ───────────────────────────────────────────────────────
  PHONE:      '[data-anonymize="phone"]',
  // Tel link fallback for when data-anonymize="phone" is not present.
  PHONE_LINK: 'a[href^="tel:"]',
  EMAIL:      '[data-anonymize="email"]',
  // Mailto link fallback for when data-anonymize="email" is not present.
  EMAIL_LINK: 'a[href^="mailto:"]',
  // Anonymized personal website / portfolio URL.
  URL:        '[data-anonymize="url"]',

  // ─── Experience fields (within experience list items) ─────────────────────
  // Job title for a single role entry.
  JOB_TITLE:    '[data-anonymize="job-title"]',
  // Company name text (may be a span or anchor depending on context).
  COMPANY_NAME: '[data-anonymize="company-name"]',
  // Company profile link anchor — carries the /company/ URL.
  COMPANY_LINK: 'a[href*="/company/"]',

  // ─── Education section items (tried in order until a match is found) ──────
  EDUCATION_ITEMS: [
    '[data-test-id="education-section"] li',
    '#education-section li',
    '[id*="education"] [role="listitem"]',
  ],
  // Education field selectors (queried within each item).
  EDUCATION_SCHOOL: ['span[data-test-id*="school"]', 'a[data-test-id*="school"]', '.text-heading-small'],
  EDUCATION_DEGREE: ['span[data-test-id*="degree"]', 'span.text-body-medium'],
  EDUCATION_FIELD:  ['span[data-test-id*="field"]', 'span:nth-of-type(2)'],
  EDUCATION_DATE:   ['span[data-test-id*="date"]', 'span.text-body-small'],

  // ─── Skills section items (tried in order until a match is found) ─────────
  SKILLS_ITEMS: [
    '[data-test-id="skills-section"] li',
    '#skills-section li',
    '[id*="skills"] [role="listitem"]',
  ],
  // Skills field selectors (queried within each item).
  SKILL_NAME:        ['span[data-test-id*="skill-name"]', 'span.text-heading-small', 'span.t-16'],
  SKILL_ENDORSEMENT: ['span[data-test-id*="endorsement"]', 'span.text-body-small'],

  // ─── Languages section items (tried in order until a match is found) ──────
  LANGUAGES_ITEMS: [
    '[data-test-id="languages-section"] li',
    '#languages-section li',
    '[id*="languages"] [role="listitem"]',
  ],
  // Languages field selectors (queried within each item).
  LANGUAGE_NAME:        ['span[data-test-id*="name"]', 'span.text-heading-small', 'span.t-16'],
  LANGUAGE_PROFICIENCY: ['span[data-test-id*="proficiency"]', 'span.text-body-small'],

  // ─── Metadata fallback (JSON-LD / Open Graph) ─────────────────────────────
  // LinkedIn embeds structured Person data in these script tags.
  JSON_LD:        'script[type="application/ld+json"]',
  // OG title format: "First Last | Headline | LinkedIn".
  OG_TITLE:       'meta[property="og:title"]',
  OG_DESCRIPTION: 'meta[property="og:description"]',
};

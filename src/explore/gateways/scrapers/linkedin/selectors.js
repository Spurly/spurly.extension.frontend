/**
 * LinkedIn (linkedin.com) selectors — single source of truth for ALL DOM
 * queries used across both the card scraper (Flow 1) and detail scraper (Flow 2).
 *
 * LinkedIn search cards do NOT use data-anonymize attributes (those are Sales
 * Navigator only). Instead each result is a div[role="listitem"] wrapping a
 * profile link, with name/headline/location in a predictable <p> sequence.
 *
 * LinkedIn's profile detail DOM is heavily class-obfuscated (e.g. `f6f8855e`),
 * so we anchor on the few STABLE things: componentkey ids, visible h2 headings,
 * data-testid attributes, and semantic link hrefs (/company/, /school/, /in/).
 *
 * How to update a broken selector: find the constant below, update its value.
 * Both scrapers will pick up the change automatically.
 */

// ─── Flow 1: Card scraping (linkedin.com/search/results/people/...) ──────────

// Card containers tried in order. Filtered further in findCards() to keep only
// leaf items that contain a profile link (drops nested wrappers).
export const CARD_SELECTORS = [
  'div[role="listitem"]',
  'li[role="listitem"]',
  '[role="listitem"]',
];

// Matches an in-network profile anchor on a search results card.
export const PROFILE_LINK = 'a[href*="/in/"]';

// ─── Flow 1: Pagination ───────────────────────────────────────────────────────

export const PAGINATION = {
  // LinkedIn's accessible aria-label on the primary "Next" button.
  NEXT_EXACT:    'button[aria-label="Next"]',
  // Looser match — catches labels like "Next page" if LinkedIn changes the text.
  NEXT_CONTAINS: 'button[aria-label*="Next"]',
  // Case-insensitive fallback for localised or lowercase aria-labels.
  NEXT_LOWER:    'button[aria-label*="next"]',
};

// ─── Flow 2: Detail page (linkedin.com/in/<slug>) ─────────────────────────────

export const DETAIL = {
  // LinkedIn's current obfuscated CSS class for "prominent" text nodes:
  // profile name, job title, company name, school name. If LinkedIn rotates
  // the class, update this single value — both scrapers share it.
  PROMINENT_CLASS: 'f6f8855e',

  // The topcard section holding name / headline / location.
  // Anchored on componentkey; getTopcard() falls back to the <section>
  // wrapping the first <h1> when no componentkey match is found.
  TOPCARD: '[componentkey*="Topcard"], [componentkey*="topcard"]',

  // ─── Profile sections (identified by componentkey fragment) ───────────────
  // findSection() accepts these as full selectors and also searches by visible
  // h2 heading text as a fallback when componentkeys rotate.
  SECTION_ABOUT:      '[componentkey*="About"]',
  SECTION_EXPERIENCE: '[componentkey*="ExperienceTopLevelSection"]',
  SECTION_EDUCATION:  '[componentkey*="Education"]',
  SECTION_SKILLS:     '[componentkey*="Skills"]',
  SECTION_LANGUAGES:  '[componentkey*="Languages"]',

  // ─── Within sections ──────────────────────────────────────────────────────
  // Each discrete entry (one job, one degree, one skill, one language).
  COLLECTION_ITEM: '[componentkey*="entity-collection-item"]',

  // Full text of a description (experience description, about bio).
  EXPANDABLE_TEXT: '[data-testid="expandable-text-box"]',
  // "…see more" toggle button. MUST be scoped to content sections only —
  // the Activity feed uses the same testid but its button lives inside an <a>
  // and navigates away from the page when clicked.
  EXPANDABLE_BTN:  '[data-testid="expandable-text-button"]',

  // ─── Semantic anchors ─────────────────────────────────────────────────────
  // Company profile link — anchors an experience block and carries the company URL.
  COMPANY_LINK: 'a[href*="/company/"]',
  // School profile link — anchors an education block.
  SCHOOL_LINK:  'a[href*="/school/"]',

  // ─── Metadata fallback (JSON-LD / Open Graph) ─────────────────────────────
  // LinkedIn embeds structured Person data here; usually has name + jobTitle.
  JSON_LD:        'script[type="application/ld+json"]',
  // OG title format: "First Last | Headline | LinkedIn".
  OG_TITLE:       'meta[property="og:title"]',
  OG_DESCRIPTION: 'meta[property="og:description"]',
};

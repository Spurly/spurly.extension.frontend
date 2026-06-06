/**
 * Regular LinkedIn card scraper (Flow 1 — "Capture" button).
 *
 * Parses people search result cards on linkedin.com/search/results/people/...
 *
 * Card structure (observed):
 *   div[role="listitem"]
 *     a[href*="/in/<slug>"]            ← whole-card wrapper link (huge text)
 *       figure > img                    ← avatar
 *       <p> a[href*="/in/<slug>"]NAME  ← name link  + "• 2nd" degree
 *       <div><p><span>HEADLINE</span>   ← title / headline ("... at Company")
 *       <div><p><span>LOCATION</span>   ← "City, Region, Country"
 *       <p>Current: <role> at Company   ← optional
 *       <p>... is a mutual connection   ← optional (has its OWN /in/ links!)
 *
 * Key gotchas handled here:
 *  - Multiple `/in/` links exist per card (wrapper, name, mutual connections).
 *    We anchor everything to the card's primary profile URL.
 *  - Name/headline/location are positional <p> elements once noise lines
 *    (mutual connections, follower counts, "Current:") are filtered out.
 */

import { CARD_SELECTORS, PROFILE_LINK } from './selectors';

/**
 * Finds all people-result cards on the current LinkedIn search page.
 * Filters to leaf list items that actually contain a profile link, so we don't
 * pick up nested wrappers or unrelated role="listitem" elements.
 * @returns {HTMLElement[]}
 */
export function findCards() {
  for (const selector of CARD_SELECTORS) {
    const items = Array.from(document.querySelectorAll(selector));
    // Keep only leaf list items that contain a profile link — this drops
    // nested wrappers and unrelated role="listitem" elements on the page.
    const cards = items.filter(
      el => el.querySelector(PROFILE_LINK) && !el.querySelector('[role="listitem"]')
    );
    if (cards.length > 0) return cards;
  }
  return [];
}

/**
 * Finds the "Next" pagination button on a LinkedIn search page.
 * LinkedIn pagination can use different button structures (aria-label, plain text, etc.).
 * @returns {HTMLElement|null}
 */
export function findNextButton() {
  const candidates = [
    document.querySelector('button[aria-label="Next"]'),
    document.querySelector('button[aria-label*="Next"]'),
    document.querySelector('button[aria-label*="next"]'),
    // Fallback: any button with "Next" text (case-insensitive), enabled
    ...[...document.querySelectorAll('button')].filter(
      btn =>
        btn.textContent.trim().toLowerCase() === 'next' &&
        !btn.disabled &&
        btn.getAttribute('aria-disabled') !== 'true'
    ),
  ];
  return candidates.find(el => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true') || null;
}

/**
 * Returns the anchor holding the card's primary profile URL (used for dedupe).
 * The first `/in/` link in DOM order is the whole-card wrapper, which points at
 * the card owner.
 * @param {HTMLElement} card
 * @returns {HTMLAnchorElement|null}
 */
export function getProfileLink(card) {
  if (!card) return null;
  return card.querySelector(PROFILE_LINK);
}

/**
 * Normalizes a LinkedIn profile URL to its canonical /in/<slug>/ form,
 * stripping query strings and tracking params.
 */
function cleanProfileUrl(href) {
  if (!href) return '';
  const match = href.match(/https?:\/\/[^/]*linkedin\.com\/in\/[^/?#]+/i);
  return match ? `${match[0]}/` : href.split('?')[0];
}

/**
 * Strips connection-degree and "Verified" noise from a name string.
 */
function cleanNameText(text) {
  return (text || '')
    .replace(/•\s*\d+(st|nd|rd|th)/gi, '')
    .replace(/\bVerified\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates a candidate name.
 */
function isValidName(text) {
  if (!text || text.length === 0 || text.length > 100) return false;
  if (text.split(' ').length > 5) return false;
  if (/mutual|followers?|connection|\bat\b|@|\|/i.test(text)) return false;
  return true;
}

/** Lines we never treat as name/title/location. */
function isNoiseLine(text) {
  return /is a mutual connection|mutual connections?|\bfollowers?\b|^Current:/i.test(text);
}

/**
 * Returns the meaningful text paragraphs of a card in DOM order, with noise
 * lines (mutual connections, follower counts, "Current:") removed.
 * Index 0 = name line, 1 = headline, 2 = location.
 */
function infoParagraphs(card) {
  return Array.from(card.querySelectorAll('p'))
    .map(p => p.textContent.replace(/\s+/g, ' ').trim())
    .filter(t => t && !isNoiseLine(t));
}

/**
 * Extracts the card's primary profile URL.
 */
export function extractProfileUrl(card) {
  const link = getProfileLink(card);
  return link ? cleanProfileUrl(link.href) : '';
}

/**
 * Extracts the person's name, anchored to the card's primary profile URL so we
 * never pick up a mutual-connection's name.
 */
export function extractName(card, mainUrl) {
  const url = mainUrl || extractProfileUrl(card);
  const links = card.querySelectorAll(PROFILE_LINK);
  for (const link of links) {
    if (cleanProfileUrl(link.href) !== url) continue; // skip mutual-connection links
    const text = cleanNameText(link.textContent);
    if (isValidName(text)) return text;
  }

  // Fallback: first non-noise paragraph, cleaned.
  const ps = infoParagraphs(card);
  if (ps[0]) {
    const text = cleanNameText(ps[0]);
    if (isValidName(text)) return text;
  }
  return '';
}

/**
 * Extracts the headline/title (the line after the name).
 */
export function extractTitle(card) {
  const ps = infoParagraphs(card);
  // ps[0] is the name line; the headline is the next meaningful paragraph.
  const headline = ps[1] || '';
  return headline.length <= 250 ? headline : headline.slice(0, 250);
}

/**
 * Extracts the location (the line after the headline).
 */
export function extractLocation(card) {
  const ps = infoParagraphs(card);
  const location = ps[2] || '';
  return location.length < 100 ? location : '';
}

/**
 * Derives a company name from the headline ("... at Company" / "@Company") or
 * from a "Current: <role> at Company" line if present.
 */
export function extractCompany(card) {
  const headline = extractTitle(card);
  let m = headline.match(/\bat\s+(.+)$/i);
  if (m) return m[1].split('|')[0].split('·')[0].trim();
  m = headline.match(/@\s*([^|·]+)/);
  if (m) return m[1].trim();

  // Fall back to the "Current: <role> at Company" line.
  const current = Array.from(card.querySelectorAll('p'))
    .map(p => p.textContent.trim())
    .find(t => /^Current:/i.test(t));
  if (current) {
    const cm = current.match(/\bat\s+(.+)$/i);
    if (cm) return cm[1].split('|')[0].split('·')[0].trim();
  }
  return '';
}

/**
 * Extracts all basic profile data from a LinkedIn search card.
 * @param {HTMLElement} card
 * @returns {Object|null} profile data or null if no URL found
 */
export function extractProfile(card) {
  if (!card) return null;

  const profileUrl = extractProfileUrl(card);
  if (!profileUrl) return null;

  return {
    name: extractName(card, profileUrl),
    title: extractTitle(card),
    company: extractCompany(card),
    location: extractLocation(card),
    profileUrl,
    source: 'linkedin', // Regular LinkedIn search source
  };
}

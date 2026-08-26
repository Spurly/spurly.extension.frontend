/**
 * Sales Navigator card scraper (Flow 1 — "Capture" button).
 *
 * Finds lead cards on a Sales Navigator search page and extracts the basic
 * fields (name, title, company, location, profileUrl) from each card.
 *
 * This is a verbatim port of the original working extraction logic — do not
 * change its behavior; the LinkedIn scraper lives in ../linkedin/cardScraper.js.
 */

import { SELECTORS, CARD_SELECTORS, NAME_SELECTORS, PAGINATION } from './selectors';
import { normalizeProfileUrl } from '../profileUrl';

/**
 * Finds all lead cards on the current Sales Navigator page.
 * @returns {HTMLElement[]}
 */
export function findCards() {
  for (const selector of CARD_SELECTORS) {
    const cards = document.querySelectorAll(selector);
    if (cards.length > 0) {
      return Array.from(cards);
    }
  }
  return [];
}

/**
 * Finds the "Next page" button in pagination controls.
 * @returns {HTMLElement|null}
 */
export function findNextButton() {
  const candidates = [
    document.querySelector(PAGINATION.NEXT_EXACT),
    document.querySelector(PAGINATION.NEXT_CONTAINS),
    document.querySelector(PAGINATION.NEXT_TESTID),
    document.querySelector(PAGINATION.NEXT_LAST_IN_LIST),
  ];
  return candidates.find(el => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true') || null;
}

/**
 * Returns the anchor that holds the profile URL for a card (used for dedupe).
 * @param {HTMLElement} card
 * @returns {HTMLAnchorElement|null}
 */
export function getProfileLink(card) {
  if (!card) return null;
  return card.querySelector(SELECTORS.PROFILE_LINK);
}

/**
 * Validates if text is a valid name.
 */
function isValidName(text) {
  if (!text || text.length === 0 || text.length > 100) {
    return false;
  }

  const words = text.split(' ');
  if (words.length > 4) {
    return false;
  }

  if (text.includes('•') || text.includes('2nd') || text.includes('followers') || text.includes('mutual')) {
    return false;
  }

  return true;
}

/**
 * Extracts name from a Sales Navigator card.
 */
export function extractName(card) {
  if (!card) return '';

  // Try Sales Navigator specific selector first
  const nameSpan = card.querySelector(SELECTORS.NAME);
  if (nameSpan) {
    const text = nameSpan.textContent.trim();
    if (isValidName(text)) {
      return text;
    }
  }

  // Try profile link as fallback
  const profileLink = card.querySelector(SELECTORS.PROFILE_LINK);
  if (profileLink) {
    const text = profileLink.textContent.trim();
    if (isValidName(text)) {
      return text;
    }
  }

  // Try fallback selectors
  for (const selector of NAME_SELECTORS) {
    const el = card.querySelector(selector);
    if (el) {
      const text = el.textContent.trim().replace(/•\s*2nd\s*/g, '').trim();
      if (isValidName(text)) {
        return text;
      }
    }
  }

  return '';
}

/**
 * Extracts title from a Sales Navigator card.
 */
export function extractTitle(card) {
  if (!card) return '';

  const titleSpan = card.querySelector(SELECTORS.TITLE);
  return titleSpan ? titleSpan.textContent.trim() : '';
}

/**
 * Extracts company from a Sales Navigator card.
 */
export function extractCompany(card) {
  if (!card) return '';

  const companyLink = card.querySelector(SELECTORS.COMPANY);
  return companyLink ? companyLink.textContent.trim() : '';
}

/**
 * Extracts location from a Sales Navigator card.
 */
export function extractLocation(card) {
  if (!card) return '';

  const locationSpan = card.querySelector(SELECTORS.LOCATION);
  return locationSpan ? locationSpan.textContent.trim() : '';
}

/**
 * Extracts the connection degree (1st/2nd/3rd) from a Sales Navigator card.
 * Reads the degree badge text and maps it to 1, 2, or 3. Anything beyond 3rd
 * (e.g. "3rd+") is treated as 3. Returns null when no degree is present.
 * @param {HTMLElement} card
 * @returns {number|null} 1, 2, 3, or null
 */
export function extractConnectionDegree(card) {
  if (!card) return null;

  // Prefer the dedicated degree span; fall back to the badge's a11y text.
  const degreeEl =
    card.querySelector(SELECTORS.CONNECTION_DEGREE) ||
    card.querySelector(SELECTORS.CONNECTION_BADGE);
  if (!degreeEl) return null;

  const text = degreeEl.textContent || '';
  const match = text.match(/(\d+)\s*(?:st|nd|rd|th)/i);
  if (!match) return null;

  const degree = parseInt(match[1], 10);
  if (Number.isNaN(degree)) return null;
  if (degree <= 1) return 1;
  if (degree === 2) return 2;
  return 3; // 3rd and 3rd+ both map to 3
}

/**
 * Cleans profile URL by removing embedded tracking parameters.
 *
 * Delegates to the shared normalizer. The previous local version returned
 * anything that wasn't a `/sales/lead/` url VERBATIM — so a Sales Nav card
 * linking to a regular `/in/` profile was stored with its `?trk=…` tracking
 * params attached, which meant the same person captured twice (different
 * tracking params) became two rows, and never matched the same person
 * captured from regular LinkedIn.
 */
function cleanProfileUrl(url) {
  return normalizeProfileUrl(url);
}

/**
 * Extracts profile URL from a card.
 */
export function extractProfileUrl(card) {
  if (!card) return '';

  const link = card.querySelector(SELECTORS.PROFILE_LINK);
  return link ? cleanProfileUrl(link.href) : '';
}

/**
 * Extracts all basic profile data from a Sales Navigator card.
 * @param {HTMLElement} card
 * @returns {Object|null} profile data or null if no URL found
 */
export function extractProfile(card) {
  if (!card) return null;

  const profileUrl = extractProfileUrl(card);
  if (!profileUrl) {
    return null;
  }

  return {
    name: extractName(card),
    title: extractTitle(card),
    company: extractCompany(card),
    location: extractLocation(card),
    connectionDegree: extractConnectionDegree(card),
    profileUrl,
    source: 'sales-navigator', // Sales Navigator source
  };
}

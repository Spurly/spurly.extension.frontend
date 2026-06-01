/**
 * Sales Navigator card scraper (Flow 1 — "Capture" button).
 *
 * Finds lead cards on a Sales Navigator search page and extracts the basic
 * fields (name, title, company, location, profileUrl) from each card.
 *
 * This is a verbatim port of the original working extraction logic — do not
 * change its behavior; the LinkedIn scraper lives in ../linkedin/cardScraper.js.
 */

import { SELECTORS, CARD_SELECTORS, NAME_SELECTORS } from './selectors';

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
    document.querySelector('button[aria-label="Next"]'),
    document.querySelector('button[aria-label*="Next"]'),
    document.querySelector('[data-testid="pagination-button-next"]'),
    document.querySelector('[data-testid="pagination-controls-list"] button:last-child'),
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
 * Cleans profile URL by removing embedded tracking parameters.
 */
function cleanProfileUrl(url) {
  if (!url) return '';

  if (url.includes('/sales/lead/')) {
    const match = url.match(/https:\/\/www\.linkedin\.com\/sales\/lead\/[^,]+/);
    return match ? match[0] : '';
  }

  return url;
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
    profileUrl,
    source: 'sales-navigator', // Sales Navigator source
  };
}

/**
 * Profile extraction service
 * Extracts individual profile data from DOM elements
 */

import { SELECTORS, NAME_SELECTORS } from 'profiles/constants/selectors';

/**
 * Extracts name from profile card
 * @param {HTMLElement} card - Card element
 * @returns {string} Profile name or empty string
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
 * Validates if text is a valid name
 * @param {string} text - Text to validate
 * @returns {boolean} True if valid name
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
 * Extracts title from profile card
 * @param {HTMLElement} card - Card element
 * @returns {string} Profile title or empty string
 */
export function extractTitle(card) {
  if (!card) return '';

  const titleSpan = card.querySelector(SELECTORS.TITLE);
  return titleSpan ? titleSpan.textContent.trim() : '';
}

/**
 * Extracts company from profile card
 * @param {HTMLElement} card - Card element
 * @returns {string} Company name or empty string
 */
export function extractCompany(card) {
  if (!card) return '';

  const companyLink = card.querySelector(SELECTORS.COMPANY);
  return companyLink ? companyLink.textContent.trim() : '';
}

/**
 * Extracts location from profile card
 * @param {HTMLElement} card - Card element
 * @returns {string} Location or empty string
 */
export function extractLocation(card) {
  if (!card) return '';

  const locationSpan = card.querySelector(SELECTORS.LOCATION);
  return locationSpan ? locationSpan.textContent.trim() : '';
}

/**
 * Cleans profile URL by removing embedded parameters
 * LinkedIn embeds tracking parameters in href that need to be removed
 * @param {string} url - Raw URL
 * @returns {string} Cleaned URL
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
 * Extracts profile URL from card
 * @param {HTMLElement} card - Card element
 * @returns {string} Profile URL or empty string
 */
export function extractProfileUrl(card) {
  if (!card) return '';

  const link = card.querySelector(SELECTORS.PROFILE_LINK);
  return link ? cleanProfileUrl(link.href) : '';
}

/**
 * Extracts all profile data from card
 * @param {HTMLElement} card - Card element
 * @returns {Object|null} Profile data object or null if invalid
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
  };
}

/**
 * Card detection service
 * Finds and detects profile cards on LinkedIn pages
 */

import { PAGE_TYPES } from 'constants/config';
import { SALES_NAV_CARD_SELECTORS, SEARCH_CARD_SELECTORS } from 'profiles/constants/selectors';

/**
 * Detects if we're on Sales Navigator or regular LinkedIn search
 * @returns {string} Page type (SALES_NAVIGATOR or LINKEDIN_SEARCH)
 */
export function detectPageType() {
  if (window.location.href.includes('/sales/')) {
    return PAGE_TYPES.SALES_NAVIGATOR;
  }
  return PAGE_TYPES.LINKEDIN_SEARCH;
}

/**
 * Gets appropriate card selectors based on page type
 * @param {string} pageType - Current page type
 * @returns {string[]} Array of selectors to try
 */
function getCardSelectors(pageType) {
  return pageType === PAGE_TYPES.SALES_NAVIGATOR
    ? SALES_NAV_CARD_SELECTORS
    : SEARCH_CARD_SELECTORS;
}

/**
 * Finds all profile cards on current page
 * @returns {HTMLElement[]} Array of card elements
 */
export function findProfileCards() {
  const pageType = detectPageType();
  const selectors = getCardSelectors(pageType);

  for (const selector of selectors) {
    const cards = document.querySelectorAll(selector);
    if (cards.length > 0) {
      return Array.from(cards);
    }
  }

  return [];
}

/**
 * Finds the "Next page" button in pagination controls
 * @returns {HTMLElement|null} Next button or null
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
 * Gets debug info about page structure
 * @returns {Object} Debug information
 */
export function getDebugInfo() {
  return {
    divs: document.querySelectorAll('div').length,
    lis: document.querySelectorAll('li').length,
    articles: document.querySelectorAll('[role="article"]').length,
    listitems: document.querySelectorAll('[role="listitem"]').length,
  };
}

/**
 * DOM manipulation utilities
 */

import { SELECTORS } from 'profiles/constants/selectors';

let currentHighlightedCard = null;

/**
 * Injects highlight styles into page if not already present
 * @param {string} highlightStyle - CSS style string
 */
export function injectHighlightStyles(highlightStyle) {
  if (document.querySelector(SELECTORS.STYLES_MARKER)) {
    return;
  }

  const style = document.createElement('style');
  style.setAttribute('data-linkedin-capture-styles', 'true');
  style.textContent = highlightStyle;
  document.head.appendChild(style);
}

/**
 * Highlights a card element with visual indicator
 * @param {HTMLElement} element - Card element to highlight
 */
export function highlightCard(element) {
  if (!element) return;

  // Remove previous highlight
  if (currentHighlightedCard) {
    currentHighlightedCard.removeAttribute('data-linkedin-capture-highlight');
  }

  // Add highlight to new card
  element.setAttribute('data-linkedin-capture-highlight', 'true');
  currentHighlightedCard = element;

  // Scroll into view
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/**
 * Removes highlight from current card
 */
export function removeHighlight() {
  if (currentHighlightedCard) {
    currentHighlightedCard.removeAttribute('data-linkedin-capture-highlight');
    currentHighlightedCard = null;
  }
}

/**
 * Safely queries element with multiple selector fallbacks
 * @param {HTMLElement} parent - Parent element to query
 * @param {string[]} selectors - Array of selectors to try in order
 * @returns {HTMLElement|null} Found element or null
 */
export function querySelectorOrFallback(parent, selectors) {
  if (!parent || !selectors || selectors.length === 0) {
    return null;
  }

  for (const selector of selectors) {
    const element = parent.querySelector(selector);
    if (element) {
      return element;
    }
  }

  return null;
}

/**
 * Queries all elements safely
 * @param {HTMLElement} parent - Parent element to query
 * @param {string[]} selectors - Array of selectors to try in order
 * @returns {HTMLElement[]} Array of found elements
 */
export function querySelectorAllOrFallback(parent, selectors) {
  if (!parent || !selectors || selectors.length === 0) {
    return [];
  }

  for (const selector of selectors) {
    const elements = parent.querySelectorAll(selector);
    if (elements.length > 0) {
      return Array.from(elements);
    }
  }

  return [];
}

/**
 * Scrolls page down to load more content
 * @param {number} distance - Distance to scroll in pixels
 */
export function scrollDown(distance) {
  const scrollableContainer = document.querySelector(SELECTORS.MAIN_ROLE) ||
                             document.querySelector(SELECTORS.SCAFFOLD) ||
                             document.documentElement;

  const scrollDistance = distance || (window.innerHeight * 0.75);

  if (scrollableContainer === document.documentElement) {
    window.scrollBy({
      top: scrollDistance,
      behavior: 'auto',
    });
  } else {
    scrollableContainer.scrollBy({
      top: scrollDistance,
      behavior: 'auto',
    });
  }
}

/**
 * Gets the next pagination button
 * @returns {HTMLElement|null} Next button element or null
 */
export function findNextPageButton() {
  const nextBtn = document.querySelector(SELECTORS.NEXT_BUTTON) ||
                 Array.from(document.querySelectorAll('button')).find(btn =>
                   btn.textContent.includes('Next') && !btn.hasAttribute('aria-disabled')
                 );

  if (nextBtn) {
    return nextBtn;
  }

  const paginationButtons = document.querySelectorAll(SELECTORS.PAGINATION_CONTROLS);
  if (paginationButtons.length > 0) {
    const lastBtn = paginationButtons[paginationButtons.length - 1];
    if (lastBtn.textContent.includes('Next') || lastBtn.getAttribute('aria-label')?.includes('Next')) {
      return lastBtn;
    }
  }

  return null;
}

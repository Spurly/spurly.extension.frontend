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

// Inline styles applied directly to the card so the highlight is guaranteed to
// render regardless of the page's own CSS (LinkedIn nests opaque backgrounds
// deep inside the card, which can hide a stylesheet-driven background). An
// outline + box-shadow paints ON TOP of content and never shifts layout.
// Only the background is set inline — LinkedIn nests opaque backgrounds that
// cover the stylesheet's background, so we force it here. The glow/shimmer comes
// from the injected stylesheet (HIGHLIGHT_STYLE) for BOTH page types, so we must
// NOT add a box-shadow here or it doubles up and creates a "depth" effect.
const HIGHLIGHT_INLINE_STYLE = {
  backgroundColor: '#ede9fe',
  transition: 'background-color 0.3s ease',
};

// Remembers the properties we touched so removeHighlight can restore cleanly.
let savedInlineStyle = null;

/**
 * Highlights a card element with visual indicator
 * @param {HTMLElement} element - Card element to highlight
 */
export function highlightCard(element) {
  if (!element) return;

  // Remove previous highlight first
  removeHighlight();

  // Attribute drives the injected shimmer stylesheet (descendant transparency).
  element.setAttribute('data-linkedin-capture-highlight', 'true');

  // Inline styles guarantee visibility even when the stylesheet is overridden.
  savedInlineStyle = {};
  for (const [prop, value] of Object.entries(HIGHLIGHT_INLINE_STYLE)) {
    savedInlineStyle[prop] = element.style[prop];
    element.style.setProperty(
      prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()),
      value,
      'important'
    );
  }

  currentHighlightedCard = element;

  // Scroll into view
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/**
 * Removes highlight from current card
 */
export function removeHighlight() {
  if (!currentHighlightedCard) return;

  currentHighlightedCard.removeAttribute('data-linkedin-capture-highlight');

  // Restore any inline styles we overwrote.
  if (savedInlineStyle) {
    for (const [prop, value] of Object.entries(savedInlineStyle)) {
      const cssProp = prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      if (value) {
        currentHighlightedCard.style.setProperty(cssProp, value);
      } else {
        currentHighlightedCard.style.removeProperty(cssProp);
      }
    }
    savedInlineStyle = null;
  }

  currentHighlightedCard = null;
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

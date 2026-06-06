/**
 * LinkedIn Lead Capture - Content Script Entry Point
 * Runs on LinkedIn pages to handle profile extraction
 */

import { setupMessageListener } from './messageHandler.js';
import { detectPageType } from 'explore/gateways/scraper.gateway';
import { injectHighlightStyles } from 'shared/utils/dom';
import { HIGHLIGHT_STYLE } from 'shared/constants/config';

/**
 * Initializes content script
 * Sets up message listener and injects required styles
 */
function initialize() {
  const pageType = detectPageType();
  console.log(`[LinkedIn Capture] Content script loaded on ${pageType} page`);

  // Inject highlight styles
  injectHighlightStyles(HIGHLIGHT_STYLE);

  // Set up message listener for popup
  setupMessageListener();
}

/**
 * Wait for DOM to be ready before initializing
 */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize);
} else {
  initialize();
}

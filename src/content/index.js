/**
 * LinkedIn Lead Capture - Content Script Entry Point
 * Runs on LinkedIn pages to handle profile extraction
 */

import { setupMessageListener } from './messageHandler.js';
import { detectPageType } from 'explore/gateways/scraper.gateway';
import { injectHighlightStyles } from 'shared/utils/dom';
import { HIGHLIGHT_STYLE } from 'shared/constants/config';
import { injectBadge } from 'people/content/badge.js';
import { initCheckboxInjector } from 'people/content/checkboxInjector.js';
import { initPanel } from 'people/content/panelController.js';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';

// Floating badge + LinkedIn-toggle checkbox injection — runs on every
// LinkedIn page now that the manifest matches linkedin.com/* broadly.
// Wrapped defensively so a failure here (e.g. an unexpected page shape) can
// never take down the existing capture message listener.
function injectUserFacingUi() {
  try {
    initPanel();
    injectBadge();
  } catch (err) {
    console.error('[Spurly] Failed to inject floating badge/panel:', err);
  }
  initCheckboxInjector().catch((err) => {
    console.error('[Spurly] Failed to initialize checkbox injector:', err);
  });
}

/**
 * Initializes content script
 * Sets up message listener and injects required styles
 */
function initialize() {
  const pageType = detectPageType();
  console.log(`[LinkedIn Capture] Content script loaded on ${pageType} page`);

  // Inject highlight styles
  injectHighlightStyles(HIGHLIGHT_STYLE);

  // Set up message listener for popup — required even on an automation tab
  // (it's what SEND_INMAIL/SEND_CONNECT/SCRAPE_PROFILE_DATA are handled by).
  setupMessageListener();

  // Skip the badge/panel/checkbox-injector on tabs the extension itself
  // opened to drive DOM automation (visit/connect/InMail sessions). Those
  // tabs have no user to click a badge, and the checkbox injector's
  // MutationObserver + scroll listener + 1.5s interval compete with
  // LinkedIn's own rendering for the main thread right as the automation
  // needs a compose overlay or action button to mount — a real source of
  // flakiness once the "LinkedIn toggle" is on.
  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.IS_AUTOMATION_TAB }, (resp) => {
    if (chrome.runtime.lastError) return;
    if (resp?.isAutomationTab) return;
    injectUserFacingUi();
  });
}

/**
 * Wait for DOM to be ready before initializing
 */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize);
} else {
  initialize();
}

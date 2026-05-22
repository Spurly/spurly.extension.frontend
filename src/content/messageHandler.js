/**
 * Message handler for chrome.runtime.onMessage
 * Handles all communication from popup to content script
 */

import { MESSAGE_TYPES } from 'constants/messages';
import { extractAndNotify } from 'profiles/controllers/extraction';
import { clearProfiles } from 'profiles/gateways/profile-store';
import { scrapeProfileData } from 'profiles/services/profileScraper';

let abortController = null;
let isCapturing = false;
let currentSessionId = null;

/**
 * Handles START_CAPTURE message
 * @param {Object} message - Message object with action and optional sessionId
 * @param {Function} sendResponse - Callback to send response back
 */
async function handleStartCapture(message, sendResponse) {
  if (isCapturing) {
    sendResponse({ success: false, error: 'Already capturing' });
    return;
  }

  isCapturing = true;
  abortController = new AbortController();
  currentSessionId = message.sessionId || null;

  try {
    await extractAndNotify(sendResponse, abortController.signal, currentSessionId);
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message,
    });
  } finally {
    isCapturing = false;
    currentSessionId = null;
  }
}

/**
 * Handles STOP_CAPTURE message
 * @param {Function} sendResponse - Callback to send response back
 */
function handleStopCapture(sendResponse) {
  if (abortController) {
    abortController.abort();
  }
  isCapturing = false;
  sendResponse({ success: true, message: 'Capture stopped' });
}

/**
 * Handles CLEAR_DATA message
 * @param {Function} sendResponse - Callback to send response back
 */
async function handleClearData(sendResponse) {
  try {
    await clearProfiles();
    sendResponse({ success: true, message: 'Data cleared' });
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Handles SCROLL_FOR_CONTENT message
 * Scrolls the page to trigger lazy-loading of content sections
 * @param {Function} sendResponse - Callback to send response back
 */
function handleScrollForContent(sendResponse) {
  try {
    const scrollContainer = document.querySelector('[role="main"]') ||
                           document.querySelector('.scaffold-layout__main') ||
                           document.documentElement;

    // Scroll down multiple times to trigger lazy loading
    const scrollDown = () => {
      window.scrollBy({ top: window.innerHeight * 0.7, behavior: 'auto' });
      if (scrollContainer !== document.documentElement) {
        scrollContainer.scrollBy({ top: scrollContainer.clientHeight * 0.7 });
      }
    };

    const scrollToTop = () => {
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (scrollContainer !== document.documentElement) {
        scrollContainer.scrollTo({ top: 0 });
      }
    };

    // Scroll all the way down to load everything
    scrollDown();
    setTimeout(() => {
      scrollDown();
      setTimeout(() => {
        scrollDown();
        setTimeout(() => {
          // Scroll back to top to ensure top card content is fresh
          scrollToTop();
        }, 300);
      }, 300);
    }, 300);

    console.log('[LinkedIn Capture] Triggered lazy loading via scroll');
    sendResponse({ success: true });
  } catch (error) {
    console.error('[LinkedIn Capture] Scroll error:', error);
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Handles SCRAPE_PROFILE_DATA message
 * Scrapes detailed profile data from the current profile page
 * @param {Object} message - Message object with profileUrl
 * @param {Function} sendResponse - Callback to send response back
 */
async function handleScrapeProfileData(message, sendResponse) {
  try {
    console.log('[LinkedIn Capture] Starting profile data scrape for:', message.profileUrl);
    const profileUrl = message.profileUrl || window.location.href;

    // Expand hidden sections before scraping
    await openContactInfoModal();
    await expandAboutSection();

    const profileData = scrapeProfileData(profileUrl);
    console.log('[LinkedIn Capture] Profile scrape completed with status:', profileData.scrapingStatus);
    sendResponse({ success: true, data: profileData });
  } catch (error) {
    console.error('[LinkedIn Capture] Profile scraping error:', error);
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Click the "Show all" button on contact info to open the modal with full details
 */
async function openContactInfoModal() {
  try {
    // Find the "Show all" button in contact info section
    const contactSection = document.querySelector('[data-sn-view-name="lead-contact-info"]');
    if (!contactSection) return;

    const buttons = contactSection.querySelectorAll('button');
    let showAllBtn = null;
    for (const btn of buttons) {
      const text = btn.textContent.trim();
      if (text.toLowerCase().includes('show all')) {
        showAllBtn = btn;
        break;
      }
    }

    if (showAllBtn) {
      console.log('[LinkedIn Capture] Clicking Show all button to reveal contact info');
      showAllBtn.click();
      // Wait for modal to appear
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  } catch (error) {
    console.error('[LinkedIn Capture] Error opening contact modal:', error);
  }
}

/**
 * Click the "Show more" button on about section to expand full bio
 */
async function expandAboutSection() {
  try {
    const aboutSection = document.querySelector('[data-sn-view-name="feature-about-lead"]');
    if (!aboutSection) return;

    const buttons = aboutSection.querySelectorAll('button');
    let showMoreBtn = null;
    for (const btn of buttons) {
      const text = btn.textContent.trim();
      if (text.toLowerCase().includes('show more') || text.toLowerCase().includes('more')) {
        showMoreBtn = btn;
        break;
      }
    }

    if (showMoreBtn) {
      console.log('[LinkedIn Capture] Clicking Show more button to expand about section');
      showMoreBtn.click();
      // Wait for section to expand
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  } catch (error) {
    console.error('[LinkedIn Capture] Error expanding about section:', error);
  }
}

/**
 * Main message listener setup
 */
export function setupMessageListener() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
      case MESSAGE_TYPES.START_CAPTURE:
        handleStartCapture(message, sendResponse);
        return true; // Keep channel open for async response

      case MESSAGE_TYPES.STOP_CAPTURE:
        handleStopCapture(sendResponse);
        break;

      case 'CLEAR_DATA':
        handleClearData(sendResponse);
        return true;

      case 'SCROLL_FOR_CONTENT':
        handleScrollForContent(sendResponse);
        break;

      case MESSAGE_TYPES.SCRAPE_PROFILE_DATA:
        handleScrapeProfileData(message, sendResponse);
        return true; // Keep channel open for async response

      default:
        console.warn('[LinkedIn Capture] Unknown action:', message.action);
        sendResponse({ success: false, error: 'Unknown action' });
    }
  });
}

/**
 * Gets current capture state
 * @returns {Object} Capture state
 */
export function getCaptureState() {
  return {
    isCapturing,
  };
}

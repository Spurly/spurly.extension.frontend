/**
 * Message handler for chrome.runtime.onMessage
 * Handles all communication from popup to content script
 */

import { MESSAGE_TYPES } from 'shared/constants/messages';
import { extractAndNotify } from 'explore/controllers/extraction.controller';
import { clearProfiles } from 'explore/gateways/profile-store.gateway';
import { scrapeProfileData, prepareProfilePage } from 'explore/gateways/scraper.gateway';
import {
  sendInmail,
  getMessageTarget,
  sendOnMessagingPage,
} from 'reachOut/gateways/reachout.gateway';
import { sendConnect } from 'connect/gateways/connect.gateway';
import { togglePanel } from 'people/content/panelController';
import { harvestConnections } from 'people/content/connectionsHarvest';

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

    // Expand hidden sections before scraping (page-specific, routed)
    await prepareProfilePage();

    const profileData = scrapeProfileData(profileUrl);
    console.log('[LinkedIn Capture] Profile scrape completed with status:', profileData.scrapingStatus);
    sendResponse({ success: true, data: profileData });
  } catch (error) {
    console.error('[LinkedIn Capture] Profile scraping error:', error);
    sendResponse({ success: false, error: error.message });
  }
}


/**
 * Handles SEND_INMAIL message
 * Finds the InMail compose button on the current profile page, fills
 * subject + body, and submits. Returns { success, error }.
 */
async function handleSendConnect(message, sendResponse) {
  try {
    const result = await sendConnect({ note: message.note });
    sendResponse(result);
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

async function handleSendInmail(message, sendResponse) {
  try {
    const result = await sendInmail({ subject: message.subject, body: message.body });
    sendResponse(result);
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Handles GET_MESSAGE_TARGET
 * Reports where this profile's Message trigger points, WITHOUT clicking it, so
 * the background can navigate straight to the messaging page. Clicking is what
 * fails in a hidden tab — the compose overlay it's supposed to open mounts via
 * requestAnimationFrame, which Chrome suspends in background tabs.
 */
function handleGetMessageTarget(sendResponse) {
  try {
    sendResponse(getMessageTarget());
  } catch (error) {
    console.error('[Spurly] Message target read error:', error);
    sendResponse({ href: null, error: error.message });
  }
}

/**
 * Handles SEND_ON_MESSAGING_PAGE
 * Runs on the messaging page the background navigated to. The recipient is
 * already fixed by that URL, so this only fills the body and submits.
 */
async function handleSendOnMessagingPage(message, sendResponse) {
  try {
    const result = await sendOnMessagingPage({
      subject: message.subject,
      body: message.body,
    });
    sendResponse(result);
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Handles HARVEST_CONNECTIONS message
 * Reads the user's own connections list so the backend can flip
 * connectionDegree to 1 for anyone they invited who now appears there.
 */
async function handleHarvestConnections(message, sendResponse) {
  try {
    const result = await harvestConnections({ since: message.since });
    // `ok:false` means the page redirected, hadn't rendered, or navigated away
    // mid-scroll. Surface it as a failure so the caller discards the run —
    // an empty read must never be mistaken for "nobody accepted".
    sendResponse({ success: result.ok, error: result.reason, ...result });
  } catch (error) {
    console.error('[Spurly] Connections harvest error:', error);
    sendResponse({ success: false, error: error.message });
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

      case MESSAGE_TYPES.SEND_INMAIL:
        handleSendInmail(message, sendResponse);
        return true;

      case MESSAGE_TYPES.SEND_CONNECT:
        handleSendConnect(message, sendResponse);
        return true;

      case MESSAGE_TYPES.GET_MESSAGE_TARGET:
        handleGetMessageTarget(sendResponse);
        break;

      case MESSAGE_TYPES.SEND_ON_MESSAGING_PAGE:
        handleSendOnMessagingPage(message, sendResponse);
        return true; // Keep channel open for async response

      case MESSAGE_TYPES.HARVEST_CONNECTIONS:
        handleHarvestConnections(message, sendResponse);
        return true; // Keep channel open for async response

      case MESSAGE_TYPES.TOGGLE_PANEL:
        // Toolbar icon → background → here. Toggle the in-page overlay.
        togglePanel();
        sendResponse({ success: true });
        break;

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

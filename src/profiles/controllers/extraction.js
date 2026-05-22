/**
 * Extraction controller
 * Main business logic for profile extraction with pagination and human-like behavior
 */

import { findProfileCards, findNextButton } from 'profiles/services/cardDetection';
import { extractProfile } from 'profiles/services/profileExtractor';
import { transformProfileEntity } from 'profiles/transformers/profileTransformer';
import { appendProfiles } from 'profiles/gateways/profile-store';
import { highlightCard, removeHighlight } from 'profiles/utils/dom';
import { delay, delayWithAbort, getRandomDelay } from 'profiles/utils/delay';
import { LIMITS, EXTRACTION_TIMING, PAGINATION } from 'constants/config';

/**
 * Scrolls the page incrementally to force lazy-rendered cards into the DOM.
 * Stops when the card count stabilises across two consecutive checks.
 * @param {AbortSignal|null} signal
 */
async function scrollToRevealAllCards(signal) {
  const scrollEl =
    document.querySelector('[role="main"]') ||
    document.querySelector('.scaffold-layout__main') ||
    document.documentElement;

  let prevCount = 0;
  let stableRounds = 0;

  while (stableRounds < 2) {
    if (signal?.aborted) break;

    const cards = findProfileCards();
    if (cards.length === prevCount) {
      stableRounds++;
    } else {
      stableRounds = 0;
      prevCount = cards.length;
    }

    if (cards.length > 0) {
      cards[cards.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    await delay(1200);
  }

  // Scroll back to top so highlighting starts from the first card
  scrollEl.scrollTop = 0;
  await delay(400);
}

/**
 * Polls until at least one card with a URL not in knownUrls appears, or times out.
 * Used to detect that the next page has loaded after clicking Next.
 * @param {Set<string>} knownUrls - URLs from the previous page
 * @param {AbortSignal|null} signal
 * @returns {Promise<boolean>} true if new cards found, false if timed out or aborted
 */
async function waitForNewCards(knownUrls, signal) {
  const deadline = Date.now() + PAGINATION.POLL_TIMEOUT;
  while (Date.now() < deadline) {
    if (signal?.aborted) return false;
    await delay(PAGINATION.POLL_INTERVAL);
    const cards = findProfileCards();
    for (const card of cards) {
      const link = card.querySelector('a[href*="/sales/lead/"], a[href*="/in/"]');
      if (link && !knownUrls.has(link.href)) return true;
    }
  }
  return false;
}

/**
 * Collects the href set of all currently visible profile cards.
 * @returns {Set<string>}
 */
function currentCardUrls() {
  const urls = new Set();
  for (const card of findProfileCards()) {
    const link = card.querySelector('a[href*="/sales/lead/"], a[href*="/in/"]');
    if (link?.href) urls.add(link.href);
  }
  return urls;
}

/**
 * Extracts all profiles on the current page, one-by-one with human-like delays.
 * @param {Object} options
 * @param {Function} options.onProfileExtracted
 * @param {Function} options.onProgress
 * @param {AbortSignal|null} options.signal
 * @param {Set<string>} options.seenUrls - URLs already captured across all pages (mutated in place)
 * @param {number} options.totalCaptured - Running total before this page
 * @param {number} options.currentPage
 * @returns {Promise<Array>} Profiles extracted from this page
 */
async function extractCurrentPage({ onProfileExtracted, onProgress, signal, seenUrls, totalCaptured, currentPage, sessionId }) {
  const cards = findProfileCards();
  const pageProfiles = [];

  for (let i = 0; i < cards.length; i++) {
    if (signal?.aborted) break;
    if (totalCaptured + pageProfiles.length >= LIMITS.MAX_PROFILES_PER_SESSION) break;

    const card = cards[i];
    try {
      highlightCard(card);

      await delayWithAbort(
        getRandomDelay(EXTRACTION_TIMING.CARD_READ_MIN, EXTRACTION_TIMING.CARD_READ_MAX),
        signal
      );

      const rawProfile = extractProfile(card);
      if (!rawProfile) continue;

      const profile = transformProfileEntity(rawProfile);
      if (!profile) continue;

      if (seenUrls.has(profile.profileUrl)) continue;
      seenUrls.add(profile.profileUrl);

      pageProfiles.push(profile);
      onProfileExtracted(profile);

      // Save profile to storage IMMEDIATELY for real-time UI updates.
      // The storage change listener in the popup picks this up and refreshes the table.
      try {
        await appendProfiles([profile], sessionId ? { sessionId } : {});
      } catch (err) {
        console.error('[LinkedIn Capture] Failed to save profile incrementally:', err);
      }

      if (i < cards.length - 1) {
        await delayWithAbort(
          getRandomDelay(EXTRACTION_TIMING.BETWEEN_CARDS_MIN, EXTRACTION_TIMING.BETWEEN_CARDS_MAX),
          signal
        );
      }
    } catch (err) {
      console.error(`[LinkedIn Capture] Failed card ${i + 1} on page ${currentPage}:`, err);
    }
  }

  removeHighlight();
  return pageProfiles;
}

/**
 * Extracts profiles across all pages using pagination.
 * Saves each page's results incrementally so partial runs are not lost.
 * @param {Object} options
 * @param {Function} options.onProfileExtracted
 * @param {Function} options.onProgress
 * @param {Function} options.onError
 * @param {AbortSignal|null} options.signal
 * @param {string} options.sessionId - Session ID for saving profiles
 * @returns {Promise<Array>} All captured profiles
 */
export async function extractProfilesSequentially(options = {}) {
  const {
    onProfileExtracted = () => {},
    onProgress = () => {},
    onError = () => {},
    signal = null,
    sessionId = null,
  } = options;

  const allProfiles = [];
  const seenUrls = new Set();

  for (let page = 1; page <= PAGINATION.MAX_PAGES; page++) {
    if (signal?.aborted) break;
    if (allProfiles.length >= LIMITS.MAX_PROFILES_PER_SESSION) break;

    // Scroll down to force lazy-rendered cards into the DOM before counting
    await scrollToRevealAllCards(signal);

    const cards = findProfileCards();
    if (cards.length === 0) {
      if (page === 1) {
        const error = new Error('No profile cards found on this page');
        onError(error);
        throw error;
      }
      break;
    }

    // Only notify after we've found cards on this page
    onProgress({ currentPage: page, totalCards: cards.length, extractedCount: allProfiles.length, status: 'page_starting' });

    const pageProfiles = await extractCurrentPage({
      onProfileExtracted,
      onProgress: () => {}, // Suppress per-card progress during extraction
      signal,
      seenUrls,
      totalCaptured: allProfiles.length,
      currentPage: page,
      sessionId, // Pass sessionId so each profile can be saved incrementally
    });

    if (pageProfiles.length > 0) {
      allProfiles.push(...pageProfiles);
      try {
        // Profiles are already saved incrementally in extractCurrentPage.
        // Just notify the popup that the page is done.
        onProgress({
          currentPage: page,
          extractedCount: allProfiles.length,
          status: 'page_saved',
        });
      } catch (err) {
        console.error('[LinkedIn Capture] Failed to save page profiles:', err);
        onError(err);
      }
    }

    if (signal?.aborted) break;
    if (allProfiles.length >= LIMITS.MAX_PROFILES_PER_SESSION) break;

    const nextBtn = findNextButton();
    if (!nextBtn) break;

    // Snapshot current card URLs so we know when the next page has loaded
    const prevUrls = currentCardUrls();

    onProgress({
      currentPage: page,
      extractedCount: allProfiles.length,
      status: 'navigating',
      nextPage: page + 1,
    });

    // Human-like pause before turning the page
    await delayWithAbort(
      getRandomDelay(PAGINATION.PAGE_LOAD_MIN, PAGINATION.PAGE_LOAD_MAX),
      signal
    );

    if (signal?.aborted) break;

    nextBtn.click();

    const loaded = await waitForNewCards(prevUrls, signal);
    if (!loaded) break;
  }

  return allProfiles;
}

/**
 * Entry point called from the message handler.
 * Runs paginated extraction and notifies the popup via runtime messages.
 * @param {Function} sendResponse
 * @param {AbortSignal|null} signal
 * @param {string} sessionId - Session ID for saving captured profiles
 */
export async function extractAndNotify(sendResponse, signal = null, sessionId = null) {
  try {
    const profiles = await extractProfilesSequentially({
      onProfileExtracted: (profile) => {
        chrome.runtime.sendMessage({ action: 'PROFILE_EXTRACTED', profile }).catch(() => {});
      },
      onProgress: (progress) => {
        chrome.runtime.sendMessage({ action: 'UPDATE_COUNT', progress }).catch(() => {});
      },
      onError: (error) => {
        console.error('[LinkedIn Capture] Extraction error:', error);
      },
      signal,
      sessionId,
    });

    chrome.runtime.sendMessage({ action: 'CAPTURE_COMPLETE', count: profiles.length }).catch(() => {});

    sendResponse({
      success: true,
      message: `Captured ${profiles.length} profiles`,
      count: profiles.length,
      profiles,
    });
  } catch (error) {
    console.error('[LinkedIn Capture] Extraction failed:', error);
    sendResponse({ success: false, error: error.message });
  }
}

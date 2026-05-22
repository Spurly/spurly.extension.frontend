/**
 * Background Service Worker
 * - Visit sessions: opens each profile in a background tab and waits to simulate a read.
 * - Now session-aware: VISIT_PROFILES carries a sessionId so progress messages can be
 *   attributed (the popup also keeps `visitState` so an in-progress run survives a
 *   popup close).
 * - Side Panel: opens the extension UI as a persistent sidebar when icon is clicked.
 */

import { MESSAGE_TYPES } from "constants/messages.js";

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id }).catch((err) => {
    console.error("[LinkedIn Capture] Failed to open side panel:", err);
  });
});

let visitAborted = false;
let currentVisitTabId = null;
let keepAliveTimer = null;
// When set, calling it ends the visit loop's current await (a delay or a
// tab-load wait) early. Lets a manual Stop end the run immediately instead of
// waiting out the in-progress human-like delay before VISIT_COMPLETE fires.
let cancelWait = null;

function startKeepAlive() {
  keepAliveTimer = setInterval(
    () => chrome.runtime.getPlatformInfo(() => {}),
    20000,
  );
}
function stopKeepAlive() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

// A human-like pause that resolves immediately if the visit is aborted, so a
// manual Stop doesn't have to wait out the current delay before the run ends.
function randomDelay(min, max) {
  const ms = min + Math.random() * (max - min);
  return new Promise((resolve) => {
    if (visitAborted) {
      resolve();
      return;
    }
    let timer = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      cancelWait = null;
      resolve();
    };
    timer = setTimeout(finish, ms);
    cancelWait = finish;
  });
}

// Resolves when the tab finishes loading — or immediately if the visit is
// aborted, so a Stop mid-page-load can't hang the run.
function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    if (visitAborted) {
      resolve();
      return;
    }
    function finish() {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      cancelWait = null;
      resolve();
    }
    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") {
        finish();
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    cancelWait = finish;
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab && tab.status === "complete") {
        finish();
      }
    });
  });
}

function saveVisitState(state) {
  chrome.storage.local.set({ visitState: state });
}

async function runVisitSession(profiles, sessionId) {
  visitAborted = false;
  cancelWait = null;
  startKeepAlive();

  let visited = 0;
  let visitTabId = null;
  const scrapedDetails = {}; // Store scraped profile details by profileUrl

  saveVisitState({
    isVisiting: true,
    current: 0,
    total: profiles.length,
    sessionId,
  });

  try {
    const tab = await chrome.tabs.create({
      url: profiles[0].profileUrl,
      active: false,
    });
    visitTabId = tab.id;
    currentVisitTabId = visitTabId;
  } catch (err) {
    console.error("[LinkedIn Capture] Failed to open visit tab:", err);
    saveVisitState({ isVisiting: false, current: 0, total: 0 });
    stopKeepAlive();
    return;
  }

  for (let i = 0; i < profiles.length; i++) {
    if (visitAborted) break;
    const profile = profiles[i];

    try {
      if (i > 0)
        await chrome.tabs.update(visitTabId, { url: profile.profileUrl });
      await waitForTabLoad(visitTabId);
      if (visitAborted) break;

      // Scrape profile details from the visited page
      let profileData = null;
      try {
        // Initial delay for page to start loading
        await randomDelay(3000, 4000);

        // Scroll to trigger lazy-loading of sections
        await chrome.tabs
          .sendMessage(visitTabId, {
            action: "SCROLL_FOR_CONTENT",
          })
          .catch(() => {});

        // Longer wait for lazy content (contact info, etc.) to render
        await randomDelay(3000, 5000);

        // Scroll back to top
        await chrome.tabs
          .sendMessage(visitTabId, {
            action: "SCROLL_FOR_CONTENT",
          })
          .catch(() => {});

        // Final wait before scraping
        await randomDelay(1500, 2500);

        const scrapeResult = await chrome.tabs.sendMessage(visitTabId, {
          action: MESSAGE_TYPES.SCRAPE_PROFILE_DATA,
          profileUrl: profile.profileUrl,
        });

        if (scrapeResult.success) {
          profileData = scrapeResult.data;
          scrapedDetails[profile.profileUrl] = profileData;
          // console.log(
          //   "[LinkedIn Capture] Successfully scraped profile:",
          //   profile.profileUrl,
          // );
          // console.log("[LinkedIn Capture] Scraped data details:", {
          //   firstName: profileData?.firstName || "(empty)",
          //   lastName: profileData?.lastName || "(empty)",
          //   headline: profileData?.headline || "(empty)",
          //   location: profileData?.location || "(empty)",
          //   phone: profileData?.phone || "(empty)",
          //   email: profileData?.email || "(empty)",
          //   website: profileData?.website || "(empty)",
          //   connectionCount: profileData?.connectionCount,
          //   experiences: profileData?.experiences?.length || 0,
          //   education: profileData?.education?.length || 0,
          //   skills: profileData?.skills?.length || 0,
          //   scrapingStatus: profileData?.scrapingStatus,
          // });
          if (profileData?._debugInfo) {
            console.log(
              "[LinkedIn Capture] DOM Debug Info:",
              profileData._debugInfo,
            );
          }
          if (profileData?.experiences?.length > 0) {
            console.log(
              "[LinkedIn Capture] Experience details:",
              profileData.experiences,
            );
          }
        } else {
          console.warn(
            "[LinkedIn Capture] Scraping failed for:",
            profile.profileUrl,
            scrapeResult.error,
          );
        }
      } catch (scrapeErr) {
        console.warn(
          "[LinkedIn Capture] Could not scrape profile:",
          profile.profileUrl,
          scrapeErr?.message || scrapeErr,
        );
        // Scraping failed, but continue visiting - it's not critical
      }

      await randomDelay(8000, 20000);
      visited++;
      saveVisitState({
        isVisiting: true,
        current: visited,
        total: profiles.length,
        sessionId,
      });
      chrome.runtime
        .sendMessage({
          action: MESSAGE_TYPES.VISIT_PROGRESS,
          current: visited,
          total: profiles.length,
          profile,
          profileData,
          sessionId,
        })
        .catch(() => {});
      if (i < profiles.length - 1 && !visitAborted)
        await randomDelay(2000, 4000);
    } catch (err) {
      console.error(
        "[LinkedIn Capture] Visit failed:",
        profile.profileUrl,
        err,
      );
    }
  }

  // Save all scraped details to local storage
  if (Object.keys(scrapedDetails).length > 0) {
    const storageKey = `profileDetails_${sessionId}`;
    chrome.storage.local.set({ [storageKey]: scrapedDetails }, () => {
      console.log(
        "[LinkedIn Capture] Saved",
        Object.keys(scrapedDetails).length,
        "profile details for session:",
        sessionId,
      );
    });
  }

  if (visitTabId) chrome.tabs.remove(visitTabId).catch(() => {});
  currentVisitTabId = null;
  stopKeepAlive();

  saveVisitState({
    isVisiting: false,
    current: visited,
    total: profiles.length,
  });
  chrome.runtime
    .sendMessage({
      action: MESSAGE_TYPES.VISIT_COMPLETE,
      visited,
      total: profiles.length,
      sessionId,
    })
    .catch(() => {});
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log("[LinkedIn Capture] Extension", details.reason);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === MESSAGE_TYPES.VISIT_PROFILES) {
    runVisitSession(message.profiles, message.sessionId);
    sendResponse({ success: true });
  } else if (message.action === MESSAGE_TYPES.STOP_VISITING) {
    visitAborted = true;
    // Break whatever the visit loop is currently awaiting so it falls through
    // to VISIT_COMPLETE (and the auto-save) right away.
    if (cancelWait) cancelWait();
    if (currentVisitTabId) {
      chrome.tabs.remove(currentVisitTabId).catch(() => {});
      currentVisitTabId = null;
    }
    stopKeepAlive();
    saveVisitState({ isVisiting: false, current: 0, total: 0 });
    sendResponse({ success: true });
  } else {
    sendResponse({ success: true });
  }
});

/**
 * Background Service Worker
 * - Visit sessions: opens each profile in a background tab and waits to simulate a read.
 * - Now session-aware: VISIT_PROFILES carries a sessionId so progress messages can be
 *   attributed (the popup also keeps `visitState` so an in-progress run survives a
 *   popup close).
 * - Side Panel: opens the extension UI as a persistent sidebar when icon is clicked.
 */

import { MESSAGE_TYPES } from "shared/constants/messages.js";
import { deductActionCredit } from "shared/features/credits/gateways/credits-api.js";
import { getDailyUsage } from "shared/features/usage/gateways/usage-api.js";

// Deduct credits for a single successful action. Runs in the background worker
// so the charge happens per action and survives the side panel being closed.
//
// Returns { success, limitReached } so callers can stop a session when the
// user's daily plan limit is hit. A transient network failure is logged but
// never blocks or reverses a send that already went through on LinkedIn.
async function chargeForAction(feature) {
  try {
    const res = await deductActionCredit(feature, 1);
    if (!res.success) {
      console.error("[LinkedIn Capture] Credit deduction failed:", feature, res.message);
      return { success: false, limitReached: res.limitReached === true };
    }
    return { success: true, limitReached: false };
  } catch (err) {
    console.error("[LinkedIn Capture] Credit deduction error:", feature, err);
    return { success: false, limitReached: false };
  }
}

// Allow the side panel to open when the toolbar icon is clicked.
// Without this, chrome.sidePanel.open() silently fails in MV3.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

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

let inmailAborted = false;
let currentInmailTabId = null;
let inmailCancelWait = null;

let connectAborted = false;
let currentConnectTabId = null;
let connectCancelWait = null;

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

function randomDelayInmail(min, max) {
  const ms = min + Math.random() * (max - min);
  return new Promise((resolve) => {
    if (inmailAborted) { resolve(); return; }
    let timer = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      inmailCancelWait = null;
      resolve();
    };
    timer = setTimeout(finish, ms);
    inmailCancelWait = finish;
  });
}

function waitForInmailTabLoad(tabId) {
  return new Promise((resolve) => {
    if (inmailAborted) { resolve(); return; }
    function finish() {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      inmailCancelWait = null;
      resolve();
    }
    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") finish();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    inmailCancelWait = finish;
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab && tab.status === "complete") finish();
    });
  });
}

async function runInmailSession(profiles, subject, body) {
  inmailAborted = false;
  inmailCancelWait = null;
  startKeepAlive();

  const results = [];
  let inmailTabId = null;
  let inmailDailyLimitHit = false; // true only when stopped due to plan limit (not manual Stop)

  // Session-level pre-flight: don't open a tab if already at the daily limit.
  // localRemaining tracks how many sends are left so we can block BEFORE
  // touching LinkedIn, not after. Falls back to Infinity if the usage fetch
  // fails so a transient error never silently blocks the user.
  let localMessagesRemaining = Infinity;
  try {
    const usageResult = await getDailyUsage();
    if (usageResult.success) {
      localMessagesRemaining = usageResult.data.remaining.sendMessages;
      if (localMessagesRemaining <= 0) {
        stopKeepAlive();
        chrome.runtime.sendMessage({
          action: MESSAGE_TYPES.INMAIL_COMPLETE,
          results: [],
          limitReached: true,
        }).catch(() => {});
        return;
      }
    }
  } catch (_) {
    // usage check failed — backend will enforce per-action
  }

  try {
    const tab = await chrome.tabs.create({ url: profiles[0].profileUrl, active: false });
    inmailTabId = tab.id;
    currentInmailTabId = inmailTabId;
  } catch (err) {
    console.error("[LinkedIn Capture] Failed to open InMail tab:", err);
    stopKeepAlive();
    chrome.runtime.sendMessage({
      action: MESSAGE_TYPES.INMAIL_COMPLETE,
      results: [],
    }).catch(() => {});
    return;
  }

  for (let i = 0; i < profiles.length; i++) {
    if (inmailAborted) break;

    // Per-profile pre-flight: block BEFORE touching LinkedIn so no extra
    // message slips through when the limit is hit mid-session.
    if (localMessagesRemaining <= 0) {
      inmailAborted = true;
      inmailDailyLimitHit = true;
      break;
    }

    const profile = profiles[i];

    try {
      if (i > 0) await chrome.tabs.update(inmailTabId, { url: profile.profileUrl });
      await waitForInmailTabLoad(inmailTabId);
      if (inmailAborted) break;

      // Let the profile page settle before interacting
      await randomDelayInmail(3000, 5000);
      if (inmailAborted) break;

      let result;
      try {
        const response = await chrome.tabs.sendMessage(inmailTabId, {
          action: MESSAGE_TYPES.SEND_INMAIL,
          subject: profile._subject || subject,
          body: profile._body || body,
          profileUrl: profile.profileUrl,
        });
        result = response || { success: false, error: "No response from content script" };
      } catch (err) {
        result = { success: false, error: err?.message || "Content script unreachable" };
      }

      results.push({ profileUrl: profile.profileUrl, name: profile.name || "", ...result });

      // Charge per action, only when the message was actually sent.
      // Decrement local counter immediately so the next iteration's pre-flight
      // check is accurate without waiting for the backend round-trip.
      if (result.success) {
        localMessagesRemaining--;
        const charge = await chargeForAction("SEND_MESSAGE");
        if (charge.limitReached) {
          inmailAborted = true;
          inmailDailyLimitHit = true;
        }
      }

      chrome.runtime.sendMessage({
        action: MESSAGE_TYPES.INMAIL_PROGRESS,
        current: i + 1,
        total: profiles.length,
        results: [...results],
      }).catch(() => {});

      if (inmailAborted) break;

      // Human-like gap between sends — longer than scraping to respect InMail limits
      if (i < profiles.length - 1) {
        await randomDelayInmail(5000, 10000);
      }
    } catch (err) {
      console.error("[LinkedIn Capture] InMail send failed for:", profile.profileUrl, err);
      results.push({ profileUrl: profile.profileUrl, name: profile.name || "", success: false, error: err?.message });
    }
  }

  const inmailLimitReached = inmailDailyLimitHit;

  if (inmailTabId) chrome.tabs.remove(inmailTabId).catch(() => {});
  currentInmailTabId = null;
  stopKeepAlive();

  chrome.runtime.sendMessage({
    action: MESSAGE_TYPES.INMAIL_COMPLETE,
    results,
    limitReached: inmailLimitReached,
  }).catch(() => {});
}

function randomDelayConnect(min, max) {
  const ms = min + Math.random() * (max - min);
  return new Promise((resolve) => {
    if (connectAborted) { resolve(); return; }
    let timer = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      connectCancelWait = null;
      resolve();
    };
    timer = setTimeout(finish, ms);
    connectCancelWait = finish;
  });
}

function waitForConnectTabLoad(tabId) {
  return new Promise((resolve) => {
    if (connectAborted) { resolve(); return; }
    function finish() {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      connectCancelWait = null;
      resolve();
    }
    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") finish();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    connectCancelWait = finish;
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab && tab.status === "complete") finish();
    });
  });
}

async function runConnectSession(profiles, note) {
  connectAborted = false;
  connectCancelWait = null;
  startKeepAlive();

  const results = [];
  let connectTabId = null;
  let connectDailyLimitHit = false; // true only when stopped due to plan limit (not manual Stop)

  // Session-level pre-flight: don't open a tab if already at the daily limit.
  let localConnectionsRemaining = Infinity;
  try {
    const usageResult = await getDailyUsage();
    if (usageResult.success) {
      localConnectionsRemaining = usageResult.data.remaining.sendConnections;
      if (localConnectionsRemaining <= 0) {
        stopKeepAlive();
        chrome.runtime.sendMessage({
          action: MESSAGE_TYPES.CONNECT_COMPLETE,
          results: [],
          limitReached: true,
        }).catch(() => {});
        return;
      }
    }
  } catch (_) {
    // usage check failed — backend will enforce per-action
  }

  try {
    const tab = await chrome.tabs.create({ url: profiles[0].profileUrl, active: false });
    connectTabId = tab.id;
    currentConnectTabId = connectTabId;
  } catch (err) {
    console.error("[LinkedIn Capture] Failed to open Connect tab:", err);
    stopKeepAlive();
    chrome.runtime.sendMessage({ action: MESSAGE_TYPES.CONNECT_COMPLETE, results: [] }).catch(() => {});
    return;
  }

  for (let i = 0; i < profiles.length; i++) {
    if (connectAborted) break;

    // Per-profile pre-flight: block BEFORE touching LinkedIn so no extra
    // connection slips through when the limit is hit mid-session.
    if (localConnectionsRemaining <= 0) {
      connectAborted = true;
      connectDailyLimitHit = true;
      break;
    }

    const profile = profiles[i];

    try {
      if (i > 0) await chrome.tabs.update(connectTabId, { url: profile.profileUrl });
      await waitForConnectTabLoad(connectTabId);
      if (connectAborted) break;

      await randomDelayConnect(3000, 5000);
      if (connectAborted) break;

      let result;
      try {
        const response = await chrome.tabs.sendMessage(connectTabId, {
          action: MESSAGE_TYPES.SEND_CONNECT,
          note: profile._note || note,
          profileUrl: profile.profileUrl,
        });
        result = response || { success: false, error: "No response from content script" };
      } catch (err) {
        result = { success: false, error: err?.message || "Content script unreachable" };
      }

      results.push({ profileUrl: profile.profileUrl, name: profile.name || "", ...result });

      // Charge per action, only when the connection request was actually sent.
      // Decrement local counter immediately so the next iteration's pre-flight
      // check is accurate without waiting for the backend round-trip.
      if (result.success) {
        localConnectionsRemaining--;
        const charge = await chargeForAction("SEND_CONNECTION");
        if (charge.limitReached) {
          connectAborted = true;
          connectDailyLimitHit = true;
        }
      }

      chrome.runtime.sendMessage({
        action: MESSAGE_TYPES.CONNECT_PROGRESS,
        current: i + 1,
        total: profiles.length,
        results: [...results],
      }).catch(() => {});

      if (connectAborted) break;

      if (i < profiles.length - 1) {
        await randomDelayConnect(8000, 14000);
      }
    } catch (err) {
      console.error("[LinkedIn Capture] Connect failed for:", profile.profileUrl, err);
      results.push({ profileUrl: profile.profileUrl, name: profile.name || "", success: false, error: err?.message });
    }
  }

  const connectLimitReached = connectDailyLimitHit;

  if (connectTabId) chrome.tabs.remove(connectTabId).catch(() => {});
  currentConnectTabId = null;
  stopKeepAlive();

  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.CONNECT_COMPLETE, results, limitReached: connectLimitReached }).catch(() => {});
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
  } else if (message.action === MESSAGE_TYPES.START_CONNECT_SESSION) {
    runConnectSession(message.profiles, message.note);
    sendResponse({ success: true });
  } else if (message.action === MESSAGE_TYPES.STOP_CONNECT_SESSION) {
    connectAborted = true;
    if (connectCancelWait) connectCancelWait();
    if (currentConnectTabId) {
      chrome.tabs.remove(currentConnectTabId).catch(() => {});
      currentConnectTabId = null;
    }
    stopKeepAlive();
    sendResponse({ success: true });
  } else if (message.action === MESSAGE_TYPES.START_INMAIL_SESSION) {
    runInmailSession(message.profiles, message.subject, message.body);
    sendResponse({ success: true });
  } else if (message.action === MESSAGE_TYPES.STOP_INMAIL_SESSION) {
    inmailAborted = true;
    if (inmailCancelWait) inmailCancelWait();
    if (currentInmailTabId) {
      chrome.tabs.remove(currentInmailTabId).catch(() => {});
      currentInmailTabId = null;
    }
    stopKeepAlive();
    sendResponse({ success: true });
  } else {
    sendResponse({ success: true });
  }
});

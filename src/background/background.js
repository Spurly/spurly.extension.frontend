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
import { API_BASE_URL } from "shared/constants/api.js";
import { STORAGE_KEYS } from "shared/constants/storageKeys.js";
import { splitStagedByDestination, chunkRows } from "shared/utils/stagedRouting.js";
import { flagSubscriptionBlocked } from "shared/features/subscription/subscriptionBlock.js";

/**
 * fetch(), plus one thing: centralized detection of HTTP 402 (no active
 * subscription).
 *
 * This worker deliberately calls the backend with raw fetch rather than the
 * shared apiCall gateway, so it never saw apiCall's 402 handling. Without
 * this wrapper a lapsed account's background jobs — a campaign still
 * draining its queue, a capture fired from a LinkedIn page — would read the
 * billing refusal as a generic failure and report it as though the work
 * itself broke.
 *
 * Identical signature and return value to fetch(), so every call site keeps
 * its existing !res.ok handling unchanged. All this adds is the flag the
 * side panel watches in order to raise the paywall.
 */
async function apiFetch(input, init) {
  const res = await fetch(input, init);
  if (res.status === 402) {
    await flagSubscriptionBlocked();
  }
  return res;
}

// POST staged rows to `path`, chunked. Returns { ok, saved, pushedUrls, error }.
//
// We hit the endpoints directly (not the shared apiCall gateway) since that
// gateway touches `window`, which doesn't exist in a service worker.
//
// Chunking is not optional: a full connections-page sweep is thousands of rows
// carrying long headlines, and sending that as one request exceeds the server's
// JSON body limit — the whole push then fails with "request entity too large".
async function postStagedBatch(path, bodyKey, rows, token) {
  let saved = 0;
  const pushedUrls = [];

  for (const chunk of chunkRows(rows)) {
    const res = await apiFetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ [bodyKey]: chunk }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.success) {
      // Report what DID save so the caller can un-stage exactly that much.
      return {
        ok: false,
        saved,
        pushedUrls,
        error: data.message || `Push failed (${res.status})`,
      };
    }

    saved += data.data?.saved ?? chunk.length;
    chunk.forEach((p) => p?.profileUrl && pushedUrls.push(p.profileUrl));
  }

  return { ok: true, saved, pushedUrls };
}

// Push all staged rows to the backend. Runs HERE (extension origin) rather than
// in the content script because a fetch from the content script executes under
// the linkedin.com origin and the backend's CORS only allows the extension
// origin.
//
// The staged list can hold two different kinds of row, because the user can
// tick boxes on a search page and on their own connections page in the same
// session. Rows tagged `_capturedFrom: 'connections-page'` are the user's
// existing network and belong in the Connections collection; everything else is
// a lead and belongs in People. They're split here and sent to their own
// endpoints — the two collections have different shapes and different meanings,
// so one mixed request isn't possible.
//
// On full success the staged list is cleared, which unchecks the on-page boxes
// and empties the panel via the storage-change listeners.
async function handlePushStaged(sendResponse) {
  try {
    const store = await chrome.storage.local.get([
      STORAGE_KEYS.STAGED_PEOPLE,
      "authToken",
    ]);
    const staged = Array.isArray(store[STORAGE_KEYS.STAGED_PEOPLE])
      ? store[STORAGE_KEYS.STAGED_PEOPLE]
      : [];
    const token = store.authToken;

    if (staged.length === 0) {
      sendResponse({ success: false, error: "Nothing selected to push" });
      return;
    }
    if (!token) {
      sendResponse({ success: false, error: "Not logged in to Spurly" });
      return;
    }

    const { people, connections } = splitStagedByDestination(staged);

    const results = [];
    if (people.length > 0) {
      results.push(await postStagedBatch("/people/batch", "people", people, token));
    }
    if (connections.length > 0) {
      results.push(
        await postStagedBatch("/connections/batch", "connections", connections, token),
      );
    }

    const failed = results.filter((r) => !r.ok);
    const saved = results.reduce((sum, r) => sum + r.saved, 0);

    if (failed.length === 0) {
      await chrome.storage.local.set({ [STORAGE_KEYS.STAGED_PEOPLE]: [] });
      sendResponse({ success: true, saved });
      return;
    }

    // Partial failure: drop only the rows that actually saved and leave the
    // rest staged (and still checked on the page), so a retry sends exactly
    // the remainder. Clearing everything would silently lose the rows that
    // never made it; clearing nothing would re-send — and re-charge the daily
    // capture quota for — rows already stored.
    const savedUrls = new Set(results.flatMap((r) => r.pushedUrls || []));
    if (savedUrls.size > 0) {
      const remaining = staged.filter((p) => !savedUrls.has(p?.profileUrl));
      await chrome.storage.local.set({ [STORAGE_KEYS.STAGED_PEOPLE]: remaining });
    }

    sendResponse({
      success: false,
      error: failed[0].error || "Push failed",
      saved,
    });
  } catch (err) {
    console.error("[Spurly] PUSH_STAGED failed:", err);
    sendResponse({ success: false, error: err?.message || "Push failed" });
  }
}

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

// Toolbar icon click → toggle the in-page overlay in the active tab. The panel
// is now an injected iframe owned by the content script (lemlist-style), not
// Chrome's native side panel, so we just message the content script to toggle
// it. On non-LinkedIn tabs (no content script) the message quietly no-ops.
chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { action: MESSAGE_TYPES.TOGGLE_PANEL }, () => {
    // Swallow "no receiving end" on tabs without our content script.
    void chrome.runtime.lastError;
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

/**
 * Drive one already-loaded profile tab through the scrape sequence.
 *
 * The timing here is load-bearing: LinkedIn lazy-mounts the contact-info and
 * experience sections, so we scroll down, wait for them to render, scroll back
 * up, and only then ask the content script to read the DOM. Shared by the
 * panel-driven visit run and the web-driven enrichment run so the two can
 * never drift into scraping different amounts of data.
 *
 * @param {number} tabId
 * @param {string} profileUrl
 * @param {(min:number,max:number)=>Promise<void>} delayFn - abort-aware delay
 *   belonging to the calling run, so a Stop cuts the waits short.
 * @returns {Promise<{ data: Object|null, error: string|null }>}
 */
async function scrapeProfileInTab(tabId, profileUrl, delayFn) {
  try {
    // Let the page start rendering before touching it.
    await delayFn(3000, 4000);

    // Scroll down to trigger lazy-loading of the deeper sections.
    await chrome.tabs.sendMessage(tabId, { action: "SCROLL_FOR_CONTENT" }).catch(() => {});

    // Give contact info / experience time to actually mount.
    await delayFn(3000, 5000);

    // Back to the top — some sections only render once they've been passed.
    await chrome.tabs.sendMessage(tabId, { action: "SCROLL_FOR_CONTENT" }).catch(() => {});

    await delayFn(1500, 2500);

    const scrapeResult = await chrome.tabs.sendMessage(tabId, {
      action: MESSAGE_TYPES.SCRAPE_PROFILE_DATA,
      profileUrl,
    });

    if (scrapeResult?.success) {
      return { data: scrapeResult.data, error: null };
    }
    return { data: null, error: scrapeResult?.error || "Scrape returned no data" };
  } catch (err) {
    return { data: null, error: err?.message || "Could not read the profile page" };
  }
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
    const tab = await chrome.tabs.create({ url: profiles[0].profileUrl, active: false });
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

      // Scrape profile details from the visited page. A failure here is not
      // fatal — the visit itself still counts, so we carry on to the next.
      const { data: profileData, error: scrapeError } = await scrapeProfileInTab(
        visitTabId,
        profile.profileUrl,
        randomDelay,
      );
      if (profileData) {
        scrapedDetails[profile.profileUrl] = profileData;
      } else {
        console.warn(
          "[LinkedIn Capture] Scraping failed for:",
          profile.profileUrl,
          scrapeError,
        );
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

// ════════════════════════════════════════════════════════════════════════
// ENRICHMENT (imported leads, triggered from spurly.web's Import tab)
//
// Differs from the visit run above in one decisive way: every scrape is
// PERSISTED TO THE BACKEND as it happens, rather than accumulated in memory
// and handed to a panel to save at the end. The web page that starts this run
// can be closed at any moment, so the worker has to own the writes.
// ════════════════════════════════════════════════════════════════════════

let enrichRunning = false;
// Synchronous lock, held from the moment a run is requested until either it's
// rejected or enrichRunning takes over — same reason campaignStarting exists.
let enrichStarting = false;
let enrichAborted = false;
let currentEnrichTabId = null;
let enrichCancelWait = null;
let enrichProgress = { current: 0, total: 0 };

/** Abort-aware pause for the enrichment run. */
function randomDelayEnrich(min, max) {
  const ms = min + Math.random() * (max - min);
  return new Promise((resolve) => {
    if (enrichAborted) {
      resolve();
      return;
    }
    let timer = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      enrichCancelWait = null;
      resolve();
    };
    timer = setTimeout(finish, ms);
    enrichCancelWait = finish;
  });
}

/** Resolves when the tab finishes loading, or immediately once aborted. */
function waitForEnrichTabLoad(tabId) {
  return new Promise((resolve) => {
    if (enrichAborted) {
      resolve();
      return;
    }
    function finish() {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      enrichCancelWait = null;
      resolve();
    }
    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") finish();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    enrichCancelWait = finish;
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab && tab.status === "complete") finish();
    });
  });
}

/**
 * True when some other automation already owns a driving tab.
 *
 * Enrichment, campaigns and the Outreach-tab send all open background tabs and
 * walk them through LinkedIn. Running two at once makes them fight over the
 * same tab and trips LinkedIn's rate limiting, so they share one gate.
 */
function isAutomationBusy() {
  return campaignRunning || campaignStarting || peopleSendStarting || enrichRunning || enrichStarting;
}

/** Pull the queued leads the backend wants enriched. */
async function fetchEnrichQueue(token) {
  const res = await apiFetch(`${API_BASE_URL}/imported-leads/enrich/queue`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.message || `Enrich queue fetch failed (${res.status})`);
  }
  return data.data?.leads || [];
}

/**
 * Write one lead's result back. Best-effort by design: the scrape already
 * happened and the tab has moved on, so a failed write must not stop the run.
 * Returns the parsed response so the caller can surface credit info.
 */
async function patchEnrichResult(token, update) {
  try {
    const res = await apiFetch(`${API_BASE_URL}/imported-leads/enrich`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ updates: [update] }),
    });
    return await res.json().catch(() => ({}));
  } catch (err) {
    console.warn("[Spurly] Enrich write-back failed:", err?.message);
    return null;
  }
}

/** Persist the run state so a reopened panel/page can resync mid-run. */
function saveEnrichState(state) {
  chrome.storage.local.set({ enrichState: state });
}

function emitEnrichProgress(payload) {
  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.ENRICH_PROGRESS, ...payload }).catch(() => {});
}

/**
 * Drain the enrichment queue: open one reusable background tab, walk it
 * through each queued profile, and persist every result as it lands.
 *
 * Validates up front and returns an immediate { started } ack, then runs the
 * loop WITHOUT being awaited — same shape as runCampaign, so the bridge (and
 * therefore the web page) never blocks on a ten-minute job.
 */
async function runEnrichSession() {
  if (isAutomationBusy()) {
    return { started: false, error: "Another Spurly automation is already running" };
  }
  enrichStarting = true;
  // Cleared HERE, before the awaits below — not after them. Startup does two
  // round trips, and a Stop pressed during that window sets enrichAborted;
  // resetting it afterwards would swallow the Stop and run anyway.
  enrichAborted = false;
  enrichCancelWait = null;

  const token = await getAuthToken();
  if (!token) {
    enrichStarting = false;
    return { started: false, error: "Not logged in to Spurly" };
  }

  let leads;
  try {
    leads = await fetchEnrichQueue(token);
  } catch (err) {
    enrichStarting = false;
    return { started: false, error: err?.message || "Could not load the enrich queue" };
  }

  if (!Array.isArray(leads) || leads.length === 0) {
    enrichStarting = false;
    return { started: false, error: "No leads are queued for enrichment" };
  }

  // Honour a Stop that landed while we were fetching the queue.
  if (enrichAborted) {
    enrichStarting = false;
    return { started: false, error: "Enrichment was cancelled" };
  }

  enrichRunning = true;
  enrichStarting = false;

  const total = leads.length;
  let done = 0;
  let succeeded = 0;
  let failed = 0;

  enrichProgress = { current: 0, total };
  saveEnrichState({ isEnriching: true, current: 0, total });
  startKeepAlive();

  // Kick off the loop but don't await it — the caller needs its ack now.
  (async () => {
    let tabId = null;
    try {
      const tab = await chrome.tabs.create({ url: leads[0].profileUrl, active: false });
      tabId = tab.id;
      currentEnrichTabId = tabId;
    } catch (err) {
      console.error("[Spurly] Failed to open enrichment tab:", err);
      enrichRunning = false;
      currentEnrichTabId = null;
      stopKeepAlive();
      saveEnrichState({ isEnriching: false, current: 0, total: 0 });
      chrome.runtime
        .sendMessage({
          action: MESSAGE_TYPES.ENRICH_COMPLETE,
          total,
          succeeded: 0,
          failed: 0,
          error: "Could not open a tab to visit profiles",
        })
        .catch(() => {});
      return;
    }

    for (let i = 0; i < leads.length; i++) {
      if (enrichAborted) break;
      const lead = leads[i];

      // Mark in-flight so a page reload mid-run still shows the right state.
      await patchEnrichResult(token, { profileUrl: lead.profileUrl, status: "enriching" });

      let result = { data: null, error: "Enrichment did not run" };
      try {
        if (i > 0) await chrome.tabs.update(tabId, { url: lead.profileUrl });
        await waitForEnrichTabLoad(tabId);
        if (enrichAborted) break;

        result = await scrapeProfileInTab(tabId, lead.profileUrl, randomDelayEnrich);
      } catch (err) {
        result = { data: null, error: err?.message || "Visit failed" };
      }

      // A Stop between the scrape and the write would otherwise record a
      // spurious failure for a profile we simply never finished.
      if (enrichAborted && !result.data) break;

      if (result.data) {
        succeeded += 1;
        await patchEnrichResult(token, {
          profileUrl: lead.profileUrl,
          status: "enriched",
          data: result.data,
        });
      } else {
        failed += 1;
        await patchEnrichResult(token, {
          profileUrl: lead.profileUrl,
          status: "failed",
          error: result.error || "Could not read the profile",
        });
      }

      done += 1;
      enrichProgress = { current: done, total };
      saveEnrichState({ isEnriching: true, current: done, total });
      emitEnrichProgress({
        current: done,
        total,
        profileUrl: lead.profileUrl,
        name: lead.name || "",
        success: !!result.data,
        error: result.data ? null : result.error,
      });

      // Human-like gap between profiles.
      if (i < leads.length - 1 && !enrichAborted) await randomDelayEnrich(8000, 20000);
    }

    if (tabId) chrome.tabs.remove(tabId).catch(() => {});
    currentEnrichTabId = null;
    enrichRunning = false;
    stopKeepAlive();

    // Anything still queued (a Stop, or a lead we never reached) goes back to
    // pending so it isn't stranded in the queue forever.
    try {
      await apiFetch(`${API_BASE_URL}/imported-leads/enrich/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
    } catch (err) {
      console.warn("[Spurly] Enrich queue cleanup failed:", err?.message);
    }

    enrichProgress = { current: 0, total: 0 };
    saveEnrichState({ isEnriching: false, current: done, total });
    chrome.runtime
      .sendMessage({
        action: MESSAGE_TYPES.ENRICH_COMPLETE,
        total,
        processed: done,
        succeeded,
        failed,
        aborted: enrichAborted,
      })
      .catch(() => {});
  })();

  return { started: true, total };
}

/** Abort a running enrichment and free its tab. */
function stopEnrichSession() {
  if (!enrichRunning && !enrichStarting) return { stopped: false };
  enrichAborted = true;
  if (enrichCancelWait) enrichCancelWait();
  if (currentEnrichTabId) {
    chrome.tabs.remove(currentEnrichTabId).catch(() => {});
    currentEnrichTabId = null;
  }
  return { stopped: true };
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

/**
 * Send one message, with the tab currently sitting on the profile page.
 *
 * Prefers the messaging-page route: read the profile's Message link, navigate
 * the tab to it, then send from the real messaging form. Chrome SUSPENDS
 * requestAnimationFrame in hidden tabs and LinkedIn mounts its compose overlay
 * through rAF, so clicking Message in a background tab can never open that
 * overlay — but the messaging page's form is ordinary page content and renders
 * fine. Navigating destroys the content script, hence the two round trips.
 *
 * Falls back to the in-page overlay flow when there's no link to follow (Sales
 * Navigator, and LinkedIn's SDUI <button> layout).
 */
async function sendMessageToProfile(tabId, { subject, body, profileUrl }) {
  const sendInPage = async () => {
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        action: MESSAGE_TYPES.SEND_INMAIL,
        subject,
        body,
        profileUrl,
      });
      return response || { success: false, error: "No response from content script" };
    } catch (err) {
      return { success: false, error: err?.message || "Content script unreachable" };
    }
  };

  let target;
  try {
    target = await chrome.tabs.sendMessage(tabId, {
      action: MESSAGE_TYPES.GET_MESSAGE_TARGET,
    });
  } catch (err) {
    return { success: false, error: err?.message || "Content script unreachable" };
  }

  // No Message trigger at all — not messageable, so don't burn a navigation.
  if (target?.needsConnection) {
    return {
      success: false,
      needsConnection: true,
      error:
        target.error ||
        "No Message button on this profile — send a connection request first",
    };
  }
  if (!target?.href) return sendInPage();

  await chrome.tabs.update(tabId, { url: target.href });
  await waitForInmailTabLoad(tabId);
  if (inmailAborted) return { success: false, error: "Stopped" };

  // The messaging app hydrates slower than a profile page; give it a beat
  // before asking the content script to type into it.
  await randomDelayInmail(3000, 5000);
  if (inmailAborted) return { success: false, error: "Stopped" };

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      action: MESSAGE_TYPES.SEND_ON_MESSAGING_PAGE,
      subject,
      body,
    });
    return response || { success: false, error: "No response from content script" };
  } catch (err) {
    return { success: false, error: err?.message || "Content script unreachable" };
  }
}

async function runInmailSession(profiles, subject, body, onResult) {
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

      const result = await sendMessageToProfile(inmailTabId, {
        subject: profile._subject || subject,
        body: profile._body || body,
        profileUrl: profile.profileUrl,
      });

      const resultEntry = { profileUrl: profile.profileUrl, name: profile.name || "", ...result };
      results.push(resultEntry);
      try { await onResult?.(resultEntry, profile); } catch (_) {}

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
      const failEntry = { profileUrl: profile.profileUrl, name: profile.name || "", success: false, error: err?.message };
      results.push(failEntry);
      try { await onResult?.(failEntry, profile); } catch (_) {}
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

async function runConnectSession(profiles, note, onResult) {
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

      const resultEntry = { profileUrl: profile.profileUrl, name: profile.name || "", ...result };
      results.push(resultEntry);
      // Report this result to any caller (campaign runner writes it back to the
      // backend). Never let a reporting error interrupt the send loop.
      try { await onResult?.(resultEntry, profile); } catch (_) {}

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
      const failEntry = { profileUrl: profile.profileUrl, name: profile.name || "", success: false, error: err?.message };
      results.push(failEntry);
      try { await onResult?.(failEntry, profile); } catch (_) {}
    }
  }

  const connectLimitReached = connectDailyLimitHit;

  if (connectTabId) chrome.tabs.remove(connectTabId).catch(() => {});
  currentConnectTabId = null;
  stopKeepAlive();

  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.CONNECT_COMPLETE, results, limitReached: connectLimitReached }).catch(() => {});
}

// ════════════════════════════════════════════════════════════════════════
// CAMPAIGNS (triggered from spurly.web via the page bridge, or resumed by poll)
// ════════════════════════════════════════════════════════════════════════

let campaignRunning = false;
// Synchronous lock held from the moment a run is requested until either it's
// rejected or campaignRunning takes over. Without this, two near-simultaneous
// triggers (e.g. the ping→poll AND the direct start message) both pass the
// campaignRunning check during their initial awaits and open duplicate tabs.
let campaignStarting = false;
let activeCampaignId = null;
// Held while the Outreach tab is creating + launching a campaign, before
// runCampaign takes over. Checked by the queue poll so a background poll can't
// claim a different campaign during that window.
let peopleSendStarting = false;

async function getAuthToken() {
  const store = await chrome.storage.local.get(["authToken"]);
  return store.authToken || null;
}

async function getSenderFirstName() {
  const store = await chrome.storage.local.get(["authUser"]);
  return (store.authUser?.name || "").split(" ")[0] || "";
}

/**
 * Substitute {{token}} placeholders in a template using a campaign member's
 * snapshot fields.
 *
 * A campaign stores ONE note/body for everyone, so without this every
 * recipient would receive a literal "{{name}}". Both send engines accept
 * per-profile overrides (`_note` / `_subject` / `_body`), so the fill happens
 * here, per member, right before the send.
 *
 * Unknown tokens are stripped rather than sent verbatim — mailing someone
 * "Hi {{industry}}" is worse than mailing them "Hi".
 */
function fillTemplate(template, member = {}, senderName = "") {
  if (!template) return "";
  const fullName = (member.name || "").trim();
  const firstName = fullName.split(" ")[0] || "";
  const lastName = fullName.split(" ").slice(1).join(" ");

  const values = {
    name: firstName,
    firstName,
    lastName,
    fullName,
    company: member.company || "",
    companyName: member.company || "",
    title: member.title || "",
    jobTitle: member.title || "",
    location: member.location || "",
    sender: senderName,
    senderName,
  };

  return String(template)
    .replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_match, key) =>
      Object.prototype.hasOwnProperty.call(values, key) ? values[key] : "",
    )
    // Tidy the gaps a stripped token leaves behind.
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,.!?])/g, "$1")
    .trim();
}

async function fetchCampaignQueue(campaignId, token) {
  const res = await apiFetch(`${API_BASE_URL}/campaigns/${campaignId}/queue`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.message || `Queue fetch failed (${res.status})`);
  }
  return data.data; // { campaign, members }
}

// Write member results back to the backend. Best-effort: a failed status write
// must never interrupt an in-flight send (the request already went out).
async function patchCampaignMembers(campaignId, token, updates) {
  try {
    await apiFetch(`${API_BASE_URL}/campaigns/${campaignId}/members`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ updates }),
    });
  } catch (err) {
    console.warn("[Spurly] Campaign member status write failed:", err?.message);
  }
}

/**
 * Run a campaign: pull its pending members from the backend, feed them into the
 * matching engine (connect OR message), and write each result back. Validates
 * up front and then fires the send WITHOUT awaiting completion, so the caller
 * (bridge/page) gets an immediate { started } ack.
 */
async function runCampaign(campaignId) {
  // Grab the synchronous lock BEFORE any await so a racing second trigger can't
  // slip past. Anything that returns early below must release it.
  // Enrichment counts too: it drives background tabs the same way, and two
  // runs fighting over LinkedIn is a fast route to rate limiting.
  if (campaignRunning || campaignStarting) {
    return { started: false, error: "A campaign is already running" };
  }
  if (enrichRunning || enrichStarting) {
    return { started: false, error: "Lead enrichment is running — wait for it to finish" };
  }
  campaignStarting = true;

  const token = await getAuthToken();
  if (!token) {
    campaignStarting = false;
    return { started: false, error: "Not logged in to Spurly" };
  }

  let queue;
  try {
    queue = await fetchCampaignQueue(campaignId, token);
  } catch (err) {
    campaignStarting = false;
    return { started: false, error: err?.message || "Could not load campaign" };
  }

  const { campaign, members } = queue;
  const action = campaign?.actionType;
  if (action !== "connection" && action !== "message") {
    campaignStarting = false;
    return { started: false, error: "Campaign has no supported action" };
  }
  if (!Array.isArray(members) || members.length === 0) {
    campaignStarting = false;
    return { started: false, error: "No pending leads to send" };
  }

  campaignRunning = true;
  campaignStarting = false;
  activeCampaignId = campaignId;

  // Personalize per member. The engines read _note / _subject / _body and fall
  // back to the campaign-level copy, so this is safe even if a field is blank.
  const senderName = await getSenderFirstName();
  const profiles = members.map((m) => ({
    profileUrl: m.profileUrl,
    name: m.name || "",
    _note: fillTemplate(campaign.connectionNote || "", m, senderName),
    _subject: fillTemplate(campaign.messageSubject || "", m, senderName),
    _body: fillTemplate(campaign.messageBody || "", m, senderName),
  }));
  const total = profiles.length;
  let done = 0;

  const onResult = async (entry) => {
    done += 1;
    // For messages, "needsConnection" means the lead isn't messageable (not a
    // 1st-degree connection) — surface it as a failed member with a clear note.
    const errorMsg = entry.success
      ? undefined
      : entry.needsConnection
        ? "Not a connection — send a connection request first"
        : entry.error || "Send failed";
    await patchCampaignMembers(campaignId, token, [
      {
        profileUrl: entry.profileUrl,
        status: entry.success ? "sent" : "failed",
        sentAt: entry.success ? new Date().toISOString() : undefined,
        error: errorMsg,
      },
    ]);
    chrome.runtime
      .sendMessage({
        action: MESSAGE_TYPES.CAMPAIGN_PROGRESS,
        campaignId,
        current: done,
        total,
        lastResult: entry,
      })
      .catch(() => {});
  };

  const finish = () => {
    campaignRunning = false;
    activeCampaignId = null;
    chrome.runtime
      .sendMessage({ action: MESSAGE_TYPES.CAMPAIGN_COMPLETE, campaignId, total })
      .catch(() => {});
  };

  // Fire and forget — reuse the matching engine, reset state when it finishes.
  // The session-level copy is deliberately blank: every profile already carries
  // its own filled _note/_subject/_body. Passing the raw campaign text here
  // would let an unfilled "{{name}}" leak through as a fallback whenever a
  // template resolves to an empty string.
  if (action === "connection") {
    runConnectSession(profiles, "", onResult).finally(finish);
  } else {
    runInmailSession(profiles, "", "", onResult).finally(finish);
  }

  return { started: true, total };
}

/**
 * Outreach tab entry point: turn a People selection into a real campaign and
 * run it immediately.
 *
 * Deliberately routed through the campaign API rather than calling
 * runConnectSession directly, so extension-initiated sends are recorded in the
 * outreach event log — meaning they show up in the People status column, the
 * dedupe guard and the weekly invite budget just like a web-launched campaign.
 *
 * @param {Object} params
 * @param {string[]} params.personIds
 * @param {'connection'|'message'} params.actionType
 * @param {string} [params.name] - campaign name; auto-generated when omitted
 * @param {string} [params.connectionNote]
 * @param {string} [params.messageSubject]
 * @param {string} [params.messageBody]
 */
async function startPeopleCampaign({
  personIds,
  actionType,
  name,
  connectionNote = "",
  messageSubject = "",
  messageBody = "",
}) {
  if (campaignRunning || campaignStarting || peopleSendStarting) {
    return { started: false, error: "A campaign is already running" };
  }
  if (enrichRunning || enrichStarting) {
    return { started: false, error: "Lead enrichment is running — wait for it to finish" };
  }
  // Held across the create + launch round trips. runCampaign's own lock only
  // covers the run itself, so without this the 1-minute poll could grab a
  // different queued campaign mid-setup and our run would be rejected.
  peopleSendStarting = true;

  try {
    if (!Array.isArray(personIds) || personIds.length === 0) {
      return { started: false, error: "Select at least one person" };
    }
    if (actionType !== "connection" && actionType !== "message") {
      return { started: false, error: "Choose connection or message" };
    }
    if (actionType === "message" && !messageBody.trim()) {
      return { started: false, error: "Pick a message template first" };
    }

    const token = await getAuthToken();
    if (!token) return { started: false, error: "Not logged in to Spurly" };

    const campaignName =
      (name || "").trim() ||
      `Extension — ${new Date().toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })} · ${personIds.length} lead${personIds.length === 1 ? "" : "s"}`;

    let campaignId;
    try {
      const res = await apiFetch(`${API_BASE_URL}/campaigns`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: campaignName,
          personIds,
          actionType,
          connectionNote,
          messageSubject,
          messageBody,
          // The panel already surfaces who's been contacted and the user
          // explicitly checked these rows, so honour the selection as-is.
          excludeContacted: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          started: false,
          error: data.message || `Could not create campaign (${res.status})`,
        };
      }
      campaignId = data.data?.campaign?._id;
      if (!campaignId) return { started: false, error: "Campaign was created without an id" };
    } catch (err) {
      return { started: false, error: err?.message || "Could not create campaign" };
    }

    // Launch flips it to 'active' and enforces the weekly invite budget — a 429
    // here is a real answer for the user, not a failure to swallow.
    try {
      const res = await apiFetch(`${API_BASE_URL}/campaigns/${campaignId}/launch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          started: false,
          error: data.message || `Could not launch campaign (${res.status})`,
        };
      }
    } catch (err) {
      return { started: false, error: err?.message || "Could not launch campaign" };
    }

    const result = await runCampaign(campaignId);
    return { ...result, campaignId, campaignName };
  } finally {
    peopleSendStarting = false;
  }
}

// Poll the backend for active campaigns with pending leads and resume the first
// connection campaign. This is the PRIMARY trigger path: the extension is a
// worker that pulls jobs, so a launched campaign gets sent reliably even if the
// web never reached the (often-asleep) service worker. Runs on: every service
// worker spin-up, browser startup, a 1-minute alarm, and any bridge ping.
let pollInFlight = false;
async function pollQueuedCampaigns() {
  if (campaignRunning || campaignStarting || peopleSendStarting || pollInFlight) return;
  pollInFlight = true;
  try {
    const token = await getAuthToken();
    if (!token) return;
    const res = await apiFetch(`${API_BASE_URL}/campaigns/queued`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) return;
    const campaigns = data.data?.campaigns || [];
    const next = campaigns.find(
      (c) => c.actionType === "connection" || c.actionType === "message",
    );
    // Await the kickoff so campaignRunning is set before any concurrent poll.
    if (next) await runCampaign(next._id);
  } catch (_) {
    // offline / not logged in — try again on the next tick
  } finally {
    pollInFlight = false;
  }
}

let enrichPollInFlight = false;

/**
 * Drain the enrichment queue if the backend says work is waiting.
 *
 * This is the SAFETY NET, and it's what makes enrichment as reliable as
 * campaigns. An MV3 service worker is frequently asleep, and a message sent to
 * a sleeping worker is dropped — so a direct ENRICH_START from the page cannot
 * be trusted on its own. Queueing writes the intent to the database; this poll
 * (alarm + worker spin-up + ping) is what guarantees it eventually runs.
 *
 * Without it, one dropped message stranded the leads in 'queued' forever.
 */
async function pollQueuedEnrichment() {
  if (isAutomationBusy() || enrichPollInFlight) return;
  enrichPollInFlight = true;
  try {
    const token = await getAuthToken();
    if (!token) return;
    const leads = await fetchEnrichQueue(token);
    // Await the kickoff so enrichRunning is set before any concurrent poll.
    if (leads.length > 0) await runEnrichSession();
  } catch (_) {
    // offline / not logged in — try again on the next tick
  } finally {
    enrichPollInFlight = false;
  }
}

// Dedicated listener for the web bridge (kept separate from the popup/content
// message handler so its async responses don't interfere).
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) return;

  if (message.action === MESSAGE_TYPES.IS_AUTOMATION_TAB) {
    const tabId = sender?.tab?.id;
    const isAutomation =
      tabId != null &&
      (tabId === currentVisitTabId ||
        tabId === currentInmailTabId ||
        tabId === currentConnectTabId ||
        tabId === currentEnrichTabId);
    sendResponse({ isAutomationTab: isAutomation });
    return; // sync
  }

  if (message.action === MESSAGE_TYPES.EXT_PING) {
    getAuthToken().then((token) => {
      sendResponse({
        installed: true,
        loggedIn: !!token,
        version: chrome.runtime.getManifest().version,
      });
    });
    // A ping means the web page is active and talking to us — use the wake it
    // just gave us to immediately pick up any queued campaign. This is what
    // makes "Send" feel instant without depending on the CAMPAIGN_START message
    // or the 1-minute alarm.
    pollQueuedCampaigns();
    // Ditto for queued lead enrichment, so pressing Enrich starts in about a
    // second rather than waiting on the alarm.
    pollQueuedEnrichment();
    return true; // async
  }

  if (message.action === MESSAGE_TYPES.CAMPAIGN_START) {
    runCampaign(message.campaignId).then(sendResponse);
    return true; // async
  }

  // Manual "Sync now" from the web Connections tab. Acknowledge immediately and
  // let the run report itself later via SYNC_CONNECTIONS_COMPLETE — a full
  // sweep takes minutes, so holding the response channel open would time out.
  if (message.action === MESSAGE_TYPES.SYNC_CONNECTIONS_START) {
    if (syncRunning) {
      sendResponse({ started: false, alreadyRunning: true, error: "A sync is already running" });
      return; // sync
    }
    runSyncForWeb().catch(() => {});
    sendResponse({ started: true });
    return; // sync
  }

  // The page unmounts on navigation while the worker keeps sweeping, so it
  // needs to ask whether a run is still in flight when it comes back. Also
  // carries the last outcome, so a page that missed the completion event can
  // poll its way to the answer rather than spinning forever.
  if (message.action === MESSAGE_TYPES.GET_SYNC_CONNECTIONS_STATE) {
    chrome.storage.local.get([SYNC_LAST_RESULT_KEY]).then((store) => {
      sendResponse({
        running: syncRunning,
        lastResult: store[SYNC_LAST_RESULT_KEY] || null,
      });
    });
    return true; // async
  }

  // Import tab: drain the imported-lead enrichment queue.
  if (message.action === MESSAGE_TYPES.ENRICH_START) {
    runEnrichSession()
      .then(sendResponse)
      .catch((err) =>
        sendResponse({ started: false, error: err?.message || "Enrichment failed to start" }),
      );
    return true; // async
  }

  if (message.action === MESSAGE_TYPES.ENRICH_STOP) {
    sendResponse(stopEnrichSession());
    return; // sync
  }

  // The Import page unmounts on navigation, so it needs to ask whether a run
  // is still in flight when it comes back.
  if (message.action === MESSAGE_TYPES.GET_ENRICH_STATE) {
    sendResponse({
      running: enrichRunning || enrichStarting,
      current: enrichProgress.current,
      total: enrichProgress.total,
    });
    return; // sync
  }

  // Outreach tab: create + launch + run a campaign from the panel's selection.
  if (message.action === MESSAGE_TYPES.START_PEOPLE_CAMPAIGN) {
    startPeopleCampaign(message.payload || {})
      .then(sendResponse)
      .catch((err) => sendResponse({ started: false, error: err?.message || "Send failed" }));
    return true; // async
  }

  // Panel resync: the side panel unmounts when closed, so it needs to ask
  // whether a run is still in flight when it comes back.
  if (message.action === MESSAGE_TYPES.GET_CAMPAIGN_STATE) {
    sendResponse({
      running: campaignRunning || campaignStarting,
      campaignId: activeCampaignId,
    });
    return; // sync
  }

  if (message.action === MESSAGE_TYPES.CAMPAIGN_STOP) {
    // Abort whichever engine is running (connection or message).
    connectAborted = true;
    if (connectCancelWait) connectCancelWait();
    if (currentConnectTabId) {
      chrome.tabs.remove(currentConnectTabId).catch(() => {});
      currentConnectTabId = null;
    }
    inmailAborted = true;
    if (inmailCancelWait) inmailCancelWait();
    if (currentInmailTabId) {
      chrome.tabs.remove(currentInmailTabId).catch(() => {});
      currentInmailTabId = null;
    }
    stopKeepAlive();
    campaignRunning = false;
    activeCampaignId = null;
    sendResponse({ stopped: true });
    return; // sync
  }
});

// ════════════════════════════════════════════════════════════════════════
// AUTOMATIC CONNECTIONS SYNC
// ════════════════════════════════════════════════════════════════════════
// LinkedIn never tells us an invite was accepted, so a lead you connected with
// stays recorded at 2nd/3rd degree forever unless something checks. Once a day
// we read the user's OWN connections page in one background tab and let the
// backend flip connectionDegree to 1 for anyone they invited who now appears
// there.
//
// Read-only: it scrolls a page. No profile visits, no clicking Connect, no
// messaging. That's the whole reason this is cheap enough to run daily — the
// previous implementation opened every candidate's profile to read a degree
// badge, which was both slow and the part that looked like automation.
//
// STRICTLY INCREMENTAL. Every row carries "Connected on <date>", so the sweep
// stops at the first connection older than the newest one already stored: three
// acceptances means three rows read. It never sweeps the whole list — the
// complete roster comes from the user's onboarding capture instead.

const CONNECTIONS_URL =
  "https://www.linkedin.com/mynetwork/invite-connect/connections/";

const SYNC_DAILY_MS = 24 * 60 * 60 * 1000;

const SYNC_LAST_RUN_KEY = "spurlyLastConnectionsSync";
/**
 * Outcome of the last manual sync, persisted so the web app can POLL for it.
 *
 * The completion event is the fast path, but it is delivered to a content
 * script, which is the least reliable hop in this system — the worker can be
 * torn down, the tab can be backgrounded, the user can reload mid-sweep. This
 * button exists precisely because other things failed, so it cannot itself
 * depend on a push arriving. Storage + polling is the guarantee; the event is
 * just what makes it feel instant.
 */
const SYNC_LAST_RESULT_KEY = "spurlyLastConnectionsSyncResult";

let syncRunning = false;

/**
 * Standalone tab-load wait. Deliberately NOT reusing waitForConnectTabLoad:
 * that one shares `connectCancelWait` with the send loop, and stealing that
 * handle would break a Stop mid-campaign.
 */
function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") finish();
    }
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) return;
      if (tab && tab.status === "complete") finish();
    });
  });
}

/**
 * Read the connections page and post what we saw to the backend.
 *
 * Two different numbers come back and they mean different things:
 *
 *   newConnections  — people now in the roster who weren't before. Covers
 *                     EVERY way a connection can appear: they accepted, they
 *                     invited you, or you connected outside Spurly entirely.
 *   degreesUpdated  — outbound Spurly invites reconciled to accepted. A strict
 *                     subset of the above, and zero for anyone who arrived by
 *                     any other route.
 *
 * Reporting only the second is why the page could say "no newly accepted
 * requests" on a sync that had just added someone.
 *
 * @param {Object} [opts]
 * @param {boolean} [opts.force=false] ignore the once-a-day throttle
 * @returns {Promise<{ ran: boolean, reason?: string, degreesUpdated?: number, newConnections?: number }>}
 */
async function syncConnections({ force = false } = {}) {
  // Never contend with an in-flight send for tabs or LinkedIn's rate limits.
  // A user-initiated action always outranks a background chore.
  if (
    syncRunning ||
    campaignRunning ||
    campaignStarting ||
    peopleSendStarting ||
    enrichRunning ||
    enrichStarting
  ) {
    return { ran: false, reason: "busy" };
  }

  const token = await getAuthToken();
  if (!token) return { ran: false, reason: "not logged in" };

  const store = await chrome.storage.local.get([SYNC_LAST_RUN_KEY]);
  const lastRun = store[SYNC_LAST_RUN_KEY] || 0;
  const now = Date.now();

  if (!force && now - lastRun < SYNC_DAILY_MS) {
    return { ran: false, reason: "throttled" };
  }

  syncRunning = true;
  let tabId = null;
  // The sweep is mostly waiting — page loads and scroll settles — which is
  // exactly the idle an MV3 worker gets terminated for. Without this a long
  // full sweep can be killed halfway and the page never hears back.
  startKeepAlive();

  try {
    // The watermark — the newest connection date already stored — comes from
    // the backend, not local storage, so it survives a reinstall and stays
    // consistent across machines. A failure here is not fatal: the harvest
    // falls back to a bounded read of the most recent rows.
    let since = null;
    try {
      const stateRes = await apiFetch(`${API_BASE_URL}/connections/sync-state`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const stateData = await stateRes.json().catch(() => ({}));
      if (stateRes.ok && stateData.success) {
        since = stateData.data?.latestConnectedAt || null;
      }
    } catch (_) {
      /* fall through with no watermark */
    }

    const tab = await chrome.tabs.create({ url: CONNECTIONS_URL, active: false });
    tabId = tab.id;
    await waitForTabComplete(tabId);
    // The list hydrates after load; give it a beat before scraping.
    await new Promise((r) => setTimeout(r, 2500));

    let harvest;
    try {
      harvest = await chrome.tabs.sendMessage(tabId, {
        action: MESSAGE_TYPES.HARVEST_CONNECTIONS,
        since,
      });
    } catch (err) {
      return { ran: false, reason: err?.message || "content script unreachable" };
    }

    // A redirect, an unrendered list, or a mid-scroll navigation all return
    // ok:false. Bail WITHOUT stamping the run so the next wake retries —
    // treating a failed read as "nobody accepted" would stall detection
    // silently for a day.
    if (!harvest?.success) {
      return { ran: false, reason: harvest?.error || "harvest failed" };
    }

    // The first screenful was already older than the watermark, which should be
    // impossible on a recently-added-first list. The page is almost certainly
    // sorted some other way, so "0 new connections" would be a confident lie.
    if (harvest.sortSuspect) {
      return {
        ran: false,
        reason:
          "LinkedIn's connections page isn't sorted by recently added — set the sort back to 'Recently added' and sync again",
      };
    }

    const profiles = harvest.profiles || [];
    if (profiles.length === 0) {
      await chrome.storage.local.set({ [SYNC_LAST_RUN_KEY]: now });
      return { ran: true, degreesUpdated: 0, newConnections: 0, read: 0 };
    }

    const res = await apiFetch(`${API_BASE_URL}/connections/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ connections: profiles }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      return { ran: false, reason: data.message || `Sync failed (${res.status})` };
    }

    await chrome.storage.local.set({ [SYNC_LAST_RUN_KEY]: now });

    const degreesUpdated = data.data?.degreesUpdated ?? 0;
    // `inserted` is the upsert count from the roster write — people who weren't
    // in the collection before this read. The backend has always returned it;
    // it just wasn't being carried back to the page.
    const newConnections = data.data?.inserted ?? 0;
    console.log(
      `[Spurly] Connections sync: read ${profiles.length} row(s)` +
        `${harvest.reachedWatermark ? " (reached watermark)" : ""}, ` +
        `${newConnections} new connection(s), ` +
        `${degreesUpdated} invite(s) confirmed accepted`,
    );
    return { ran: true, degreesUpdated, newConnections, read: profiles.length };
  } catch (err) {
    console.warn("[Spurly] Connections sync failed:", err?.message);
    return { ran: false, reason: err?.message || "unknown error" };
  } finally {
    if (tabId) chrome.tabs.remove(tabId).catch(() => {});
    stopKeepAlive();
    syncRunning = false;
  }
}

// Where spurly.web runs — must stay in step with the bridge's content_scripts
// matches in manifest.json, or a completion event silently goes nowhere.
//
// The localhost entries are dev-only and compile out of release builds, because
// scripts/build-release.js strips the matching dev hosts from the bridge's
// content_scripts. Left in, they'd be querying tabs on hosts the shipped bridge
// never runs on — dead patterns that also read as localhost access to a
// reviewer.
const WEB_APP_TAB_PATTERNS = [
  "https://app.getspurly.com/*",
  "https://*.getspurly.com/*",
  ...(__SPURLY_RELEASE__ ? [] : ["http://localhost/*", "http://127.0.0.1/*"]),
];

/**
 * Deliver a message to the spurly.web bridge.
 *
 * `chrome.runtime.sendMessage` from a service worker reaches extension pages
 * (the side panel) but NOT content scripts — and the bridge IS a content
 * script. Reaching the web app requires addressing its tab explicitly, so this
 * does both: tabs.sendMessage for the page, runtime.sendMessage for anything
 * in-extension that also wants to hear about it.
 */
async function broadcastToWeb(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
  try {
    const tabs = await chrome.tabs.query({ url: WEB_APP_TAB_PATTERNS });
    await Promise.all(
      tabs.map((tab) =>
        tab.id != null
          ? chrome.tabs.sendMessage(tab.id, message).catch(() => {})
          : Promise.resolve(),
      ),
    );
  } catch (_) {
    // No matching tab, or the page has no bridge yet. Nothing to do — the page
    // re-reads state on mount, so a missed event isn't a stuck UI.
  }
}

/**
 * Run the sync and tell spurly.web how it went.
 *
 * Split from syncConnections so the alarm path stays silent (nobody is
 * watching) while a manual "Sync now" always gets a completion event, including
 * when it declines to run. A button that spins forever because the worker
 * decided it was busy is worse than one that says "a campaign is running".
 */
async function runSyncForWeb() {
  let result;
  try {
    result = await syncConnections({ force: true });
  } catch (err) {
    result = { ran: false, reason: err?.message || "Sync failed" };
  }

  const payload = {
    success: result.ran === true,
    degreesUpdated: result.degreesUpdated ?? 0,
    newConnections: result.newConnections ?? 0,
    error: result.ran ? null : result.reason || "Sync failed",
    // The page distinguishes this run's outcome from a previous one by
    // timestamp, so it can never render a stale result as if it were fresh.
    completedAt: Date.now(),
  };

  // Persist BEFORE broadcasting: a page that polls must never find "not
  // running" with no result to show.
  await chrome.storage.local.set({ [SYNC_LAST_RESULT_KEY]: payload });
  await broadcastToWeb({ action: MESSAGE_TYPES.SYNC_CONNECTIONS_COMPLETE, ...payload });

  return result;
}

// Resume queued campaigns on startup + every few minutes (MV3-safe: alarms wake
// the service worker even after it's been terminated).
chrome.runtime.onStartup.addListener(() => {
  pollQueuedCampaigns();
  pollQueuedEnrichment();
  // "Every day when the user opens the browser": the alarm below covers a
  // machine left running, this covers one that gets shut down nightly.
  syncConnections().catch(() => {});
});
if (chrome.alarms) {
  // 1 minute is the minimum Chrome honors for a repeating alarm. Combined with
  // the spin-up poll below, a launched campaign starts within ~1 min at worst,
  // and instantly whenever the web page (or any event) wakes the worker.
  chrome.alarms.create("spurlyCampaignPoll", { periodInMinutes: 1 });
  // The connections sync self-throttles to once every 24h; this hourly alarm
  // just gives it regular chances to run, so a browser left open for days still
  // gets a daily pass and one closed most of the day catches up when it's next
  // awake.
  chrome.alarms.create("spurlyConnectionsSync", { periodInMinutes: 60 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "spurlyCampaignPoll") {
      pollQueuedCampaigns();
      // Same alarm, same reasoning: queued enrichment must start within ~1 min
      // even if every direct trigger was dropped.
      pollQueuedEnrichment();
    }
    if (alarm.name === "spurlyConnectionsSync") {
      syncConnections().catch(() => {});
    }
  });
  // The old "spurlyAcceptanceReconcile" alarm is gone. Alarms persist across
  // updates, so clear it explicitly or it keeps firing (harmlessly) forever.
  chrome.alarms.clear("spurlyAcceptanceReconcile").catch(() => {});
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log("[LinkedIn Capture] Extension", details.reason);
  pollQueuedCampaigns();
  pollQueuedEnrichment();
});

// Whenever this service worker spins up (message, alarm, tab event, etc.), check
// for queued work right away. This is what makes a web-side "Send" feel instant:
// the bridge ping wakes the worker, and this runs the pending campaign without
// needing the direct trigger to succeed.
pollQueuedCampaigns();
pollQueuedEnrichment();

// Actions owned by the campaign/bridge listener above. This listener MUST NOT
// touch them: Chrome delivers a message to every listener, and the first
// sendResponse wins. Its catch-all `else` below would otherwise answer
// `{ success: true }` synchronously and beat the bridge listener's async
// reply — so every async result (campaign started? how many? what error?)
// was being swallowed before it arrived.
const BRIDGE_OWNED_ACTIONS = new Set([
  MESSAGE_TYPES.EXT_PING,
  MESSAGE_TYPES.CAMPAIGN_START,
  MESSAGE_TYPES.CAMPAIGN_STOP,
  MESSAGE_TYPES.START_PEOPLE_CAMPAIGN,
  MESSAGE_TYPES.GET_CAMPAIGN_STATE,
  // Enrichment is answered asynchronously by the bridge listener too. Leaving
  // these out let the catch-all `else` below reply `{ success: true }`
  // synchronously and win the race, so the page received a response with no
  // `started` field and read it as a failure — while the run itself was fine.
  MESSAGE_TYPES.ENRICH_START,
  MESSAGE_TYPES.ENRICH_STOP,
  MESSAGE_TYPES.GET_ENRICH_STATE,
  MESSAGE_TYPES.SYNC_CONNECTIONS_START,
  MESSAGE_TYPES.GET_SYNC_CONNECTIONS_STATE,
]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Not ours — stay silent so the owning listener's response is the one the
  // caller sees.
  if (!message?.action || BRIDGE_OWNED_ACTIONS.has(message.action)) return;

  if (message.action === MESSAGE_TYPES.PUSH_STAGED) {
    handlePushStaged(sendResponse);
    return true; // async sendResponse
  } else if (message.action === MESSAGE_TYPES.VISIT_PROFILES) {
    // A web-driven enrichment run is already driving a tab through LinkedIn.
    // Starting a panel visit on top of it would open a second automation tab
    // and double the request rate against LinkedIn.
    if (enrichRunning || enrichStarting) {
      sendResponse({
        success: false,
        error: "Lead enrichment is running — wait for it to finish",
      });
      return;
    }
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

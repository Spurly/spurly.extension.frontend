/**
 * Spurly Web Bridge (content script)
 *
 * Injected into spurly.web (app.getspurly.com / localhost dev). It is the ONLY
 * link between the web page and the extension's background worker:
 *
 *   page  ──window.postMessage──►  bridge  ──chrome.runtime──►  background
 *   page  ◄──window.postMessage──  bridge  ◄──chrome.runtime──  background
 *
 * The page never sees the extension id and the extension never trusts arbitrary
 * page globals — everything goes through a small, explicit message protocol.
 *
 * Protocol (all messages carry `__spurly` so we ignore unrelated postMessages):
 *   page → bridge : { __spurly:'request', id, action, payload }
 *   bridge → page : { __spurly:'response', id, ok, data, error }
 *   bridge → page : { __spurly:'ready', version, loggedIn }         (on load)
 *   bridge → page : { __spurly:'event', action, payload }           (progress)
 */

import { MESSAGE_TYPES } from 'shared/constants/messages.js';

const ORIGIN = window.location.origin;

// SW-independent presence signal: set a DOM marker synchronously at
// document_start. The web page can read this WITHOUT waking the (often asleep)
// service worker, so "is the extension installed & enabled?" detection is
// reliable. Login state is a separate, best-effort ping.
try {
  document.documentElement.setAttribute('data-spurly-ext', '1');
} catch (_) {
  /* documentElement not ready — extremely rare at document_start */
}

// Actions the page is allowed to invoke, mapped to background message actions.
const ALLOWED_ACTIONS = new Set([
  MESSAGE_TYPES.EXT_PING,
  MESSAGE_TYPES.CAMPAIGN_START,
  MESSAGE_TYPES.CAMPAIGN_STOP,
  MESSAGE_TYPES.ENRICH_START,
  MESSAGE_TYPES.ENRICH_STOP,
  MESSAGE_TYPES.GET_ENRICH_STATE,
  MESSAGE_TYPES.SYNC_CONNECTIONS_START,
  MESSAGE_TYPES.GET_SYNC_CONNECTIONS_STATE,
]);

/**
 * Was this script orphaned by an extension reload?
 *
 * When the extension is updated or reloaded, content scripts already injected
 * into open tabs keep running but their `chrome.*` handles are dead. Any call
 * throws "Extension context invalidated." — a message that is accurate, useless
 * to a user, and indistinguishable from a real failure of whatever they asked
 * for. Detected here so the page can say the one thing that fixes it: reload.
 *
 * This script cannot repair itself; only a fresh page load re-injects it.
 */
function isOrphaned(message) {
  return /context invalidated|Extension context|receiving end does not exist/i.test(
    String(message || ''),
  );
}

const ORPHANED = 'EXTENSION_RELOADED';

/** Send a message to the background worker, resolving with its response. */
function sendToBackground(action, payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ action, ...payload }, (response) => {
        if (chrome.runtime.lastError) {
          const message = chrome.runtime.lastError.message;
          // "Receiving end does not exist" also lands here when the worker was
          // replaced mid-flight, which is the same underlying cause.
          resolve({ ok: false, error: isOrphaned(message) ? ORPHANED : message });
          return;
        }
        resolve({ ok: true, data: response });
      });
    } catch (err) {
      const message = err?.message || 'Bridge send failed';
      resolve({ ok: false, error: isOrphaned(message) ? ORPHANED : message });
    }
  });
}

// ── page → bridge → background ────────────────────────────────────────────
window.addEventListener('message', async (event) => {
  // Only same-window, same-origin messages tagged as our requests.
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.__spurly !== 'request' || !data.action) return;

  // An action this build doesn't know about gets an explicit REJECTION, not
  // silence. Returning quietly here is indistinguishable from "extension not
  // installed" at the page end: the caller just waits out its timeout and
  // reports a mystery. That's exactly what an out-of-date build does to a
  // newer web app, and it's the hardest version of this bug to diagnose.
  if (!ALLOWED_ACTIONS.has(data.action)) {
    window.postMessage(
      {
        __spurly: 'response',
        id: data.id,
        ok: false,
        data: null,
        error: `UNSUPPORTED_ACTION:${data.action}`,
      },
      ORIGIN,
    );
    return;
  }

  const { ok, data: result, error } = await sendToBackground(data.action, data.payload || {});
  window.postMessage(
    { __spurly: 'response', id: data.id, ok, data: result, error: error || null },
    ORIGIN,
  );
});

// ── background → bridge → page (progress / completion events) ──────────────
chrome.runtime.onMessage.addListener((message) => {
  if (!message || !message.action) return;
  if (
    message.action === MESSAGE_TYPES.CAMPAIGN_PROGRESS ||
    message.action === MESSAGE_TYPES.CAMPAIGN_COMPLETE ||
    message.action === MESSAGE_TYPES.ENRICH_PROGRESS ||
    message.action === MESSAGE_TYPES.ENRICH_COMPLETE ||
    message.action === MESSAGE_TYPES.SYNC_CONNECTIONS_COMPLETE
  ) {
    window.postMessage({ __spurly: 'event', action: message.action, payload: message }, ORIGIN);
  }
});

// ── announce presence on load ──────────────────────────────────────────────
(async function announce() {
  const { ok, data } = await sendToBackground(MESSAGE_TYPES.EXT_PING, {});
  window.postMessage(
    {
      __spurly: 'ready',
      version: (ok && data?.version) || null,
      loggedIn: !!(ok && data?.loggedIn),
    },
    ORIGIN,
  );
})();

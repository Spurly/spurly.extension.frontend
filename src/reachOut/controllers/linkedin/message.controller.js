/**
 * Message Controller — LinkedIn (regular /in/... profiles)
 * DOM automation for sending a direct message on standard LinkedIn.
 * Confirmed against live LinkedIn DOM (2026-06).
 *
 * Flow:
 *  1. Find the Message <a> (href*="/messaging/compose/"). If it's NOT present,
 *     you're not allowed to message this person — return needsConnection so the
 *     UI can tell the user to send a connection request first.
 *  2. Click it → the msg-overlay compose bubble opens.
 *  3. Wait for the contenteditable body, fill it.
 *  4. Wait for the Send button to enable, click it.
 *  5. Confirm the compose body cleared (message sent).
 *
 * Unlike Sales Navigator InMail there is NO subject on a regular LinkedIn
 * message, so this controller only takes { body }.
 *
 * Returns { success: boolean, error?: string, needsConnection?: boolean }.
 */

import {
  MESSAGE_BTN,
  MESSAGE_BTN_CANDIDATES,
  MESSAGE_ICON,
  MESSAGE_TEXT,
  BODY,
  SEND_BTN,
  ERRORS,
} from './selectors.js';

function sleep(min, max) {
  const ms = typeof max === 'number' ? min + Math.random() * (max - min) : min;
  return new Promise((r) => setTimeout(r, ms));
}

// The compose overlay is normally in the light DOM, but LinkedIn occasionally
// renders parts inside an open shadow root (interop layer) — search both so the
// controller is resilient either way.
function searchRoots() {
  const roots = [document];
  document
    .querySelectorAll('[data-testid="interop-shadowdom"], #interop-outlet, #interop-outlet-main')
    .forEach((host) => { if (host.shadowRoot) roots.push(host.shadowRoot); });
  if (roots.length === 1) {
    for (const el of document.querySelectorAll('*')) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    }
  }
  return roots;
}

function findEl(selectors) {
  const roots = searchRoots();
  for (const sel of selectors) {
    for (const root of roots) {
      try {
        const el = root.querySelector(sel);
        if (el) return el;
      } catch (_) {}
    }
  }
  return null;
}

// Is the element actually rendered (not display:none / detached / zero-size)?
// The SDUI layout duplicates the action bar, so we must skip hidden copies.
function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

// Find the "Message" trigger across BOTH LinkedIn layouts:
//   (A) the legacy compose <a> (MESSAGE_BTN selectors), then
//   (B) the new SDUI <button> identified structurally by its send-privately icon
//       or its inner "Message" label. Prefers a visible candidate; falls back to
//       any structural match so we never report needsConnection just because the
//       only copy is in a collapsed/off-screen bar.
function findMessageBtn() {
  const direct = findEl(MESSAGE_BTN);
  if (direct) return direct;

  const roots = searchRoots();
  let fallback = null;
  for (const root of roots) {
    let candidates;
    try { candidates = root.querySelectorAll(MESSAGE_BTN_CANDIDATES); } catch (_) { continue; }
    for (const el of candidates) {
      const hasIcon = !!el.querySelector(MESSAGE_ICON);
      const label = (el.textContent || '').trim().toLowerCase();
      const isMessage = hasIcon || label === MESSAGE_TEXT || label.startsWith(MESSAGE_TEXT);
      // Require the icon match when relying on text, to avoid grabbing unrelated
      // links/buttons that merely contain the word "message".
      if (!isMessage) continue;
      if (!hasIcon && label !== MESSAGE_TEXT) continue;
      if (isVisible(el)) return el;
      if (!fallback) fallback = el;
    }
  }
  return fallback;
}

function poll(condition, interval, timeout) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const result = condition();
      if (result) { resolve(result); return; }
      if (Date.now() - start >= timeout) { resolve(null); return; }
      setTimeout(check, interval);
    };
    check();
  });
}

function setContentEditable(el, value) {
  el.focus();
  document.execCommand('selectAll', false, null);
  document.execCommand('insertText', false, value);
  // Hard fallback: execCommand may be blocked in some contexts
  if (!el.textContent.includes(value.slice(0, 20).trim())) {
    el.textContent = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
  }
}

function realClick(el) {
  try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
  try { el.focus(); } catch (_) {}
  const opts = { bubbles: true, cancelable: true, view: window };
  // LinkedIn's artdeco/Ember buttons bind to POINTER events — fire the full
  // pointer + mouse + click sequence so the handler registers the interaction.
  try { el.dispatchEvent(new PointerEvent('pointerover', opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent('pointerenter', opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch (_) {}
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  try { el.dispatchEvent(new PointerEvent('pointerup', opts)); } catch (_) {}
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
}

export async function sendMessage({ body }) {
  // 1. Find the Message button. Its absence means we can't message this person.
  const messageBtn = findMessageBtn();
  if (!messageBtn) {
    return {
      success: false,
      needsConnection: true,
      error: 'No Message button on this profile — send a connection request first',
    };
  }

  realClick(messageBtn);
  await sleep(600, 900);

  // 2. Wait for the compose overlay body to appear
  const bodyEl = await poll(() => findEl(BODY), 200, 6000);
  if (!bodyEl) {
    return { success: false, error: 'Compose overlay did not open (message body field not found)' };
  }
  await sleep(300, 500);

  // 3. Fill the message body
  bodyEl.focus();
  await sleep(150, 250);
  setContentEditable(bodyEl, body);
  await sleep(500, 800);

  // 4. Wait for the Send button to become enabled (LinkedIn enables it once the
  //    body has content), then click it.
  const sendBtn = await poll(() => findEl(SEND_BTN), 250, 5000);
  if (!sendBtn || sendBtn.disabled) {
    return { success: false, error: 'Send button did not become enabled — body text may not have been accepted' };
  }
  realClick(sendBtn);
  await sleep(500, 800);

  // 5. Confirm: the compose body clears once the message is sent (the
  //    contenteditable resets to empty). If an explicit error element appears,
  //    treat it as a failure.
  const hasError = () => ERRORS.some((s) => findEl([s]));
  await poll(
    () => {
      if ((bodyEl.textContent || '').trim() === '') return true;
      if (!document.contains(bodyEl)) return true;
      if (hasError()) return true;
      return false;
    },
    250,
    8000,
  );

  if (hasError()) {
    return { success: false, error: 'Send failed — error state detected in compose overlay' };
  }

  return { success: true };
}

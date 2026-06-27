/**
 * Connect Controller — LinkedIn (regular /in/... profiles)
 * DOM automation for sending connection requests on standard LinkedIn.
 * Confirmed against live LinkedIn DOM (2026-06).
 *
 * Flow:
 *  1. Find Connect anchor — direct on the profile actions bar OR via
 *     overflow ("More") dropdown
 *  2. Click it → "Add a note to your invitation?" modal appears
 *  3a. If note provided:
 *       poll for "Add a note" button → click it → poll for textarea
 *       fill textarea → poll for enabled "Send" → click Send
 *  3b. If no note: poll for "Send without a note" → click it
 *  4. Confirm modal (data-test-modal) is gone from DOM
 *
 * All DOM selectors live in ./selectors.js.
 * Returns { success: boolean, error?: string }.
 */

import {
  CONNECT_BTN,
  OVERFLOW_BTN,
  DROPDOWN,
  MODAL,
  ADD_NOTE_BTN,
  SEND_WITHOUT_NOTE_BTN,
  NOTE_TEXTAREA,
  SEND_BTN,
  CONFIRMATION,
} from './selectors.js';

function sleep(min, max) {
  const ms = typeof max === 'number' ? min + Math.random() * (max - min) : min;
  return new Promise((r) => setTimeout(r, ms));
}

// LinkedIn renders the connection-request modal INSIDE an open shadow root
// (host: <div data-testid="interop-shadowdom" id="interop-outlet">). Plain
// document.querySelector does NOT pierce shadow DOM, so every modal-related
// query must search inside these shadow roots too. This returns document plus
// all relevant open shadow roots to search through.
function searchRoots() {
  const roots = [document];
  // Fast path: LinkedIn's known interop shadow-dom hosts.
  document
    .querySelectorAll('[data-testid="interop-shadowdom"], #interop-outlet, #interop-outlet-main')
    .forEach((host) => { if (host.shadowRoot) roots.push(host.shadowRoot); });
  // Fallback: if none of the known hosts exposed a shadowRoot, scan for any
  // open shadow root so we stay resilient to attribute/id churn.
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

// Shadow-piercing single-selector query (used by confirmation checks).
function deepQuery(selector) {
  for (const root of searchRoots()) {
    try {
      const el = root.querySelector(selector);
      if (el) return el;
    } catch (_) {}
  }
  return null;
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

function setNativeValue(el, value) {
  const proto = el.tagName === 'TEXTAREA'
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('focus', { bubbles: true }));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function realClick(el) {
  try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
  try { el.focus(); } catch (_) {}
  const opts = { bubbles: true, cancelable: true, view: window };
  // LinkedIn's newer artdeco/Ember buttons bind to POINTER events, not just
  // mouse events — fire the full pointer + mouse + click sequence so the
  // handler actually registers the interaction.
  try { el.dispatchEvent(new PointerEvent('pointerover', opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent('pointerenter', opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch (_) {}
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  try { el.dispatchEvent(new PointerEvent('pointerup', opts)); } catch (_) {}
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
}

// Find a modal button by exact visible text (e.g. "Add a note", "Send"),
// falling back from the selector list. More resilient than aria-label alone
// because LinkedIn keeps the button TEXT stable even when attributes churn.
// Searches shadow roots too, since the modal lives inside one.
function findButtonByText(text) {
  const wanted = text.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const root of searchRoots()) {
    for (const btn of root.querySelectorAll('.artdeco-modal__actionbar button, [data-test-modal] button, [role="dialog"] button')) {
      const label = (btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (label === wanted) return btn;
    }
  }
  return null;
}

// Find the currently-open overflow ("More") dropdown — searches shadow roots too,
// since LinkedIn may render the menu inside the interop shadow DOM.
function findOpenDropdown(dropdownId) {
  for (const root of searchRoots()) {
    if (dropdownId && root.getElementById) {
      const byId = root.getElementById(dropdownId);
      if (byId && (byId.classList.contains(DROPDOWN.VISIBLE_CLASS) || byId.querySelectorAll('button, a, [role="button"]').length > 0)) {
        return byId;
      }
    }
    const open =
      root.querySelector(DROPDOWN.VISIBLE_SELECTOR) ||
      root.querySelector(DROPDOWN.ARTDECO_OPEN) ||
      root.querySelector(DROPDOWN.MENU_ROLE);
    if (open) return open;
  }
  return null;
}

// Find the "Connect" row INSIDE the given dropdown container. Scoped to the
// container so we never match the right-rail "Connect" buttons that belong to
// other people ("More profiles for you").
function findConnectItemIn(container) {
  const items = container.querySelectorAll(
    'button, a, [role="menuitem"], [role="button"], .artdeco-dropdown__item, li',
  );
  for (const item of items) {
    const label = (item.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^connect$/i.test(label)) return item;
  }
  return null;
}

export async function sendConnect({ note }) {
  // 1. Try direct Connect anchor
  let connectEl = findEl(CONNECT_BTN);

  if (!connectEl) {
    // 2. Open "More" overflow menu and look for "Connect" inside it
    const overflowBtn = findEl(OVERFLOW_BTN);
    if (!overflowBtn) {
      return { success: false, error: 'Connect element not found and overflow menu not available' };
    }

    const dropdownId = overflowBtn.getAttribute('aria-controls');
    realClick(overflowBtn);
    await sleep(400, 700);

    // Poll for the open dropdown, then the "Connect" row inside it. Scoping the
    // Connect search to the dropdown avoids matching right-rail "Connect"
    // buttons that belong to suggested profiles.
    connectEl = await poll(
      () => {
        const dropdown = findOpenDropdown(dropdownId);
        return dropdown ? findConnectItemIn(dropdown) : null;
      },
      150,
      4000,
    );

    if (!connectEl) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { success: false, error: 'Connect option not found in overflow menu' };
    }
  }

  realClick(connectEl);
  await sleep(600, 900);

  // 3. Poll for "Add a note to your invitation?" modal (data-test-modal)
  const modal = await poll(() => findEl(MODAL), 200, 5000);

  if (!modal) {
    // LinkedIn sent the invitation without a modal (no pending invite needed)
    return { success: true };
  }

  if (note && note.trim()) {
    // 3a. Poll for the "Add a note" button — Ember may render it slightly after
    //     the modal shell. Try selectors first, then fall back to button text.
    const addNoteBtn = await poll(
      () => findEl(ADD_NOTE_BTN) || findButtonByText('Add a note'),
      150,
      4000,
    );
    if (!addNoteBtn) {
      return { success: false, error: '"Add a note" button not found in invitation modal' };
    }

    realClick(addNoteBtn);
    await sleep(500, 700);

    // Poll for the textarea (appears after "Add a note" click)
    const textarea = await poll(() => findEl(NOTE_TEXTAREA), 150, 4000);
    if (!textarea) {
      return { success: false, error: 'Note textarea (#custom-message) did not appear' };
    }

    textarea.focus();
    await sleep(100, 200);
    setNativeValue(textarea, note.slice(0, 300));
    await sleep(500, 700);

    // Poll for "Send" to become enabled (LinkedIn enables it once textarea has content)
    const sendBtn = await poll(
      () => findEl(SEND_BTN) || findButtonByText('Send'),
      200,
      4000,
    );
    if (!sendBtn || sendBtn.disabled) {
      return { success: false, error: 'Send button did not become enabled after filling note' };
    }
    realClick(sendBtn);

  } else {
    // 3b. No note — poll for "Send without a note" and click it
    const sendNoNoteBtn = await poll(
      () => findEl(SEND_WITHOUT_NOTE_BTN) || findButtonByText('Send without a note'),
      150,
      4000,
    );
    if (!sendNoNoteBtn) {
      return { success: false, error: '"Send without a note" button not found in invitation modal' };
    }
    realClick(sendNoNoteBtn);
  }

  await sleep(600, 900);

  // 4. Confirm: data-test-modal element disappears once the invitation is sent
  const confirmed = await poll(
    () => {
      const stillOpen = deepQuery(CONFIRMATION.MODAL_STILL_OPEN);
      if (!stillOpen) return 'modal-closed';
      const liveRegion = deepQuery(CONFIRMATION.ARIA_LIVE);
      if (liveRegion && /invitation\s+(sent|to)/i.test(liveRegion.textContent)) return 'toast';
      return null;
    },
    250,
    8000,
  );

  if (!confirmed) {
    return { success: false, error: 'Could not confirm invitation was sent (modal stayed open >8s)' };
  }

  return { success: true, via: confirmed };
}

/**
 * Connect feature selectors — single source of truth for ALL DOM queries used
 * by the connect controller (Sales Navigator connection request automation).
 *
 * All selectors confirmed against live Sales Navigator DOM (2026-06).
 * Update a value here — the controller picks it up automatically.
 */

// ─── Connect button (direct, on the profile actions bar) ──────────────────────
// Tried in order; first match wins. The /onnect/ pattern (lowercase c omitted)
// matches both "Connect" and "connect" labels across localisations.
export const CONNECT_BTN = [
  'button[data-anchor-connect]',                                   // confirmed stable SN attribute
  '[data-x--lead-actions-bar] button[aria-label*="onnect"]',
  '[data-x--lead--profile-card-actions] button[aria-label*="onnect"]',
];

// ─── Overflow (3-dot) menu trigger ────────────────────────────────────────────
// Opened when Connect is not directly visible on the actions bar.
export const OVERFLOW_BTN = [
  'button[data-x--lead-actions-bar-overflow-menu]',
  'button[aria-label="Open actions overflow menu"]',
  'button[aria-label*="overflow"]',
  'button[aria-label="More actions"]',
];

// ─── Overflow dropdown appearance detection ────────────────────────────────────
export const DROPDOWN = {
  // Class LinkedIn adds to the dropdown container when it is open.
  // Used with classList.contains() — no leading dot.
  VISIBLE_CLASS:    '_visible_x5gf48',
  // Same class as a querySelector selector (with dot).
  VISIBLE_SELECTOR: '._visible_x5gf48',
  // ARIA role selector for the open menu.
  MENU_ROLE:        '[role="menu"]',
  // ArtDeco open-state class on the dropdown content wrapper.
  ARTDECO_OPEN:     '.artdeco-dropdown__content--is-open',
  // Confirmed button selector for each item row inside the overflow menu.
  MENU_ITEM_BTN:    'button._item_1xnv7i, button[tabindex="0"], li button',
  // Text node inside each menu item button — used to read the label.
  MENU_ITEM_TEXT:   '._text_1xnv7i',
};

// ─── "Send invitation" modal ───────────────────────────────────────────────────
// Tried in order; first match wins.
export const MODAL = [
  '[data-test-modal-container]',
  '[data-test-connect-modal]',
  '[role="dialog"][aria-labelledby*="connect"]',
  '.artdeco-modal',
];

// ─── Note textarea (inside the "Send invitation" modal) ───────────────────────
export const NOTE_TEXTAREA = [
  '#connect-cta-form__invitation',                          // confirmed stable ID
  'textarea._textarea_1jm0zx',                             // confirmed class
  '[data-test-modal-container] textarea',
  '[data-sn-view-name="subpage-connect-modal"] textarea',
  '[role="dialog"] textarea',
  'textarea',                                               // broadest fallback
];

// ─── Send Invitation button (inside the modal) ────────────────────────────────
export const SEND_BTN = [
  'button.connect-cta-form__send',                         // confirmed stable BEM class
  'button[data-test-connect-send]',
  '[data-test-modal-container] button.button-primary-medium',
];

// ─── Success / failure detection ──────────────────────────────────────────────
export const CONFIRMATION = {
  // The Send-invitation modal is still open as long as this element exists.
  // When it disappears, the invitation was accepted and the modal closed.
  MODAL_STILL_OPEN: '[data-test-modal-container] .connect-cta-form__send',
  // Aria-live region that announces "invitation sent to …" on success.
  ARIA_LIVE:        '[aria-live="assertive"], [aria-live="polite"]',
};

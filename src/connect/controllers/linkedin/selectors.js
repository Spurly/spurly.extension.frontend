/**
 * Connect feature selectors — LinkedIn (regular /in/... profiles).
 * Single source of truth for all DOM queries used by the LinkedIn
 * connect controller.
 *
 * Confirmed against live LinkedIn DOM (2026-06).
 * Update a value here — the controller picks it up automatically.
 */

// ─── Connect element (direct, on the profile actions bar) ─────────────────────
// LinkedIn renders this as an <a> tag with aria-label="Invite [Name] to connect"
// and href="/preload/custom-invite/?vanityName=...".
// LinkedIn's JS intercepts the click and opens the invitation modal.
export const CONNECT_BTN = [
  'a[aria-label*="Invite"][aria-label*="connect" i]',   // confirmed
  'a[href*="/preload/custom-invite/"]',                  // confirmed stable href
];

// ─── Overflow ("More") trigger ────────────────────────────────────────────────
// Confirmed: aria-label="More" (NOT "More actions"), has aria-expanded attribute.
export const OVERFLOW_BTN = [
  'button[aria-label="More"][aria-expanded]',
  'button[aria-label="More"]',
];

// ─── Overflow dropdown ────────────────────────────────────────────────────────
export const DROPDOWN = {
  VISIBLE_CLASS:    'artdeco-dropdown__content--is-open',
  VISIBLE_SELECTOR: '.artdeco-dropdown__content--is-open',
  MENU_ROLE:        '[role="menu"]',
  ARTDECO_OPEN:     '.artdeco-dropdown__content--is-open',
};

// ─── First modal: "Add a note to your invitation?" ────────────────────────────
// Confirmed: data-test-modal="" class="artdeco-modal … send-invite" role="dialog"
// Use data-test-modal first (most specific), fall back to role.
export const MODAL = [
  '[data-test-modal]',
  '.artdeco-modal.send-invite',
  '[role="dialog"]',
];

// ─── "Add a note" button (secondary, inside the first modal actionbar) ────────
// Confirmed: <button aria-label="Add a note" class="artdeco-button--secondary">
// Scoped to .artdeco-modal__actionbar so we don't match anything outside the modal.
export const ADD_NOTE_BTN = [
  '.artdeco-modal__actionbar button[aria-label="Add a note"]',
  'button[aria-label="Add a note"]',
];

// ─── "Send without a note" button (primary, first modal actionbar) ────────────
// Confirmed: <button aria-label="Send without a note" class="artdeco-button--primary">
export const SEND_WITHOUT_NOTE_BTN = [
  '.artdeco-modal__actionbar button[aria-label="Send without a note"]',
  'button[aria-label="Send without a note"]',
];

// ─── Note textarea (visible after clicking "Add a note") ──────────────────────
// Confirmed: id="custom-message", name="message",
// class="connect-button-send-invite__custom-message"
export const NOTE_TEXTAREA = [
  '#custom-message',                                         // confirmed stable ID
  'textarea.connect-button-send-invite__custom-message',    // confirmed class
  'textarea[name="message"]',
  '[data-test-modal] textarea',
];

// ─── "Send" button in the note composer ───────────────────────────────────────
// LinkedIn enables the button once the textarea has content.
// We poll for it with :not([disabled]).
export const SEND_BTN = [
  '.artdeco-modal__actionbar button.artdeco-button--primary:not([disabled])',
  '[data-test-modal] button.artdeco-button--primary:not([disabled])',
  'button[aria-label="Send invitation"]:not([disabled])',
];

// ─── Success / failure detection ──────────────────────────────────────────────
// Use data-test-modal (most specific) to check if the invitation modal is gone.
export const CONFIRMATION = {
  MODAL_STILL_OPEN: '[data-test-modal]',
  ARIA_LIVE:        '[aria-live="assertive"], [aria-live="polite"]',
};

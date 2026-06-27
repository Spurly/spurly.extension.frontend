/**
 * Reach Out (InMail) feature selectors — single source of truth for ALL DOM
 * queries used by the InMail controller (Sales Navigator message automation).
 *
 * All selectors confirmed against live Sales Navigator DOM (2026-06).
 * Update a value here — the controller picks it up automatically.
 */

// ─── Message / InMail trigger button (on the lead profile page) ───────────────
// Tried in order; first match wins.
export const INMAIL_BTN = [
  'button[data-anchor-send-inmail]',            // confirmed stable SN attribute
  'button[data-control-name="send_inmail"]',
  '[data-test-action="send-inmail"]',
  'button[aria-label*="InMail"]',
  'button[aria-label*="Send InMail"]',
  '.message-anywhere-button',
];

// ─── Subject input (only present for InMail to 3rd-degree connections) ────────
export const SUBJECT = [
  '[data-test-subject-input]',
  'input[name="subject"]',
  'input[id*="subject"]',
  'input[aria-label*="ubject"]',               // matches "Subject" / "subject"
  'input[placeholder*="ubject"]',
];

// ─── Message body field (contenteditable div or textarea) ─────────────────────
export const BODY = [
  '[data-test-message-input]',
  '[data-test-message-text]',
  'div[contenteditable="true"][aria-label*="essage"]',  // matches "Message" / "message"
  'div[contenteditable="true"][aria-label*="ody"]',     // matches "Body" / "body"
  'textarea[name="body"]',
  'textarea[aria-label*="essage"]',
  'div[contenteditable="true"]',                        // broadest fallback
];

// ─── Send button ───────────────────────────────────────────────────────────────
export const SEND_BTN = {
  // Sales Navigator action buttons — we find the one whose text is exactly "Send".
  SN_ACTION_BTNS: 'button[data-sales-action]',
  // The profile-card actions bar; used to skip the "Message" button there
  // and only match the Send button inside the compose panel.
  ACTIONS_BAR:    '[data-x--lead-actions-bar]',
};

// ─── Success / failure detection ──────────────────────────────────────────────
export const CONFIRMATION = {
  // Presence of this element confirms the InMail was delivered.
  SENT: '[data-test-inmail-sent]',
  // Any of these appearing in the DOM means the send failed.
  // Checked both during polling and after to decide on error response.
  ERRORS: [
    '[data-test-inmail-error]',
    '[data-test-compose-error]',
    '.compose-form__error',
    '[aria-label*="error" i]',
  ],
};

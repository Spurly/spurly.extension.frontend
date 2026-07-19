/**
 * Reach Out (message) selectors — LinkedIn (regular /in/... profiles).
 * Single source of truth for all DOM queries used by the LinkedIn message
 * controller.
 *
 * Confirmed against live LinkedIn DOM (2026-06).
 * Update a value here — the controller picks it up automatically.
 */

// ─── Message trigger (on the profile actions bar) ─────────────────────────────
// LinkedIn ships (at least) TWO different layouts for the profile action bar:
//
//   (A) Legacy / Ember: an <a> pointing at the compose overlay
//         href="/messaging/compose/?profileUrn=…&interop=msgOverlay"
//
//   (B) New SDUI layout: a <button type="button"> with hashed/rotating classes,
//       NO href and NO "Message" aria-label. The only stable hooks are the
//       child icon  <svg id="send-privately-medium">  and the inner
//       <span>Message</span>. This layout also renders the button twice
//       (a collapsed action bar + an expanded one), so the controller must pick
//       a *visible* match.
//
// The Message trigger only exists when you're allowed to message this person
// (1st-degree / open profile). Its absence is how we detect "must connect first".
export const MESSAGE_BTN = [
  'a[href*="/messaging/compose/"]',                 // (A) confirmed stable href
  'a[aria-label*="Message" i][href*="messaging"]',  // (A)
];

// (B) Structural fallback for the SDUI <button> layout. CSS can't match on text,
// so the controller scans these clickable candidates and keeps the one that
// (a) contains the send-privately icon, or (b) whose trimmed label is "Message".
export const MESSAGE_BTN_CANDIDATES = 'button[type="button"], a[role="button"], button, a';
export const MESSAGE_ICON = 'svg[id="send-privately-medium"]';
export const MESSAGE_TEXT = 'message';

// ─── Compose overlay message body (contenteditable) ───────────────────────────
// The msg-overlay bubble that opens after clicking Message.
export const BODY = [
  '.msg-form__contenteditable[contenteditable="true"]',          // confirmed class
  'div[contenteditable="true"][aria-label*="essage"]',           // "Write a message…"
  '.msg-overlay-conversation-bubble div[contenteditable="true"]',
  'div[contenteditable="true"][role="textbox"]',
];

// ─── Send button (inside the compose overlay) ─────────────────────────────────
// Confirmed: <button class="msg-form__send-button artdeco-button" disabled type="submit">Send</button>
// Disabled until the body has content.
export const SEND_BTN = [
  '.msg-form__send-button:not([disabled])',
  'button.msg-form__send-button',
  '.msg-form button[type="submit"]:not([disabled])',
];

// ─── Compose / conversation overlay bubbles ───────────────────────────────────
// LinkedIn pins open message bubbles to the bottom-right and RE-RESTORES them on
// every fresh page load (persisted account-side, not per-tab). When messaging a
// list of profiles in one reused tab, a previous recipient's bubble reappears on
// the next profile — so the controller must (a) dismiss stale bubbles and
// (b) scope its body/send lookups to the bubble that opened for THIS profile,
// never "the first one in the DOM".
export const OVERLAY_BUBBLE = '.msg-overlay-conversation-bubble';

// Close (X) control in an overlay bubble header. Falls back to the last header
// control button when the aria-label rotates.
export const OVERLAY_CLOSE = [
  'button[aria-label*="Close your conversation" i]',
  '.msg-overlay-bubble-header__control[aria-label*="Close" i]',
];

// ─── Failure detection ────────────────────────────────────────────────────────
export const ERRORS = [
  '.msg-form__error',
  '[aria-label*="error" i]',
];

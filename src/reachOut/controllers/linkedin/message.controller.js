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
  OVERLAY_BUBBLE,
  OVERLAY_CLOSE,
  ERRORS,
} from "./selectors.js";

function sleep(min, max) {
  const ms = typeof max === "number" ? min + Math.random() * (max - min) : min;
  return new Promise((r) => setTimeout(r, ms));
}

// The compose overlay is normally in the light DOM, but LinkedIn occasionally
// renders parts inside an open shadow root (interop layer) — search both so the
// controller is resilient either way.
function searchRoots() {
  const roots = [document];
  document
    .querySelectorAll(
      '[data-testid="interop-shadowdom"], #interop-outlet, #interop-outlet-main',
    )
    .forEach((host) => {
      if (host.shadowRoot) roots.push(host.shadowRoot);
    });
  if (roots.length === 1) {
    for (const el of document.querySelectorAll("*")) {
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

// Like findEl but restricted to a single container (the overlay bubble that
// opened for the current profile), so a stale bubble elsewhere in the DOM can
// never be matched.
function findElIn(scope, selectors) {
  if (!scope) return null;
  for (const sel of selectors) {
    try {
      const el = scope.querySelector(sel);
      if (el) return el;
    } catch (_) {}
  }
  return null;
}

// All open message overlay bubbles across the light DOM and any shadow roots.
function getOverlayBubbles() {
  const out = [];
  for (const root of searchRoots()) {
    let bubbles;
    try {
      bubbles = root.querySelectorAll(OVERLAY_BUBBLE);
    } catch (_) {
      continue;
    }
    for (const b of bubbles) out.push(b);
  }
  return out;
}

// Is the element actually rendered (not display:none / detached / zero-size)?
// The SDUI layout duplicates the action bar, so we must skip hidden copies.
function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.offsetParent === null && getComputedStyle(el).position !== "fixed")
    return false;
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
    try {
      candidates = root.querySelectorAll(MESSAGE_BTN_CANDIDATES);
    } catch (_) {
      continue;
    }
    for (const el of candidates) {
      const hasIcon = !!el.querySelector(MESSAGE_ICON);
      const label = (el.textContent || "").trim().toLowerCase();
      const isMessage =
        hasIcon || label === MESSAGE_TEXT || label.startsWith(MESSAGE_TEXT);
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
      if (result) {
        resolve(result);
        return;
      }
      if (Date.now() - start >= timeout) {
        resolve(null);
        return;
      }
      setTimeout(check, interval);
    };
    check();
  });
}

// Collapse all whitespace before comparing text. A contenteditable turns each
// line of an inserted multi-line body into its own block element, so the
// newlines vanish from `textContent` — comparing raw strings would report a
// successful insert as a failure.
function normalizeText(s) {
  return String(s == null ? "" : s)
    .replace(/\s+/g, " ")
    .trim();
}

function selectAllIn(el) {
  try {
    const doc = el.ownerDocument;
    const sel = doc.defaultView.getSelection();
    const range = doc.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (_) {}
}

function caretToEnd(el) {
  try {
    const doc = el.ownerDocument;
    const sel = doc.defaultView.getSelection();
    const range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (_) {}
}

// LinkedIn's compose model (placeholder visibility + Send enablement) is driven
// off input events on the contenteditable. execCommand fires trusted ones for
// us; when we have to write the DOM by hand these are all the model gets.
function fireInput(el, value) {
  try {
    el.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: value,
      }),
    );
  } catch (_) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

// Rebuild the body as the one-block-per-line structure LinkedIn's editor
// produces itself. Assigning `textContent` directly (the old fallback) collapses
// a multi-line message onto a single line and leaves the editor's internal state
// out of sync — the placeholder stays up and Send never enables.
function writeParagraphs(el, value) {
  const doc = el.ownerDocument;
  el.innerHTML = "";
  for (const line of String(value).split(/\r?\n/)) {
    const p = doc.createElement("p");
    if (line) p.textContent = line;
    else p.appendChild(doc.createElement("br"));
    el.appendChild(p);
  }
  caretToEnd(el);
  fireInput(el, value);
}

function setContentEditable(el, value) {
  const want = normalizeText(value);
  const inserted = () => normalizeText(el.textContent).includes(want);

  el.focus();
  selectAllIn(el);
  try {
    document.execCommand("insertText", false, value);
  } catch (_) {}

  // execCommand is a silent no-op when the document isn't focused (this runs in
  // a background tab on the messaging-page route) or when the browser blocks it.
  // Only then do we write the DOM ourselves.
  if (!inserted()) writeParagraphs(el, value);

  // Cheap insurance: one more input event in case LinkedIn's listener attached
  // after the trusted one fired.
  fireInput(el, value);
  return inserted();
}

function isEnabled(el) {
  return !!el && !el.disabled && el.getAttribute("aria-disabled") !== "true";
}

function realClick(el) {
  try {
    el.scrollIntoView({ block: "center" });
  } catch (_) {}
  try {
    el.focus();
  } catch (_) {}
  const opts = { bubbles: true, cancelable: true, view: window };
  // LinkedIn's artdeco/Ember buttons bind to POINTER events — fire the full
  // pointer + mouse + click sequence so the handler registers the interaction.
  try {
    el.dispatchEvent(new PointerEvent("pointerover", opts));
  } catch (_) {}
  try {
    el.dispatchEvent(new PointerEvent("pointerenter", opts));
  } catch (_) {}
  try {
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
  } catch (_) {}
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  try {
    el.dispatchEvent(new PointerEvent("pointerup", opts));
  } catch (_) {}
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.click();
}

// Click the "Message" trigger WITHOUT letting the browser follow its href.
//
// The trigger is an <a href="/messaging/compose/?profileUrn=…">. LinkedIn's own
// click handler is what turns that click into the in-page compose overlay — it
// calls preventDefault() and opens the msg-overlay bubble. But on a background
// tab LinkedIn's JS hydrates late (rAF / idle callbacks are throttled while
// document.visibilityState is "hidden"), so that handler often isn't attached
// yet and our click falls through to the anchor's DEFAULT action: a full
// navigation to /messaging/thread/new/?recipient=…  That tears down this
// content script mid-run and the send is lost.
//
// A capture-phase preventDefault suppresses only the navigation. It does NOT
// stop propagation, so LinkedIn's handler still receives the click and still
// opens the overlay once it's attached. On a visible tab LinkedIn already
// prevents the default itself, so this is a no-op there.
function clickMessageTrigger(el) {
  const blockNavigation = (e) => e.preventDefault();
  el.addEventListener("click", blockNavigation, true);
  try {
    realClick(el);
  } finally {
    el.removeEventListener("click", blockNavigation, true);
  }
}

// Click the close (X) control on a single overlay bubble. Returns whether a
// close button was found and clicked.
function closeBubble(bubble) {
  if (!bubble) return false;
  let btn = null;
  for (const sel of OVERLAY_CLOSE) {
    btn = bubble.querySelector(sel);
    if (btn) break;
  }
  // Fallback: the last header control is the close (X) when the label rotates.
  if (!btn) {
    const controls = bubble.querySelectorAll(
      ".msg-overlay-bubble-header__control, header button",
    );
    btn = controls[controls.length - 1] || null;
  }
  if (!btn) return false;
  realClick(btn);
  return true;
}

// Dismiss every open message overlay bubble. LinkedIn re-restores the previous
// recipient's compose bubble on each page load, so we clear the decks before
// opening this profile's message — otherwise the stale bubble could be filled
// and sent instead (message goes to the wrong person).
async function closeOpenOverlays() {
  let closedAny = false;
  for (const bubble of getOverlayBubbles()) {
    if (closeBubble(bubble)) closedAny = true;
  }
  if (closedAny) await sleep(400, 700);
}

export async function sendMessage({ body }) {
  // 0. Clean slate: dismiss any overlay bubble LinkedIn restored from a previous
  //    recipient, so it can't be mistaken for this profile's compose box.
  await closeOpenOverlays();

  // 1. Find the Message button. Its absence means we can't message this person.
  const messageBtn = findMessageBtn();
  if (!messageBtn) {
    return {
      success: false,
      needsConnection: true,
      error:
        "No Message button on this profile — send a connection request first",
    };
  }

  // Snapshot the bubbles already open so we can identify the NEW one that this
  // click opens — and only ever type/send into that one.
  const before = new Set(getOverlayBubbles());

  // 2. Click the trigger, then wait for THIS profile's compose bubble to appear
  //    (the one that wasn't open before the click). Scope all further lookups
  //    to it. If we somehow can't isolate a new bubble, fall back to a
  //    document-wide search.
  //
  //    With the navigation fallback blocked, a click that lands before
  //    LinkedIn's handler is attached simply does nothing — so retry instead of
  //    giving up. Re-find the trigger each time: hydration re-renders the
  //    action bar, which can detach the node we originally matched.
  let bubble = null;
  for (let attempt = 0; attempt < 3 && !bubble; attempt++) {
    if (attempt > 0) await sleep(1200, 1800);
    const trigger = attempt === 0 ? messageBtn : findMessageBtn() || messageBtn;
    clickMessageTrigger(trigger);
    await sleep(600, 900);
    bubble = await poll(
      () => getOverlayBubbles().find((b) => !before.has(b)),
      200,
      4000,
    );
  }
  const scope = bubble || document;

  const bodyEl = await poll(() => findElIn(scope, BODY), 200, 6000);
  if (!bodyEl) {
    return {
      success: false,
      error: "Compose overlay did not open (message body field not found)",
    };
  }
  await sleep(300, 500);

  // 3. Fill the message body, then 4. wait for the Send button to become
  //    ENABLED (LinkedIn enables it once the body registers) and click it.
  //    Poll for an enabled button rather than grabbing the first match and
  //    testing it once — SEND_BTN also matches the still-disabled button, so a
  //    single check resolves instantly and fails before LinkedIn has caught up.
  //    Scoped to this profile's bubble.
  //
  //    If the body doesn't take on the first pass, re-fill once: LinkedIn
  //    sometimes re-renders the compose form right after it mounts, wiping what
  //    we typed a moment earlier.
  let sendBtn = null;
  for (let attempt = 0; attempt < 2 && !sendBtn; attempt++) {
    bodyEl.focus();
    await sleep(150, 250);
    setContentEditable(bodyEl, body);
    await sleep(500, 800);
    sendBtn = await poll(
      () => {
        const btn = findElIn(scope, SEND_BTN);
        return isEnabled(btn) ? btn : null;
      },
      250,
      5000,
    );
  }
  if (!sendBtn) {
    return {
      success: false,
      error:
        "Send button did not become enabled — body text may not have been accepted",
    };
  }
  realClick(sendBtn);
  await sleep(500, 800);

  // 5. Confirm: the compose body clears once the message is sent (the
  //    contenteditable resets to empty). If an explicit error element appears,
  //    treat it as a failure.
  // Scope error detection to this profile's bubble when we isolated one, so a
  // stale error from another overlay can't be misread as this send failing.
  const hasError = () =>
    scope === document
      ? ERRORS.some((s) => findEl([s]))
      : !!findElIn(scope, ERRORS);
  await poll(
    () => {
      if ((bodyEl.textContent || "").trim() === "") return true;
      if (!document.contains(bodyEl)) return true;
      if (hasError()) return true;
      return false;
    },
    250,
    8000,
  );

  if (hasError()) {
    return {
      success: false,
      error: "Send failed — error state detected in compose overlay",
    };
  }

  // 6. Close this profile's compose bubble now that the message is sent. If we
  //    leave it open it stays pinned to the viewport and LinkedIn re-restores it
  //    on the NEXT profile's page — where it would be filled/sent to the wrong
  //    person. Wait 1–2s first so LinkedIn fully registers the send before we
  //    dismiss the bubble (closing too early can drop the message). Close the
  //    exact bubble we used; fall back to closing all overlays if we couldn't
  //    isolate one.
  await sleep(3000, 4000);
  if (bubble) {
    closeBubble(bubble);
    await sleep(400, 700);
  } else {
    await closeOpenOverlays();
  }

  return { success: true };
}

// ─── Messaging-page route ─────────────────────────────────────────────────────
//
// Chrome SUSPENDS requestAnimationFrame in hidden (background) tabs, and
// LinkedIn mounts the msg-overlay compose bubble through rAF — so sendMessage()
// above can only ever complete while the tab is visible. No amount of waiting
// or re-clicking changes that.
//
// The Message trigger is a real <a href="/messaging/thread/new/?recipient=…">,
// and that page's compose form is ordinary page content rather than an
// rAF-mounted overlay, so following the link and sending there works regardless
// of visibility. It's also exactly where the browser lands on its own when
// LinkedIn's JS handler hasn't attached yet.
//
// Navigating tears down this content script, so the background worker drives it
// in two round trips: getMessageTarget() here → navigate the tab →
// sendOnMessagingPage() on the freshly loaded page.

/**
 * Read where this profile's Message trigger points, without clicking it.
 * @returns {{ href?: string|null, needsConnection?: boolean, error?: string }}
 *   `needsConnection` when there's no Message trigger at all; `href: null` when
 *   the trigger exists but exposes no URL (the SDUI <button> layout), which
 *   tells the caller to fall back to the in-page overlay flow.
 */
export function getMessageTarget() {
  const btn = findMessageBtn();
  if (!btn) {
    return {
      needsConnection: true,
      error:
        "No Message button on this profile — send a connection request first",
    };
  }
  const href = btn.getAttribute ? btn.getAttribute("href") : null;
  if (!href) return { href: null };
  try {
    return { href: new URL(href, location.origin).href };
  } catch (_) {
    return { href: null };
  }
}

// Find a compose-form element that is NOT inside a msg-overlay bubble. The
// messaging page restores collapsed overlay bubbles too, and their .msg-form__*
// nodes would otherwise match first — typing into the wrong conversation.
function findMainFormEl(selectors) {
  for (const sel of selectors) {
    for (const root of searchRoots()) {
      let nodes;
      try {
        nodes = root.querySelectorAll(sel);
      } catch (_) {
        continue;
      }
      for (const el of nodes) {
        if (el.closest && el.closest(OVERLAY_BUBBLE)) continue;
        return el;
      }
    }
  }
  return null;
}

/**
 * Send from the full messaging page (/messaging/thread/new/?recipient=…).
 * The recipient is fixed by the URL the background navigated to, so there's no
 * recipient picking to do here — only fill the body and submit.
 */
export async function sendOnMessagingPage({ body }) {
  // Restored overlay bubbles are dismissed first so findMainFormEl can never
  // be tricked by a leftover conversation from a previous recipient.
  await closeOpenOverlays();

  // The messaging app hydrates more slowly than a profile page, and this runs
  // in a background tab, so allow a generous window here.
  const bodyEl = await poll(() => findMainFormEl(BODY), 250, 15000);
  if (!bodyEl) {
    return {
      success: false,
      error: "Messaging page compose form did not load (body field not found)",
    };
  }
  await sleep(400, 700);

  // Poll for an ENABLED send button rather than grabbing the first match and
  // testing it once — LinkedIn enables it a beat after the body registers.
  // Re-fill once if it never enables: the messaging app can re-render the
  // compose form just after hydration and wipe what we typed.
  let sendBtn = null;
  for (let attempt = 0; attempt < 2 && !sendBtn; attempt++) {
    bodyEl.focus();
    await sleep(150, 250);
    setContentEditable(bodyEl, body);
    await sleep(600, 900);
    sendBtn = await poll(
      () => {
        const btn = findMainFormEl(SEND_BTN);
        return isEnabled(btn) ? btn : null;
      },
      250,
      8000,
    );
  }
  if (!sendBtn) {
    return {
      success: false,
      error:
        "Send button did not become enabled — body text may not have been accepted",
    };
  }
  realClick(sendBtn);
  await sleep(600, 900);

  // Scope error detection to the compose form. ERRORS includes a broad
  // [aria-label*="error"] match that would pick up unrelated chrome elsewhere
  // on the messaging page and report a false failure.
  const formScope = bodyEl.closest(".msg-form") || bodyEl.parentElement;
  const hasError = () => !!findElIn(formScope, ERRORS);

  await poll(
    () => {
      if ((bodyEl.textContent || "").trim() === "") return true;
      if (!document.contains(bodyEl)) return true;
      if (hasError()) return true;
      return false;
    },
    250,
    8000,
  );

  if (hasError()) {
    return {
      success: false,
      error: "Send failed — error state detected on the messaging page",
    };
  }

  // Let LinkedIn fully register the send before the background navigates this
  // tab to the next profile.
  await sleep(1500, 2500);
  return { success: true };
}

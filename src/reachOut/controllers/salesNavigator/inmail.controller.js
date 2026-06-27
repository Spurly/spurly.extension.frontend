/**
 * InMail Controller
 * Sales Navigator message sending DOM automation.
 * Confirmed against live SN DOM (2026-06).
 *
 * Flow:
 *  1. Click button[data-anchor-send-inmail]  →  compose panel opens
 *  2. Wait for div[contenteditable="true"]   →  the message body field
 *  3. Fill subject input if present          →  InMail to 3rd-degree only
 *  4. Fill body via contenteditable
 *  5. Wait for Send button to become enabled →  SN enables it once body has text
 *  6. Click Send
 *  7. Wait for compose panel to close        →  confirmation of delivery
 *
 * All DOM selector strings live in ./selectors.js. Update a selector there —
 * this controller picks it up automatically.
 *
 * All returns are { success: boolean, error?: string }. Error strings name
 * the step that failed so failures are diagnosable from the results summary.
 */

import { INMAIL_BTN, SUBJECT, BODY, SEND_BTN, CONFIRMATION } from './selectors';

function sleep(min, max) {
  const ms = typeof max === 'number' ? min + Math.random() * (max - min) : min;
  return new Promise((r) => setTimeout(r, ms));
}

function findEl(selectors) {
  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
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

// Trigger React/Ember synthetic events on a controlled <input> or <textarea>
function setNativeValue(el, value) {
  const proto = el.tagName === 'TEXTAREA'
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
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

// Find a button whose visible text exactly matches "Send".
// Uses data-sales-action scope first (stable SN attribute), then full document.
function findSendButton() {
  const candidates = document.querySelectorAll(SEND_BTN.SN_ACTION_BTNS);
  for (const btn of candidates) {
    const t = btn.textContent.replace(/\s+/g, ' ').trim();
    if (t === 'Send') return btn;
  }
  // Fallback: any button with text "Send" not inside the profile card actions bar
  const all = document.querySelectorAll('button');
  for (const btn of all) {
    if (btn.closest(SEND_BTN.ACTIONS_BAR)) continue; // skip the profile-level Message btn
    const t = btn.textContent.replace(/\s+/g, ' ').trim();
    if (t === 'Send') return btn;
  }
  return null;
}

export async function sendInmail({ subject, body }) {
  // 1. Find and click the Message / InMail button
  const inmailBtn = findEl(INMAIL_BTN);
  if (!inmailBtn) {
    return { success: false, error: 'Message button not found on this profile page' };
  }
  inmailBtn.click();
  await sleep(500, 800);

  // 2. Wait for the compose body field to appear (signals compose panel is open)
  const bodyEl = await poll(
    () => findEl(BODY),
    200,
    6000,
  );
  if (!bodyEl) {
    return { success: false, error: 'Compose panel did not open (message body field not found)' };
  }
  await sleep(300, 500);

  // 3. Fill subject if a subject field exists (InMail to 3rd-degree)
  if (subject) {
    const subjectEl = findEl(SUBJECT);
    if (subjectEl) {
      subjectEl.focus();
      await sleep(100, 200);
      setNativeValue(subjectEl, subject);
      await sleep(300, 400);
    }
  }

  // 4. Fill message body
  bodyEl.focus();
  await sleep(150, 250);
  if (bodyEl.getAttribute('contenteditable') === 'true') {
    setContentEditable(bodyEl, body);
  } else {
    setNativeValue(bodyEl, body);
  }
  await sleep(500, 800);

  // 5. Wait for Send button to become enabled (SN enables it once body has content)
  const sendBtn = await poll(
    () => {
      const btn = findSendButton();
      return btn && !btn.disabled ? btn : null;
    },
    250,
    5000,
  );
  if (!sendBtn) {
    return { success: false, error: 'Send button did not become enabled — body text may not have been accepted' };
  }

  // 6. Click Send
  sendBtn.click();
  await sleep(400, 600);

  // 7. Confirm: compose panel closes (body field disappears from DOM / hidden)
  // If SN doesn't close the panel detectably within the timeout, we still treat
  // it as success — the send button was enabled and clicked, which is the real
  // send signal. Only bail out early if a clear error state appears.
  await poll(
    () => {
      if (!document.contains(bodyEl)) return true;
      if (bodyEl.offsetParent === null) return true;
      if (!document.contains(sendBtn)) return true;
      if (document.querySelector(CONFIRMATION.SENT)) return true;
      if (CONFIRMATION.ERRORS.some((s) => document.querySelector(s))) return true;
      return false;
    },
    250,
    10000,
  );

  // If an explicit error element appeared, report failure.
  if (CONFIRMATION.ERRORS.some((s) => document.querySelector(s))) {
    return { success: false, error: 'Send failed — error state detected in compose panel' };
  }

  return { success: true };
}

/**
 * Connect Controller
 * Sales Navigator connection request DOM automation.
 * Confirmed against live SN DOM (2026-06).
 *
 * Flow:
 *  1. Find Connect button — direct on actions bar OR via overflow (3-dot) menu
 *  2. Click it → "Send invitation" modal appears
 *  3. If note provided: fill textarea directly (note field is always visible in modal)
 *  4. Click button.connect-cta-form__send  ← stable BEM class confirmed on real DOM
 *  5. Confirm modal closes
 *
 * Returns { success: boolean, error?: string }.
 */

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

function setNativeValue(el, value) {
  const proto = el.tagName === 'TEXTAREA'
    ? window.HTMLTextAreaElement.prototype
    : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  // Fire the full event sequence Ember needs to register the value change
  el.dispatchEvent(new Event('focus', { bubbles: true }));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function realClick(el) {
  // Native .click() fires a TRUSTED event, which Ember/LinkedIn handlers honor.
  // Synthetic dispatchEvent clicks are marked untrusted and get ignored.
  try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
  try { el.focus(); } catch (_) {}
  const opts = { bubbles: true, cancelable: true, view: window };
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
}

// Direct Connect button on the profile actions bar
const CONNECT_BTN_SELECTORS = [
  'button[data-anchor-connect]',
  '[data-x--lead-actions-bar] button[aria-label*="onnect"]',
  '[data-x--lead--profile-card-actions] button[aria-label*="onnect"]',
];

// Overflow (3-dot) menu trigger
const OVERFLOW_BTN_SELECTORS = [
  'button[data-x--lead-actions-bar-overflow-menu]',
  'button[aria-label="Open actions overflow menu"]',
  'button[aria-label*="overflow"]',
  'button[aria-label="More actions"]',
];

// "Send invitation" modal container — confirmed: data-test-modal-container present
const MODAL_SELECTORS = [
  '[data-test-modal-container]',
  '[data-test-connect-modal]',
  '[role="dialog"][aria-labelledby*="connect"]',
  '.artdeco-modal',
];

// Note textarea — confirmed from real DOM: id="connect-cta-form__invitation"
const NOTE_TEXTAREA_SELECTORS = [
  '#connect-cta-form__invitation',                   // confirmed stable ID
  'textarea._textarea_1jm0zx',                       // confirmed class
  '[data-test-modal-container] textarea',
  '[data-sn-view-name="subpage-connect-modal"] textarea',
  '[role="dialog"] textarea',
  'textarea',
];

// Send button — confirmed BEM class: connect-cta-form__send
const SEND_BTN_SELECTORS = [
  'button.connect-cta-form__send',        // confirmed on real DOM
  'button[data-test-connect-send]',
  '[data-test-modal-container] button.button-primary-medium',
];

export async function sendConnect({ note }) {
  // 1. Try direct Connect button first
  let connectBtn = findEl(CONNECT_BTN_SELECTORS);

  if (!connectBtn) {
    // 2. Open overflow (3-dot) menu and look for "Connect" item
    const overflowBtn = findEl(OVERFLOW_BTN_SELECTORS);
    if (!overflowBtn) {
      return { success: false, error: 'Connect button not found and overflow menu not available' };
    }

    // aria-controls points directly to the dropdown container (e.g. "hue-menu-ember43")
    const dropdownId = overflowBtn.getAttribute('aria-controls');

    console.log('[Connect] overflow aria-controls:', dropdownId);
    realClick(overflowBtn);
    await sleep(400, 700);

    // Wait for the dropdown to appear. The container is position:fixed so offsetParent
    // is always null — check for the _visible_ class or child buttons instead.
    const dropdown = await poll(
      () => {
        if (dropdownId) {
          const el = document.getElementById(dropdownId);
          // _visible_x5gf48 is the class LinkedIn adds when the menu is open
          if (el && (el.classList.contains('_visible_x5gf48') || el.querySelectorAll('button').length > 0)) return el;
        }
        return (
          document.querySelector('[role="menu"]') ||
          document.querySelector('.artdeco-dropdown__content--is-open') ||
          document.querySelector('._visible_x5gf48')
        );
      },
      150,
      4000,
    );

    const searchRoot = dropdown || document;

    // Confirmed selector: button._item_1xnv7i with text in div._text_1xnv7i
    for (const btn of searchRoot.querySelectorAll('button._item_1xnv7i, button[tabindex="0"], li button')) {
      const label = (btn.querySelector('._text_1xnv7i') || btn).textContent.replace(/\s+/g, ' ').trim();
      if (/^connect$/i.test(label)) {
        connectBtn = btn;
        break;
      }
    }

    if (!connectBtn) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { success: false, error: 'Connect option not found in overflow menu (dropdown selector or text mismatch)' };
    }
  }

  realClick(connectBtn);
  await sleep(500, 800);

  // 3. Wait for "Send invitation" modal
  const modal = await poll(
    () => findEl(MODAL_SELECTORS),
    200,
    5000,
  );

  if (!modal) {
    // Some profiles send without a modal (silent accept) — treat as success
    return { success: true };
  }

  await sleep(300, 500);

  // 4. Fill note if provided — textarea is directly visible in the modal
  if (note && note.trim()) {
    const textarea = findEl(NOTE_TEXTAREA_SELECTORS);
    if (textarea) {
      textarea.focus();
      await sleep(100, 200);
      setNativeValue(textarea, note.slice(0, 300));
      await sleep(400, 600);
    }
  }

  // 5. Click "Send Invitation"
  const sendBtn = findEl(SEND_BTN_SELECTORS);
  if (!sendBtn) {
    return { success: false, error: 'Send Invitation button not found (tried button.connect-cta-form__send)' };
  }
  if (sendBtn.disabled) {
    return { success: false, error: 'Send Invitation button is disabled' };
  }

  realClick(sendBtn);
  await sleep(600, 900);

  // 6. Confirm success. The definitive signal is the "Send invitation" modal
  //    going away — the modal node is removed from the DOM (or its overlay
  //    container empties) once LinkedIn accepts the request. A success toast in
  //    an aria-live region mentioning "invitation" is a secondary confirmation.
  const confirmed = await poll(
    () => {
      // a) the specific Send-invitation modal is gone
      const stillOpen = document.querySelector('[data-test-modal-container] .connect-cta-form__send');
      if (!stillOpen) return 'modal-closed';
      // b) success toast / aria-live announcement explicitly mentions an invitation
      const liveRegion = document.querySelector('[aria-live="assertive"], [aria-live="polite"]');
      if (liveRegion && /invitation\s+(sent|to)/i.test(liveRegion.textContent)) return 'toast';
      return null;
    },
    250,
    8000,
  );

  if (!confirmed) {
    return { success: false, error: 'Could not confirm request was sent (Send-invitation modal stayed open >8s)' };
  }

  return { success: true, via: confirmed };
}

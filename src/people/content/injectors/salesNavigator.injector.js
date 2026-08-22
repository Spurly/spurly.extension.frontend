/**
 * Checkbox injection for SALES NAVIGATOR (linkedin.com/sales/search|lists).
 *
 * Isolated from ./linkedin.injector.js exactly like the scrapers are: neither
 * imports from the other, so the fixes below can't regress regular LinkedIn.
 * ../checkboxInjector.js picks between them per page. Even the CSS class names
 * are namespaced (spurly-sn-*), so the two stylesheets can never collide.
 *
 * Sales Navigator differs from regular LinkedIn in three ways that each broke a
 * naive port of the LinkedIn injector:
 *
 *   1. Its rows carry LinkedIn's OWN selection checkbox (the one driving
 *      "N selected · Save to list") in the same top-left corner our overlay
 *      wants, so we measure it and sit beside it — see placeWrap().
 *   2. Delegated row-level click handlers claim the click before any listener
 *      on our element and preventDefault() it, which cancels a native
 *      checkbox's activation: the box never ticks and no `change` event fires,
 *      so nothing gets staged while LinkedIn's own row selection toggles
 *      instead — see onCaptureClick().
 *   3. Its global stylesheet neutralises bare <input type="checkbox"> (artdeco
 *      hides the input and paints its own box via a sibling label), so an
 *      injected native checkbox renders blank with no tick — we draw our own,
 *      see the CSS and buildBox().
 *
 * Robustness: Sales Navigator is a SPA that lazy-renders rows on scroll and
 * re-renders the whole list on pagination. So we don't rely on a one-time
 * "injected" flag — each pass re-checks that our checkbox and bar are present
 * AND still correctly placed, and we re-scan on mutations, on scroll, and on a
 * short interval while enabled. All operations are idempotent.
 */
import { findProfileCards, extractProfile } from 'explore/gateways/scraper.gateway';
import { isPeopleListPage } from 'explore/gateways/scrapers/pageDetection';
import { getStagedPeople, setStagedPeople } from 'people/gateways/staged-store.gateway';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';

const WRAP_CLASS = 'spurly-sn-checkbox-wrap';
const BOX_CLASS = 'spurly-sn-box';
const BOX_CHECKED_CLASS = 'spurly-sn-box--checked';
const BAR_ID = 'spurly-sn-actions-bar';
const STYLE_ID = 'spurly-sn-checkbox-styles';

// Kept in sync with the .spurly-sn-checkbox-wrap width/height in the CSS, so
// placeWrap() can centre the box before layout has measured it.
const WRAP_SIZE = 26;

const SELECT_ALL_TIP =
  'Selects every profile on this page. Sales Navigator only loads rows as you ' +
  'scroll, so this scrolls through the whole list first and then returns you ' +
  'here — it takes a few seconds.';

// Guard rails for the scroll sweep: never scroll for longer than this, and let
// each step render before reading the rows it produced.
const SWEEP_TIMEOUT_MS = 20000;
const SWEEP_STEP_MS = 260;
const SWEEP_SETTLE_MS = 400;

// Pointer events that precede a click; swallowed so Sales Navigator can't act
// on them (it toggles row selection on mousedown in places).
const SWALLOWED_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];

let isEnabled = false;
let observer = null;
let rescanTimer = null;
let intervalId = null;
let scrollHandler = null;
let captureClickHandler = null;
let captureSwallowHandler = null;
let stagedMap = new Map(); // profileKey(profileUrl) -> profile object
let styleInjected = false;
let isSelectingAll = false; // a scroll sweep is in flight
const wrapProfiles = new WeakMap(); // checkbox wrap element -> profile object

function injectStyles() {
  if (styleInjected || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  // Every declaration is !important: Sales Navigator's global resets for
  // div/span/button/img would otherwise bleed into our markup.
  style.textContent = `
    .${BOX_CLASS} {
      box-sizing: border-box !important;
      position: relative !important;
      display: inline-block !important;
      flex: 0 0 auto !important;
      width: 18px !important;
      height: 18px !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 2px solid rgba(0,0,0,0.6) !important;
      border-radius: 4px !important;
      background: #ffffff !important;
      cursor: pointer !important;
      vertical-align: middle !important;
    }
    .${BOX_CLASS}.${BOX_CHECKED_CLASS} {
      background: #0a66c2 !important;
      border-color: #0a66c2 !important;
    }
    /* The tick: a rotated 'L' border, so it needs no font or image asset. */
    .${BOX_CLASS}.${BOX_CHECKED_CLASS}::after {
      content: "" !important;
      position: absolute !important;
      left: 4px !important;
      top: 0 !important;
      width: 5px !important;
      height: 10px !important;
      box-sizing: border-box !important;
      border: solid #ffffff !important;
      border-width: 0 2px 2px 0 !important;
      transform: rotate(45deg) !important;
    }
    .${WRAP_CLASS} {
      position: absolute !important;
      top: 10px;
      left: 10px;
      z-index: 2147483000 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 26px !important;
      height: 26px !important;
      margin: 0 !important;
      padding: 0 !important;
      background: rgba(255,255,255,0.96) !important;
      border-radius: 6px !important;
      box-shadow: 0 1px 4px rgba(0,0,0,0.22) !important;
      pointer-events: auto !important;
      cursor: pointer !important;
    }
    .${WRAP_CLASS}:focus-visible {
      outline: 2px solid #0a66c2 !important;
      outline-offset: 1px !important;
    }

    /* Actions bar, injected above the results as its own separate card. */
    #${BAR_ID} {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 12px !important;
      /* A flex-row or grid parent would otherwise squash the bar in beside the
         results instead of stacking it above them. */
      flex: 0 0 100% !important;
      grid-column: 1 / -1 !important;
      width: 100% !important;
      max-width: 100% !important;
      min-height: 56px !important;
      float: none !important;
      position: static !important;
      margin: 0 0 8px 0 !important;
      padding: 10px 16px !important;
      background: #ffffff !important;
      border: 1px solid rgba(0,0,0,0.12) !important;
      border-radius: 10px !important;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08) !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      font-size: 14px !important;
      line-height: 1.4 !important;
      color: #1d2226 !important;
      box-sizing: border-box !important;
      text-align: left !important;
      vertical-align: baseline !important;
    }
    #${BAR_ID} * {
      box-sizing: border-box !important;
      font-family: inherit !important;
      vertical-align: middle !important;
    }
    #${BAR_ID} .spurly-sn-bar-left {
      display: flex !important;
      align-items: center !important;
      gap: 14px !important;
      min-width: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      flex-wrap: wrap !important;
    }
    #${BAR_ID} .spurly-sn-bar-logo {
      display: block !important;
      /* Matches the Push button's height so the two ends of the bar read as
         one row rather than a small mark floating beside taller controls. */
      height: 36px !important;
      width: auto !important;
      max-width: none !important;
      object-fit: contain !important;
      align-self: center !important;
      flex: 0 0 auto !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    /* Separates the brand mark from the controls it isn't part of. */
    #${BAR_ID} .spurly-sn-bar-divider {
      flex: 0 0 auto !important;
      width: 1px !important;
      height: 24px !important;
      margin: 0 !important;
      padding: 0 !important;
      background: rgba(0,0,0,0.12) !important;
    }
    #${BAR_ID} .spurly-sn-bar-selectall {
      position: relative !important;
      display: inline-flex !important;
      align-items: center !important;
      gap: 8px !important;
      margin: 0 !important;
      padding: 0 !important;
      font-size: 14px !important;
      font-weight: 400 !important;
      line-height: 18px !important;
      color: #1d2226 !important;
      cursor: pointer !important;
      user-select: none !important;
    }
    /* Hover hint explaining that only loaded rows can be selected. */
    #${BAR_ID} .spurly-sn-bar-selectall::after {
      content: attr(data-tip) !important;
      position: absolute !important;
      top: calc(100% + 8px) !important;
      left: 0 !important;
      z-index: 2147483001 !important;
      width: max-content !important;
      max-width: 320px !important;
      padding: 9px 11px !important;
      border-radius: 8px !important;
      background: #1d2226 !important;
      color: #ffffff !important;
      font-size: 12px !important;
      font-weight: 400 !important;
      line-height: 1.45 !important;
      text-align: left !important;
      white-space: normal !important;
      box-shadow: 0 4px 14px rgba(0,0,0,0.28) !important;
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
      transition: opacity 120ms ease !important;
    }
    #${BAR_ID} .spurly-sn-bar-selectall:hover::after,
    #${BAR_ID} .spurly-sn-bar-selectall:focus-visible::after {
      opacity: 1 !important;
      visibility: visible !important;
    }
    #${BAR_ID} .spurly-sn-bar-count {
      font-size: 14px !important;
      line-height: 18px !important;
      color: rgba(0,0,0,0.6) !important;
      white-space: nowrap !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    #${BAR_ID} .spurly-sn-bar-clear {
      font-size: 14px !important;
      font-weight: 400 !important;
      line-height: 18px !important;
      color: rgba(0,0,0,0.6) !important;
      background: transparent !important;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      cursor: pointer !important;
      margin: 0 !important;
      padding: 0 !important;
      min-height: 0 !important;
      height: auto !important;
    }
    #${BAR_ID} .spurly-sn-bar-clear:hover {
      color: #1d2226 !important;
      text-decoration: underline !important;
    }
    #${BAR_ID} .spurly-sn-bar-push {
      flex: 0 0 auto !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 6px !important;
      height: 36px !important;
      min-height: 36px !important;
      margin: 0 !important;
      padding: 0 18px !important;
      border: 0 !important;
      border-radius: 8px !important;
      background: #0a66c2 !important;
      color: #ffffff !important;
      font-size: 14px !important;
      font-weight: 600 !important;
      line-height: 36px !important;
      cursor: pointer !important;
      white-space: nowrap !important;
    }
    #${BAR_ID} .spurly-sn-bar-push:hover { background: #0958a8 !important; }
    #${BAR_ID} .spurly-sn-bar-push:disabled { opacity: 0.5 !important; cursor: not-allowed !important; }
  `;
  document.head.appendChild(style);
  styleInjected = true;
}

/**
 * Key a profile by its URL, ignoring the parts Sales Navigator varies between
 * renders (tracking query string, fragment, trailing slash, case). Without
 * this, a person staged from one render can fail to match the URL read back
 * from the next — the row would stage correctly but show as unchecked.
 * Only the key is normalized; the stored profile keeps its original URL.
 */
function profileKey(url) {
  if (!url) return '';
  return String(url).split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
}

function safeExtract(card) {
  try {
    return extractProfile(card);
  } catch (_) {
    return null;
  }
}

function persistStaged() {
  setStagedPeople(Array.from(stagedMap.values())).catch((err) => {
    console.error('[Spurly] Failed to persist staged selection:', err);
  });
}

/* ---------- self-drawn checkbox ---------- */

function buildBox(checked, label) {
  const box = document.createElement('span');
  box.className = checked ? `${BOX_CLASS} ${BOX_CHECKED_CLASS}` : BOX_CLASS;
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', checked ? 'true' : 'false');
  if (label) box.setAttribute('aria-label', label);
  return box;
}

function setBoxChecked(box, checked) {
  if (!box) return;
  box.classList.toggle(BOX_CHECKED_CLASS, checked);
  box.setAttribute('aria-checked', checked ? 'true' : 'false');
}

function isBoxChecked(box) {
  return !!box && box.classList.contains(BOX_CHECKED_CLASS);
}

function buildCheckbox(profile) {
  const wrap = document.createElement('div');
  wrap.className = WRAP_CLASS;
  wrap.tabIndex = 0;
  wrap.appendChild(
    buildBox(
      stagedMap.has(profileKey(profile.profileUrl)),
      `Select ${profile.name || 'profile'} for Spurly`,
    ),
  );
  // Keyboard parity with a real checkbox. Clicks are handled centrally in
  // onCaptureClick — a listener here would never run, see there for why.
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    toggleWrap(wrap);
  });
  wrapProfiles.set(wrap, profile);
  return wrap;
}

/** Toggle one row checkbox + the staged selection it represents. */
function toggleWrap(wrap) {
  const box = wrap.querySelector(`.${BOX_CLASS}`);
  const profile = wrapProfiles.get(wrap);
  if (!box || !profile) return;
  const checked = !isBoxChecked(box);
  setBoxChecked(box, checked);
  if (checked) stagedMap.set(profileKey(profile.profileUrl), profile);
  else stagedMap.delete(profileKey(profile.profileUrl));
  persistStaged();
  updateBar();
}

/**
 * Click handling at window capture — the very first point in the dispatch,
 * before Sales Navigator's delegated document/container handlers. Stopping the
 * event here means LinkedIn never sees it, so it can neither cancel it nor
 * toggle its own row selection. That also means our own listeners further down
 * never run, which is why the toggle happens here.
 */
function onCaptureClick(e) {
  const wrap = e.target?.closest?.(`.${WRAP_CLASS}`);
  if (!wrap) return;
  e.stopPropagation();
  e.preventDefault();
  // Clicking the wrap's padding (rather than the box itself) toggles too.
  toggleWrap(wrap);
}

function onCaptureSwallow(e) {
  if (e.target?.closest?.(`.${WRAP_CLASS}`)) e.stopPropagation();
}

/* ---------- injection ---------- */

/** Lead cards on the current page, via the Sales Navigator card scraper. */
function findCards() {
  try {
    return findProfileCards();
  } catch (err) {
    console.error('[Spurly] findProfileCards failed:', err);
    return [];
  }
}

function ensurePositioned(card) {
  if (window.getComputedStyle(card).position === 'static') {
    card.style.position = 'relative';
  }
}

/**
 * LinkedIn's own row checkbox — the one driving "N selected · Save to list".
 * Sales Navigator puts it in the same top-left corner our overlay defaults to.
 */
function findNativeCheckbox(card) {
  for (const input of card.querySelectorAll('input[type="checkbox"]')) {
    if (!input.closest(`.${WRAP_CLASS}`)) return input;
  }
  return null;
}

// The lead's photo, most specific selector first. The size floor filters out
// the small mutual-connection avatars further down the card.
const AVATAR_SELECTORS = [
  'img[data-anonymize="person-photo"]',
  '.artdeco-entity-lockup__image img',
  'img.presence-entity__image',
  'img',
];

function findAvatar(card) {
  for (const selector of AVATAR_SELECTORS) {
    for (const img of card.querySelectorAll(selector)) {
      if (img.closest(`.${WRAP_CLASS}`)) continue;
      const rect = img.getBoundingClientRect();
      if (rect.width >= 32 && rect.height >= 32) return img;
    }
  }
  return null;
}

/**
 * Park the overlay in the empty gutter *below* the lead's photo, centred on it:
 * clear of the photo itself and clear of LinkedIn's own row checkbox above it,
 * so nothing of theirs is covered and it's never ambiguous which box a click
 * lands on. Absolute positioning (rather than inserting into their flex row)
 * keeps LinkedIn's own layout untouched.
 */
function placeWrap(card, wrap) {
  const cardRect = card.getBoundingClientRect();
  if (!cardRect.width) return; // not laid out yet — the next scan retries
  const size = wrap.offsetWidth || WRAP_SIZE;

  const avatar = findAvatar(card);
  if (avatar) {
    const avatarRect = avatar.getBoundingClientRect();
    wrap.style.left = `${Math.round(avatarRect.left - cardRect.left + (avatarRect.width - size) / 2)}px`;
    wrap.style.top = `${Math.round(avatarRect.bottom - cardRect.top) + 8}px`;
    return;
  }

  // No photo found — fall back to sitting beside LinkedIn's own checkbox.
  const native = findNativeCheckbox(card);
  if (!native) return; // neither — keep the CSS default corner
  const nativeRect = native.getBoundingClientRect();
  if (!nativeRect.width || !nativeRect.height) return;
  wrap.style.left = `${Math.round(nativeRect.right - cardRect.left) + 10}px`;
  wrap.style.top = `${Math.round(nativeRect.top - cardRect.top) - 4}px`;
}

function ensureCheckbox(card) {
  const profile = safeExtract(card);
  // Require both a URL and a name: a card can carry a stray /in/ link from a
  // mutual-connection avatar, and staging that under a blank name would push
  // the wrong person.
  if (!profile || !profile.profileUrl || !profile.name) return;

  const existing = card.querySelector(`:scope > .${WRAP_CLASS}`);
  if (existing) {
    // Keep the tick in sync (e.g. after a push cleared staging), and re-point
    // the wrap at the profile currently rendered in this card — the list is
    // virtualized, so a reused row can hold a different person now.
    wrapProfiles.set(existing, profile);
    setBoxChecked(
      existing.querySelector(`.${BOX_CLASS}`),
      stagedMap.has(profileKey(profile.profileUrl)),
    );
    // Re-anchor to the photo: the card resizes as it renders (avatar loads,
    // "Show more" expands), which would otherwise leave the box stranded. Only
    // inline styles change here, and the observer watches childList — no loop.
    placeWrap(card, existing);
    return;
  }

  ensurePositioned(card);
  const wrap = buildCheckbox(profile);
  card.appendChild(wrap);
  placeWrap(card, wrap);
}

function scanAndInject() {
  if (!isEnabled) return;
  if (!isPeopleListPage()) {
    // Not a lead-list page (e.g. Sales Nav home) — anything injected before an
    // in-page navigation is now attached to unrelated content, so clean it up.
    removeAllCheckboxes();
    removeBar();
    return;
  }

  const cards = findCards();
  for (const card of cards) ensureCheckbox(card);

  if (cards.length === 0) {
    removeBar();
    return;
  }
  ensureBar(cards);
  updateBar();
}

/* ---------- actions bar ---------- */

/** All capturable profiles currently rendered on the page (name + URL). */
function getPageProfiles() {
  const out = [];
  for (const card of findCards()) {
    const p = safeExtract(card);
    if (p && p.profileUrl && p.name) out.push(p);
  }
  return out;
}

function allVisibleSelected(profiles) {
  return profiles.length > 0 && profiles.every((p) => stagedMap.has(profileKey(p.profileUrl)));
}

/** Select all (or deselect all) lead cards currently rendered on the page. */
function selectAllVisible() {
  const profiles = getPageProfiles();
  if (allVisibleSelected(profiles)) {
    for (const p of profiles) stagedMap.delete(profileKey(p.profileUrl));
  } else {
    for (const p of profiles) stagedMap.set(profileKey(p.profileUrl), p);
  }
  persistStaged();
  refreshUi();
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The element that actually scrolls the results — Sales Navigator sometimes
 * scrolls an inner container rather than the window.
 */
function findScrollContainer(el) {
  let node = el?.parentElement;
  while (node && node !== document.body) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      node.scrollHeight > node.clientHeight + 8
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

/**
 * Select every profile on the page, including rows Sales Navigator hasn't
 * rendered yet: scroll the list to the bottom, then return to where the user
 * was. Profiles are harvested after every step rather than only at the end, so
 * this holds up even when Sales Navigator unmounts rows that scroll back out of
 * view. Clicking again while everything is selected just deselects — no sweep.
 */
async function selectAllWithSweep() {
  if (isSelectingAll) return;
  if (allVisibleSelected(getPageProfiles())) {
    selectAllVisible(); // deselect; nothing to load
    return;
  }

  isSelectingAll = true;
  updateBar();
  try {
    const container = findScrollContainer(findResultsList(findCards()));
    const startTop = container.scrollTop;
    const collected = new Map();
    const collect = () => {
      for (const p of getPageProfiles()) collected.set(profileKey(p.profileUrl), p);
    };

    collect();
    const deadline = Date.now() + SWEEP_TIMEOUT_MS;
    let settled = 0;
    while (Date.now() < deadline) {
      const before = container.scrollTop;
      container.scrollTop = before + Math.max(container.clientHeight * 0.85, 400);
      await delay(SWEEP_STEP_MS);
      collect();

      const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 8;
      const stuck = container.scrollTop <= before + 1; // not the scrolling element after all
      if (!atBottom && !stuck) {
        settled = 0;
        continue;
      }
      // Give the last batch time to render, then confirm it produced nothing
      // new before calling the list done.
      await delay(SWEEP_SETTLE_MS);
      collect();
      if (++settled >= 2) break;
    }

    container.scrollTop = startTop;
    await delay(150);
    collect();

    for (const [key, profile] of collected) stagedMap.set(key, profile);
    persistStaged();
  } catch (err) {
    console.error('[Spurly] Select all sweep failed:', err);
  } finally {
    isSelectingAll = false;
    refreshUi();
  }
}

/** Clear the entire staged selection (across all pages). */
function clearAllStaged() {
  stagedMap.clear();
  persistStaged();
  refreshUi();
}

/** The results list, so the bar can be inserted right above it. Anchored to an
 *  actual lead card so we can't mistake some other list for the results. */
function findResultsList(cards) {
  const firstCard = cards[0];
  if (!firstCard) return null;
  return firstCard.closest('ul') || firstCard.parentElement;
}

/**
 * Walk up from the results list to the ancestor that actually renders the
 * white/bordered "card" look around the results. We insert the bar *before*
 * that element so it reads as its own separate card instead of being visually
 * fused inside LinkedIn's (which happens if we insert only one level up, since
 * several plain unstyled wrapper divs sit in between).
 */
function findCardContainer(list) {
  let el = list.parentElement;
  let last = el;
  for (let i = 0; i < 8 && el && el !== document.body; i++) {
    const cs = window.getComputedStyle(el);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0;
    const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
    const hasBg =
      cs.backgroundColor &&
      cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
      cs.backgroundColor !== 'transparent';
    if (hasBorder || hasShadow || hasBg) return el;
    last = el;
    el = el.parentElement;
  }
  return last;
}

function buildBar() {
  const bar = document.createElement('div');
  bar.id = BAR_ID;
  bar.innerHTML = `
    <div class="spurly-sn-bar-left">
      <img class="spurly-sn-bar-logo" src="${chrome.runtime.getURL('public/images/Spurly.png')}" alt="Spurly" />
      <span class="spurly-sn-bar-divider" aria-hidden="true"></span>
      <span class="spurly-sn-bar-selectall" role="button" tabindex="0" data-tip="${SELECT_ALL_TIP}">
        <span class="${BOX_CLASS}" role="checkbox" aria-checked="false"></span>
        <span>Select all</span>
      </span>
      <span class="spurly-sn-bar-count">0 profiles selected</span>
      <button class="spurly-sn-bar-clear" type="button">Clear selection</button>
    </div>
    <button class="spurly-sn-bar-push" type="button">Push to Spurly</button>
  `;
  const selectAll = bar.querySelector('.spurly-sn-bar-selectall');
  selectAll.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    selectAllWithSweep();
  });
  selectAll.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    selectAllWithSweep();
  });
  bar.querySelector('.spurly-sn-bar-clear').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    clearAllStaged();
  });
  bar.querySelector('.spurly-sn-bar-push').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    pushViaBar();
  });
  return bar;
}

/**
 * Is the existing bar still where it belongs? On pagination Sales Navigator
 * renders the next page into a fresh container and leaves the old one behind
 * (hidden or emptied). The bar goes with it: still in the document — so a bare
 * "does it exist?" check sees it and skips re-injecting — but no longer above
 * any results, which is why the bar used to vanish on page 2 until the toggle
 * was flipped off and on.
 */
function isBarWellPlaced(bar, host, list) {
  if (bar.parentElement !== host) return false;
  if (bar.offsetParent === null) return false; // inside a hidden container
  // Must still sit above the results it controls.
  return !!(bar.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function ensureBar(cards) {
  if (!isEnabled) return;
  const list = findResultsList(cards);
  if (!list || !list.parentElement) return;

  const container = findCardContainer(list);
  const host = container.parentElement || list.parentElement;
  const anchor = container.parentElement ? container : list;

  const existing = document.getElementById(BAR_ID);
  if (existing) {
    if (isBarWellPlaced(existing, host, list)) return;
    existing.remove(); // stale — left behind in the previous page's container
  }
  host.insertBefore(buildBar(), anchor);
}

function removeBar() {
  const bar = document.getElementById(BAR_ID);
  if (bar) bar.remove();
}

function updateBar() {
  const bar = document.getElementById(BAR_ID);
  if (!bar) return;
  const count = stagedMap.size;

  // IMPORTANT: only write when the value actually changed. Writing textContent
  // replaces a text node, which our own MutationObserver would see as a DOM
  // change and reschedule a scan → updateBar → mutation → infinite loop. The
  // equality guards keep the DOM (and the observer) quiet when nothing changed.
  const countEl = bar.querySelector('.spurly-sn-bar-count');
  const countText = isSelectingAll
    ? 'Loading every profile on this page…'
    : `${count} profile${count === 1 ? '' : 's'} selected`;
  if (countEl && countEl.textContent !== countText) countEl.textContent = countText;

  const box = bar.querySelector(`.spurly-sn-bar-selectall .${BOX_CLASS}`);
  const wantChecked = allVisibleSelected(getPageProfiles());
  if (box && isBoxChecked(box) !== wantChecked) setBoxChecked(box, wantChecked);

  const pushBtn = bar.querySelector('.spurly-sn-bar-push');
  if (pushBtn && pushBtn.dataset.busy !== '1') {
    const pushText = count > 0 ? `Push ${count} to Spurly` : 'Push to Spurly';
    if (pushBtn.textContent !== pushText) pushBtn.textContent = pushText;
    // Blocked mid-sweep: the selection isn't complete yet.
    const blocked = count === 0 || isSelectingAll;
    if (pushBtn.disabled !== blocked) pushBtn.disabled = blocked;
  }
}

/** Push via the background worker (extension origin → passes backend CORS). */
function pushViaBar() {
  const bar = document.getElementById(BAR_ID);
  const pushBtn = bar?.querySelector('.spurly-sn-bar-push');
  if (!pushBtn || pushBtn.dataset.busy === '1') return;
  pushBtn.dataset.busy = '1';
  pushBtn.disabled = true;
  pushBtn.textContent = 'Pushing…';

  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.PUSH_STAGED }, (resp) => {
    const btn = document.getElementById(BAR_ID)?.querySelector('.spurly-sn-bar-push');
    if (chrome.runtime.lastError || !resp) {
      if (btn) {
        btn.textContent = 'Push failed — retry';
        btn.dataset.busy = '';
        btn.disabled = false;
      }
      return;
    }
    if (resp.success) {
      // Background cleared staged storage → the router hands us the new list,
      // which unticks the page boxes and refreshes the bar. Confirm first.
      if (btn) {
        btn.textContent = `Pushed ${resp.saved} ✓`;
        btn.dataset.busy = '';
      }
      setTimeout(() => updateBar(), 1600);
    } else if (btn) {
      btn.textContent = resp.error || 'Push failed';
      btn.dataset.busy = '';
      btn.disabled = false;
      setTimeout(() => updateBar(), 2600);
    }
  });
}

/** Re-sync every checkbox on the page against the current stagedMap. */
function syncCheckboxStates() {
  document.querySelectorAll(`.${WRAP_CLASS}`).forEach((wrap) => {
    const card = wrap.parentElement;
    if (!card) return;
    const profile = safeExtract(card);
    if (!profile?.profileUrl) return;
    setBoxChecked(
      wrap.querySelector(`.${BOX_CLASS}`),
      stagedMap.has(profileKey(profile.profileUrl)),
    );
  });
}

function refreshUi() {
  syncCheckboxStates();
  updateBar();
}

function scheduleRescan() {
  if (rescanTimer) clearTimeout(rescanTimer);
  rescanTimer = setTimeout(() => {
    rescanTimer = null;
    scanAndInject();
  }, 250);
}

function removeAllCheckboxes() {
  document.querySelectorAll(`.${WRAP_CLASS}`).forEach((el) => el.remove());
}

/* ---------- lifecycle (driven by ../checkboxInjector.js) ---------- */

export async function enable() {
  if (isEnabled) return; // idempotent
  isEnabled = true;
  injectStyles();
  const staged = await getStagedPeople();
  stagedMap = new Map(staged.map((p) => [profileKey(p.profileUrl), p]));

  // Own clicks on our checkboxes before Sales Navigator's handlers see them.
  captureClickHandler = onCaptureClick;
  captureSwallowHandler = onCaptureSwallow;
  window.addEventListener('click', captureClickHandler, true);
  for (const type of SWALLOWED_EVENTS) {
    window.addEventListener(type, captureSwallowHandler, true);
  }

  scanAndInject();

  // 1) React to DOM changes (new rows, pagination re-render).
  observer = new MutationObserver(() => scheduleRescan());
  observer.observe(document.body, { childList: true, subtree: true });

  // 2) Rows are lazy-rendered on scroll — rescan then too.
  scrollHandler = () => scheduleRescan();
  window.addEventListener('scroll', scrollHandler, { passive: true, capture: true });

  // 3) Safety net for anything the above miss (virtualized re-use, etc.).
  intervalId = setInterval(scanAndInject, 1500);
}

export function disable() {
  if (!isEnabled) return; // idempotent
  isEnabled = false;
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (scrollHandler) {
    window.removeEventListener('scroll', scrollHandler, { capture: true });
    scrollHandler = null;
  }
  if (captureClickHandler) {
    window.removeEventListener('click', captureClickHandler, true);
    captureClickHandler = null;
  }
  if (captureSwallowHandler) {
    for (const type of SWALLOWED_EVENTS) {
      window.removeEventListener(type, captureSwallowHandler, true);
    }
    captureSwallowHandler = null;
  }
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  if (rescanTimer) {
    clearTimeout(rescanTimer);
    rescanTimer = null;
  }
  removeAllCheckboxes();
  removeBar();
  // Selection persists across toggle-off/on (matches "saved while navigating").
}

/**
 * The staged selection changed elsewhere (another tab, or a push that cleared
 * it). Called by the router, which owns the storage subscription.
 * @param {Array<Object>} staged
 */
export function onStagedChanged(staged) {
  stagedMap = new Map(staged.map((p) => [profileKey(p.profileUrl), p]));
  if (isEnabled) refreshUi();
}

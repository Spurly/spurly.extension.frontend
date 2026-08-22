/**
 * Checkbox injection for REGULAR LinkedIn (people search, connections, company
 * people tab) — never Sales Navigator.
 *
 * Isolated from ../injectors/salesNavigator.injector.js exactly like the
 * scrapers are: the two surfaces render differently and fight back differently,
 * so neither imports from the other and a fix for one can't regress the other.
 * ../checkboxInjector.js picks between them per page. Everything below is the
 * behavior that has been running on LinkedIn unchanged.
 *
 * When the panel's "LinkedIn" toggle is ON, every person result row on the
 * page gets a checkbox:
 *   - Capturable rows (a real /in/ profile link) get an active checkbox that
 *     stages the profile (name, title, company, location, degree) for push.
 *   - Anonymized rows ("LinkedIn Member" with no profile link — LinkedIn hides
 *     these once you hit the monthly search limit) get a DISABLED checkbox with
 *     a tooltip, so coverage matches lemlist and the user can see WHY a row
 *     can't be captured, rather than the checkbox silently missing.
 *
 * Robustness: LinkedIn is a SPA that lazy-renders rows on scroll, re-renders
 * the list on pagination, and reuses/replaces DOM nodes. So we don't rely on a
 * one-time "injected" flag — we check for our checkbox element on each pass and
 * re-inject if it's gone, and we re-scan on mutations, on scroll, and on a
 * short interval while enabled. All operations are idempotent.
 */
import { findProfileCards, extractProfile } from 'explore/gateways/scraper.gateway';
import { isConnectionsPage, isPeopleListPage } from 'explore/gateways/scrapers/pageDetection';
import { getStagedPeople, setStagedPeople } from 'people/gateways/staged-store.gateway';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';

const WRAP_CLASS = 'spurly-checkbox-wrap';
const WRAP_DISABLED_CLASS = 'spurly-checkbox-wrap--disabled';
const BAR_ID = 'spurly-actions-bar';

// Guard rails for the connections-page scroll sweep (see selectAllWithSweep).
// SWEEP_IDLE_MS is the one that decides when the list is finished: we stop
// after this long with no new profile, NOT after a fixed number of quiet
// rounds — LinkedIn's next-batch fetch regularly takes a second or three, and
// a short patience ends the sweep in the middle of a big list. The timeout is
// only a backstop against a loop that never settles.
const SWEEP_STEP_MS = 250;
const SWEEP_SETTLE_MS = 600;
const SWEEP_IDLE_MS = 10000;
const SWEEP_TIMEOUT_MS = 600000;
const SWEEP_MAX_PROFILES = 5000;

let isEnabled = false;
let observer = null;
let rescanTimer = null;
let intervalId = null;
let scrollHandler = null;
let stagedMap = new Map(); // profileUrl -> profile object
let styleInjected = false;
let isSelectingAll = false; // a scroll sweep is in flight
let sweepCancelled = false; // "Stop loading" pressed mid-sweep
let sweepFound = 0; // profiles collected so far, for the progress label
let sweepTotal = 0; // list size LinkedIn advertises ("684 connections"), 0 if unknown
let sweptUrls = new Set(); // urls the last sweep staged, so unticking can undo it

function injectStyles() {
  if (styleInjected || document.getElementById('spurly-checkbox-styles')) return;
  const style = document.createElement('style');
  style.id = 'spurly-checkbox-styles';
  style.textContent = `
    .${WRAP_CLASS} {
      position: absolute;
      top: 10px;
      left: 10px;
      z-index: 2147483000;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      background: #ffffff;
      border-radius: 5px;
      box-shadow: 0 1px 5px rgba(0,0,0,0.28);
      pointer-events: auto;
    }
    .${WRAP_CLASS} input[type="checkbox"] {
      width: 16px;
      height: 16px;
      margin: 0;
      cursor: pointer;
      accent-color: #0a66c2;
    }
    .${WRAP_DISABLED_CLASS} {
      opacity: 0.55;
      box-shadow: 0 1px 4px rgba(0,0,0,0.18);
    }
    .${WRAP_DISABLED_CLASS} input[type="checkbox"] {
      cursor: not-allowed;
    }

    /* lemlist-style actions bar injected above the results, as its own
       separate card (not fused to LinkedIn's results container) */
    #${BAR_ID} {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 0 0 16px 0;
      padding: 14px 16px;
      background: #ffffff;
      border: 1px solid rgba(0,0,0,0.12);
      border-radius: 10px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #1d2226;
      box-sizing: border-box;
    }
    #${BAR_ID} .spurly-bar-left {
      display: flex;
      align-items: center;
      gap: 16px;
      min-width: 0;
      flex-wrap: wrap;
    }
    #${BAR_ID} .spurly-bar-logo {
      display: block;
      height: 36px;
      width: auto;
      object-fit: contain;
      flex: 0 0 auto;
    }
    #${BAR_ID} .spurly-bar-selectall {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      cursor: pointer;
      user-select: none;
    }
    #${BAR_ID} .spurly-bar-selectall input {
      width: 16px;
      height: 16px;
      margin: 0;
      cursor: pointer;
      accent-color: #0a66c2;
    }
    #${BAR_ID} .spurly-bar-count {
      font-size: 14px;
      color: rgba(0,0,0,0.6);
      white-space: nowrap;
    }
    #${BAR_ID} .spurly-bar-clear {
      font-size: 14px;
      color: rgba(0,0,0,0.6);
      background: transparent;
      border: 0;
      cursor: pointer;
      padding: 0;
    }
    #${BAR_ID} .spurly-bar-clear:hover { color: #1d2226; text-decoration: underline; }
    #${BAR_ID} .spurly-bar-push {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 36px;
      padding: 0 18px;
      box-sizing: border-box;
      border: 0;
      border-radius: 8px;
      background: #0a66c2;
      color: #ffffff;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    #${BAR_ID} .spurly-bar-push:hover { background: #0958a8; }
    #${BAR_ID} .spurly-bar-push:disabled { opacity: 0.5; cursor: not-allowed; }
  `;
  document.head.appendChild(style);
  styleInjected = true;
}

function ensurePositioned(el) {
  const computed = window.getComputedStyle(el);
  if (computed.position === 'static') {
    el.style.position = 'relative';
  }
}

/**
 * The element our absolutely-positioned checkbox can actually anchor to.
 *
 * On the connections page LinkedIn wraps each row in an element that generates
 * no box of its own (`display: contents`). `position: relative` on such an
 * element does nothing, so every row's checkbox falls through to the nearest
 * positioned ancestor — the shared list container — and they all stack on top
 * of each other at its top-left corner: one visible checkbox for the whole
 * list. An element with no box has no client rects, which is what we test for;
 * in that case we anchor to its first child that does render.
 */
function positionAnchor(card) {
  if (card.getClientRects().length > 0) return card;
  for (const child of card.children) {
    if (child.getClientRects().length > 0) return child;
  }
  return card;
}

/**
 * Extract a card, tagging where it came from.
 *
 * Rows scraped off the user's own connections page are not leads — they're the
 * user's existing network — and they get stored in a separate collection
 * (see spurly.backend/src/features/connections). The page is the only evidence
 * of that, and it's gone by the time the background worker pushes, so the
 * marker is stamped on at extraction time and read again in handlePushStaged.
 *
 * `_capturedFrom` is prefixed like the other client-side transient keys
 * (`_origin`, `_captureStatus`) because the backend strips underscore-prefixed
 * fields rather than persisting them verbatim.
 *
 * This is the single funnel for every extraction in this injector — the
 * checkbox path, the select-all path and the scroll sweep all come through
 * here — so tagging here can't miss a route.
 */
function safeExtract(card) {
  try {
    const profile = extractProfile(card);
    if (!profile) return null;
    return isConnectionsPage() ? { ...profile, _capturedFrom: 'connections-page' } : profile;
  } catch (_) {
    return null;
  }
}

function persistStaged() {
  setStagedPeople(Array.from(stagedMap.values())).catch((err) => {
    console.error('[Spurly] Failed to persist staged selection:', err);
  });
}

function buildActiveCheckbox(profile) {
  const wrap = document.createElement('div');
  wrap.className = WRAP_CLASS;
  // Remember which profile this checkbox belongs to, so re-syncing its state
  // never has to re-extract (and never depends on where the wrap was attached).
  wrap.dataset.spurlyUrl = profile.profileUrl;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = stagedMap.has(profile.profileUrl);
  input.setAttribute('aria-label', `Select ${profile.name || 'profile'} for Spurly`);
  // Prevent the click from bubbling into the card's wrapper link (LinkedIn
  // cards are largely one big <a>), which would navigate away.
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('change', (e) => {
    e.stopPropagation();
    if (input.checked) stagedMap.set(profile.profileUrl, profile);
    else stagedMap.delete(profile.profileUrl);
    persistStaged();
  });
  wrap.appendChild(input);
  return wrap;
}

function buildDisabledCheckbox() {
  const wrap = document.createElement('div');
  wrap.className = `${WRAP_CLASS} ${WRAP_DISABLED_CLASS}`;
  wrap.title =
    "LinkedIn is hiding this profile (monthly search limit reached), so it has no profile link and can't be captured. It becomes capturable once LinkedIn shows the name/link again.";
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.disabled = true;
  input.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
  });
  wrap.appendChild(input);
  return wrap;
}

/** Capturable rows: a real /in/ profile link. Reuses the shared card scraper
 *  (works for both LinkedIn search and Sales Navigator). */
function findCapturableCards() {
  try {
    return findProfileCards();
  } catch (err) {
    console.error('[Spurly] findProfileCards failed:', err);
    return [];
  }
}

/** Anonymized "LinkedIn Member" rows: leaf result rows with an avatar but no
 *  /in/ link. LinkedIn-search only (Sales Nav doesn't anonymize this way). */
function findAnonymizedCards() {
  const rows = Array.from(
    document.querySelectorAll('li[role="listitem"], div[role="listitem"]'),
  );
  return rows.filter((el) => {
    if (el.querySelector('[role="listitem"]')) return false; // not a leaf row
    if (el.querySelector('a[href*="/in/"]')) return false; // capturable, handled above
    if (el.querySelector(`.${WRAP_CLASS}`)) return false; // already has our checkbox
    const hasAvatar = !!el.querySelector('img');
    const isAnon = /LinkedIn Member/i.test(el.textContent || '');
    return hasAvatar && isAnon;
  });
}

function ensureActiveCheckbox(card) {
  // Descendant query, not `:scope >`: the checkbox may sit on a child of the
  // card when the card itself renders no box (see positionAnchor). Cards are
  // leaf rows, so this can never match another row's checkbox.
  const existing = card.querySelector(`.${WRAP_CLASS}`);
  const profile = safeExtract(card);
  // Require both a URL and a name. Anonymized cards sometimes still contain a
  // stray /in/ link from a mutual-connection avatar; without the name guard we
  // could stage that mutual connection's URL under a blank name. No name ⇒ not
  // a capturable primary profile, so skip (it'll fall to the disabled branch if
  // it's a genuine "LinkedIn Member" row).
  if (!profile || !profile.profileUrl || !profile.name) return;

  if (existing) {
    // Keep the checked state in sync (e.g. after a push cleared staging).
    if (!existing.classList.contains(WRAP_DISABLED_CLASS)) {
      const input = existing.querySelector('input[type="checkbox"]');
      if (input) input.checked = stagedMap.has(profile.profileUrl);
    }
    return;
  }
  const anchor = positionAnchor(card);
  ensurePositioned(anchor);
  anchor.appendChild(buildActiveCheckbox(profile));
}

function ensureDisabledCheckbox(card) {
  if (card.querySelector(`.${WRAP_CLASS}`)) return;
  const anchor = positionAnchor(card);
  ensurePositioned(anchor);
  anchor.appendChild(buildDisabledCheckbox());
}

function scanAndInject() {
  if (!isEnabled) return;
  if (!isPeopleListPage()) {
    // Not a page with a real person-card list (e.g. the home feed) — a stray
    // bar/checkbox injected earlier (before an in-page SPA navigation) is now
    // attached to unrelated content, so clean it up rather than leaving it.
    removeAllCheckboxes();
    removeBar();
    return;
  }
  const capturable = findCapturableCards();
  const anonymized = findAnonymizedCards();
  for (const card of capturable) ensureActiveCheckbox(card);
  for (const card of anonymized) ensureDisabledCheckbox(card);

  const relevantCards = [...capturable, ...anonymized];
  if (relevantCards.length === 0) {
    // No profile cards on this page (e.g. the user navigated from search
    // results to the main feed via LinkedIn's client-side router). Any bar
    // injected earlier is now anchored to a stale/unrelated part of the DOM —
    // remove it rather than leaving it floating in a broken position.
    removeBar();
    return;
  }
  injectBar(relevantCards);
  updateBar();
}

/* ---------- lemlist-style actions bar ---------- */

/** All capturable profiles currently rendered on the page (name + URL). */
function getPageCapturableProfiles() {
  const out = [];
  for (const card of findCapturableCards()) {
    const p = safeExtract(card);
    if (p && p.profileUrl && p.name) out.push(p);
  }
  return out;
}

function allVisibleSelected(profiles) {
  return profiles.length > 0 && profiles.every((p) => stagedMap.has(p.profileUrl));
}

/** Select all (or deselect all) capturable cards currently on the page. */
function selectAllVisible() {
  const profiles = getPageCapturableProfiles();
  if (allVisibleSelected(profiles)) {
    for (const p of profiles) stagedMap.delete(p.profileUrl);
    // Unticking "Select all" after a sweep has to undo the whole sweep, not
    // just the handful of rows still rendered — otherwise hundreds of profiles
    // would stay staged behind an unticked box.
    for (const url of sweptUrls) stagedMap.delete(url);
    sweptUrls = new Set();
  } else {
    for (const p of profiles) stagedMap.set(p.profileUrl, p);
  }
  persistStaged();
  refreshUi();
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The element that actually scrolls the results. The connections page scrolls
 * the window today, but a scrollable inner container would silently break a
 * window-only sweep, so find whichever one really moves.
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
 * Click LinkedIn's "Show more results" button if the list is gated behind one
 * rather than loading purely on scroll. Matched on exact button text inside
 * <main> so we can never click something else (Message, Connect, More…).
 */
function clickShowMore() {
  const scope = document.querySelector('main') || document.body;
  const btn = Array.from(scope.querySelectorAll('button')).find((b) => {
    if (b.disabled || b.getClientRects().length === 0) return false;
    return /^show more( results)?$/i.test((b.textContent || '').replace(/\s+/g, ' ').trim());
  });
  if (!btn) return false;
  btn.click();
  return true;
}

/**
 * "684 connections" — LinkedIn prints the list total above the results.
 * Knowing it turns the sweep's stop condition from a guess into a fact: keep
 * going until we have that many, and stop the instant we do. Read once at the
 * start, before scrolling unmounts the header.
 *
 * Matched on a whole element's text so a headline like "500+ connections | Open
 * to work" in a row can't be mistaken for the list total.
 */
function readExpectedTotal() {
  const scope = document.querySelector('main') || document.body;
  const nodes = Array.from(scope.querySelectorAll('h1, h2, h3, p, span, div')).slice(0, 400);
  for (const node of nodes) {
    if (node.children.length > 0) continue; // leaf text only
    const match = (node.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .match(/^([\d,]+)\s+connections?$/i);
    if (!match) continue;
    const total = parseInt(match[1].replace(/,/g, ''), 10);
    if (total > 0 && total <= SWEEP_MAX_PROFILES) return total;
  }
  return 0;
}

/**
 * Re-arm LinkedIn's infinite scroll. It loads the next batch when a sentinel
 * near the end of the list comes into view, which only re-fires on actual
 * scroll movement — so a sweep parked at the bottom sits there forever waiting
 * for rows that are never fetched. Scrolling up and back down produces the
 * movement that triggers the next batch.
 */
async function nudgeBottom(container) {
  const bottom = container.scrollHeight;
  container.scrollTop = Math.max(0, bottom - container.clientHeight * 1.8);
  await delay(120);
  container.scrollTop = container.scrollHeight;
}

/**
 * Select every connection, including the rows LinkedIn hasn't rendered yet.
 *
 * The connections list is virtualized: only ~20 rows exist in the DOM at a
 * time, so selecting "all" of what's on screen selects 20 of 684. This scrolls
 * the list to the end first, harvesting profiles after every step (rows that
 * scroll back out of view get unmounted, so collecting only at the end would
 * lose them), then returns the user to where they started and stages the lot in
 * one write.
 *
 * Only the connections page needs this — people search paginates instead, and
 * a page of search results is fully rendered — so everywhere else keeps the
 * plain visible-rows behavior. Clicking again while everything visible is
 * already selected just deselects: no sweep.
 */
async function selectAllWithSweep() {
  if (isSelectingAll) return;
  if (!isConnectionsPage() || allVisibleSelected(getPageCapturableProfiles())) {
    selectAllVisible();
    return;
  }

  isSelectingAll = true;
  sweepCancelled = false;
  sweepFound = 0;
  sweepTotal = readExpectedTotal();
  updateBar();

  const collected = new Map();
  try {
    let container = findScrollContainer(findResultsList(findCapturableCards()));
    const docEl = document.scrollingElement || document.documentElement;
    let startTop = container.scrollTop; // where to put the user back afterwards
    let fellBack = false;

    // Progress = a profile we hadn't seen, or the page growing taller. Either
    // means the list is still coming; the sweep only ends once BOTH go quiet
    // for SWEEP_IDLE_MS.
    let lastProgressAt = Date.now();
    let tallest = container.scrollHeight;
    const collect = () => {
      const before = collected.size;
      for (const p of getPageCapturableProfiles()) collected.set(p.profileUrl, p);
      if (collected.size !== before) {
        sweepFound = collected.size;
        lastProgressAt = Date.now();
        updateBar();
      }
      if (container.scrollHeight > tallest) {
        tallest = container.scrollHeight;
        lastProgressAt = Date.now();
      }
    };

    collect();
    const deadline = Date.now() + SWEEP_TIMEOUT_MS;
    while (
      !sweepCancelled &&
      isEnabled && // toggled off mid-sweep
      isConnectionsPage() && // navigated away mid-sweep (SPA)
      Date.now() < deadline &&
      collected.size < SWEEP_MAX_PROFILES &&
      !(sweepTotal && collected.size >= sweepTotal) // got the whole list
    ) {
      const before = container.scrollTop;
      container.scrollTop = before + Math.max(container.clientHeight * 0.85, 400);
      await delay(SWEEP_STEP_MS);
      collect();

      const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 8;
      const stuck = container.scrollTop <= before + 1;
      if (stuck && !atBottom && !fellBack && container !== docEl) {
        // We picked a container that doesn't actually scroll the results —
        // retry the sweep against the page itself before giving up.
        container.scrollTop = before; // undo the nudge that went nowhere useful
        container = docEl;
        tallest = container.scrollHeight;
        startTop = docEl.scrollTop;
        fellBack = true;
        continue;
      }
      if (!atBottom && !stuck) continue;

      // End of what's loaded. LinkedIn either fetches the next batch off the
      // scroll sentinel (which needs movement to re-fire — hence the nudge) or
      // waits for a "Show more results" click. Then give the fetch time to land
      // before judging whether anything is still coming.
      const clicked = clickShowMore();
      // Only nudge from a genuine bottom: `stuck` without `atBottom` means the
      // list isn't scrolling for some other reason, and jumping to the end from
      // mid-list would skip every row in between.
      if (!clicked && atBottom) await nudgeBottom(container);
      await delay(clicked ? SWEEP_SETTLE_MS * 2 : SWEEP_SETTLE_MS);
      collect();
      if (Date.now() - lastProgressAt >= SWEEP_IDLE_MS) break; // list is done
    }

    container.scrollTop = startTop;
    await delay(200);
    collect();
    console.log(
      `[Spurly] Select all: staged ${collected.size}` +
        `${sweepTotal ? ` of ${sweepTotal}` : ''}${sweepCancelled ? ' (stopped)' : ''}`,
    );
  } catch (err) {
    console.error('[Spurly] Select all sweep failed:', err);
  } finally {
    // Stage whatever the sweep reached — including on cancel or an early error,
    // so the work already done isn't thrown away.
    for (const [url, profile] of collected) {
      stagedMap.set(url, profile);
      sweptUrls.add(url);
    }
    isSelectingAll = false;
    sweepCancelled = false;
    sweepTotal = 0;
    persistStaged();
    refreshUi();
  }
}

/** Clear the entire staged selection (across all pages). */
function clearAllStaged() {
  stagedMap.clear();
  sweptUrls = new Set();
  persistStaged();
  refreshUi();
}

/** Find the results list so we can insert the bar right above it. Anchored to
 *  an actual capturable/anonymized profile card — never a generic
 *  listitem — so we never mistake a feed post or the "LinkedIn News" widget
 *  for a results list. */
function findResultsList(cards) {
  const firstCard = cards[0];
  if (!firstCard) return null;
  return firstCard.closest('ul') || firstCard.parentElement;
}

function buildBar() {
  const bar = document.createElement('div');
  bar.id = BAR_ID;
  bar.innerHTML = `
    <div class="spurly-bar-left">
      <img class="spurly-bar-logo" src="${chrome.runtime.getURL('public/images/Spurly.png')}" alt="Spurly" />
      <label class="spurly-bar-selectall">
        <input type="checkbox" class="spurly-bar-selectall-input" />
        <span>Select all</span>
      </label>
      <span class="spurly-bar-count">0 profiles selected</span>
      <button class="spurly-bar-clear" type="button">Clear selection</button>
    </div>
    <button class="spurly-bar-push" type="button">Push to Spurly</button>
  `;
  bar.querySelector('.spurly-bar-selectall-input').addEventListener('change', (e) => {
    e.stopPropagation();
    selectAllWithSweep();
  });
  bar.querySelector('.spurly-bar-clear').addEventListener('click', (e) => {
    e.stopPropagation();
    // Doubles as the sweep's stop control (it's labelled "Stop loading" while
    // one runs) so a long list is never a trap.
    if (isSelectingAll) sweepCancelled = true;
    else clearAllStaged();
  });
  bar.querySelector('.spurly-bar-push').addEventListener('click', (e) => {
    e.stopPropagation();
    pushViaBar();
  });
  return bar;
}

/**
 * Walk up from the results list to find the ancestor that actually renders
 * LinkedIn's white/bordered "card" look (the box people see around the
 * results). We insert the bar *before* that whole element so it renders as
 * its own separate floating card — like lemlist's — instead of being
 * visually fused inside LinkedIn's card (which happens if we insert only one
 * level up, since LinkedIn nests several plain unstyled wrapper divs before
 * the one that actually carries the border/shadow/background).
 */
function findCardContainer(list) {
  let el = list.parentElement;
  let last = el;
  for (let i = 0; i < 8 && el && el !== document.body; i++) {
    const cs = window.getComputedStyle(el);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0;
    const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
    const hasBg = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    if (hasBorder || hasShadow || hasBg) return el;
    last = el;
    el = el.parentElement;
  }
  return last;
}

function injectBar(cards) {
  if (!isEnabled) return;
  if (document.getElementById(BAR_ID)) return; // already present + attached
  const list = findResultsList(cards);
  if (!list || !list.parentElement) return;
  const card = findCardContainer(list);
  const outer = card.parentElement;
  if (outer) {
    outer.insertBefore(buildBar(), card);
  } else {
    list.parentElement.insertBefore(buildBar(), list);
  }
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
  const countEl = bar.querySelector('.spurly-bar-count');
  const countText = isSelectingAll
    ? `Loading every connection… ${sweepFound}${sweepTotal ? ` of ${sweepTotal}` : ''}`
    : `${count} profile${count === 1 ? '' : 's'} selected`;
  if (countEl && countEl.textContent !== countText) countEl.textContent = countText;

  const input = bar.querySelector('.spurly-bar-selectall-input');
  // Mid-sweep the box stays ticked and locked: the selection it represents is
  // still being loaded, and re-entering the sweep from a stray click would
  // fight the one already scrolling.
  const wantChecked = isSelectingAll || allVisibleSelected(getPageCapturableProfiles());
  if (input) {
    if (input.checked !== wantChecked) input.checked = wantChecked; // property, no childList mutation
    if (input.disabled !== isSelectingAll) input.disabled = isSelectingAll;
  }

  const label = bar.querySelector('.spurly-bar-selectall');
  const tip = isConnectionsPage()
    ? 'Selects every connection, not just the ones on screen. LinkedIn only ' +
      'loads rows as you scroll, so this scrolls through the whole list first ' +
      'and then brings you back — it can take a few seconds.'
    : 'Selects every profile on this page.';
  if (label && label.title !== tip) label.title = tip;

  const clearBtn = bar.querySelector('.spurly-bar-clear');
  const clearText = isSelectingAll ? 'Stop loading' : 'Clear selection';
  if (clearBtn && clearBtn.textContent !== clearText) clearBtn.textContent = clearText;

  const pushBtn = bar.querySelector('.spurly-bar-push');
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
  const pushBtn = bar?.querySelector('.spurly-bar-push');
  if (!pushBtn || pushBtn.dataset.busy === '1') return;
  pushBtn.dataset.busy = '1';
  pushBtn.disabled = true;
  pushBtn.textContent = 'Pushing…';

  chrome.runtime.sendMessage({ action: MESSAGE_TYPES.PUSH_STAGED }, (resp) => {
    const btn = document.getElementById(BAR_ID)?.querySelector('.spurly-bar-push');
    if (chrome.runtime.lastError || !resp) {
      if (btn) {
        btn.textContent = 'Push failed — retry';
        btn.dataset.busy = '';
        btn.disabled = false;
      }
      return;
    }
    if (resp.success) {
      // Background cleared staged storage → our storage listener empties the
      // stagedMap, unchecks the page boxes, and refreshes the bar. Show a brief
      // confirmation first.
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

/** Re-sync page checkboxes + the bar against the current stagedMap. */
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

export async function enable() {
  if (isEnabled) return; // idempotent
  isEnabled = true;
  injectStyles();
  const staged = await getStagedPeople();
  stagedMap = new Map(staged.map((p) => [p.profileUrl, p]));

  scanAndInject();

  // 1) React to DOM changes (new rows, pagination re-render).
  observer = new MutationObserver(() => scheduleRescan());
  observer.observe(document.body, { childList: true, subtree: true });

  // 2) LinkedIn lazy-renders rows as you scroll — rescan on scroll too.
  scrollHandler = () => scheduleRescan();
  window.addEventListener('scroll', scrollHandler, { passive: true, capture: true });

  // 3) Safety net for anything the above miss (virtualized re-use, etc.).
  intervalId = setInterval(scanAndInject, 1500);
}

export function disable() {
  if (!isEnabled) return; // idempotent
  isEnabled = false;
  sweepCancelled = true; // stop an in-flight select-all sweep from scrolling on
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (scrollHandler) {
    window.removeEventListener('scroll', scrollHandler, { capture: true });
    scrollHandler = null;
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

/** Re-sync every active checkbox against the current stagedMap. */
function syncCheckboxStates() {
  document.querySelectorAll(`.${WRAP_CLASS}:not(.${WRAP_DISABLED_CLASS})`).forEach((wrap) => {
    const url = wrap.dataset.spurlyUrl;
    if (!url) return;
    const input = wrap.querySelector('input[type="checkbox"]');
    if (input) input.checked = stagedMap.has(url);
  });
}

/**
 * The staged selection changed elsewhere (another tab, or a push that cleared
 * it). Called by the router, which owns the storage subscription.
 * @param {Array<Object>} staged
 */
export function onStagedChanged(staged) {
  stagedMap = new Map(staged.map((p) => [p.profileUrl, p]));
  // Forget sweep entries that are no longer staged (a push clears the list), so
  // unticking "Select all" later can't delete a fresh selection by their url.
  if (sweptUrls.size > 0) {
    sweptUrls = new Set(Array.from(sweptUrls).filter((url) => stagedMap.has(url)));
  }
  if (isEnabled) refreshUi();
}

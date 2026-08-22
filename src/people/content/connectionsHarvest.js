/**
 * Connections-page harvest — the read half of automatic acceptance detection.
 *
 * Runs in the content script of a background tab parked on
 * linkedin.com/mynetwork/invite-connect/connections/. It scrolls the list,
 * collects connection cards, and hands them back. It writes nothing and clicks
 * nothing: the only interaction is scrolling.
 *
 * WHY THIS REPLACED THE OLD TWO-STAGE SWEEP
 * The previous implementation scraped this page for CANDIDATES and then opened
 * each candidate's profile individually to confirm a 1st-degree badge — several
 * seconds and a page load per person. That second stage only existed because
 * stage one collected every `/in/` anchor in the document, so it also picked up
 * "People you may know", pending invites and promoted modules.
 *
 * That was a selector bug, not a law of nature. `findProfileCards()` routes to
 * the connections-page card scraper, which finds real rows structurally (see
 * explore/gateways/scrapers/linkedin/connectionsScraper.js). Presence in that
 * result IS proof of a 1st-degree connection, so no profile visits are needed.
 *
 * HOW FAR IT READS
 * LinkedIn sorts this page recently-added first and prints "Connected on
 * <date>" in every row, so the sweep is bounded by DATA rather than by a guess:
 * it stops at the first row older than the newest connection already stored.
 * Three acceptances means three rows read; four hundred means four hundred.
 *
 * The complete roster comes from the user's onboarding capture, not from here.
 * This never sweeps the whole list.
 */

import { findProfileCards, extractProfile } from 'explore/gateways/scraper.gateway';
import { isConnectionsPage } from 'explore/gateways/scrapers/pageDetection';
import { isOlderThanWatermark } from 'explore/gateways/scrapers/linkedin/connectedOn';

const STEP_MS = 250;
const SETTLE_MS = 600;
/**
 * How long with no new row before the list counts as finished.
 *
 * Deliberately generous, and NOT "n quiet rounds": LinkedIn's next-batch fetch
 * regularly takes a second or three, and impatience here ends a full sweep in
 * the middle of the list while reporting success. Mirrors the interactive
 * sweep's SWEEP_IDLE_MS for the same reason.
 */
const IDLE_MS = 10000;
const TIMEOUT_MS = 240000;
/** Hard ceiling, so a pathological page or a bad watermark can't spin forever. */
const MAX_PROFILES = 5000;
/**
 * How far to read when there's no usable watermark — a user who hasn't done
 * the onboarding capture yet, or whose dates all failed to parse.
 *
 * Deliberately NOT a full sweep. Building the complete roster is onboarding's
 * job; this is just enough to keep catching recent acceptances in the meantime.
 */
const NO_WATERMARK_LIMIT = 120;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The element that actually scrolls the list. The connections page scrolls the
 * window today, but a scrollable inner container would silently break a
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
 * Click "Show more results" when the list is gated behind a button rather than
 * loading purely on scroll. Matched on exact button text inside <main> so this
 * can never hit something else (Message, Connect, More…) — clicking the wrong
 * control on a background tab would be invisible to the user.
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
 * Re-arm LinkedIn's infinite scroll. It loads the next batch when a sentinel
 * near the end comes into view, which only re-fires on actual scroll movement —
 * so a sweep parked at the bottom waits forever for rows that are never
 * fetched. Scrolling up and back down produces the movement that triggers it.
 */
async function nudgeBottom(container) {
  const bottom = container.scrollHeight;
  container.scrollTop = Math.max(0, bottom - container.clientHeight * 1.8);
  await delay(120);
  container.scrollTop = container.scrollHeight;
}

/**
 * Collect the rows currently mounted, keyed by profileUrl.
 *
 * @returns {{ added: number, reachedOlder: boolean }} `reachedOlder` is true
 *   once a row DATED STRICTLY OLDER than the watermark has been seen — the
 *   signal to stop scrolling.
 */
function collectVisible(into, watermarkMs) {
  let added = 0;
  let reachedOlder = false;

  for (const card of findProfileCards()) {
    let profile;
    try {
      profile = extractProfile(card);
    } catch (_) {
      continue;
    }
    // A row with no name is an anonymized or half-rendered card, not a person.
    if (!profile?.profileUrl || !profile?.name) continue;

    // Strictly-older, never equal — see isOlderThanWatermark for why that
    // distinction is the difference between a correct sweep and one that
    // permanently skips everyone who connected on the watermark's day.
    if (isOlderThanWatermark(profile.connectedAt, watermarkMs)) {
      reachedOlder = true;
      continue; // older than we need — don't collect it
    }

    if (into.has(profile.profileUrl)) continue;
    into.set(profile.profileUrl, profile);
    added += 1;
  }

  return { added, reachedOlder };
}

/**
 * Scroll the connections page and collect connections newer than a watermark.
 *
 * @param {Object} [opts]
 * @param {string|number|Date|null} [opts.since] The newest connection date
 *   already stored. Scrolling stops at the first row strictly older than this.
 *   Null/absent falls back to a bounded read of the most recent rows.
 * @returns {Promise<{ ok, reason?, profiles, reachedWatermark, sortSuspect }>}
 *   `ok:false` means the result MUST be discarded rather than treated as "no
 *   new connections" — an empty read and a failed read are indistinguishable
 *   downstream, and treating a failure as truth would silently stall detection.
 *   `reachedWatermark` is true when the sweep ran out of NEW rows rather than
 *   hitting a limit, i.e. it definitely saw everything newer than `since`.
 */
export async function harvestConnections({ since = null } = {}) {
  if (!isConnectionsPage()) {
    return { ok: false, reason: 'not on the connections page', profiles: [] };
  }

  const watermarkMs = since ? new Date(since).getTime() : 0;
  const hasWatermark = Boolean(watermarkMs) && !Number.isNaN(watermarkMs);
  // Without a watermark there's nothing to stop on, so fall back to a bounded
  // read. With one, the cap is only a runaway guard.
  const cap = hasWatermark ? MAX_PROFILES : NO_WATERMARK_LIMIT;
  const effectiveWatermark = hasWatermark ? watermarkMs : 0;

  const found = new Map();

  // The list is virtualized — rows that scroll out of view are unmounted — so
  // collect after every step rather than once at the end.
  let { reachedOlder } = collectVisible(found, effectiveWatermark);

  if (found.size === 0 && !reachedOlder) {
    // Nothing rendered at all. Most likely the page hasn't hydrated yet, or we
    // were redirected (logged out, checkpoint). Either way this is not
    // evidence that the user has no new connections.
    return { ok: false, reason: 'no connection rows rendered', profiles: [] };
  }

  // Sort-order guard. The whole watermark scheme assumes recently-added-first,
  // which is the default but IS user-changeable on this page. If the very first
  // screenful is already entirely older than the watermark, the ordering isn't
  // what we think it is — reporting "no new connections" would be a confident
  // lie, repeated every day. Say so instead.
  const sortSuspect = hasWatermark && reachedOlder && found.size === 0;

  const firstCard = findProfileCards()[0];
  const container = findScrollContainer(firstCard);

  let lastProgressAt = Date.now();
  let tallest = container.scrollHeight;
  const deadline = Date.now() + TIMEOUT_MS;

  while (
    !reachedOlder &&
    found.size < cap &&
    Date.now() < deadline &&
    Date.now() - lastProgressAt < IDLE_MS
  ) {
    // An SPA navigation mid-sweep invalidates everything gathered after it.
    if (!isConnectionsPage()) {
      return { ok: false, reason: 'navigated away mid-harvest', profiles: [] };
    }

    await nudgeBottom(container);
    await delay(SETTLE_MS);
    clickShowMore();
    await delay(STEP_MS);

    // Progress = a new row, OR the page growing taller (a batch landed but
    // hasn't mounted yet). The sweep only gives up once BOTH go quiet.
    const pass = collectVisible(found, effectiveWatermark);
    if (pass.reachedOlder) reachedOlder = true;
    if (pass.added > 0) lastProgressAt = Date.now();
    if (container.scrollHeight > tallest) {
      tallest = container.scrollHeight;
      lastProgressAt = Date.now();
    }
  }

  return {
    ok: true,
    profiles: Array.from(found.values()).slice(0, cap),
    // True when we stopped because we ran past the watermark, rather than
    // because we hit the cap or the timeout — only then is the read complete.
    reachedWatermark: reachedOlder,
    sortSuspect,
  };
}

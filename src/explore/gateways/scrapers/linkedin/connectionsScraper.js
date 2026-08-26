/**
 * Connections-page card scraper (linkedin.com/mynetwork/invite-connect/connections/).
 *
 * The people-search list renders each result as a `[role="listitem"]` with a
 * predictable <p> sequence (name / headline / location), which is what
 * ./cardScraper.js parses. The connections page renders neither: no listitem
 * role, no location line, and the only stable per-row line besides the name is
 * "Connected on <date>". So rows are found structurally instead of by selector.
 *
 * Row detection invariant: a row contains exactly ONE person's profile links
 * (avatar link + name link, same slug), while any container above it holds
 * several. So from each /in/ anchor we walk up while the ancestor still covers a
 * single slug, and the last such ancestor is the row.
 *
 * Connection degree is hardcoded to 1: everyone in your own connections list is
 * a 1st-degree connection, and unlike search results the page prints no degree
 * badge to read it from. Outreach eligibility keys off this, so leaving it null
 * would make every captured connection ineligible for messaging.
 */

import { PROFILE_LINK } from './selectors';
import { normalizeProfileUrl } from '../profileUrl';
import { isConnectedOnLine, parseConnectedOn } from './connectedOn';

const CHROME_SELECTOR = 'nav, header, footer, aside';
/** Beyond this a "row" is really a list/section wrapper — reject it. */
const MAX_ROW_TEXT_LENGTH = 600;

function slugOf(href) {
  const match = String(href || '').match(/\/in\/([^/?#]+)/);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return match[1].toLowerCase();
  }
}

/**
 * Profile anchors under `scope`, paired with their slug, chrome links dropped.
 * Queried once per findCards() pass and reused for both the coverage map and
 * the row walk.
 */
function profileAnchors(scope) {
  const out = [];
  scope.querySelectorAll(PROFILE_LINK).forEach((anchor) => {
    if (anchor.closest(CHROME_SELECTOR)) return;
    const slug = slugOf(anchor.getAttribute('href'));
    if (slug) out.push({ anchor, slug });
  });
  return out;
}

/**
 * Map of element → whether its subtree covers more than one profile slug.
 *
 * Built once per pass by walking UP from each anchor, instead of asking each
 * candidate ancestor to re-query its own subtree. That distinction matters: a
 * fully loaded connections list is hundreds of rows, and a per-ancestor subtree
 * query is O(rows²) — it made the select-all sweep (and the 1.5s rescan) stall
 * the page. Walking up is O(rows × depth) and answers exactly the same question.
 */
function buildSlugCoverage(anchors, scope) {
  const coverage = new Map(); // element -> { slug, multi }
  const stopAt = scope.parentElement;
  for (const { anchor, slug } of anchors) {
    for (let node = anchor; node && node !== stopAt; node = node.parentElement) {
      const entry = coverage.get(node);
      if (!entry) coverage.set(node, { slug, multi: false });
      else if (!entry.multi && entry.slug !== slug) entry.multi = true;
    }
  }
  return coverage;
}

/** The largest ancestor of `anchor` that still covers only that one profile. */
function rowFor(anchor, scope, coverage) {
  let row = null;
  let node = anchor;
  while (node.parentElement && node.parentElement !== scope && node.parentElement !== document.body) {
    node = node.parentElement;
    if (coverage.get(node)?.multi) break;
    if ((node.textContent || '').length > MAX_ROW_TEXT_LENGTH) break;
    row = node;
  }
  return row;
}

export function findCards() {
  const scope = document.querySelector('main') || document.body;
  const anchors = profileAnchors(scope);
  const coverage = buildSlugCoverage(anchors, scope);
  const rows = new Set();
  for (const { anchor } of anchors) {
    const row = rowFor(anchor, scope, coverage);
    if (row) rows.add(row);
  }
  // Drop rows nested inside another candidate row (can happen when a wrapper
  // holds a single connection), keeping only the outermost one. Testing the
  // ancestor chain for membership is equivalent to a pairwise contains() sweep
  // and stays linear as the list grows.
  const all = Array.from(rows).filter((row) => {
    for (let p = row.parentElement; p; p = p.parentElement) {
      if (rows.has(p)) return false;
    }
    return true;
  });

  // Keep only the largest set of rows sharing a parent. Promo modules rendered
  // inside <main> ("X & 9 others follow …") also contain single-profile links
  // and would otherwise be treated as capturable rows; the real connections
  // list is the one group whose rows are all siblings of each other.
  const byParent = new Map();
  for (const row of all) {
    const siblings = byParent.get(row.parentElement) || [];
    siblings.push(row);
    byParent.set(row.parentElement, siblings);
  }
  let largest = [];
  for (const siblings of byParent.values()) {
    if (siblings.length > largest.length) largest = siblings;
  }
  return largest;
}

/** The connections list grows via "Show more results", not a Next button, so
 *  the search-style pagination walk doesn't apply here. */
export function findNextButton() {
  return null;
}

/**
 * Visible text lines of a row, in DOM order, deduped.
 *
 * Screen-reader-only nodes are skipped by class/aria rather than by computed
 * style: this runs over every row on every rescan (which happens on each
 * mutation, scroll and on a 1.5s interval), and getComputedStyle per node would
 * force a layout each time.
 */
function textLines(row) {
  const lines = [];
  const seen = new Set();
  row.querySelectorAll('*').forEach((el) => {
    if (el.children.length > 0) return; // leaf nodes only
    if (el.getAttribute('aria-hidden') === 'true') return;
    if (/visually-hidden|a11y-text|sr-only/i.test(el.className || '')) return;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    lines.push(text);
  });
  return lines;
}

/** Row chrome that is never a name or a headline. */
function isNoiseLine(text) {
  if (/^connected on\b/i.test(text)) return true;
  if (/^(message|connect|follow|more|remove connection|open|…|\.\.\.)$/i.test(text)) return true;
  // Accessible labels LinkedIn renders alongside the visible row text.
  if (/^view\b.*\bprofile\b/i.test(text)) return true;
  if (/\bstatus is\b|\bis (online|offline|reachable)\b/i.test(text)) return true;
  return text.length < 2;
}

/** A plausible person name — used to reject accessible-label leftovers. */
function isValidName(text) {
  return !!text && text.length <= 60 && text.split(' ').length <= 6;
}

/**
 * The row's connection date, as an ISO string at UTC midnight, or null.
 * Traversal only — the parsing rules live in ./connectedOn.js so they can be
 * unit tested without a DOM.
 */
export function extractConnectedAt(card) {
  if (!card) return null;
  for (const line of textLines(card)) {
    if (isConnectedOnLine(line)) return parseConnectedOn(line);
  }
  return null;
}

export function extractProfileUrl(card) {
  const link = card?.querySelector(PROFILE_LINK);
  if (!link) return '';
  // Shared normalizer: captured people are matched by url across the app
  // (dedupe, outreach rollups). Normalizing differently here than at capture
  // time would silently create duplicate records for the same person.
  return normalizeProfileUrl(link.href);
}

export function getProfileLink(card) {
  return card?.querySelector(PROFILE_LINK) || null;
}

export function extractProfile(card) {
  if (!card) return null;
  const profileUrl = extractProfileUrl(card);
  if (!profileUrl) return null;

  const lines = textLines(card).filter((t) => !isNoiseLine(t));
  const name = lines.find(isValidName) || '';
  const title = (lines.find((t) => t !== name) || '').slice(0, 250);

  let company = '';
  const at = title.match(/\bat\s+(.+)$/i) || title.match(/@\s*([^|·]+)/);
  if (at) company = at[1].split('|')[0].split('·')[0].trim();

  return {
    name,
    title,
    company,
    location: '',
    connectionDegree: 1,
    profileUrl,
    source: 'linkedin',
    // When LinkedIn says the connection was made. Null when the line is absent
    // or localised into a format we can't read — see extractConnectedAt.
    connectedAt: extractConnectedAt(card),
  };
}

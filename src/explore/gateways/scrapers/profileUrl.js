/**
 * Canonical profile-URL normalization — the single source of truth for both
 * the LinkedIn and Sales Navigator scrapers.
 *
 * Why this is shared rather than duplicated per scraper: `profileUrl` IS the
 * identity of a Person (the backend's unique index is `(userId, profileUrl)`
 * and its upsert filter matches on it). If two scrapers normalize the same
 * profile even slightly differently — a trailing slash, a `?trk=` tracking
 * param, a locale prefix — the same human lands in the database twice, gets
 * billed twice, and dodges the outreach dedupe guard and weekly invite budget
 * because those look up by row.
 *
 * Two URL shapes exist:
 *
 *   Public profile   https://www.linkedin.com/in/<slug>/
 *   Sales Nav lead   https://www.linkedin.com/sales/lead/<urn>
 *
 * These are NOT interchangeable: a public slug can't be derived from a lead
 * URN (or vice versa) without loading the profile, so the same person captured
 * from both surfaces still produces two rows. That's a known, separate problem
 * — this module's job is only to guarantee that the same person captured
 * repeatedly from the SAME surface always produces the identical string.
 */

/** Matches a public profile URL, ignoring anything after the slug. */
const PUBLIC_PROFILE_RE = /https?:\/\/[^/]*linkedin\.com\/in\/([^/?#]+)/i;

/** Matches a Sales Navigator lead URL; the URN ends at the first comma. */
const SALES_LEAD_RE = /https?:\/\/[^/]*linkedin\.com\/sales\/lead\/([^,/?#]+)/i;

/**
 * Normalize any LinkedIn/Sales Navigator profile href to its canonical form.
 *
 * - Public profiles collapse to `https://www.linkedin.com/in/<slug>/`
 *   (lowercased host+slug, trailing slash, no query/hash). LinkedIn slugs are
 *   case-insensitive, so lowercasing prevents `/in/John-Doe` and
 *   `/in/john-doe` becoming two people.
 * - Sales Nav leads collapse to `https://www.linkedin.com/sales/lead/<urn>`.
 *   The URN keeps its original case — unlike a slug it's an opaque,
 *   case-SENSITIVE identifier, so lowercasing it would corrupt it.
 * - Anything else falls back to the origin+path with query/hash stripped,
 *   which is still deterministic (the old Sales Nav path returned such URLs
 *   verbatim, tracking params and all, which duplicated rows).
 *
 * @param {string} href
 * @returns {string} canonical url, or '' when there's nothing usable
 */
export function normalizeProfileUrl(href) {
  if (!href) return '';
  const raw = String(href).trim();
  if (!raw) return '';

  const lead = raw.match(SALES_LEAD_RE);
  if (lead) return `https://www.linkedin.com/sales/lead/${lead[1]}`;

  const pub = raw.match(PUBLIC_PROFILE_RE);
  if (pub) return `https://www.linkedin.com/in/${pub[1].toLowerCase()}/`;

  // Unrecognized shape: strip query/hash so at least it's stable, and drop a
  // trailing slash so `/foo` and `/foo/` don't diverge.
  return raw.split(/[?#]/)[0].replace(/\/+$/, '');
}

/**
 * The public `/in/` slug for a url, when it has one. Null for Sales Nav lead
 * urls (their URN is not a slug) and for anything unrecognized.
 * @param {string} href
 * @returns {string|null}
 */
export function publicSlugOf(href) {
  const match = String(href || '').match(PUBLIC_PROFILE_RE);
  return match ? match[1].toLowerCase() : null;
}

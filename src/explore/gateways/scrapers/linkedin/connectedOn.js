/**
 * Parsing for the connections page's "Connected on August 10, 2026" line.
 *
 * Deliberately DOM-free and dependency-free so it can be unit tested directly —
 * this is the value the incremental sweep's watermark is built from, and a
 * subtle bug here (a day's timezone drift, a locale silently misread) corrupts
 * every subsequent run rather than failing loudly.
 */

/** Does this row line carry the connection date? */
export function isConnectedOnLine(text) {
  return /^connected on\b/i.test(String(text || '').trim());
}

/**
 * Parse a "Connected on <date>" line into an ISO string at UTC midnight.
 *
 * UTC midnight, not local: the source has no time component, and
 * `new Date('August 10, 2026')` yields LOCAL midnight. Serialising that from a
 * browser behind UTC gives the 9th — which would shift the watermark a day and
 * make every run either re-read or skip rows.
 *
 * @param {string} text e.g. "Connected on August 10, 2026"
 * @returns {string|null} ISO string, or null when absent/unrecognised.
 *
 * Null matters as much as the happy path. LinkedIn localises this string
 * ("Connecté le 10 août 2026"), and callers treat null as "unknown, keep
 * scrolling" rather than as a stop signal — so an unreadable locale degrades
 * the sweep to a bounded read instead of halting it on the first row while
 * cheerfully reporting success.
 */
export function parseConnectedOn(text) {
  const line = String(text || '').trim();
  if (!isConnectedOnLine(line)) return null;

  const raw = line.replace(/^connected on\b\s*/i, '').trim();
  if (!raw) return null;

  // Date.parse handles "August 10, 2026" and "10 August 2026". Read the parts
  // back out and rebuild in UTC rather than trusting the local-time instant.
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;

  return new Date(
    Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()),
  ).toISOString();
}

/**
 * Is this connection strictly older than the sweep's watermark?
 *
 * STRICTLY older, never equal — the single most important rule in the
 * incremental sweep. The date is day-granular, so several people can share the
 * watermark's day. Stopping at the first row equal to it would permanently skip
 * everyone else who connected that day: the next run starts from the same
 * watermark and never looks again. Re-reading the watermark day costs a few
 * rows and closes the hole.
 *
 * An unparseable date is "unknown", which never stops the sweep.
 *
 * @param {string|null} connectedAt ISO string from parseConnectedOn
 * @param {number} watermarkMs epoch ms; 0/falsy means "no watermark"
 */
export function isOlderThanWatermark(connectedAt, watermarkMs) {
  if (!watermarkMs) return false;
  const at = connectedAt ? Date.parse(connectedAt) : NaN;
  return !Number.isNaN(at) && at < watermarkMs;
}

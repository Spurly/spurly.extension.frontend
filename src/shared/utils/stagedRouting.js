/**
 * Where a staged row belongs, and how big a batch may get.
 *
 * There are TWO push paths — the injected on-page bar (content script →
 * background worker) and the side panel's "Push to Spurly" button (panel →
 * gateway). They use different transports, so they can't share a push
 * function, but they MUST agree on routing and chunking. Both bugs this module
 * exists to prevent were real:
 *
 *   - The panel path pushed everything to /people/batch, so connections landed
 *     in the People collection even though the marker was on the row.
 *   - A full connections-page sweep is thousands of rows; sending them as one
 *     request exceeded the server's JSON body limit and the whole push failed
 *     with "request entity too large".
 *
 * Keeping the decision here means a third caller can't reintroduce either.
 */

/** Marker stamped by the injector on rows scraped from the connections page. */
export const CONNECTIONS_PAGE = 'connections-page';

/**
 * Max rows per HTTP request.
 *
 * Bounded by BODY SIZE, not row count: a connection row carries a LinkedIn
 * headline that routinely runs 200+ characters, so a few hundred rows is
 * already hundreds of kilobytes. 200 keeps a worst-case request comfortably
 * under the server limit while keeping the number of round trips sane for a
 * 3,000-connection sweep. The server independently caps a batch at 1000.
 */
export const PUSH_CHUNK_SIZE = 200;

/**
 * Split staged rows into the two collections they belong to.
 *
 * @param {Array} staged
 * @returns {{ people: Array, connections: Array }}
 */
export function splitStagedByDestination(staged = []) {
  const rows = Array.isArray(staged) ? staged.filter(Boolean) : [];
  const connections = [];
  const people = [];

  for (const row of rows) {
    if (row._capturedFrom === CONNECTIONS_PAGE) connections.push(row);
    else people.push(row);
  }

  return { people, connections };
}

/**
 * Break an array into fixed-size chunks. Returns [] for empty input, so a
 * caller can `for (const chunk of chunkRows(x))` without a length check.
 *
 * @param {Array} rows
 * @param {number} [size=PUSH_CHUNK_SIZE]
 * @returns {Array<Array>}
 */
export function chunkRows(rows = [], size = PUSH_CHUNK_SIZE) {
  const list = Array.isArray(rows) ? rows : [];
  const step = Math.max(1, parseInt(size, 10) || PUSH_CHUNK_SIZE);
  const out = [];
  for (let i = 0; i < list.length; i += step) {
    out.push(list.slice(i, i + step));
  }
  return out;
}

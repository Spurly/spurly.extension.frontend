/**
 * Eligibility rules for firing Connect / Message directly from freshly
 * captured (not-yet-pushed) profiles in the Capture tab.
 *
 * LinkedIn rule: a connection request can only go to a 2nd or 3rd degree
 * profile (1st-degree is already connected, so LinkedIn has no "connect"
 * action for them), and a message can only go to a 1st-degree connection.
 *
 * Degree is the ONLY thing that gates a connection request — the source
 * (regular LinkedIn vs Sales Navigator) does not. An earlier version also
 * blocked 2nd-degree Sales Nav rows on the theory that Connect isn't
 * reachable from a list view; that's not true in practice and it silently
 * swallowed whole selections, so the send is now attempted either way.
 *
 * `connectionDegree` here is read straight off a just-scraped, staged
 * profile — never a saved Person's rollup — so (unlike the old saved-People
 * Outreach tab) there's no stale-degree leniency to apply: the value is as
 * fresh as it gets.
 */

import { CONNECTIONS_PAGE } from './stagedRouting.js';

export function isSalesNavProfile(person) {
  return person?.source === 'sales-navigator' || /\/sales\//.test(person?.profileUrl || '');
}

/**
 * Was this row scraped from the user's own connections page?
 *
 * Those rows are saved to the Connections collection, which has no outreach
 * tracking and no campaign membership by design — so no send can be built from
 * them. They matter here because every one of them is 1st-degree, which would
 * otherwise sail straight through the `message` check, get pushed to
 * Connections, come back without a Person id, and be dropped later with a
 * baffling "couldn't be matched" message. Reject them up front, with a reason.
 */
export function isFromConnectionsPage(person) {
  return person?._capturedFrom === CONNECTIONS_PAGE;
}

/** Can this action even be attempted for this person? */
export function isEligibleForAction(person, action) {
  if (isFromConnectionsPage(person)) return false;

  const degree = person?.connectionDegree;
  if (action === 'connection') {
    return degree === 2 || degree === 3;
  }
  if (action === 'message') {
    return degree === 1;
  }
  return false;
}

/**
 * Splits a selection by eligibility for the chosen action, and builds a
 * human-readable summary of why the rest were left out — used to
 * "auto-split": send to whoever qualifies, silently drop the rest, but still
 * tell the user what happened.
 *
 * @returns {{ eligible: Array, skipped: Array, reason: string }}
 */
export function splitByEligibility(people, action) {
  const eligible = [];
  const skipped = [];
  for (const p of people || []) {
    if (isEligibleForAction(p, action)) eligible.push(p);
    else skipped.push(p);
  }

  let reason = '';
  if (skipped.length > 0) {
    // Counted separately for both actions: "already 1st-degree" would be a
    // misleading explanation for a connections-page row, since the real reason
    // is which list it belongs to, not its degree.
    const fromConnections = skipped.filter(isFromConnectionsPage).length;
    const connectionsPart =
      fromConnections > 0
        ? `${fromConnections} from your connections page (saved to Connections, not for outreach)`
        : '';

    if (action === 'connection') {
      const rest = skipped.filter((p) => !isFromConnectionsPage(p));
      const firstDegree = rest.filter((p) => p.connectionDegree === 1).length;
      const other = rest.length - firstDegree;
      const parts = [];
      if (connectionsPart) parts.push(connectionsPart);
      if (firstDegree > 0) parts.push(`${firstDegree} already 1st-degree`);
      if (other > 0) parts.push(`${other} with no usable degree`);
      reason = `Skipping ${skipped.length}: ${parts.join(', ')}.`;
    } else {
      const parts = [];
      if (connectionsPart) parts.push(connectionsPart);
      const rest = skipped.length - fromConnections;
      if (rest > 0) parts.push(`${rest} not 1st-degree`);
      reason = `Skipping ${skipped.length}: ${parts.join(', ')}.`;
    }
  }

  return { eligible, skipped, reason };
}

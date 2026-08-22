/**
 * Outreach status display helpers for the extension panel.
 *
 * `person.outreach` is a rollup the backend derives from the append-only
 * OutreachEvent log. This mirrors the vocabulary used in spurly.web so a lead
 * reads the same in both surfaces — kept as a small local copy rather than a
 * shared package because the two apps don't share a build.
 */

/**
 * Colours come from popup.css :root so the pills match the panel theme.
 *
 * Funnel order: none -> invited -> connected -> messaged, and the pill shows
 * the furthest step reached. 'messaged' outranks 'connected' because once
 * you've DM'd someone, the acceptance is old news.
 *
 * Most of these record something the USER did. 'connected' is the exception,
 * and it's observed rather than guessed: the connections sweep reads
 * LinkedIn's own list of your connections. There's still no 'replied' — that
 * side of a message is never visible to us.
 *
 * Green is reserved for 'connected'. It used to belong to 'messaged', but the
 * two now coexist and needed to be told apart at a glance; 'messaged' takes
 * accent, which also matches how spurly.web colours the same two states.
 */
export const STATUS_META = {
  // `--line` rather than a hardcoded white: the embedded panel is white, where
  // a white pill background is invisible.
  none: { label: 'Not contacted', color: 'var(--ink-3)', bg: 'var(--line)' },
  invited: { label: 'Connection sent', color: 'var(--warn)', bg: 'oklch(0.85 0.13 75 / 0.16)' },
  connected: { label: 'Connected', color: 'var(--good)', bg: 'oklch(0.82 0.16 155 / 0.16)' },
  messaged: { label: 'Message sent', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  failed: { label: 'Failed', color: 'var(--danger)', bg: 'var(--danger-soft)' },
};

/** Compact relative time — "3d", "5h". Empty string when there's no date. */
export function relativeTime(value) {
  if (!value) return '';
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return '';

  const seconds = Math.floor((Date.now() - then.getTime()) / 1000);
  if (seconds < 60) return 'now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(days / 365)}y`;
}

/**
 * Build the label + colour for a person's status pill.
 *
 * @param {Object} outreach - the person's rollup
 * @param {Object} [person] - the surrounding person, for `connectedAt`, which
 *   lives next to `connectionDegree` rather than inside the rollup.
 */
export function describeOutreach(outreach, { connectedAt } = {}) {
  const status = outreach?.status || 'none';
  const meta = STATUS_META[status] || STATUS_META.none;
  const connection = outreach?.connection || {};
  const message = outreach?.message || {};

  let when = null;
  if (status === 'messaged') when = message.lastSentAt;
  // Acceptance date, falling back to the invite when LinkedIn's list carried
  // no readable "Connected on" line.
  else if (status === 'connected') when = connectedAt || connection.lastSentAt;
  else if (status === 'invited') when = connection.lastSentAt;

  let label = meta.label;
  if (status === 'messaged' && message.count > 1) label = `Message sent ${message.count}×`;

  return { status, label, color: meta.color, bg: meta.bg, relative: relativeTime(when) };
}

/** Has this person been successfully reached at least once? */
export function isContacted(person) {
  return Boolean(person?.outreach?.lastTouchedAt);
}

/**
 * Is a connection invite already pending with this person?
 *
 * LinkedIn rejects a second invite while one is outstanding, so re-inviting
 * burns a send (and a credit) for nothing. Distinct from `isContacted`: having
 * been MESSAGED before is no reason to skip someone — a follow-up is a normal,
 * deliberate thing to do — but a pending invite genuinely cannot be re-sent.
 */
export function hasPendingInvite(person) {
  return person?.outreach?.connection?.status === 'sent';
}

/**
 * Do we have evidence this person is a 1st-degree connection?
 *
 * `connectionDegree`, captured when the profile was scraped, is the only honest
 * answer. Outreach history deliberately isn't consulted: having sent an invite
 * says nothing about whether it was accepted, and having sent a MESSAGE isn't
 * proof either — Sales Navigator InMail reaches people you aren't connected to.
 *
 * The field is kept fresh by the daily connections sweep, which flips it to 1
 * (and the status pill to 'connected') for anyone who now appears in your
 * connections list. It can still lag between sweeps. That's a known,
 * acceptable cost: the failure mode is
 * offering to invite someone you're already connected to, which LinkedIn
 * rejects harmlessly, rather than silently refusing to contact a real lead.
 */
export function isConnected(person) {
  return person?.connectionDegree === 1;
}

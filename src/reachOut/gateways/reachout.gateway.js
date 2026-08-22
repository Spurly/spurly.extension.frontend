/**
 * Reach Out Gateway
 * Unified dispatch layer for sending a message to a profile.
 *
 * Detects the current page type ONCE per call and routes to the matching
 * isolated controller. Sales Navigator and LinkedIn implementations never
 * import from each other, so changes to one cannot affect the other.
 *
 *   detectPageType()  ──►  SALES_NAVIGATOR  ──►  controllers/salesNavigator/ (InMail, has subject)
 *                     └─►  LINKEDIN_SEARCH  ──►  controllers/linkedin/      (message, no subject)
 */

import { detectPageType, PAGE_TYPES } from 'explore/gateways/scrapers/pageDetection';
import { sendInmail as snSendInmail } from '../controllers/salesNavigator/inmail.controller.js';
import {
  sendMessage as liSendMessage,
  getMessageTarget as liGetMessageTarget,
  sendOnMessagingPage as liSendOnMessagingPage,
} from '../controllers/linkedin/message.controller.js';

// Regular LinkedIn messages have no subject field — fold the subject into the
// body as a "Subject: …" first line so the recipient still sees it.
function composeBody({ subject, body }) {
  const trimmedSubject = (subject || '').trim();
  return trimmedSubject ? `Subject: ${trimmedSubject}\n\n${body}` : body;
}

export function sendInmail({ subject, body }) {
  if (detectPageType() === PAGE_TYPES.SALES_NAVIGATOR) {
    return snSendInmail({ subject, body });
  }
  return liSendMessage({ body: composeBody({ subject, body }) });
}

/**
 * Read where the current profile's Message trigger points, so the background
 * worker can navigate there instead of relying on the rAF-mounted compose
 * overlay (which never mounts in a hidden tab).
 *
 * Sales Navigator sends through its own InMail panel and has no link to follow,
 * so it reports `href: null` and the caller keeps using the in-page flow.
 */
export function getMessageTarget() {
  if (detectPageType() === PAGE_TYPES.SALES_NAVIGATOR) {
    return { href: null };
  }
  return liGetMessageTarget();
}

export function sendOnMessagingPage({ subject, body }) {
  return liSendOnMessagingPage({ body: composeBody({ subject, body }) });
}

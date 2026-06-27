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
import { sendMessage as liSendMessage } from '../controllers/linkedin/message.controller.js';

export function sendInmail({ subject, body }) {
  if (detectPageType() === PAGE_TYPES.SALES_NAVIGATOR) {
    return snSendInmail({ subject, body });
  }
  // Regular LinkedIn messages have no subject field — fold the subject into the
  // body as a "Subject: …" first line so the recipient still sees it.
  const trimmedSubject = (subject || '').trim();
  const composedBody = trimmedSubject
    ? `Subject: ${trimmedSubject}\n\n${body}`
    : body;
  return liSendMessage({ body: composedBody });
}

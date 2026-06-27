/**
 * Connect Gateway
 * Unified dispatch layer for sending connection requests.
 *
 * Detects the current page type ONCE per call and routes to the matching
 * isolated controller. SN and LinkedIn implementations never import from
 * each other, so changes to one cannot affect the other.
 *
 *   detectPageType()  ──►  SALES_NAVIGATOR  ──►  controllers/salesNavigator/
 *                     └─►  LINKEDIN_SEARCH  ──►  controllers/linkedin/
 */

import { detectPageType, PAGE_TYPES } from 'explore/gateways/scrapers/pageDetection';
import { sendConnect as snSendConnect } from '../controllers/salesNavigator/connect.controller.js';
import { sendConnect as liSendConnect } from '../controllers/linkedin/connect.controller.js';

export function sendConnect(params) {
  return detectPageType() === PAGE_TYPES.SALES_NAVIGATOR
    ? snSendConnect(params)
    : liSendConnect(params);
}

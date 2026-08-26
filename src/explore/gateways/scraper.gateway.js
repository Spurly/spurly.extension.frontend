/**
 * Scraper API Client
 * Unified dispatch layer for profile scraping.
 *
 * Every scraping call goes through here. We detect the page type ONCE per call
 * and forward to the matching isolated scraper. Sales Navigator and LinkedIn
 * implementations never import from each other, so changes to one can't affect
 * the other.
 *
 *   detectPageType()  ──►  SALES_NAVIGATOR  ──►  ../scrapers/salesNavigator/*
 *                     └─►  LINKEDIN_SEARCH  ──►  ../scrapers/linkedin/*
 */

import { detectPageType, isConnectionsPage, PAGE_TYPES } from './scrapers/pageDetection';

import * as salesNavCard from './scrapers/salesNavigator/cardScraper';
import * as linkedinCard from './scrapers/linkedin/cardScraper';
import * as linkedinConnectionsCard from './scrapers/linkedin/connectionsScraper';
import * as salesNavDetail from './scrapers/salesNavigator/detailScraper';
import * as linkedinDetail from './scrapers/linkedin/detailScraper';

/** Picks the card scraper module for the current page. */
function cardScraper() {
  if (detectPageType() === PAGE_TYPES.SALES_NAVIGATOR) return salesNavCard;
  return isConnectionsPage() ? linkedinConnectionsCard : linkedinCard;
}

/** Picks the detail scraper module for the current page. */
function detailScraper() {
  return detectPageType() === PAGE_TYPES.SALES_NAVIGATOR ? salesNavDetail : linkedinDetail;
}

// ---- Card capture (Flow 1) ----

export function findProfileCards() {
  return cardScraper().findCards();
}

export function findNextButton() {
  return cardScraper().findNextButton();
}

export function extractProfile(card) {
  return cardScraper().extractProfile(card);
}

export function getProfileLink(card) {
  return cardScraper().getProfileLink(card);
}

// ---- Detail visit (Flow 2) ----

export function scrapeProfileData(profileUrl) {
  return detailScraper().scrapeProfileData(profileUrl);
}

export async function prepareProfilePage() {
  return detailScraper().prepareProfilePage();
}

export { detectPageType, PAGE_TYPES };

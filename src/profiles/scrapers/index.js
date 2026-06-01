/**
 * Scraper router — the single dispatch layer.
 *
 * Every scraping call goes through here. We detect the page type ONCE per call
 * and forward to the matching isolated scraper. Sales Navigator and LinkedIn
 * implementations never import from each other, so changes to one can't affect
 * the other.
 *
 *   detectPageType()  ──►  SALES_NAVIGATOR  ──►  ./salesNavigator/*
 *                     └─►  LINKEDIN_SEARCH  ──►  ./linkedin/*
 */

import { detectPageType, PAGE_TYPES } from './pageDetection';

import * as salesNavCard from './salesNavigator/cardScraper';
import * as linkedinCard from './linkedin/cardScraper';
import * as salesNavDetail from './salesNavigator/detailScraper';
import * as linkedinDetail from './linkedin/detailScraper';

/** Picks the card scraper module for the current page. */
function cardScraper() {
  return detectPageType() === PAGE_TYPES.SALES_NAVIGATOR ? salesNavCard : linkedinCard;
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

/**
 * Profile detail scraper — compatibility shim.
 *
 * The real per-page logic now lives under
 * `profiles/scrapers/{salesNavigator,linkedin}/detailScraper.js`, dispatched by
 * `profiles/scrapers`. This file re-exports the routed `scrapeProfileData` so
 * existing imports keep working. New code should import from
 * `profiles/scrapers` directly.
 */

export { scrapeProfileData } from 'profiles/scrapers';

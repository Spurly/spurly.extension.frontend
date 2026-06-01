/**
 * Profile extraction — compatibility shim.
 *
 * Card field extraction is now page-specific and lives under
 * `profiles/scrapers/{salesNavigator,linkedin}/cardScraper.js`, dispatched by
 * `profiles/scrapers`. This file re-exports the routed `extractProfile` so
 * existing imports keep working. New code should import from
 * `profiles/scrapers` directly.
 */

export { extractProfile } from 'profiles/scrapers';

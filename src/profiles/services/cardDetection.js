/**
 * Card detection — compatibility shim.
 *
 * The real logic now lives in the page-specific scrapers under
 * `profiles/scrapers/`. This file just re-exports the routed functions so
 * existing imports keep working. New code should import from
 * `profiles/scrapers` directly.
 */

export {
  detectPageType,
  findProfileCards,
  findNextButton,
} from 'profiles/scrapers';

/**
 * Gets debug info about page structure (page-agnostic).
 * @returns {Object} Debug information
 */
export function getDebugInfo() {
  return {
    divs: document.querySelectorAll('div').length,
    lis: document.querySelectorAll('li').length,
    articles: document.querySelectorAll('[role="article"]').length,
    listitems: document.querySelectorAll('[role="listitem"]').length,
  };
}

/**
 * Timing and delay utilities for human-like behavior
 */

import { EXTRACTION_TIMING } from 'shared/constants/config';

/**
 * Returns random delay between min and max milliseconds
 * @param {number} min - Minimum milliseconds (uses default if not provided)
 * @param {number} max - Maximum milliseconds (uses default if not provided)
 * @returns {number} Random delay in milliseconds
 */
export function getRandomDelay(
  min = EXTRACTION_TIMING.CARD_READ_MIN,
  max = EXTRACTION_TIMING.CARD_READ_MAX
) {
  return Math.random() * (max - min) + min;
}

/**
 * Delays execution for specified milliseconds
 * @param {number} ms - Milliseconds to delay
 * @returns {Promise<void>} Promise that resolves after delay
 */
export function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Delays execution but can be interrupted by an abort signal
 * @param {number} ms - Milliseconds to delay
 * @param {AbortSignal} signal - Signal to interrupt the delay
 * @returns {Promise<void>} Promise that resolves after delay or when signal aborts
 */
export function delayWithAbort(ms, signal) {
  return new Promise(resolve => {
    // If already aborted, resolve immediately
    if (signal?.aborted) {
      resolve();
      return;
    }

    const timeout = setTimeout(resolve, ms);

    // If abort signal fires, clear timeout and resolve
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(timeout);
        resolve();
      });
    }
  });
}

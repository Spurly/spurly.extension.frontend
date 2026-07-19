/**
 * Profile data transformation and validation
 * Transforms raw extracted data to app entity format
 */

/**
 * Validates profile has required fields
 * @param {Object} profile - Profile object to validate
 * @returns {boolean} True if profile is valid
 */
function isValidProfile(profile) {
  return profile && profile.name && profile.profileUrl;
}

/**
 * Transforms raw profile data to app entity format
 * @param {Object} rawProfile - Raw extracted profile data
 * @returns {Object|null} Validated profile entity or null if invalid
 */
export function transformProfileEntity(rawProfile) {
  if (!isValidProfile(rawProfile)) {
    return null;
  }

  return {
    name: rawProfile.name.trim(),
    title: rawProfile.title?.trim() || '',
    company: rawProfile.company?.trim() || '',
    location: rawProfile.location?.trim() || '',
    // Connection degree (1/2/3) — set by both the Sales Navigator and LinkedIn
    // card scrapers; null for sources that don't expose it (matches backend default).
    connectionDegree: [1, 2, 3].includes(rawProfile.connectionDegree)
      ? rawProfile.connectionDegree
      : null,
    profileUrl: rawProfile.profileUrl,
    source: rawProfile.source || 'linkedin', // Preserve source, default to linkedin for safety
    capturedAt: new Date().toISOString(),
  };
}

/**
 * Filters out duplicate profiles by URL
 * @param {Array} profiles - Array of profile objects
 * @returns {Array} Array with duplicates removed
 */
export function deduplicateProfiles(profiles) {
  const seen = new Set();
  return profiles.filter(profile => {
    if (seen.has(profile.profileUrl)) {
      return false;
    }
    seen.add(profile.profileUrl);
    return true;
  });
}

/**
 * Validates array of profiles
 * @param {Array} profiles - Array of profiles to validate
 * @returns {Array} Array of valid profiles only
 */
export function validateProfiles(profiles) {
  if (!Array.isArray(profiles)) {
    return [];
  }

  return profiles.filter(profile => {
    return profile &&
           typeof profile.name === 'string' && profile.name.length > 0 &&
           typeof profile.profileUrl === 'string' && profile.profileUrl.length > 0;
  });
}

/**
 * Validates a single profile against entity schema
 * @param {Object} profile - Profile to validate
 * @returns {boolean} True if valid
 */
export function validateProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    return false;
  }

  return typeof profile.name === 'string' &&
         typeof profile.profileUrl === 'string' &&
         profile.name.length > 0 &&
         profile.profileUrl.length > 0;
}

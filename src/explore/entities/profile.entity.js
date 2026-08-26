/**
 * Profile schema — all extractable fields from a LinkedIn profile page.
 * Used to ensure consistent data structure when scraping visited profiles.
 */

export const PROFILE_SCHEMA = {
  // Basic Info
  firstName: '',
  lastName: '',
  headline: '',
  about: '',

  // Location & Contact
  location: '',
  email: '',
  phone: '',
  website: '',
  social: '',
  address: '',

  // Professional
  connectionCount: 0,
  followerCount: 0,

  // Experience (array of objects)
  experiences: [],

  // Education (array)
  education: [],

  // Skills (array)
  skills: [],

  // Languages (array)
  languages: [],

  // Metadata
  profileUrl: '',
  source: 'linkedin', // linkedin | sales-navigator
  scrapingStatus: 'pending', // pending | success | partial | failed
  scrapedAt: null,
  scrapingErrors: [], // array of field names that failed to scrape
};

// Experience object schema
export const EXPERIENCE_SCHEMA = {
  title: '',
  company: '',
  companyUrl: '',
  location: '',
  startDate: '',
  endDate: '',
  duration: '', // e.g., "2 years 3 months"
  description: '',
};

// Education object schema
export const EDUCATION_SCHEMA = {
  school: '',
  degree: '',
  fieldOfStudy: '',
  startYear: '',
  endYear: '',
};

// Skill object schema
export const SKILL_SCHEMA = {
  name: '',
  endorsementCount: 0,
};

// Language object schema
export const LANGUAGE_SCHEMA = {
  name: '',
  proficiency: '', // Elementary | Limited | Professional | Full
};

/**
 * Create a blank profile object with all fields from schema
 * @param {string} profileUrl - LinkedIn profile URL
 * @returns {Object} Empty profile object matching schema
 */
export function createEmptyProfile(profileUrl = '') {
  return {
    ...PROFILE_SCHEMA,
    profileUrl,
    scrapedAt: new Date().toISOString(),
  };
}


/**
 * Sales Navigator detail scraper (Flow 2 — "Capture Details" visiting).
 *
 * Extracts detailed data from a Sales Navigator lead page (data-sn-view-name
 * based). This is a verbatim port of the original working profileScraper — do
 * not change its behavior. The LinkedIn equivalent lives in
 * ../linkedin/detailScraper.js.
 *
 * All DOM selector strings live in ./selectors.js (DETAIL.*). Update a selector
 * there — both scrapers pick it up automatically.
 */

import { DETAIL, SELECTORS } from './selectors';
import {
  createEmptyProfile,
  EXPERIENCE_SCHEMA,
  EDUCATION_SCHEMA,
  SKILL_SCHEMA,
  LANGUAGE_SCHEMA,
} from 'explore/entities/profile.entity';

/**
 * Main scraper function — extracts all available data from current profile page
 * Tries multiple strategies: embedded JSON first, then DOM selectors
 * @param {string} profileUrl - The profile URL (passed explicitly to ensure accuracy)
 * @returns {Object} Profile data object with all fields
 */
export function scrapeProfileData(profileUrl) {
  const profile = createEmptyProfile(profileUrl);
  profile.source = 'sales-navigator'; // Explicitly set source for detail capture
  const errors = [];

  console.log('[Scraper] === Starting scrape ===');

  // Collect debug info to send back with the profile
  const allSections = document.querySelectorAll('[data-sn-view-name]');
  const sectionNames = Array.from(allSections).map(s => s.getAttribute('data-sn-view-name'));

  profile._debugInfo = {
    pageTitle: document.title,
    pageUrl: window.location.href,
    totalSections: allSections.length,
    sectionNames: sectionNames,
    hasCurrentRole: !!document.querySelector(DETAIL.CURRENT_ROLE),
    hasContactInfo: !!document.querySelector(DETAIL.CONTACT_SECTION),
    hasAbout: !!document.querySelector(DETAIL.ABOUT_SECTION),
    bodyTextLength: document.body?.textContent?.length || 0,
    h1Count: document.querySelectorAll('h1').length,
    h1Texts: Array.from(document.querySelectorAll('h1')).map(h => h.textContent.trim().substring(0, 50)),
  };

  console.log('[Scraper] Debug info:', profile._debugInfo);

  // Try to extract from embedded JSON first (most reliable)
  try {
    const jsonData = extractFromEmbeddedJSON();
    // Only use JSON data if we actually found meaningful content (firstName or headline)
    if (jsonData && (jsonData.firstName || jsonData.headline)) {
      Object.assign(profile, jsonData);
      console.log('[Scraper] Extracted data from embedded JSON');
      return profile;
    }
  } catch (e) {
    console.log('[Scraper] JSON extraction failed, trying DOM selectors');
  }

  try {
    // Basic info
    const basicInfo = scrapeBasicInfo();
    Object.assign(profile, basicInfo);
  } catch (e) {
    errors.push('basicInfo');
  }

  try {
    // Contact info
    const contactInfo = scrapeContactInfo();
    Object.assign(profile, contactInfo);
  } catch (e) {
    errors.push('contactInfo');
  }

  try {
    // Professional stats
    const stats = scrapeProfessionalStats();
    Object.assign(profile, stats);
  } catch (e) {
    errors.push('professionalStats');
  }

  try {
    // Experience
    profile.experiences = scrapeExperience();
  } catch (e) {
    errors.push('experience');
    profile.experiences = [];
  }

  try {
    // Education
    profile.education = scrapeEducation();
  } catch (e) {
    errors.push('education');
    profile.education = [];
  }

  try {
    // Skills
    profile.skills = scrapeSkills();
  } catch (e) {
    errors.push('skills');
    profile.skills = [];
  }

  try {
    // Languages
    profile.languages = scrapeLanguages();
  } catch (e) {
    errors.push('languages');
    profile.languages = [];
  }

  // Set scraping status
  profile.scrapingErrors = errors;
  profile.scrapingStatus = errors.length === 0 ? 'success' : 'partial';

  // Add debug info about what we found
  const contactSection = document.querySelector(DETAIL.CONTACT_SECTION);
  if (contactSection) {
    const allLinks = contactSection.querySelectorAll('a[href]');
    profile._debugInfo = profile._debugInfo || {};
    profile._debugInfo.contactLinks = Array.from(allLinks).map(a => ({
      href: a.getAttribute('href'),
      text: a.textContent.trim().substring(0, 50)
    }));

    // Debug: include the actual HTML of contact section (truncated)
    profile._debugInfo.contactSectionHTML = contactSection.innerHTML.substring(0, 2000);
  }

  // Check if "connections" text is anywhere on the page
  const bodyText = document.body.textContent || '';
  const connectionMatches = bodyText.match(/(\d+\+?\s*connections?)/gi);
  profile._debugInfo = profile._debugInfo || {};
  profile._debugInfo.bodyHasConnections = connectionMatches ? connectionMatches.slice(0, 5) : [];

  return profile;
}

/**
 * Extract profile data from LinkedIn's embedded JSON (most reliable method)
 * LinkedIn embeds profile data in script tags
 */
function extractFromEmbeddedJSON() {
  const data = {};

  try {
    // Look for embedded JSON in script tags
    const scripts = document.querySelectorAll(DETAIL.JSON_LD);

    for (const script of scripts) {
      try {
        const json = JSON.parse(script.textContent);

        // LinkedIn embeds profile data in specific format
        if (json.name) {
          const nameParts = json.name.split(' ');
          data.firstName = nameParts[0] || '';
          data.lastName = nameParts.slice(1).join(' ') || '';
        }

        if (json.headline) data.headline = json.headline;
        if (json.description) data.about = json.description;
        if (json.jobTitle) data.headline = json.jobTitle;
        if (json.url) data.profileUrl = json.url;

        // Return if we found meaningful data
        if (data.firstName || data.headline) {
          return data;
        }
      } catch (e) {
        // Skip if not valid JSON
      }
    }

    // Also try meta tags
    const nameEl = document.querySelector(DETAIL.OG_TITLE);
    if (nameEl?.content) {
      const nameParts = nameEl.content.split(' | ')[0].trim().split(' ');
      if (nameParts.length > 0) {
        data.firstName = nameParts[0] || '';
        data.lastName = nameParts.slice(1).join(' ') || '';
      }
    }

    const descriptionEl = document.querySelector(DETAIL.OG_DESCRIPTION);
    if (descriptionEl?.content) {
      data.headline = descriptionEl.content;
    }

    return data;
  } catch (e) {
    return {};
  }
}

/**
 * Scrape basic profile info (name, headline, about)
 */
function scrapeBasicInfo() {
  const info = {
    firstName: '',
    lastName: '',
    headline: '',
    about: '',
  };

  console.log('[Scraper] Starting basicInfo extraction...');
  console.log('[Scraper] Page title:', document.title);
  console.log('[Scraper] Page URL:', window.location.href);

  // Name — Sales Navigator uses data-x--lead--name or data-anonymize="person-name"
  const nameSelectors = [
    DETAIL.NAME_H1_GENERIC,
    DETAIL.NAME_SN,
    DETAIL.NAME_H1,
    DETAIL.NAME_ANONYMIZE,
  ];

  let nameEl = findElement(nameSelectors);

  // Filter out page title h1s (those with class="a11y-text")
  if (nameEl && nameEl.className && nameEl.className.includes('a11y-text')) {
    console.log('[Scraper] Skipping page title h1, looking for actual profile name...');
    nameEl = null;
    // Try more specific selectors
    const profileNameEl = document.querySelector(DETAIL.NAME_SN) ||
                         document.querySelector(DETAIL.NAME_H1);
    if (profileNameEl) {
      nameEl = profileNameEl;
    }
  }

  console.log('[Scraper] Name element found:', !!nameEl, nameEl?.textContent?.substring(0, 50));

  if (nameEl) {
    const fullName = nameEl.textContent.trim();
    // Filter out common false positives
    if (!fullName.includes('Lead Page') && !fullName.includes('Sales Navigator')) {
      const parts = fullName.split(' ');
      info.firstName = parts[0] || '';
      info.lastName = parts.slice(1).join(' ') || '';
      console.log('[Scraper] Parsed name:', info.firstName, info.lastName);
    }
  }

  // Headline — scope to top card section
  const topCard = document.querySelector(DETAIL.TOPCARD);

  if (topCard) {
    const headlineEl = topCard.querySelector(DETAIL.HEADLINE);
    if (headlineEl) {
      const headlineText = headlineEl.textContent.trim();
      if (headlineText && !headlineText.includes('Lead Page') && headlineText.length < 200) {
        info.headline = headlineText;
      }
    }
  } else {
    // Fallback: any data-anonymize="headline"
    const headlineEl = document.querySelector(DETAIL.HEADLINE);
    if (headlineEl) {
      info.headline = headlineEl.textContent.trim();
    }
  }
  console.log('[Scraper] Headline:', info.headline || '(empty)');

  // About section
  const aboutSelectors = [
    DETAIL.ABOUT_TEXT,
    `#about-section ${DETAIL.ABOUT_TEXT}`,
  ];

  const aboutEl = findElement(aboutSelectors);
  console.log('[Scraper] About element found:', !!aboutEl);
  info.about = aboutEl?.textContent.trim() || '';

  return info;
}

/**
 * Scrape contact information
 */
function scrapeContactInfo() {
  const info = {
    location: '',
    email: '',
    phone: '',
    website: '',
    social: '',
    address: '',
  };

  console.log('[Scraper] Looking for contact information...');

  // Location — scope to top card section
  const topCard = document.querySelector(DETAIL.TOPCARD);
  if (topCard) {
    // Look at all small text divs within top card
    const smallDivs = topCard.querySelectorAll(DETAIL.TOPCARD_SMALL_DIVS);
    for (const div of smallDivs) {
      const text = div.textContent.trim();
      // Location patterns: "Area", "City", country names, etc.
      // Skip connection count (contains "connections")
      if (text && !text.includes('connection') && !text.includes('follower') && text.length < 100) {
        // Locations usually have area/region keywords or are 2-5 words
        if (text.match(/Area|City|Region|Country|States|Kingdom|Province/i) ||
            (text.split(',').length >= 1 && text.split(' ').length <= 6 && /^[A-Z]/.test(text))) {
          info.location = text;
          break;
        }
      }
    }
  }
  console.log('[Scraper] Location:', info.location || '(empty)');

  // Use LinkedIn's data-anonymize attributes — most reliable
  // These work both in the contact info section and the modal

  // Phone — data-anonymize="phone" or tel: link
  const phoneEl = document.querySelector(DETAIL.PHONE) ||
                  document.querySelector(DETAIL.PHONE_LINK);
  if (phoneEl) {
    info.phone = (phoneEl.textContent.trim() || phoneEl.href?.replace('tel:', '') || '').trim();
  }

  // Email — data-anonymize="email" or mailto: link
  const emailEl = document.querySelector(DETAIL.EMAIL) ||
                  document.querySelector(DETAIL.EMAIL_LINK);
  if (emailEl) {
    info.email = (emailEl.textContent.trim() || emailEl.href?.replace('mailto:', '') || '').trim();
  }

  // Website — look in contact info section for external links (non-tel:, non-LinkedIn, non-Bing)
  const contactSection = document.querySelector(DETAIL.CONTACT_SECTION);
  if (contactSection) {
    // Look at the address/list which contains the contact links
    const addressEl = contactSection.querySelector('address') || contactSection;
    const allLinks = addressEl.querySelectorAll('a[href]');

    console.log('[Scraper] Found', allLinks.length, 'links in contact section');

    for (const link of allLinks) {
      const href = link.getAttribute('href') || '';
      console.log('[Scraper] Contact link:', href);

      // Skip tel:, mailto:, LinkedIn, Bing, Google search
      if (href &&
          href.startsWith('http') &&
          !href.includes('linkedin.com') &&
          !href.includes('bing.com') &&
          !href.includes('google.com')) {
        info.website = href;
        console.log('[Scraper] Website found:', href);
        break;
      }
    }
  }

  // Last resort: data-anonymize="url" anywhere on page
  if (!info.website) {
    const urlEl = document.querySelector(DETAIL.URL);
    if (urlEl) {
      info.website = urlEl.getAttribute('href') || urlEl.href || urlEl.textContent.trim() || '';
    }
  }

  console.log('[Scraper] Contact info:', { location: info.location, email: info.email, phone: info.phone, website: info.website });

  return info;
}

/**
 * Scrape professional statistics (connections, followers)
 */
function scrapeProfessionalStats() {
  const stats = {
    connectionCount: 0,
    followerCount: 0,
  };

  // Connection count — find divs that have direct text like "500+ connections"
  const topCard = document.querySelector(DETAIL.TOPCARD);

  if (topCard) {
    // Find ALL divs in topCard
    const divs = topCard.querySelectorAll('div');
    for (const div of divs) {
      // Get only the text that's directly in this div (not from nested elements)
      let directText = '';
      for (const child of div.childNodes) {
        if (child.nodeType === 3) { // TEXT_NODE
          directText += child.textContent;
        }
      }
      directText = directText.trim();

      // Check if this matches "500+ connections" exactly
      const match = directText.match(/^(\d+(?:,\d+)*)\+?\s*connections?$/i);
      if (match && !directText.toLowerCase().includes('mutual')) {
        stats.connectionCount = parseInt(match[1].replace(/,/g, ''), 10) || 0;
        console.log('[Scraper] Found connection in div text:', directText);
        break;
      }

      // Also check followers
      const followerMatch = directText.match(/^(\d+(?:,\d+)*)\+?\s*followers?$/i);
      if (followerMatch) {
        stats.followerCount = parseInt(followerMatch[1].replace(/,/g, ''), 10) || 0;
      }
    }
  }

  console.log('[Scraper] Connections:', stats.connectionCount, 'Followers:', stats.followerCount);
  return stats;
}

/**
 * Scrape experience section
 * Extracts from feature-lead-experience (full experience) or lead-current-role (current jobs)
 */
function scrapeExperience() {
  const experiences = [];
  const seenTitles = new Set(); // Avoid duplicates

  // Try the full experience section first
  const fullExpSection = document.querySelector(DETAIL.EXPERIENCE_SECTION);
  const currentRoleSection = document.querySelector(DETAIL.CURRENT_ROLE);

  // Use full experience if available, otherwise current roles
  const sections = [fullExpSection, currentRoleSection].filter(Boolean);

  sections.forEach(section => {
    // Get all list items in the section
    const expItems = section.querySelectorAll('li');

    expItems.forEach(item => {
      const exp = { ...EXPERIENCE_SCHEMA };

      // Job title — data-anonymize="job-title"
      const titleEl = item.querySelector(DETAIL.JOB_TITLE);
      if (titleEl) {
        exp.title = titleEl.textContent.trim();
      }

      // Company — data-anonymize="company-name"
      const companyEl = item.querySelector(DETAIL.COMPANY_NAME);
      if (companyEl) {
        exp.company = companyEl.textContent.trim();
        // Get company URL from link href
        const companyLink = item.querySelector(DETAIL.COMPANY_LINK);
        exp.companyUrl = companyLink?.href || '';
      }

      // Duration text: "Jan 2018–Present" or "8 yrs 5 mos"
      const allText = item.textContent;
      const dateMatch = allText.match(/(\w+\s+\d{4})\s*[–-]\s*(\w+\s+\d{4}|Present)/);
      if (dateMatch) {
        exp.startDate = dateMatch[1].trim();
        exp.endDate = dateMatch[2].trim();
      }

      // Duration like "8 yrs 5 mos"
      const durationMatch = allText.match(/(\d+\s*yrs?\s*(\d+\s*mos?)?|\d+\s*mos?)/);
      if (durationMatch) {
        exp.duration = durationMatch[0].trim();
      }

      // Avoid duplicates and add to list
      const key = `${exp.title}|${exp.company}`;
      if ((exp.title || exp.company) && !seenTitles.has(key)) {
        seenTitles.add(key);
        experiences.push(exp);
      }
    });
  });

  // Also extract "Also worked at" companies (if visible)
  const alsoWorkedSection = currentRoleSection?.querySelector('p');
  if (alsoWorkedSection && alsoWorkedSection.textContent.includes('Also worked at')) {
    const companyLinks = alsoWorkedSection.querySelectorAll(SELECTORS.COMPANY);
    companyLinks.forEach(link => {
      const company = link.textContent.trim();
      const key = `|${company}`;
      if (company && !seenTitles.has(key)) {
        seenTitles.add(key);
        experiences.push({
          ...EXPERIENCE_SCHEMA,
          company,
          companyUrl: link.href || '',
          title: '(previous role)',
        });
      }
    });
  }

  console.log('[Scraper] Found', experiences.length, 'total experiences');
  return experiences;
}

/**
 * Scrape education section
 */
function scrapeEducation() {
  const education = [];

  const eduItems = findAllElements(DETAIL.EDUCATION_ITEMS);

  eduItems.forEach(item => {
    const edu = { ...EDUCATION_SCHEMA };

    // School name
    edu.school = findTextContent(item, DETAIL.EDUCATION_SCHOOL);

    // Degree
    edu.degree = findTextContent(item, DETAIL.EDUCATION_DEGREE);

    // Field of study
    edu.fieldOfStudy = findTextContent(item, DETAIL.EDUCATION_FIELD);

    // Years
    const yearsText = findTextContent(item, DETAIL.EDUCATION_DATE);

    if (yearsText) {
      const [start, end] = yearsText.split('–').map(d => d.trim());
      edu.startYear = start || '';
      edu.endYear = end || '';
    }

    if (edu.school || edu.degree) {
      education.push(edu);
    }
  });

  return education;
}

/**
 * Scrape skills section
 */
function scrapeSkills() {
  const skills = [];

  const skillItems = findAllElements(DETAIL.SKILLS_ITEMS);

  skillItems.forEach(item => {
    const skill = { ...SKILL_SCHEMA };

    // Skill name
    skill.name = findTextContent(item, DETAIL.SKILL_NAME);

    // Endorsement count
    const endorsementText = findTextContent(item, DETAIL.SKILL_ENDORSEMENT);

    if (endorsementText) {
      const match = endorsementText.match(/(\d+)/);
      skill.endorsementCount = match ? parseInt(match[1], 10) : 0;
    }

    if (skill.name) {
      skills.push(skill);
    }
  });

  return skills;
}

/**
 * Scrape languages section
 */
function scrapeLanguages() {
  const languages = [];

  const langItems = findAllElements(DETAIL.LANGUAGES_ITEMS);

  langItems.forEach(item => {
    const lang = { ...LANGUAGE_SCHEMA };

    // Language name
    lang.name = findTextContent(item, DETAIL.LANGUAGE_NAME);

    // Proficiency
    lang.proficiency = findTextContent(item, DETAIL.LANGUAGE_PROFICIENCY);

    if (lang.name) {
      languages.push(lang);
    }
  });

  return languages;
}

/**
 * Helper: Find single element from array of selectors
 */
function findElement(selectors) {
  if (!Array.isArray(selectors)) return null;
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) return el;
  }
  return null;
}

/**
 * Helper: Find all elements from array of selectors
 */
function findAllElements(selectors) {
  if (!Array.isArray(selectors)) return [];
  for (const selector of selectors) {
    const els = document.querySelectorAll(selector);
    if (els.length > 0) return Array.from(els);
  }
  return [];
}

/**
 * Helper: Extract text content from element using selector fallbacks
 */
function findTextContent(parent, selectors) {
  if (!parent) return '';
  if (!Array.isArray(selectors)) return '';

  for (const selector of selectors) {
    const el = parent.querySelector(selector);
    if (el) {
      return el.textContent.trim();
    }
  }
  return '';
}

/**
 * Helper: Parse date range text "Jan 2020 – Jan 2023"
 */
function parseDateRange(text) {
  const parts = text.split('–').map(p => p.trim());
  return {
    start: parts[0] || '',
    end: parts[1] || '',
  };
}

/**
 * Helper: Calculate duration between two date strings
 * Returns string like "2 years 3 months" or empty string if can't calculate
 */
function calculateDuration(startStr, endStr) {
  try {
    // Try to parse month/year format: "Jan 2020"
    const startMatch = startStr.match(/(\w+)\s(\d{4})/);
    const endMatch = endStr.match(/(\w+)\s(\d{4})/);

    if (!startMatch || !endMatch) return '';

    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];

    const startMonth = months.indexOf(startMatch[1]) || 0;
    const startYear = parseInt(startMatch[2], 10);
    const endMonth = months.indexOf(endMatch[1]) || 0;
    const endYear = parseInt(endMatch[2], 10);

    let years = endYear - startYear;
    let months_diff = endMonth - startMonth;

    if (months_diff < 0) {
      years--;
      months_diff += 12;
    }

    const parts = [];
    if (years > 0) parts.push(`${years} year${years > 1 ? 's' : ''}`);
    if (months_diff > 0) parts.push(`${months_diff} month${months_diff > 1 ? 's' : ''}`);

    return parts.join(' ') || '';
  } catch (e) {
    return '';
  }
}

/**
 * Prepares a Sales Navigator lead page for scraping by expanding hidden
 * sections (contact info modal + about "show more"). Moved verbatim from the
 * message handler so all Sales-Nav-specific DOM logic lives together.
 */
export async function prepareProfilePage() {
  await openContactInfoModal();
  await expandAboutSection();
}

/**
 * Click the "Show all" button on contact info to open the modal with full details
 */
async function openContactInfoModal() {
  try {
    // Find the "Show all" button in contact info section
    const contactSection = document.querySelector(DETAIL.CONTACT_SECTION);
    if (!contactSection) return;

    const buttons = contactSection.querySelectorAll('button');
    let showAllBtn = null;
    for (const btn of buttons) {
      const text = btn.textContent.trim();
      if (text.toLowerCase().includes('show all')) {
        showAllBtn = btn;
        break;
      }
    }

    if (showAllBtn) {
      console.log('[LinkedIn Capture] Clicking Show all button to reveal contact info');
      showAllBtn.click();
      // Wait for modal to appear
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  } catch (error) {
    console.error('[LinkedIn Capture] Error opening contact modal:', error);
  }
}

/**
 * Click the "Show more" button on about section to expand full bio
 */
async function expandAboutSection() {
  try {
    const aboutSection = document.querySelector(DETAIL.ABOUT_SECTION);
    if (!aboutSection) return;

    const buttons = aboutSection.querySelectorAll('button');
    let showMoreBtn = null;
    for (const btn of buttons) {
      const text = btn.textContent.trim();
      if (text.toLowerCase().includes('show more') || text.toLowerCase().includes('more')) {
        showMoreBtn = btn;
        break;
      }
    }

    if (showMoreBtn) {
      console.log('[LinkedIn Capture] Clicking Show more button to expand about section');
      showMoreBtn.click();
      // Wait for section to expand
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  } catch (error) {
    console.error('[LinkedIn Capture] Error expanding about section:', error);
  }
}

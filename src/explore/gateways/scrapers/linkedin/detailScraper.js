/**
 * Regular LinkedIn detail scraper (Flow 2 — "Capture Details" visiting).
 *
 * Scrapes a public LinkedIn profile page (linkedin.com/in/<slug>) to the SAME
 * shape Sales Navigator produces, so the table/UI treats both identically:
 *   firstName, lastName, headline, about, location,
 *   connectionCount, followerCount,
 *   experiences[], education[], skills[], languages[]
 *
 * All DOM selector strings live in ./selectors.js (DETAIL.*). Update a selector
 * there — both scrapers pick it up automatically.
 *
 * LinkedIn's profile DOM is heavily class-obfuscated (e.g. `f6f8855e`), so we
 * anchor on the few STABLE things instead of class names:
 *   - sections carry `componentkey` ids ("...About", "...ExperienceTopLevelSection")
 *     and visible <h2> headings ("About", "Experience", "Education", ...)
 *   - companies   → a[href*="/company/"]
 *   - schools     → a[href*="/school/"]
 *   - descriptions→ [data-testid="expandable-text-box"]
 *   - prominent text (name/title/company/school) uses the class `f6f8855e`
 *
 * This is isolated from the Sales Navigator scraper — neither imports the other.
 */

import { DETAIL } from './selectors';
import {
  createEmptyProfile,
  EXPERIENCE_SCHEMA,
  EDUCATION_SCHEMA,
  SKILL_SCHEMA,
  LANGUAGE_SCHEMA,
} from 'explore/entities/profile.entity';

/**
 * Main entry — extract everything available from the current /in/ page.
 * @param {string} profileUrl
 * @returns {Object} profile matching the shared schema
 */
export function scrapeProfileData(profileUrl) {
  const profile = createEmptyProfile(profileUrl);
  profile.source = 'linkedin'; // Explicitly set source for detail capture
  const errors = [];

  // Rich diagnostics so we can see what the live DOM exposes (class names and
  // section structure change often). Surfaced in the background console.
  const expSection = findSection('Experience', DETAIL.SECTION_EXPERIENCE) || findSection('Experience');
  const eduSection = findSection('Education', DETAIL.SECTION_EDUCATION);
  profile._debugInfo = {
    scraper: 'linkedin',
    pageTitle: document.title,
    pageUrl: window.location.href,
    h2Headings: Array.from(document.querySelectorAll('h2'))
      .map(h => clean(h.textContent))
      .filter(Boolean)
      .slice(0, 20),
    prominentCount: document.querySelectorAll(`.${DETAIL.PROMINENT_CLASS}`).length,
    componentKeysSample: Array.from(document.querySelectorAll('[componentkey]'))
      .map(el => el.getAttribute('componentkey'))
      .filter(k => /Experience|Education|Skill|Language|entity-collection/i.test(k))
      .slice(0, 15),
    foundExperienceSection: !!expSection,
    experienceItemCount: expSection
      ? expSection.querySelectorAll(DETAIL.COLLECTION_ITEM).length
      : 0,
    foundEducationSection: !!eduSection,
    companyLinks: document.querySelectorAll(DETAIL.COMPANY_LINK).length,
    schoolLinks: document.querySelectorAll(DETAIL.SCHOOL_LINK).length,
  };

  console.log('[LinkedIn Scraper] Debug:', profile._debugInfo);

  try {
    Object.assign(profile, scrapeBasicInfo());
  } catch (e) {
    errors.push('basicInfo');
  }

  try {
    profile.about = scrapeAbout();
  } catch (e) {
    errors.push('about');
  }

  try {
    Object.assign(profile, scrapeStats());
  } catch (e) {
    errors.push('stats');
  }

  try {
    profile.experiences = scrapeExperience();
  } catch (e) {
    errors.push('experience');
    profile.experiences = [];
  }

  try {
    profile.education = scrapeEducation();
  } catch (e) {
    errors.push('education');
    profile.education = [];
  }

  try {
    profile.skills = scrapeSkills();
  } catch (e) {
    errors.push('skills');
    profile.skills = [];
  }

  try {
    profile.languages = scrapeLanguages();
  } catch (e) {
    errors.push('languages');
    profile.languages = [];
  }

  // Metadata fallback for anything basicInfo missed (name/headline).
  if (!profile.firstName && !profile.headline) {
    try {
      Object.assign(profile, scrapeFromMetadata());
    } catch (e) {
      errors.push('metadata');
    }
  }

  profile.scrapingErrors = errors;
  const gotCore = profile.firstName || profile.headline || profile.experiences.length;
  profile.scrapingStatus = gotCore ? (errors.length === 0 ? 'success' : 'partial') : 'partial';

  return profile;
}

// ---------------------------------------------------------------------------
// Basic info: name, headline, location
// ---------------------------------------------------------------------------

function scrapeBasicInfo() {
  const info = { firstName: '', lastName: '', headline: '', title: '', company: '', location: '', connectionDegree: null };

  const topcard = getTopcard();
  const scope = topcard || document;

  // Name — the topcard's heading (h1 on most layouts, h2 on the SDUI layout).
  const nameEl = scope.querySelector('h1') || scope.querySelector('h2');
  if (nameEl) {
    const full = clean(nameEl.textContent);
    if (full && !/^(about|experience|education|skills)$/i.test(full)) {
      const parts = full.split(' ');
      info.firstName = parts[0] || '';
      info.lastName = parts.slice(1).join(' ') || '';
    }
  }

  if (topcard) {
    // The current LinkedIn topcard no longer marks the headline with a stable
    // class, so we read positionally. Collect the topcard's <p> lines in DOM
    // order, dropping the name, connection-degree badges ("· 1st"), bare
    // separators ("·"), the "Contact info" link, and connection/follower
    // counts. What remains is, in order: [headline, current company, location].
    const nameText = `${info.firstName} ${info.lastName}`.trim();
    const lines = [];
    for (const p of topcard.querySelectorAll('p')) {
      const text = clean(p.textContent);
      if (!text || text.length > 200) continue;
      if (text === nameText) continue;
      const degreeMatch = text.match(/^[•·]\s*(\d+)(?:st|nd|rd|th)$/i);
      if (degreeMatch) {
        // Connection-degree badge ("· 2nd"). Capture it (first one wins) and
        // drop it from the positional lines. 1st→1, 2nd→2, 3rd/3rd+→3.
        if (info.connectionDegree === null) {
          const d = parseInt(degreeMatch[1], 10);
          info.connectionDegree = d <= 1 ? 1 : d === 2 ? 2 : 3;
        }
        continue;
      }
      // Drop separators, the "Contact info" link, connection/follower counts,
      // and the pronoun line ("He/Him") that sits between the name and headline.
      if (isTopcardNoiseLine(text)) continue;
      lines.push({ text, hasLink: !!p.querySelector('a'), isLoc: isLocationLike(text) });
    }

    // Headline / title — the first line after the name.
    if (lines[0]) {
      info.headline = lines[0].text.slice(0, 250);
      info.title = info.headline;
    }

    // Location — the first location-like line past the headline that isn't a link.
    const locIdx = lines.findIndex((l, i) => i > 0 && l.isLoc && !l.hasLink);
    if (locIdx !== -1) info.location = lines[locIdx].text;

    // Company — a line between headline and location that is neither a location
    // nor a link (the "Company · School" subline under the headline).
    const companyLine = lines.find(
      (l, i) => i > 0 && i !== locIdx && !l.isLoc && !l.hasLink,
    );
    if (companyLine) info.company = companyLine.text;
  }

  return info;
}

/**
 * The topcard is the first profile card holding name / headline / company /
 * location. Older layouts carry a `componentkey` containing "Topcard" or wrap
 * it in a <section>; the current SDUI layout has neither and puts the name in
 * an <h2>, so we walk up from the name heading to the first ancestor that holds
 * at least two MEANINGFUL <p> lines (headline + location). Meaningful excludes
 * the pronoun/degree/separator lines that share the name's immediate wrapper —
 * counting raw <p>s would otherwise stop at that inner block ("He/Him", "· 1st",
 * "· 2nd") and miss the headline/company/location entirely.
 */
function getTopcard() {
  const byKey = document.querySelector(DETAIL.TOPCARD);
  if (byKey) return byKey.closest('section') || byKey;

  const heading = document.querySelector('h1') || document.querySelector('h2');
  if (!heading) return null;

  const section = heading.closest('section');
  if (section) return section;

  const nameText = clean(heading.textContent);
  let el = heading.parentElement;
  for (let i = 0; i < 8 && el; i++) {
    const meaningful = Array.from(el.querySelectorAll('p'))
      .map(p => clean(p.textContent))
      .filter(t => t && t !== nameText && !isTopcardNoiseLine(t));
    if (meaningful.length >= 2) return el;
    el = el.parentElement;
  }
  return heading.parentElement;
}

/**
 * Topcard <p> lines that are never the headline / company / location:
 * connection-degree badges ("· 2nd"), bare separators ("·"), the "Contact info"
 * link, connection/follower counts, and the pronoun line ("He/Him").
 */
function isTopcardNoiseLine(text) {
  if (/^[•·]\s*\d+(st|nd|rd|th)$/i.test(text)) return true; // degree badge
  if (/^[•·]$/.test(text)) return true;                     // bare separator
  if (/^contact info$/i.test(text)) return true;
  if (/\d[\d,]*\+?\s*(connections?|followers?)/i.test(text)) return true;
  if (isPronounLine(text)) return true;
  return false;
}

/**
 * True for a LinkedIn pronoun line such as "He/Him", "She/Her", "They/Them",
 * "He/They". Matches only lines made entirely of known pronoun tokens joined by
 * "/", so real headlines/locations (which may contain "/") are never dropped.
 */
function isPronounLine(text) {
  const parts = text.split('/').map(t => t.trim().toLowerCase());
  if (parts.length < 2 || parts.length > 3) return false;
  const PRONOUNS = new Set([
    'he', 'him', 'his', 'she', 'her', 'hers', 'they', 'them', 'theirs',
    'ze', 'zie', 'zir', 'hir', 'xe', 'xem', 'xyr', 'per', 'pers', 'ey', 'em',
    'it', 'its',
  ]);
  return parts.every(p => PRONOUNS.has(p));
}

// ---------------------------------------------------------------------------
// About
// ---------------------------------------------------------------------------

function scrapeAbout() {
  const section = findSection('About', DETAIL.SECTION_ABOUT);
  if (!section) return '';
  const box = section.querySelector(DETAIL.EXPANDABLE_TEXT);
  const text = clean((box || section).textContent);
  // Strip the leading "About" heading if we fell back to the whole section.
  return text.replace(/^About\s*/i, '').trim();
}

// ---------------------------------------------------------------------------
// Stats: connections, followers
// ---------------------------------------------------------------------------

function scrapeStats() {
  const stats = { connectionCount: 0, followerCount: 0 };

  // Connections: "500+" sits in the <p> right before a <p> reading "connections".
  const connLabel = Array.from(document.querySelectorAll('p'))
    .find(p => /^connections?$/i.test(clean(p.textContent)));
  if (connLabel) {
    const prev = connLabel.previousElementSibling;
    const m = clean(prev?.textContent || '').match(/([\d,]+)\+?/);
    if (m) stats.connectionCount = toInt(m[1]);
  }

  // Followers: single line "2,420 followers".
  const followerEl = Array.from(document.querySelectorAll('p'))
    .find(p => /^[\d,]+\+?\s*followers?$/i.test(clean(p.textContent)));
  if (followerEl) {
    const m = clean(followerEl.textContent).match(/([\d,]+)\+?/);
    if (m) stats.followerCount = toInt(m[1]);
  }

  return stats;
}

// ---------------------------------------------------------------------------
// Experience
// ---------------------------------------------------------------------------

function scrapeExperience() {
  const section =
    findSection('Experience', DETAIL.SECTION_EXPERIENCE) || findSection('Experience');
  if (!section) return [];

  const experiences = [];
  const seen = new Set();
  const items = section.querySelectorAll(DETAIL.COLLECTION_ITEM);

  items.forEach(item => {
    const companyLink = item.querySelector(DETAIL.COMPANY_LINK);
    const companyUrl = companyLink ? cleanUrl(companyLink.href) : '';

    // Grouped layout: one company header + a <ul> of role <li>s.
    const roleItems = Array.from(item.querySelectorAll('ul > li')).filter(li =>
      li.querySelector(`.${DETAIL.PROMINENT_CLASS}`)
    );

    if (roleItems.length > 0) {
      const company = clean(prominentText(companyLink) || prominentText(item));
      roleItems.forEach(li => addExperience(experiences, seen, parseRole(li, company, companyUrl)));
    } else {
      // Single layout: title + company + dates inside the company link block.
      addExperience(experiences, seen, parseSingleExperience(item, companyUrl));
    }
  });

  return experiences;
}

/**
 * Parse one role <li> from a grouped (multi-role) company block.
 */
function parseRole(li, company, companyUrl) {
  const exp = { ...EXPERIENCE_SCHEMA, company, companyUrl };
  exp.title = clean(prominentText(li));
  applyDates(exp, li.textContent);
  exp.description = descriptionOf(li);
  return exp;
}

/**
 * Parse a single-role experience item (title is prominent, company is the next
 * plain line).
 */
function parseSingleExperience(item, companyUrl) {
  const exp = { ...EXPERIENCE_SCHEMA, companyUrl };

  const block = item.querySelector(DETAIL.COMPANY_LINK) || item;
  const ps = Array.from(block.querySelectorAll('p'));

  // First prominent <p> = title; the following non-date <p> = company.
  const titleEl = ps.find(p => p.className.includes(DETAIL.PROMINENT_CLASS));
  exp.title = clean(titleEl?.textContent || '');

  for (const p of ps) {
    if (p === titleEl) continue;
    const text = clean(p.textContent);
    if (!text || hasDate(text) || isLocationLike(text)) continue;
    exp.company = text;
    break;
  }

  applyDates(exp, block.textContent);
  exp.description = descriptionOf(item);
  return exp;
}

function addExperience(list, seen, exp) {
  if (!exp || (!exp.title && !exp.company)) return;
  const key = `${exp.title}|${exp.company}|${exp.startDate}`;
  if (seen.has(key)) return;
  seen.add(key);
  list.push(exp);
}

// ---------------------------------------------------------------------------
// Education
// ---------------------------------------------------------------------------

function scrapeEducation() {
  const section = findSection('Education', DETAIL.SECTION_EDUCATION);
  if (!section) return [];

  const education = [];
  const seen = new Set();

  // Prefer school-link blocks; fall back to entity-collection-items.
  let items = Array.from(section.querySelectorAll(DETAIL.COLLECTION_ITEM));
  if (items.length === 0) {
    items = Array.from(section.querySelectorAll(DETAIL.SCHOOL_LINK)).map(a => a.closest('li, div') || a);
  }

  items.forEach(item => {
    const edu = { ...EDUCATION_SCHEMA };
    edu.school = clean(prominentText(item));

    const ps = Array.from(item.querySelectorAll('p'));
    const schoolEl = ps.find(p => p.className.includes(DETAIL.PROMINENT_CLASS));

    for (const p of ps) {
      if (p === schoolEl) continue;
      const text = clean(p.textContent);
      if (!text) continue;
      const years = text.match(/(\d{4})\s*[-–]\s*(\d{4})/);
      if (years) {
        edu.startYear = years[1];
        edu.endYear = years[2];
        continue;
      }
      if (!edu.degree && !/^\d/.test(text)) edu.degree = text; // "Bachelor's, Field"
    }

    const key = `${edu.school}|${edu.degree}`;
    if ((edu.school || edu.degree) && !seen.has(key)) {
      seen.add(key);
      education.push(edu);
    }
  });

  return education;
}

// ---------------------------------------------------------------------------
// Skills & Languages
// ---------------------------------------------------------------------------

function scrapeSkills() {
  const section = findSection('Skills', DETAIL.SECTION_SKILLS);
  if (!section) return [];

  const skills = [];
  const seen = new Set();
  const items = section.querySelectorAll(
    `${DETAIL.COLLECTION_ITEM}, li`
  );

  items.forEach(item => {
    const name = clean(prominentText(item)) || clean(item.querySelector('p')?.textContent || '');
    if (!name || name.length > 80 || seen.has(name)) return;
    if (/^skills?$/i.test(name)) return;
    seen.add(name);
    skills.push({ ...SKILL_SCHEMA, name });
  });

  return skills;
}

function scrapeLanguages() {
  const section = findSection('Languages', DETAIL.SECTION_LANGUAGES);
  if (!section) return [];

  const languages = [];
  const seen = new Set();
  const items = section.querySelectorAll(
    `${DETAIL.COLLECTION_ITEM}, li`
  );

  items.forEach(item => {
    const name = clean(prominentText(item)) || clean(item.querySelector('p')?.textContent || '');
    if (!name || name.length > 60 || seen.has(name)) return;
    if (/^languages?$/i.test(name)) return;
    seen.add(name);

    const lang = { ...LANGUAGE_SCHEMA, name };
    // Proficiency is usually the next plain line.
    const ps = Array.from(item.querySelectorAll('p'));
    const prof = ps.map(p => clean(p.textContent)).find(t => /proficiency|native|elementary|limited|professional/i.test(t));
    if (prof) lang.proficiency = prof;

    languages.push(lang);
  });

  return languages;
}

// ---------------------------------------------------------------------------
// Metadata fallback (JSON-LD / Open Graph)
// ---------------------------------------------------------------------------

function scrapeFromMetadata() {
  const data = {};

  const scripts = document.querySelectorAll(DETAIL.JSON_LD);
  for (const script of scripts) {
    try {
      const json = JSON.parse(script.textContent);
      const person = findPerson(json);
      if (person?.name) {
        const parts = person.name.trim().split(' ');
        data.firstName = parts[0] || '';
        data.lastName = parts.slice(1).join(' ') || '';
        if (person.jobTitle) {
          data.headline = Array.isArray(person.jobTitle) ? person.jobTitle[0] : person.jobTitle;
        }
        if (person.description) data.about = person.description;
        return data;
      }
    } catch (e) {
      // not valid JSON — skip
    }
  }

  const ogTitle = document.querySelector(DETAIL.OG_TITLE)?.content;
  if (ogTitle) {
    const parts = ogTitle.split(' | ')[0].trim().split(' ');
    data.firstName = parts[0] || '';
    data.lastName = parts.slice(1).join(' ') || '';
  }
  return data;
}

function findPerson(json) {
  if (!json) return null;
  if (json['@type'] === 'Person') return json;
  if (Array.isArray(json['@graph'])) return json['@graph'].find(n => n['@type'] === 'Person') || null;
  if (Array.isArray(json)) return json.find(n => n['@type'] === 'Person') || null;
  return null;
}

// ---------------------------------------------------------------------------
// Page preparation: scroll to load lazy sections, expand "see more"
// ---------------------------------------------------------------------------

/**
 * LinkedIn lazy-loads Experience/Education/Skills as you scroll past them, and
 * VIRTUALIZES — sections scrolled out of view can be removed from the DOM. So
 * we must:
 *   1. Scroll all the way to the bottom in small steps, dwelling at each so the
 *      intersection-observer-driven sections render.
 *   2. NOT scroll back to the top (that can unload the very sections we want).
 *      The topcard (name/headline/location) stays mounted regardless, so the
 *      scraper can still read it from the bottom.
 *   3. Expand "…more" buttons so descriptions are captured in full.
 *
 * Runs in a background tab, so we keep dwell times generous.
 */
export async function prepareProfilePage() {
  try {
    const stepPx = Math.max(window.innerHeight * 0.6, 500);
    let lastHeight = 0;
    let stable = 0;

    // Scroll down until the page stops growing (lazy sections finished loading)
    // or we hit a hard cap. Dwell at each step so observers fire.
    for (let i = 0; i < 25; i++) {
      window.scrollBy(0, stepPx);
      // Also nudge the document scrolling element in case window scroll is a no-op.
      if (document.scrollingElement) {
        document.scrollingElement.scrollTop += stepPx;
      }
      await wait(600);

      const height = document.body.scrollHeight;
      const atBottom =
        window.innerHeight + window.scrollY >= height - 50;

      if (height === lastHeight) {
        stable += 1;
      } else {
        stable = 0;
        lastHeight = height;
      }

      // Stop once the page height is stable for a few steps AND we've reached
      // the bottom — lazy content has finished loading.
      if (atBottom && stable >= 2) break;
    }

    // Expand truncated descriptions ("…more") so we capture full text.
    //
    // IMPORTANT: scope this to the sections we actually scrape. The profile's
    // "Activity" feed (loaded once we scroll to the bottom) renders its post
    // previews with the SAME expandable-text-button testid, but there the
    // "…more" control is a link to the post's permalink — clicking it navigates
    // the tab to linkedin.com/feed/update/... and aborts the scrape. So we only
    // click buttons inside the known content sections, never document-wide, and
    // skip any expander that sits inside a link (it can only navigate).
    const contentSections = [
      findSection('About', DETAIL.SECTION_ABOUT),
      findSection('Experience', DETAIL.SECTION_EXPERIENCE) || findSection('Experience'),
      findSection('Education', DETAIL.SECTION_EDUCATION),
      findSection('Skills', DETAIL.SECTION_SKILLS),
      findSection('Languages', DETAIL.SECTION_LANGUAGES),
    ].filter(Boolean);

    for (const section of contentSections) {
      const moreButtons = section.querySelectorAll(DETAIL.EXPANDABLE_BTN);
      for (const btn of moreButtons) {
        if (btn.closest('a[href]')) continue;
        try {
          btn.click();
        } catch (e) {
          // ignore individual failures
        }
      }
    }
    await wait(500);
    // Intentionally do NOT scroll back to top — virtualized sections would unload.
  } catch (e) {
    // best-effort — never block scraping
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Find a profile section by a full CSS selector (preferred) or its visible <h2>
 * heading text. The selectorOrKey can be a full selector string (e.g.
 * DETAIL.SECTION_EXPERIENCE) or a bare componentkey fragment for legacy callers.
 * @param {string} heading     visible heading text, e.g. "Experience"
 * @param {string} [selectorOrKey] full CSS selector or bare componentkey fragment
 */
function findSection(heading, selectorOrKey) {
  if (selectorOrKey) {
    // Accept either a full CSS selector or a bare componentkey fragment.
    const sel = selectorOrKey.startsWith('[')
      ? selectorOrKey
      : `[componentkey*="${selectorOrKey}"]`;
    const byKey = document.querySelector(sel);
    const section = byKey?.closest('section') || byKey;
    if (section) return section;
  }
  const h2 = Array.from(document.querySelectorAll('h2')).find(
    h => clean(h.textContent).toLowerCase() === heading.toLowerCase()
  );
  return h2 ? h2.closest('section') || h2.parentElement : null;
}

/** Text of the first "prominent" element inside `el` (name/title/company). */
function prominentText(el) {
  if (!el) return '';
  const node = el.classList?.contains(DETAIL.PROMINENT_CLASS) ? el : el.querySelector(`.${DETAIL.PROMINENT_CLASS}`);
  return node ? clean(node.textContent) : '';
}

/** Pull and apply start/end dates + duration from free text onto an exp object. */
function applyDates(exp, text) {
  const dm = text.match(/([A-Z][a-z]{2,8}\s+\d{4})\s*[-–]\s*(Present|[A-Z][a-z]{2,8}\s+\d{4})/);
  if (dm) {
    exp.startDate = dm[1].trim();
    exp.endDate = dm[2].trim();
  }
  const dur = text.match(/(\d+\s*yrs?(\s*\d+\s*mos?)?|\d+\s*mos?)/);
  if (dur) exp.duration = dur[0].trim();
}

function hasDate(text) {
  return /([A-Z][a-z]{2,8}\s+\d{4})\s*[-–]\s*(Present|[A-Z][a-z]{2,8}\s+\d{4})/.test(text);
}

/** First expandable description text inside an element, cleaned. */
function descriptionOf(el) {
  const box = el.querySelector(DETAIL.EXPANDABLE_TEXT);
  if (!box) return '';
  return clean(box.textContent).replace(/…\s*more$/i, '').trim();
}

/** Heuristic: does a short string look like a "City, Region, Country" location? */
function isLocationLike(text) {
  if (/\bat\b|@|·/i.test(text)) return false;
  if (text.split(',').length >= 2) return true;
  return /Area|City|Region|Country|States|Kingdom|Province|India|United/i.test(text);
}

function clean(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function toInt(str) {
  return parseInt(String(str).replace(/,/g, ''), 10) || 0;
}

function cleanUrl(href) {
  return (href || '').split('?')[0];
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

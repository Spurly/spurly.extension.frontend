# LinkedIn Capture Extension - Quick Start

## TL;DR

```bash
# 1. Install dependencies
npm install

# 2. Build the extension
npm run build

# 3. Load in Chrome
# - Go to chrome://extensions/
# - Toggle "Developer mode" (top right)
# - Click "Load unpacked"
# - Select this folder

# 4. Test
# - Go to LinkedIn search: https://www.linkedin.com/search/results/people/
# - Click extension icon
# - Click "Start Capture"
```

---

## What You Built

A Chrome extension that **automatically captures profile data from LinkedIn search results**.

**What it does:**
- You apply LinkedIn filters manually
- Extension auto-scrolls and extracts: name, title, company, location, profile URL
- Exports to CSV

**Why it's useful:**
- Save 2+ hours of manual copying/pasting
- Get organized prospect lists instantly
- Works on any LinkedIn search

---

## File Breakdown

### Core Files

| File | Purpose |
|------|---------|
| `manifest.json` | Extension config (permissions, icons, scripts) |
| `popup.html` | Popup UI (buttons, counter) |
| `src/popup/popup.js` | React component (UI logic) |
| `src/content/content.js` | Runs on LinkedIn (extracts profiles) |
| `src/background/background.js` | Background tasks |
| `webpack.config.js` | Build configuration |
| `package.json` | Dependencies |

### Build Output (after `npm run build`)

```
dist/
├── popup.js       (compiled React)
├── content.js     (vanilla JS)
└── background.js  (vanilla JS)
```

---

## Key Commands

```bash
# Build once
npm run build

# Build and auto-rebuild on file changes
npm run watch

# Development mode (same as watch but with unminified output)
npm run dev
```

---

## How Extraction Works

1. **User clicks "Start Capture"**
2. Content script receives message via `chrome.runtime.onMessage`
3. Finds all LinkedIn profile cards using DOM selectors
4. For each card:
   - Extract: name, title, company, location, URL, mutual connections
   - Store in `chrome.storage.local`
   - Send count update to popup
   - Wait 300-800ms random (human-like behavior)
5. Auto-scroll down when no new cards visible
6. Stop at 200 profiles or when page ends
7. User downloads CSV

---

## Important Selectors

The extension looks for profile cards using these selectors (in order):

```javascript
'[data-testid*="search-reusable-result"]'
'[class*="search-result"]'
'[class*="result-item"]'
'li[data-test-id*="search"]'
```

**If extraction breaks:** LinkedIn likely changed their HTML. Update selectors in `src/content/content.js`.

---

## Delays & Timing

Human-like behavior is built in:

```javascript
// Random delay between actions: 300-800ms
await delay(getRandomDelay(300, 800));

// Scroll happens less frequently than extraction
// Pause periods simulate user reading
```

This helps avoid LinkedIn's bot detection.

---

## Storage

All captured data is stored in:

```javascript
chrome.storage.local
```

**Size limit:** ~10MB per extension (plenty for 10k+ profiles)

**Data format:**
```json
{
  "profiles": [
    {
      "name": "John Doe",
      "title": "Senior Engineer",
      "company": "Google",
      "location": "San Francisco, CA",
      "profileUrl": "https://linkedin.com/in/johndoe",
      "mutualConnections": 5
    },
    ...
  ]
}
```

---

## Troubleshooting Quick Fixes

### "Nothing happens when I click Start"
```
1. Check: Are you on linkedin.com/search/results/people?
2. Check: Is extension loaded in chrome://extensions?
3. Try: Refresh the page (F5)
4. Try: Reload extension (chrome://extensions → Reload icon)
```

### "Extraction fails with no data"
```
1. Check: Open DevTools (F12) → Console
2. Look for: [LinkedIn Capture] messages
3. If errors: LinkedIn changed their HTML
4. Fix: Update selectors in src/content/content.js
```

### "Getting rate-limited"
```
1. Increase delays in src/content/content.js
2. Reduce MAX_PROFILES (currently 200)
3. Wait longer between sessions
4. Extract fewer profiles per session
```

---

## Next Steps

### Phase 1: Test & Validate (Week 1-2)
- [ ] Build and load extension
- [ ] Test with 10 profiles (does extraction work?)
- [ ] Test with 50 profiles (any rate-limiting?)
- [ ] Test with different search filters
- [ ] Verify CSV exports correctly

### Phase 2: Improve (Week 2-3)
- [ ] Fix DOM selectors if needed
- [ ] Adjust delays based on testing
- [ ] Add error handling for edge cases
- [ ] Test in incognito mode

### Phase 3: Get Users (Week 3-4)
- [ ] Share with 5 beta testers
- [ ] Collect feedback
- [ ] Fix bugs they find
- [ ] Prepare for wider launch

---

## Important: LinkedIn ToS

This extension extracts **public data** from search results. However:

- **Risk Level:** Medium
- **Why:** LinkedIn could disable the extension if they detect large-scale scraping
- **Recommendation:** Use responsibly - don't extract millions of profiles
- **Safe Use:** 50-200 profiles per session, occasional use

---

## Dev Tools Tips

### See what extension is doing:

```javascript
// These appear in DevTools Console with [LinkedIn Capture] prefix
console.log('[LinkedIn Capture] Starting capture...');
console.log('[LinkedIn Capture] Extracted #1: John Doe');
```

### Watch for errors:

1. Go to LinkedIn search page
2. Press F12 (DevTools)
3. Go to Console tab
4. Click "Start Capture"
5. Look for red errors

### Debug popup UI:

1. Right-click extension icon
2. Click "Inspect popup"
3. You can see React rendering, state, etc.

---

## Ready to Build?

1. Open terminal in this folder
2. Run `npm install`
3. Run `npm run build`
4. Follow SETUP.md steps to load in Chrome
5. Test it out!

Questions? Check README.md or SETUP.md for more details.

Good luck! 🚀

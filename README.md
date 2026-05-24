# LinkedIn Search Capture Extension

A Chrome extension that automatically captures profile data from LinkedIn search results.

## Features

- 🔄 Auto-scroll through LinkedIn search results
- 📊 Capture profile data (name, title, company, location, etc.)
- 💾 Export to CSV
- 🧠 Human-like behavior (random delays, smart scrolling)
- ⚡ Fast and lightweight

## Project Structure

```
linkedin-capture-extension/
├── src/
│   ├── popup/              # React popup UI
│   │   ├── popup.js       # React component
│   │   └── popup.css      # Styles
│   ├── content/           # Content script (runs on LinkedIn pages)
│   │   └── content.js     # Profile extraction logic
│   ├── background/        # Background service worker
│   │   └── background.js  # Background tasks
│   └── utils/             # Utility functions (future)
├── public/
│   └── images/            # Extension icons
├── dist/                  # Compiled files (generated)
├── popup.html             # Popup HTML
├── manifest.json          # Extension config
├── webpack.config.js      # Webpack config
├── package.json           # Dependencies
└── README.md
```

## Setup

### 1. Install Dependencies

```bash
npm install
```

This installs:
- React & ReactDOM
- Webpack & Babel
- CSS Loader & Style Loader

### 2. Build the Extension

```bash
npm run build
```

This compiles:
- `src/popup/popup.js` → `dist/popup.js` (React compiled to vanilla JS)
- `src/content/content.js` → `dist/content.js` (vanilla JS for scraping)
- `src/background/background.js` → `dist/background.js` (background tasks)

### 3. Load Extension in Chrome

1. Open `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked"
4. Select the `dist` folder (created by the build step)
5. Extension should appear in your toolbar

### 4. Test It

1. Go to LinkedIn search: `https://www.linkedin.com/search/results/people/`
2. Apply filters (location, company, title, etc.)
3. Click the extension icon → Click "Start Capture"
4. Watch it scroll and extract profiles
5. Click "Download CSV" to get your data

## Development

### Watch Mode (auto-rebuild on changes)

```bash
npm run watch
```

This rebuilds automatically when you edit files.

### File Descriptions

#### `src/popup/popup.js`
React component for the popup UI. Handles:
- Start/Stop buttons
- Profile count display
- CSV download
- Data preview

#### `src/content/content.js`
Runs on LinkedIn search pages. Handles:
- Auto-scrolling
- Finding profile cards
- Extracting data (name, title, company, location, URL, mutual connections)
- Human-like delays (300-800ms random)
- Storing data in Chrome storage

#### `src/background/background.js`
Service worker for extension-wide tasks.

## How It Works

1. **User applies LinkedIn filters** (done manually on LinkedIn)
2. **User clicks "Start Capture"** in the extension popup
3. **Content script receives message** and starts auto-scrolling
4. **For each visible profile card:**
   - Extract: name, title, company, location, profile URL, mutual connections
   - Store in extension storage
   - Send count update to popup
   - Wait 300-800ms (random) before next card
5. **After scrolling to bottom or reaching 200 profiles:**
   - Stop capturing
   - Save all data
6. **User clicks "Download CSV"** to export

## Important Notes

### LinkedIn ToS

This extension reads publicly visible data from search result cards. It doesn't visit individual profiles or use LinkedIn's APIs. 

**Risk Level:** Medium. LinkedIn could block this extension if it detects large-scale automated extraction.

**Recommended Usage:** 
- Small extractions (50-200 profiles per session)
- Occasional use (don't run 24/7)
- Don't share the extension publicly

### Detection Avoidance

The extension includes several features to avoid detection:
- Random delays between actions (300-800ms)
- Randomized scroll distances
- Occasional pause periods
- Deduplication (checks if profile already extracted)
- Max 200 profiles per session

## Troubleshooting

### Extension won't load
- Check `chrome://extensions/` → "Developer mode" is ON
- Make sure you selected the correct folder
- Check for errors in the console

### Profiles aren't extracting
- Check that you're on a LinkedIn search results page
- Open DevTools (F12) → Console tab
- Look for `[LinkedIn Capture]` logs
- LinkedIn might have changed the HTML structure

### CSV download doesn't work
- Make sure you've captured at least 1 profile
- Check browser console for errors
- Try downloading with a different browser

### Getting rate-limited
- Increase delays in `content.js`
- Extract fewer profiles per session
- Wait longer between sessions

## Future Features

- [ ] Cloud sync (save to server)
- [ ] Data enrichment (add email, phone via APIs)
- [ ] Export to Salesforce/HubSpot
- [ ] Search history/saved searches
- [ ] Advanced filtering in popup
- [ ] Recurring captures

## Folder Icons

You'll need to add 16x16, 48x48, and 128x128 PNG icons to `public/images/`:

```
public/images/
├── icon-16.png
├── icon-48.png
└── icon-128.png
```

For now, you can use any simple icons or generate them with an online tool.

## Privacy Policy

Spurly does not collect, sell, or share any personal data beyond what is necessary for core functionality. All data is stored locally on your device and synced securely to our backend (api.getspurly.com) for session management and profile organization only. We do not use your data for advertising, analytics unrelated to the extension's purpose, or any other secondary purposes.

**For the complete privacy policy, visit:** [Privacy Policy](https://github.com/sarthakvaats/linkedin-capture-extension#privacy-policy)

## License

For personal use only. Do not distribute or sell this extension.

## Support

If you run into issues:

1. Check the console logs (F12 → Console)
2. Look for `[LinkedIn Capture]` messages
3. Try rebuilding: `npm run build`
4. Check that `dist/` folder has the compiled files
5. Reload extension in `chrome://extensions/`

---

Happy capturing! 🎉

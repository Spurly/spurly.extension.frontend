# Quick Setup Guide

## Step 1: Install Node Modules

```bash
cd linkedin-capture-extension
npm install
```

**Expected output:** You should see lots of packages being installed. Takes 1-2 minutes.

## Step 2: Build the Extension

```bash
npm run build
```

**Expected output:** You should see:
```
asset popup.js ... bytes ... [compared for emit] (name: popup)
asset content.js ... bytes ... [compared for emit] (name: content)
asset background.js ... bytes ... [compared for emit] (name: background)
webpack 5.88.0 compiled successfully ...
```

This creates a `dist/` folder with compiled files.

## Step 3: Load Extension in Chrome

1. Open Chrome and go to: `chrome://extensions/`
2. Toggle **"Developer mode"** (top right corner)
3. Click **"Load unpacked"**
4. Select the `dist` folder (created by the build step)
5. You should see the extension appear in the list with a blue icon

## Step 4: Test on LinkedIn

1. Go to: https://www.linkedin.com/search/results/people/
2. (Optional) Apply filters: Location, Company, Title, etc.
3. Click the extension icon in your Chrome toolbar
4. You should see a popup with "Start Capture" button
5. Click "Start Capture"
6. Watch the page auto-scroll and extract profiles
7. When done, click "Download CSV"

## Done! 🎉

You now have a working LinkedIn capture extension.

---

## Common Issues

### "Extension failed to load"
- Make sure `Developer mode` is ON
- Make sure you selected the `linkedin-capture-extension` folder (not a file inside it)
- Try reloading the extension from `chrome://extensions/`

### "Start Capture button doesn't work"
- Make sure you're on a LinkedIn search page (URL should have `/search/`)
- Open DevTools (F12) → Console
- Look for `[LinkedIn Capture]` messages
- If you see errors, check that `dist/` folder exists and has files

### "It's extracting but not updating the count"
- This is usually fine - the count updates after extraction completes
- Check the CSV to see all profiles that were captured

### "Webpack errors when building"
- Make sure Node.js is installed: `node --version`
- Delete `node_modules/` and `dist/` folders
- Run `npm install` again
- Run `npm run build`

---

## Next Steps

Once you verify it works:

1. **Improve the DOM selectors** if LinkedIn's structure differs from what we expect
2. **Test with different search filters** to make sure it works for your use case
3. **Monitor the console** to see if extraction is working correctly
4. **Adjust delays** in `src/content/content.js` if needed

---

## Development Tips

### Watch Mode (auto-rebuild)

If you're making changes, use:

```bash
npm run watch
```

This rebuilds automatically when you edit files. Then:
1. Refresh the extension in `chrome://extensions/`
2. Test again

### Debug Console

To see what's happening:

1. Go to a LinkedIn search page
2. Open DevTools (F12)
3. Go to Console tab
4. Look for `[LinkedIn Capture]` messages
5. These tell you what the extension is doing

### Inspect Popup

To debug the popup:

1. Right-click extension icon
2. Click "Inspect popup"
3. See React rendering, errors, etc.

---

Enjoy capturing! Let me know if you hit any issues. 💪

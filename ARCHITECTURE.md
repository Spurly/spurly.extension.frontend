# Spurly Chrome Extension - Feature-Based Architecture

Spurly is a Chrome extension that captures lead profiles from LinkedIn Sales Navigator automatically. The codebase follows a **feature-based/domain-driven architecture** with self-contained page modules and shared utilities.

## 🚀 Entry Points & How Everything Works

### Three Entry Points (per manifest.json)

#### 1. **Content Script** - `src/content/index.js`
Runs automatically on LinkedIn pages (sales navigator, search, profiles).

**Flow:**
```
LinkedIn page loads
     ↓
Chrome injects content.js (manifest.json contentScript config)
     ↓
src/content/index.js executes:
     1. Detects page type (detectPageType)
     2. Injects highlight styles (injectHighlightStyles)
     3. Sets up message listener (setupMessageListener)
     ↓
Content script waits for messages from background/popup
```

**What it handles:**
- `START_CAPTURE` → Find profile cards on current page → Extract profiles
- `SCRAPE_PROFILE_DATA` → Open a profile detail page and scrape full data
- `SEND_INMAIL` → Find "Message" button, open compose, send InMail
- `SEND_CONNECT` → Find "Connect" button, send with note
- `SCROLL_FOR_CONTENT` → Scroll page to trigger lazy-loading

**Key file:** [src/content/messageHandler.js](src/content/messageHandler.js) - Routes messages to the right controller

---

#### 2. **Background Service Worker** - `src/background/background.js`
Runs continuously in the background, handles long-running operations.

**Flow:**
```
Extension installed/enabled
     ↓
src/background/background.js loads
     ↓
Listens for:
     1. Icon click → Open side panel
     2. START_CAPTURE → Call runVisitSession()
     3. SEND_INMAIL → Call runInmailSession()
     4. SEND_CONNECT → Call runConnectSession()
     ↓
Each session:
     - Opens background tab(s)
     - Navigates to each profile URL
     - Waits for page load
     - Sends messages to content script to scrape/send
     - Implements human-like delays (prevents detection)
     - Keeps service worker alive with periodic calls
     - Closes tabs when done
```

**Why background.js?**
- Chrome only allows service workers to open/close tabs
- Can run long operations without UI hanging
- Content scripts cannot manage tabs
- Implements session awareness (visitState stored in Chrome storage)

**Key operations:**
- `runVisitSession()` - Visit profiles one-by-one, scrape details
- `runInmailSession()` - Send InMail to multiple profiles
- `runConnectSession()` - Send Connect requests to multiple profiles

---

#### 3. **Side Panel UI** - `src/sidepanel/sidepanel.html` + `src/sidepanel/sidepanel.jsx`
The user-facing UI that opens as a persistent sidebar.

**Flow:**
```
User clicks extension icon
     ↓
chrome.action.onClicked in background.js fires
     ↓
chrome.sidePanel.open() opens sidepanel.html
     ↓
sidepanel.html loads sidepanel.jsx (React root)
     ↓
React renders: AuthProvider → CreditsProvider → ProtectedRoute → Popup
     ↓
Popup component:
     1. Load sessions from Chrome storage
     2. Detect active LinkedIn page (sales nav, search, or profile)
     3. Render 3 tabs: Explore, ReachOut, Connect
     ↓
User interaction:
     - Click "Start Capture" → Send START_CAPTURE message to content script
     - Click "Visit" → Send VISIT_PROFILES message to background
     - Click "Send InMail" → Send START_INMAIL_SESSION to background
     - etc.
```

---

### Complete User Flow: "Start Capture" Example

```
User opens side panel and clicks "Start Capture" on LinkedIn Sales Navigator page
     ↓
Popup.jsx calls useProfileCapture() hook
     ↓
Hook calls: chrome.runtime.sendMessage({ action: 'START_CAPTURE' })
     ↓
[CONTENT SCRIPT PATH]
Content script (messageHandler.js) receives message
     ↓
Calls: extractAndNotify() controller in pages/explore/controllers
     ↓
Controller:
     1. Calls: scraper.gateway.findProfileCards()
        - Detects page = "Sales Navigator"
        - Routes to: pages/explore/gateways/scrapers/salesNavigator/cardScraper.js
        - Returns: Array of DOM elements representing profiles
     
     2. For each card:
        - Calls: scraper.gateway.extractProfile(card)
        - Calls: transformers.transformProfileEntity() (normalize data)
        - Calls: profile-store.gateway.appendProfiles() (save to Chrome storage)
        - Sends progress callback back to popup
     
     3. Returns success/failure
     ↓
Content script sends callback: chrome.runtime.sendMessage({ action: 'CAPTURE_PROGRESS', ... })
     ↓
Popup receives update, re-renders ProfileTable with new profiles
```

---

### Complete User Flow: "Visit & Scrape" Example

```
User clicks "Visit" on profiles in Explore tab
     ↓
Popup sends message:
     chrome.runtime.sendMessage({ 
       action: 'VISIT_PROFILES',
       profiles: [...],
       sessionId: '...'
     })
     ↓
[BACKGROUND SERVICE WORKER PATH]
background.js receives VISIT_PROFILES
     ↓
Calls: runVisitSession(profiles, sessionId)
     ↓
For each profile:
     1. Creates background tab with profile URL
     2. Waits for page to load
     3. Sends message to content script:
        chrome.tabs.sendMessage(tabId, { 
          action: 'SCROLL_FOR_CONTENT' 
        })
        → Content script scrolls page (lazy-load sections)
     
     4. Waits 3-5 seconds (content loading)
     
     5. Sends message to content script:
        chrome.tabs.sendMessage(tabId, { 
          action: 'SCRAPE_PROFILE_DATA' 
        })
        → Content script scrapes full profile details
        → Returns: { firstName, lastName, headline, email, phone, ... }
     
     6. Stores scraped details in Chrome storage
     
     7. Sends progress message back to popup:
        chrome.runtime.sendMessage({ 
          action: 'VISIT_PROGRESS',
          current: 1,
          total: 10,
          profileData: {...}
        })
     
     8. Implements human-like delay (8-20 seconds)
     
     9. Moves to next profile
     ↓
When all complete:
     - Closes all background tabs
     - Sends VISIT_COMPLETE message
     - Popup updates UI showing "All visited"
```

---

### Complete User Flow: "Send InMail" Example

```
User fills InMail template and clicks "Send to All"
     ↓
Popup sends message:
     chrome.runtime.sendMessage({
       action: 'START_INMAIL_SESSION',
       profiles: [...],
       subject: '...',
       body: '...'
     })
     ↓
[BACKGROUND SERVICE WORKER PATH]
background.js calls: runInmailSession(profiles, subject, body)
     ↓
For each profile:
     1. Creates background tab with profile URL
     2. Waits for page load
     3. Waits 3-5 seconds (page settling)
     4. Sends message to content script:
        chrome.tabs.sendMessage(tabId, {
          action: 'SEND_INMAIL',
          subject: '...',
          body: '...'
        })
        → Content script:
           - Finds "Message" button on profile
           - Clicks it (opens compose modal)
           - Fills subject field
           - Fills body field
           - Finds "Send" button and clicks it
           - Returns: { success: true/false, error?: string }
     
     5. Stores result with profile URL
     
     6. Sends progress message back to popup
     
     7. Human-like delay (15-30 seconds, respecting LinkedIn limits)
     
     8. Moves to next profile
     ↓
When all complete:
     - Closes all tabs
     - Sends INMAIL_COMPLETE with results array
     - Popup shows: "5/10 sent successfully"
```

---

## Architecture Overview

```
┌────────────────────────────────────────┐
│         UI Layer (React)                │  ← popup/, sidepanel/
├────────────────────────────────────────┤
│    State Management (Hooks/Context)     │  ← pages/*/hooks/, shared/*/hooks/
├────────────────────────────────────────┤
│    Business Logic (Controllers)         │  ← pages/*/controllers/
├────────────────────────────────────────┤
│    External I/O (Gateways)              │  ← pages/*/gateways/, shared/*/gateways/
├────────────────────────────────────────┤
│    Data Models (Entities)               │  ← pages/*/entities/, shared/*/entities/
├────────────────────────────────────────┤
│    External Systems                     │  ← LinkedIn DOM, Backend API, Chrome Storage
└────────────────────────────────────────┘
```

## Directory Structure

```
src/
│
├── pages/                               # Feature Modules (self-contained)
│   │
│   ├── explore/                         # Profile Search & Capture
│   │   ├── components/                  # UI components (ProfileCard, ProfileTable, etc.)
│   │   │   └── index.js                 # Barrel export
│   │   ├── constants/                   # Feature constants & selectors
│   │   │   └── selectors.js
│   │   ├── controllers/                 # Business logic
│   │   │   ├── extraction.controller.js # Main capture orchestration
│   │   │   └── index.js
│   │   ├── gateways/                    # External I/O (HTTP, storage, scraping)
│   │   │   ├── profile-api.gateway.js   # Backend API calls
│   │   │   ├── profile-store.gateway.js # Chrome storage (session-aware)
│   │   │   ├── scraper.gateway.js       # Page scraping dispatcher
│   │   │   ├── transformers.js          # Data transformation helpers
│   │   │   ├── scrapers/                # LinkedIn scraping implementations
│   │   │   │   ├── pageDetection.js
│   │   │   │   ├── linkedin/
│   │   │   │   │   ├── cardScraper.js
│   │   │   │   │   ├── detailScraper.js
│   │   │   │   │   └── selectors.js
│   │   │   │   └── salesNavigator/
│   │   │   │       ├── cardScraper.js
│   │   │   │       ├── detailScraper.js
│   │   │   │       └── selectors.js
│   │   │   └── index.js
│   │   ├── entities/                    # Data models
│   │   │   ├── profile.entity.js
│   │   │   └── index.js
│   │   ├── hooks/                       # Custom React hooks
│   │   │   ├── useProfileCapture.js
│   │   │   └── index.js
│   │   └── index.js                     # Barrel export
│   │
│   ├── connect/                         # Send Connect Requests
│   │   ├── components/                  # UI components
│   │   │   └── index.js
│   │   ├── constants/                   # Feature constants
│   │   │   └── connect.constants.js
│   │   ├── controllers/                 # Business logic
│   │   │   ├── connect.controller.js    # DOM automation for connect
│   │   │   └── index.js
│   │   ├── hooks/                       # Custom hooks
│   │   │   ├── useConnectSend.js
│   │   │   └── index.js
│   │   └── index.js
│   │
│   ├── reachOut/                        # Send InMail Messages
│   │   ├── components/                  # UI components
│   │   │   └── index.js
│   │   ├── constants/                   # Feature constants
│   │   │   └── reachOut.constants.js
│   │   ├── controllers/                 # Business logic
│   │   │   ├── inmail.controller.js     # DOM automation for inmail
│   │   │   └── index.js
│   │   ├── gateways/                    # Template storage
│   │   │   ├── template.gateway.js
│   │   │   └── index.js
│   │   ├── hooks/                       # Custom hooks
│   │   │   ├── useInmailSend.js
│   │   │   └── index.js
│   │   └── index.js
│   │
│   └── index.js                         # Root pages export
│
├── shared/                              # Global/Shared Modules
│   │
│   ├── auth/                            # Authentication
│   │   ├── gateways/
│   │   │   └── auth-api.js              # Auth API calls
│   │   ├── hooks/
│   │   │   └── useAuth.js               # Global auth context hook
│   │   └── index.js
│   │
│   ├── sessions/                        # Session Management
│   │   ├── gateways/
│   │   │   └── session-store.js         # Session Chrome storage
│   │   ├── hooks/
│   │   │   └── useSession.js
│   │   └── index.js
│   │
│   ├── features/                        # Feature Modules
│   │   └── credits/                     # Credits System
│   │       ├── components/
│   │       ├── controllers/
│   │       ├── gateways/
│   │       ├── context/
│   │       │   └── CreditsContext.jsx
│   │       └── index.js
│   │
│   ├── common/                          # Shared Utilities
│   │   ├── components/                  # Shared UI components
│   │   │   ├── Icon.jsx
│   │   │   ├── Loader.jsx
│   │   │   └── ...
│   │   ├── api-client.js                # HTTP client (Axios instance)
│   │   └── storage.js                   # Chrome storage helper
│   │
│   ├── constants/                       # Global Constants
│   │   ├── config.js                    # Configuration values
│   │   ├── messages.js                  # Chrome message types
│   │   ├── storageKeys.js               # Storage key constants
│   │   └── index.js
│   │
│   ├── utils/                           # Shared Utilities
│   │   ├── dom.js                       # DOM manipulation
│   │   ├── delay.js                     # Delay utilities
│   │   └── index.js
│   │
│   └── index.js                         # Root shared export
│
├── popup/                               # Popup Container
│   ├── components/
│   │   ├── Header.jsx                   # Tab navigation
│   │   ├── Footer.jsx                   # Status bar
│   │   ├── Tabs.jsx                     # Tab container
│   │   └── ...
│   ├── hooks/
│   │   ├── useSessions.js               # Session management hook
│   │   └── ...
│   ├── styles/
│   │   └── popup.css
│   ├── Popup.jsx                        # Main popup container
│   └── index.jsx                        # Entry point
│
├── sidepanel/                           # Persistent Side Panel
│   └── sidepanel.jsx
│
├── background/                          # Background Service Worker
│   └── background.js
│
├── content/                             # Content Script (runs on LinkedIn)
│   ├── index.js                         # Entry point
│   └── messageHandler.js                # Routes messages to page controllers
│
└── index.js                             # Root export (optional)
```

## Layer Responsibilities

### Pages (Feature Modules)

Each page folder (`explore`, `connect`, `reachOut`) is self-contained with its own layers:

#### Components
- React UI components specific to that page
- Never import controllers directly
- Only consume hooks for state and business logic

#### Hooks
- Custom React hooks (state management + API orchestration)
- Call controllers to execute business logic
- Consumed by components
- Example: `useProfileCapture` manages extraction state

#### Controllers
- Pure business logic (no React, no UI)
- Orchestrate gateway calls
- Handle domain-specific operations
- Called by hooks
- Examples:
  - `extraction.controller.js` - Profile capture with pagination
  - `inmail.controller.js` - InMail DOM automation
  - `connect.controller.js` - Connect request DOM automation

#### Gateways
- External I/O abstraction (HTTP, storage, DOM scraping)
- Called by controllers
- Examples:
  - `profile-api.gateway.js` - Backend API communication
  - `profile-store.gateway.js` - Chrome local storage (session-aware)
  - `scraper.gateway.js` - Page-aware scraping dispatcher
  - `transformers.js` - Data transformation helpers

#### Entities
- Data models and validation
- Used by gateways and controllers
- Examples: `profile.entity.js` with schema definition

### Shared Modules

Global functionality shared across all pages:

#### `shared/auth/`
- Authentication state and logic
- Exports `useAuth()` hook for pages
- Manages JWT tokens and user data

#### `shared/sessions/`
- Session management
- Exports `useSession()` hook
- Chrome storage for sessions

#### `shared/features/`
- Feature modules (credits, etc.)
- Each has its own layers

#### `shared/common/`
- Shared UI components (Toast, Button, etc.)
- HTTP client (Axios instance)
- Chrome storage helpers

#### `shared/constants/`
- Global config values
- Chrome message types
- Storage key constants

#### `shared/utils/`
- Utility functions (dom.js, delay.js)
- Used throughout the app

## Data Flow Example: Profile Extraction

```
User clicks "Start Capture" in Popup UI
     ↓
Popup.jsx calls hook: useProfileCapture()
     ↓
useProfileCapture() calls controller: extractProfilesSequentially()
     ↓
extraction.controller.js orchestrates:
     
     1. Calls gateway: scraper.gateway.scraper.findProfileCards()
        ├─ Detects page type (LinkedIn or Sales Navigator)
        └─ Routes to correct scraper (linkedin/ or salesNavigator/)
     
     2. For each card:
        ├─ Calls: scraper.gateway.extractProfile(card)
        ├─ Calls: transformers.transformProfileEntity()
        └─ Calls: profile-store.gateway.appendProfiles()
     
     3. Notifies hook via callback: onProfileExtracted()
     
     4. Hook updates React state
     
     5. Component (ProfileTable) re-renders with new data
```

## Import Patterns

### Within a Page (explore)
```js
// Component importing from the same page's hook
import { useProfileCapture } from '../hooks';

// Hook importing from same page's gateway & controller
import { appendProfiles } from '../gateways';
import { extractProfilesSequentially } from '../controllers';

// Accessing shared utilities
import { delay } from 'shared/utils';
import { MESSAGE_TYPES } from 'shared/constants';
```

### From Other Pages
```js
// Popup importing from explore page
import { useProfileCapture, ProfileTable } from 'pages/explore';

// Content script importing from pages
import { extractAndNotify } from 'pages/explore/controllers';
import { sendInmail } from 'pages/reachOut/controllers';
import { sendConnect } from 'pages/connect/controllers';
```

### From Shared Modules
```js
// Any page importing shared
import { useAuth } from 'shared/auth/hooks';
import { useSession } from 'shared/sessions/hooks';
import { Toast } from 'shared/common/components';
import { apiCall } from 'shared/common/api-client';
```

## Chrome Communication

### Message Types (shared/constants/messages.js)
- `START_CAPTURE` - Begin profile extraction
- `STOP_CAPTURE` - Stop extracting
- `SCRAPE_PROFILE_DATA` - Get detail page data
- `SEND_INMAIL` - Send inmail message
- `SEND_CONNECT` - Send connect request

### Message Flow
```
Popup/UI → chrome.runtime.sendMessage() → Content Script
                                         ↓
                                  messageHandler.js
                                         ↓
                        Routes to page controller
                                         ↓
                           Controller executes logic
                                         ↓
                        Returns result via sendResponse()
```

## Key Design Patterns

### 1. Session-Aware Storage
All profiles are tied to sessions:
```js
// Always operates on active session
await appendProfiles(profiles);

// Or explicitly target a session
await appendProfiles(profiles, { sessionId: '123' });
```

### 2. Page Type Detection & Routing
Scrapers automatically detect the page:
```js
// Automatically detects and routes
const cards = findProfileCards(); // linkedin or salesNavigator scraper
```

### 3. Abort-Aware Delays
All delays support AbortSignal for instant stopping:
```js
await delayWithAbort(randomDelay(1000, 2000), signal);
// If signal aborts, delay resolves immediately - no waiting
```

### 4. Barrel Exports
Each module exports public API via `index.js`:
```js
// pages/explore/index.js
export * from './components';
export { useProfileCapture } from './hooks';
export { extractProfilesSequentially } from './controllers';
```

Then consumers import cleanly:
```js
import { useProfileCapture, ProfileTable } from 'pages/explore';
```

### 5. Consistent Layer Structure
Every page has:
- `components/` - UI
- `hooks/` - State + API orchestration
- `controllers/` - Business logic
- `gateways/` - External I/O
- `entities/` - Data models
- `constants/` - Feature-specific constants

## Adding a New Page

1. **Create folder structure**:
   ```
   src/pages/myFeature/
     ├── components/
     ├── constants/
     ├── controllers/
     ├── gateways/
     ├── entities/
     ├── hooks/
     └── index.js
   ```

2. **Create barrel exports** - each folder gets index.js

3. **Implement layers** (bottom-up):
   - Entities (data models)
   - Gateways (HTTP/storage)
   - Controllers (business logic)
   - Hooks (state management)
   - Components (UI)

4. **Export from pages/index.js**:
   ```js
   export * as myFeature from './myFeature';
   ```

5. **Use in popup**:
   ```js
   import { useMyFeature, MyComponent } from 'pages/myFeature';
   ```

## Best Practices

1. **Import from barrel exports** - Not from deep nested paths
   ```js
   // ✅ Good
   import { useProfileCapture } from 'pages/explore';
   
   // ❌ Bad  
   import { useProfileCapture } from 'pages/explore/hooks/useProfileCapture';
   ```

2. **Keep pages self-contained** - Don't import between pages
   ```js
   // ❌ Bad - avoid cross-page imports
   import { useProfileCapture } from 'pages/explore/hooks';
   // This would be in pages/reachOut
   ```

3. **Use shared for truly common code**
   ```js
   // ✅ Good - auth is used everywhere
   import { useAuth } from 'shared/auth/hooks';
   ```

4. **Controllers never use React** - Keep them pure JS
   ```js
   // ✅ Good
   export async function extractProfilesSequentially(options) {
     // Pure JS, no React hooks
   }
   
   // ❌ Bad
   export function useExtract() {
     const [state, setState] = useState(); // Don't do this in controllers
   }
   ```

5. **Gateways handle all external I/O** - No fetch calls in controllers
   ```js
   // ✅ Good - gateway handles HTTP
   // In controllers:
   const result = await getSessionProfiles(sessionId);
   
   // In gateways/profile-api.gateway.js:
   export async function getSessionProfiles(sessionId) {
     return apiCall(`/sessions/${sessionId}/profiles`);
   }
   ```

## Testing Strategy

```js
// Test entities (pure JS, no dependencies)
test('profile entity validates required fields', () => {
  const profile = createEmptyProfile('https://linkedin.com/in/...');
  expect(profile.profileUrl).toBeDefined();
});

// Test gateways (with mocked HTTP)
test('profile-api fetches profiles correctly', async () => {
  mockApiCall.mockResolvedValue({ data: [...] });
  const result = await getSessionProfiles('123');
  expect(result).toHaveLength(2);
});

// Test controllers (pure logic)
test('extraction finds profiles on page', async () => {
  mockGateway.findProfileCards.mockReturnValue([...]);
  const profiles = await extractCurrentPage({...});
  expect(profiles).toHaveLength(2);
});

// Test hooks (with React Testing Library)
test('useProfileCapture starts capture', async () => {
  const { getByText } = render(<ExploreTab />);
  fireEvent.click(getByText('Start'));
  // ...
});

// Test components (visual/behavior)
test('ProfileCard displays profile name', () => {
  const { getByText } = render(
    <ProfileCard profile={{ firstName: 'John' }} />
  );
  expect(getByText('John')).toBeInTheDocument();
});
```

## Performance Considerations

1. **Incremental saving** - Profiles saved immediately after extraction
2. **Session-aware** - No need to manage global state
3. **Page detection once** - Routed to correct scraper once per message
4. **Lazy loading** - Content scrolled to reveal before scraping
5. **Human-like delays** - Prevents detection but slows extraction
6. **Code splitting opportunity** - Pages can be bundled separately (future)

## Security Notes

1. **Content scripts on LinkedIn only** - Restricted to LinkedIn domains
2. **Chrome storage local** - Not synced across devices
3. **Backend for persistence** - Sensitive data persisted server-side
4. **JWT tokens managed securely** - Via auth gateway
5. **No sensitive data in page/hooks** - Only in gateways

## File Organization Guidelines

### Naming Conventions
- Controllers: `*.controller.js`
- Gateways: `*.gateway.js`
- Hooks: `use*.js`
- Entities: `*.entity.js`
- All others: descriptive names

### Import Order
1. External (React, npm packages)
2. Shared (shared/*)
3. Pages (pages/*)
4. Local (same page, relative imports)

Example:
```js
import React, { useState } from 'react';
import { delay } from 'shared/utils';
import { extractProfilesSequentially } from '../controllers';
import { ProfileCard } from './ProfileCard';
```

## How Manifest.json Controls Entry Points

The `manifest.json` file is the blueprint that tells Chrome what to run and where:

```json
{
  "manifest_version": 3,
  
  // Background Service Worker - runs in background, handles tabs
  "background": {
    "service_worker": "background.js"  ← Compiled from src/background/background.js
  },
  
  // Content Scripts - run on matching pages
  "content_scripts": [
    {
      "matches": [
        "https://www.linkedin.com/sales/*",   ← Sales Navigator
        "https://www.linkedin.com/search/*",  ← Search results
        "https://www.linkedin.com/in/*"       ← Profile pages
      ],
      "js": ["content.js"],  ← Compiled from src/content/index.js
      "run_at": "document_end"
    }
  ],
  
  // Side Panel UI - opens as sidebar
  "side_panel": {
    "default_path": "sidepanel.html"  ← Compiled from src/sidepanel/sidepanel.html
  },
  
  // Permissions needed to run
  "permissions": ["activeTab", "storage", "tabs", "sidePanel"],
  "host_permissions": [
    "https://www.linkedin.com/*",      ← Can access LinkedIn
    "https://api.getspurly.com/*"      ← Can call backend API
  ]
}
```

**The build process (webpack.config.js) compiles:**
- `src/background/background.js` → `dist/background.js`
- `src/content/index.js` → `dist/content.js`
- `src/sidepanel/sidepanel.html` + `src/sidepanel/sidepanel.jsx` → `dist/sidepanel.html` + `dist/sidepanel.js`

These compiled files are what Chrome actually loads.

---

## Key Data Structures

### Profile Object (pages/explore/entities/profile.entity.js)
```js
{
  profileUrl: "https://linkedin.com/in/john-doe/",
  firstName: "John",
  lastName: "Doe",
  headline: "Software Engineer at Google",
  location: "San Francisco, CA",
  connectionCount: 500,
  
  // Optional detailed fields (scraped from detail page)
  email: "john@example.com",
  phone: "+1-555-1234",
  website: "johndoe.com",
  
  // Experience, education, skills
  experiences: [{ title, company, duration, ... }],
  education: [{ school, degree, ... }],
  skills: [{ name, endorsements, ... }],
  
  // Session tracking
  sessionId: "abc123",
  createdAt: 1719158400000,
  
  // For outreach
  _subject: "Optional custom InMail subject",
  _body: "Optional custom InMail body",
  _note: "Optional custom Connect note"
}
```

### Session Object (shared/sessions/)
```js
{
  id: "abc123",
  name: "Q3 2024 Leads",
  createdAt: 1719158400000,
  
  // Profiles stored separately in:
  // Chrome storage key: `profiles_${sessionId}`
  // Backend: POST /sessions/{id}/profiles
  
  // Progress tracking:
  // Chrome storage key: `visitState`
  // { isVisiting: true, current: 5, total: 10, sessionId: "abc123" }
}
```

---

## Message Flow Diagram

```
┌─────────────────┐
│   SIDE PANEL    │  User clicks buttons, sees updates
│   (Popup.jsx)   │
└────────┬────────┘
         │
         │ chrome.runtime.sendMessage({
         │   action: 'START_CAPTURE'
         │ })
         ↓
┌──────────────────────────────────┐
│   CONTENT SCRIPT                 │  Runs on LinkedIn pages
│   (messageHandler.js)            │  Handles extraction, DOM automation
│                                  │
│  Routes message to controller:   │
│  - extractAndNotify              │
│  - scrapeProfileData             │
│  - sendInmail                    │
│  - sendConnect                   │
└────────┬─────────────────────────┘
         │
         │ [Async] chrome.runtime.sendMessage({
         │   action: 'CAPTURE_PROGRESS',
         │   profileCount: 5
         │ })
         │
         │ [Tab Operations] chrome.tabs.sendMessage(tabId, {
         │   action: 'SCROLL_FOR_CONTENT'
         │ })  ← Only background can send to other tabs
         ↓
┌──────────────────────────────────┐
│   BACKGROUND SERVICE WORKER      │  Manages tabs, long operations
│   (background.js)                │  Keeps extension alive
│                                  │
│  Listens for:                    │
│  - VISIT_PROFILES                │
│  - START_INMAIL_SESSION          │
│  - START_CONNECT_SESSION         │
│                                  │
│  Creates/manages tabs for:       │
│  - Profile visits                │
│  - InMail sends                  │
│  - Connect requests              │
└──────────────────────────────────┘
```

---

## Why Three Entry Points?

| Entry Point | Why? |
|---|---|
| **Content Script** | Only scripts can access LinkedIn DOM. Popup/background cannot. |
| **Background Worker** | Only service workers can open/close/manage tabs. Content scripts cannot. |
| **Side Panel UI** | Only React can render the user interface. Background worker is headless. |

They must communicate via `chrome.runtime.sendMessage()` because each runs in isolation.

---

## Chrome Storage Layout

```
chrome.storage.local = {
  // Sessions (managed by shared/sessions/gateways/)
  "sessions": [
    { id: "123", name: "Q3 Leads", ... },
    { id: "456", name: "Q4 Leads", ... }
  ],
  "activeSessionId": "123",
  
  // Profiles for each session (managed by pages/explore/gateways/profile-store)
  "profiles_123": [
    { profileUrl: "...", firstName: "...", ... },
    { profileUrl: "...", firstName: "...", ... }
  ],
  "profiles_456": [ ... ],
  
  // Profile details from visit sessions (background.js)
  "profileDetails_123": {
    "https://linkedin.com/in/john/": { email: "...", phone: "...", ... },
    "https://linkedin.com/in/jane/": { email: "...", phone: "...", ... }
  },
  
  // Visit progress (persists if popup closes during visit)
  "visitState": {
    "isVisiting": true,
    "current": 5,
    "total": 10,
    "sessionId": "123"
  },
  
  // Auth tokens (managed by shared/auth/)
  "authToken": "eyJhbGc...",
  "user": { id: "...", email: "...", ... },
  
  // Credits (managed by shared/features/credits/)
  "credits": { balance: 100, ... }
}
```

---

## How to Add a New Feature

Example: Add "Schedule Message" feature

1. Create page module structure:
   ```
   src/pages/scheduler/
     ├── components/ (ScheduleForm.jsx)
     ├── controllers/ (schedule.controller.js)
     ├── gateways/ (schedule-api.gateway.js)
     ├── hooks/ (useSchedule.js)
     ├── entities/ (scheduledMessage.entity.js)
     └── index.js
   ```

2. Implement gateway (HTTP calls to backend):
   ```js
   // gateways/schedule-api.gateway.js
   export async function scheduleInmail(profiles, template, time) {
     return apiCall.post('/schedule/inmail', { profiles, template, time });
   }
   ```

3. Implement controller (orchestrate logic):
   ```js
   // controllers/schedule.controller.js
   export async function scheduleMessages(profiles, template, time) {
     // Validate, call gateway
     const result = await scheduleInmail(profiles, template, time);
     return result;
   }
   ```

4. Implement hook (state + UI logic):
   ```js
   // hooks/useSchedule.js
   export function useSchedule() {
     const [scheduled, setScheduled] = useState([]);
     const schedule = async (profiles, template, time) => {
       const result = await scheduleMessages(profiles, template, time);
       setScheduled([...scheduled, result]);
     };
     return { scheduled, schedule };
   }
   ```

5. Implement component (UI):
   ```js
   // components/ScheduleForm.jsx
   export function ScheduleForm() {
     const { schedule } = useSchedule();
     return <form onSubmit={(e) => schedule(...)} />;
   }
   ```

6. Add tab to Popup:
   ```js
   // popup/components/Popup.jsx
   import ScheduleTab from './tabs/ScheduleTab';
   
   <Header tabs={['explore', 'reachOut', 'connect', 'schedule']} />
   {tab === 'schedule' && <ScheduleTab />}
   ```

Done! Your new feature follows the same layered architecture.

---

## Future Improvements

1. **Code splitting** - Bundle each page separately
2. **Lazy loading** - Load pages on-demand
3. **Shared state management** - Consider Redux/Zustand
4. **Type safety** - Add TypeScript
5. **E2E testing** - Playwright/Cypress tests
6. **Performance monitoring** - Track extraction metrics

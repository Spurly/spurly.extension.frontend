/**
 * Message types for chrome.runtime.sendMessage communication
 * between popup, background and content script
 */

export const MESSAGE_TYPES = {
  // Capture
  START_CAPTURE: 'START_CAPTURE',
  STOP_CAPTURE: 'STOP_CAPTURE',
  UPDATE_COUNT: 'UPDATE_COUNT',
  PROFILE_EXTRACTED: 'PROFILE_EXTRACTED',
  CAPTURE_COMPLETE: 'CAPTURE_COMPLETE',

  // Visit
  VISIT_PROFILES: 'VISIT_PROFILES',
  STOP_VISITING: 'STOP_VISITING',
  VISIT_PROGRESS: 'VISIT_PROGRESS',
  VISIT_COMPLETE: 'VISIT_COMPLETE',
  SCRAPE_PROFILE_DATA: 'SCRAPE_PROFILE_DATA',

  // Connect
  START_CONNECT_SESSION: 'START_CONNECT_SESSION',
  STOP_CONNECT_SESSION: 'STOP_CONNECT_SESSION',
  SEND_CONNECT: 'SEND_CONNECT',
  CONNECT_PROGRESS: 'CONNECT_PROGRESS',
  CONNECT_COMPLETE: 'CONNECT_COMPLETE',

  // InMail
  START_INMAIL_SESSION: 'START_INMAIL_SESSION',
  STOP_INMAIL_SESSION: 'STOP_INMAIL_SESSION',
  SEND_INMAIL: 'SEND_INMAIL',
  INMAIL_PROGRESS: 'INMAIL_PROGRESS',
  INMAIL_COMPLETE: 'INMAIL_COMPLETE',
  // Messaging-page route. Chrome suspends requestAnimationFrame in hidden tabs
  // and LinkedIn mounts its compose overlay through rAF, so a background tab can
  // never open that overlay. Instead the background reads the profile's Message
  // link (GET_MESSAGE_TARGET), navigates the tab to it, and sends from the real
  // messaging form (SEND_ON_MESSAGING_PAGE) — ordinary page content that renders
  // regardless of visibility. Two messages because navigating tears down the
  // content script in between.
  GET_MESSAGE_TARGET: 'GET_MESSAGE_TARGET',
  SEND_ON_MESSAGING_PAGE: 'SEND_ON_MESSAGING_PAGE',

  // Sessions
  SESSIONS_CHANGED: 'SESSIONS_CHANGED',
  ACTIVE_SESSION_CHANGED: 'ACTIVE_SESSION_CHANGED',

  // Campaigns (triggered from spurly.web via the page bridge)
  EXT_PING: 'EXT_PING',                 // web -> ext: presence/status probe
  CAMPAIGN_START: 'CAMPAIGN_START',     // web -> ext: run a campaign by id
  CAMPAIGN_STOP: 'CAMPAIGN_STOP',       // web -> ext: stop the running campaign
  CAMPAIGN_PROGRESS: 'CAMPAIGN_PROGRESS', // ext -> web: per-lead progress
  CAMPAIGN_COMPLETE: 'CAMPAIGN_COMPLETE', // ext -> web: run finished

  // Enrichment of imported leads (triggered from spurly.web's Import tab via
  // the page bridge). Unlike VISIT_PROFILES — which is panel-driven and lets
  // the panel do the saving — this run persists every scrape to the backend
  // itself, so closing the web tab mid-run can't strand the results.
  ENRICH_START: 'ENRICH_START',       // web -> ext: drain the enrich queue
  ENRICH_STOP: 'ENRICH_STOP',         // web -> ext: abort the running enrichment
  ENRICH_PROGRESS: 'ENRICH_PROGRESS', // ext -> web: per-lead progress
  ENRICH_COMPLETE: 'ENRICH_COMPLETE', // ext -> web: run finished
  GET_ENRICH_STATE: 'GET_ENRICH_STATE', // web -> ext: resync after a page reload

  // Automatic acceptance detection: a background tab reads the user's own
  // connections page and the backend flips connectionDegree to 1 for anyone
  // they invited who now appears there. Read-only — it scrolls and nothing else.
  HARVEST_CONNECTIONS: 'HARVEST_CONNECTIONS', // bg -> content: read the connections list

  // Manual "Sync now" from spurly.web, for when the daily run hasn't fired.
  // Start/complete rather than request/response: a full sweep runs for minutes,
  // far longer than the bridge's request timeout, so the page gets an immediate
  // ack and a completion event later — the same shape as enrichment.
  SYNC_CONNECTIONS_START: 'SYNC_CONNECTIONS_START',       // web -> bg: run it now
  SYNC_CONNECTIONS_COMPLETE: 'SYNC_CONNECTIONS_COMPLETE', // bg -> web: result
  GET_SYNC_CONNECTIONS_STATE: 'GET_SYNC_CONNECTIONS_STATE', // web -> bg: resync after reload

  // Outreach tab: send to People selected in the panel. Routed through a real
  // campaign so the sends land in the outreach event log (status pills, dedupe
  // guard, weekly invite budget) exactly like a web-launched campaign.
  START_PEOPLE_CAMPAIGN: 'START_PEOPLE_CAMPAIGN', // panel -> bg: create + launch + run
  GET_CAMPAIGN_STATE: 'GET_CAMPAIGN_STATE',       // panel -> bg: resync after reopen

  // People (flat, session-free checkbox capture)
  TOGGLE_PANEL: 'TOGGLE_PANEL',
  // content -> bg: is this tab one the extension itself opened to drive DOM
  // automation (visit/connect/InMail)? Those tabs must stay free of injected
  // UI (badge/panel/checkbox observer) — the extra MutationObserver + interval
  // + scroll listener from the checkbox injector compete with LinkedIn's own
  // rendering for the main thread right as the automation needs a compose
  // overlay or action button to mount, and a floating badge/panel has no user
  // to click it there anyway.
  IS_AUTOMATION_TAB: 'IS_AUTOMATION_TAB',
  SET_LINKEDIN_TOGGLE: 'SET_LINKEDIN_TOGGLE',
  GET_LINKEDIN_TOGGLE: 'GET_LINKEDIN_TOGGLE',
  STAGED_PEOPLE_CHANGED: 'STAGED_PEOPLE_CHANGED',
  // Push staged people from the injected on-page bar. Handled by the
  // background worker (extension origin) because a content-script fetch would
  // run under the linkedin.com origin and be blocked by the backend's CORS.
  PUSH_STAGED: 'PUSH_STAGED',
};

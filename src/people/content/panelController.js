/**
 * In-page panel overlay (lemlist-style).
 *
 * Instead of Chrome's native side panel (which reshapes/squeezes the LinkedIn
 * page), we inject an <iframe> that renders the same React app (sidepanel.html)
 * and float it fixed over the right edge of the page. LinkedIn keeps its full
 * width underneath — the panel simply overlays, and slides away when closed.
 *
 * The iframe origin is chrome-extension://<id>, so the React app inside it
 * keeps full access to chrome.storage / chrome.runtime / chrome.tabs exactly
 * as it did in the side panel. sidepanel.html must be listed in the manifest's
 * web_accessible_resources for the page to be allowed to load it.
 */

const HOST_ID = 'spurly-panel-host';
const BADGE_HOST_ID = 'spurly-floating-badge-host';
const PANEL_WIDTH = 460; // px — narrow overlay, matches lemlist proportions

let host = null;
let injected = false;
let visible = false;

function ensureInjected() {
  if (injected) return;

  host = document.createElement('div');
  host.id = HOST_ID;
  Object.assign(host.style, {
    position: 'fixed',
    top: '0',
    right: '0',
    height: '100vh',
    width: `${PANEL_WIDTH}px`,
    maxWidth: '100vw',
    zIndex: '2147483647',
    transform: 'translateX(100%)',
    transition: 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
    boxShadow: '-8px 0 30px rgba(0, 0, 0, 0.12)',
    background: '#ffffff',
    // A stray global `all: revert` from the page can't reach a fixed element
    // we own, but keep the box model explicit for safety.
    boxSizing: 'border-box',
    borderLeft: '1px solid rgba(0,0,0,0.08)',
  });

  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('sidepanel.html');
  iframe.setAttribute('title', 'Spurly');
  iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
  Object.assign(iframe.style, {
    width: '100%',
    height: '100%',
    border: '0',
    background: '#ffffff',
    display: 'block',
  });
  host.appendChild(iframe);

  (document.documentElement || document.body).appendChild(host);
  injected = true;
}

function setBadgeHidden(hidden) {
  const badge = document.getElementById(BADGE_HOST_ID);
  if (badge) badge.style.display = hidden ? 'none' : '';
}

export function openPanel() {
  ensureInjected();
  // Two rAFs so the initial translateX(100%) is committed before we animate to
  // 0 — otherwise the browser may collapse both into one frame and skip the
  // slide-in transition.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (host) host.style.transform = 'translateX(0)';
    });
  });
  visible = true;
  setBadgeHidden(true); // avoid the FAB overlapping the open panel
}

export function closePanel() {
  if (!injected || !host) return;
  host.style.transform = 'translateX(100%)';
  visible = false;
  setBadgeHidden(false);
}

export function togglePanel() {
  if (visible) closePanel();
  else openPanel();
}

/**
 * Initializes the overlay: listens for the in-frame close request. The React
 * app posts { type: 'SPURLY_CLOSE_PANEL' } to window.parent when its close
 * button is clicked; this content-script frame receives it here.
 */
export function initPanel() {
  window.addEventListener('message', (event) => {
    if (event?.data?.type === 'SPURLY_CLOSE_PANEL') {
      closePanel();
    }
  });
}

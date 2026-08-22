/**
 * Floating Spurly badge — injected on every LinkedIn page (shadow DOM so
 * LinkedIn's own CSS can never bleed in or be bled onto). Clicking it toggles
 * the in-page panel overlay (an injected iframe managed by panelController) —
 * the same overlay the toolbar icon toggles via a background message.
 */
import { togglePanel } from './panelController.js';

const HOST_ID = 'spurly-floating-badge-host';
const POSITION_STORAGE_KEY = 'spurly-badge-top';
const BADGE_SIZE = 56;
const BADGE_GAP = 0; // flush against the viewport's right edge, like lemlist's
const DRAG_THRESHOLD = 4; // px of movement before a press counts as a drag, not a click

export function injectBadge() {
  // Idempotency guard: SPA route changes never tear down the content script,
  // and in rare cases a re-injection could be attempted — never double-mount.
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  // Host itself must not affect page layout — fixed position via shadow-root
  // styles, but set explicit inline sizing here too as a fallback in case the
  // shadow root fails to attach for any reason.
  host.style.position = 'fixed';
  host.style.zIndex = '2147483000';
  host.style.top = '0';
  host.style.right = '0';
  (document.documentElement || document.body).appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const logoUrl = chrome.runtime.getURL('public/images/icon-48.png');

  // Floating square badge (lemlist-style): fully rounded, sitting a small
  // gap off the right edge of the viewport, that can be dragged up/down —
  // position is remembered across page loads.
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .badge {
      position: fixed;
      right: ${BADGE_GAP}px;
      width: ${BADGE_SIZE}px;
      height: ${BADGE_SIZE}px;
      border-radius: 14px 0 0 14px;
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      box-shadow: 0 2px 8px rgba(0,0,0,0.16), 0 0 0 1px rgba(0,0,0,0.05);
      border: none;
      padding: 0;
      user-select: none;
      touch-action: none;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .badge:hover {
      transform: scale(1.05);
      box-shadow: 0 4px 14px rgba(0,0,0,0.24), 0 0 0 1px rgba(0,0,0,0.06);
    }
    .badge.dragging {
      cursor: grabbing;
      transition: none;
    }
    .badge img {
      width: 32px;
      height: 32px;
      object-fit: contain;
      pointer-events: none;
    }
  `;
  shadow.appendChild(style);

  const button = document.createElement('button');
  button.className = 'badge';
  button.type = 'button';
  button.title = 'Open Spurly';
  button.setAttribute('aria-label', 'Open Spurly');

  const logo = document.createElement('img');
  logo.src = logoUrl;
  logo.alt = 'Spurly';
  button.appendChild(logo);
  shadow.appendChild(button);

  // --- Vertical drag, clamped to the viewport, position persisted locally ---
  const clampTop = (top) =>
    Math.min(Math.max(top, 8), window.innerHeight - BADGE_SIZE - 8);

  const setTop = (top) => {
    button.style.top = `${clampTop(top)}px`;
  };

  const loadInitialTop = () => {
    const saved = Number(localStorage.getItem(POSITION_STORAGE_KEY));
    if (Number.isFinite(saved) && saved > 0) return saved;
    return window.innerHeight / 2 - BADGE_SIZE / 2;
  };
  setTop(loadInitialTop());

  window.addEventListener('resize', () => setTop(parseFloat(button.style.top)));

  let dragging = false;
  let moved = false;
  let pointerId = null;
  let startClientY = 0;
  let startTop = 0;

  button.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true;
    moved = false;
    pointerId = e.pointerId;
    startClientY = e.clientY;
    startTop = parseFloat(button.style.top) || 0;
    button.classList.add('dragging');
    button.setPointerCapture(pointerId);
  });

  button.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const delta = e.clientY - startClientY;
    if (Math.abs(delta) > DRAG_THRESHOLD) moved = true;
    if (moved) setTop(startTop + delta);
  });

  const endDrag = (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    button.classList.remove('dragging');
    if (moved) {
      localStorage.setItem(POSITION_STORAGE_KEY, parseFloat(button.style.top));
    }
  };

  button.addEventListener('pointerup', (e) => {
    endDrag(e);
    if (!moved) {
      // A real click (no meaningful drag): toggle the in-page overlay
      // directly — no background round-trip needed since the panel lives
      // in this same content-script context.
      togglePanel();
    }
  });
  button.addEventListener('pointercancel', endDrag);
}

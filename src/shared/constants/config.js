/**
 * Global configuration constants
 */

// Extraction timing (milliseconds)
export const EXTRACTION_TIMING = {
  CARD_READ_MIN: 2000,
  CARD_READ_MAX: 5000,
  BETWEEN_CARDS_MIN: 500,
  BETWEEN_CARDS_MAX: 1500,
};

// Limits
export const LIMITS = {
  MAX_PROFILES_PER_SESSION: 20,
};

// Pagination
export const PAGINATION = {
  MAX_PAGES: 10,
  PAGE_LOAD_MIN: 2500,
  PAGE_LOAD_MAX: 4500,
  POLL_INTERVAL: 500,
  POLL_TIMEOUT: 8000,
};

// DOM selectors shared across page types (used by dom.js, pagination, etc.)
export const SELECTORS = {
  NEXT_BUTTON: 'button[aria-label="Next"]',
  PAGINATION_CONTROLS: '[data-testid="pagination-controls-list"] button',
  MAIN_ROLE: '[role="main"]',
  SCAFFOLD: ".scaffold-layout__main",
  STYLES_MARKER: "[data-linkedin-capture-styles]",
};

// Page type detection
export const PAGE_TYPES = {
  SALES_NAVIGATOR: "SALES_NAVIGATOR",
  LINKEDIN_SEARCH: "LINKEDIN_SEARCH",
};

// Highlight styling
export const HIGHLIGHT_STYLE = `
  highlight-card-linkedin-capture {
    display: contents;
  }

  /* Direct attribute selector — applies to both li (Sales Nav) and div[role="listitem"] (LinkedIn) */
  [data-linkedin-capture-highlight] {
    background-color: #ede9fe !important;
    background-image: linear-gradient(
      110deg,
      #ede9fe 0%,
      #ede9fe 38%,
      #c4b5fd 50%,
      #ede9fe 62%,
      #ede9fe 100%
    ) !important;
    background-size: 220% 100% !important;
    background-repeat: no-repeat !important;
    border-radius: 8px !important;
    animation:
      lin-cap-shimmer 2.4s linear infinite,
      lin-cap-glow 2s ease-in-out infinite !important;
    transition: background-color 0.3s ease !important;
  }

  /* ALL nested elements are transparent so the parent's lavender surface flows
     through. LinkedIn nests the real card behind a display:contents wrapper, so
     direct-children-only isn't enough — we need every descendant. */
  [data-linkedin-capture-highlight] * {
    background-color: transparent !important;
    background-image: none !important;
  }

  @keyframes lin-cap-shimmer {
    0%   { background-position: 220% 0; }
    100% { background-position: -220% 0; }
  }

  @keyframes lin-cap-glow {
    0%, 100% { box-shadow: 0 0 12px rgba(139, 92, 246, 0.35); }
    50%      { box-shadow: 0 0 28px rgba(139, 92, 246, 0.65); }
  }
`;
